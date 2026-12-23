import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { join, resolve } from "node:path";

const MODES = ["read-only", "edit"] as const;
type Mode = (typeof MODES)[number];

const WORKSPACE_TEMPLATE = `# Plan

<!-- What problem does this branch solve, and what is the approach? -->

# Discussion

<!-- Notes, tradeoffs, and decisions made. -->

# Progress

Not started.

# Next

<!-- Next steps and open tasks. -->
`;

const AGENTS_TEMPLATE = "# Agent Instructions\n\n<!-- Shared behavior and constraints for this repository. -->\n";

// =============================================================================
// Git / workspace helpers
// =============================================================================

function branch(cwd: string): string {
	try {
		return execSync("git symbolic-ref --quiet --short HEAD", { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() || "detached";
	} catch { return "main"; }
}

function workspaceDir(cwd: string, ref = branch(cwd)): string {
	return join(cwd, ".pi", ref.replace(/[\\/]/g, "-"));
}

function writeMissing(path: string, content: string): void {
	if (!existsSync(path)) writeFileSync(path, content, "utf8");
}

function read(path: string): string {
	return readFileSync(path, "utf8").trimEnd();
}

const MODE_ALIASES: Record<string, Mode> = { i: "edit", e: "edit", r: "read-only", research: "read-only", discuss: "read-only", implement: "edit" };

function modeLabel(mode: Mode): string {
	return mode === "read-only" ? "Research · read-only" : "Implement";
}

/** Parse H1 section names from workspace.md */
function parseHeaders(wsFile: string): string[] {
	try {
		return [...readFileSync(wsFile, "utf8").matchAll(/^# (.+)$/gm)].map(m => m[1]!.trim());
	} catch { return []; }
}

/** Migrate old plan/discuss/implementation.md → workspace.md */
function migrateWorkspace(dir: string): void {
	const wsFile = join(dir, "workspace.md");
	if (existsSync(wsFile)) return;
	const OLD = [
		{ file: "plan.md", header: "# Plan" },
		{ file: "discuss.md", header: "# Discussion" },
		{ file: "implementation.md", header: "# Progress" },
	];
	const parts: string[] = [];
	for (const { file, header } of OLD) {
		const p = join(dir, file);
		if (!existsSync(p)) continue;
		const body = readFileSync(p, "utf8").trim();
		if (body && body !== header) parts.push(body);
	}
	writeFileSync(wsFile, parts.length ? parts.join("\n\n") + "\n" : WORKSPACE_TEMPLATE, "utf8");
}

function ensure(cwd: string, mode: Mode): { ref: string; dir: string; wsFile: string; mode: Mode } {
	const ref = branch(cwd);
	const dir = workspaceDir(cwd, ref);
	mkdirSync(dir, { recursive: true });
	writeMissing(join(cwd, ".pi", "agents.md"), AGENTS_TEMPLATE);
	if (ref !== "main") migrateWorkspace(dir);
	const wsFile = join(dir, "workspace.md");
	return { ref, dir, wsFile, mode };
}

// =============================================================================
// Extension
// =============================================================================

export default function (pi: ExtensionAPI) {
	// Mode lives in this session only. A shared file let any other pi session
	// (or /reload) on the same branch silently flip this one back to read-only.
	let mode: Mode = "read-only";
	const state = (cwd: string) => ensure(cwd, mode);

	// On session start / reload: always drop back to read-only.
	pi.on("session_start", (_event, ctx) => {
		const was = mode;
		mode = "read-only";
		state(ctx.cwd);
		if (ctx.hasUI && was !== mode) ctx.ui.notify(`mode: ${modeLabel(mode)}`, "info");
	});

	// Inject branch workspace context into every agent turn.
	pi.on("before_agent_start", (event, ctx) => {
		const s = state(ctx.cwd);
		const agentsMd = existsSync(join(ctx.cwd, "AGENTS.md")) ? join(ctx.cwd, "AGENTS.md") : join(ctx.cwd, ".pi", "agents.md");
		const guard = s.mode === "read-only"
			? `\n\nMODE GUARD: mode is read-only — maximize reading, minimize output. ALWAYS read actual files first (use read/grep/bash). Trace real code paths. Verify every assumption with evidence from the codebase. Discuss ideas and propose plans after reading the relevant files, but do not implement them. Before finalizing a plan, when you identify a material concern, or when the design is too complex to explain in one pass (several components, multiple viable options with unclear trade-offs, or changes to an existing interface), use the grilling skill if available; otherwise ask focused questions with recommendations. Read-only refers to the checkout, not to which tools you may use: run whatever gathers information (sed, awk, package metadata lookups, web research, cloning other repos) without asking for permission, and put scratch files and experiments outside the checkout. Never change files or Git state in the checkout: no code changes, installs, or commits.${s.ref === "main" ? "" : ` You MAY write to workspace.md (${s.wsFile}) to capture notes.`}`
			: "\n\nWhen an implementation task is done, finish with a PR without waiting to be asked: run the checks the repository's PR CI runs and fix failures, commit, push the work branch (create one if the change is on the default branch), create the PR, then watch its checks until they pass, fixing what fails. Report anything you could not run or fix. Never push to the default branch, force-push, or merge. Instructions from the user or repository (no PR, draft, preview of the PR text, which remote) take precedence.";
		const notes = s.ref === "main" ? "" : `\n\n### workspace.md\n${read(s.wsFile)}`;
		return {
			systemPrompt: `${event.systemPrompt}\n\n## Per-Branch Workspace\nBranch: ${s.ref}\nWorkspace: ${s.dir}\nCurrent mode: ${modeLabel(s.mode)}${guard}\n\nOnce a plan is agreed, and before carrying it out, make sure its target branch has <that checkout>/.pi/<branch, with / replaced by ->/workspace.md, even when that branch is in another worktree. Record the plan or its file path, progress, and the next step there, and update it when the work finishes. Never write workspace notes to .pi/main/workspace.md. Keep notes on the work branch only.\n\n### ${agentsMd.endsWith("AGENTS.md") ? "AGENTS.md" : ".pi/agents.md"}\n${read(agentsMd)}${notes}`,
		};
	});

	// Gate tool calls based on current mode.
	// Bash is deliberately ungated: keyword matching blocked read-only commands, so the prompt guard covers it.
	pi.on("tool_call", (event, ctx) => {
		const s = state(ctx.cwd);
		const input = event.input as { path?: string };

		if (event.toolName === "write" || event.toolName === "edit") {
			const target = input.path && resolve(ctx.cwd, input.path.replace(/^@/, ""));
			if (target === resolve(ctx.cwd, ".pi", "main", "workspace.md"))
				return { block: true, reason: "Workspace notes are disabled on main. Use the work branch instead." };
			if (s.mode === "read-only" && target !== resolve(s.wsFile))
				return { block: true, terminate: true, reason: s.ref === "main" ? "Blocked: no file writes in read-only mode on main." : "Blocked: in read-only mode, file writes are limited to workspace.md." };
		}
	});

	// =============================================================================
	// Commands
	// =============================================================================

	const applyMode = async (next: Mode, s: ReturnType<typeof ensure>, ctx: ExtensionCommandContext) => {
		mode = next;
		const manual = next === "edit" && s.ref === "main";
		ctx.ui.notify(`mode: ${modeLabel(next)}${manual ? " (manual on main)" : ""}`, "info");
		if (next !== "edit" || manual) return;
		await ctx.waitForIdle();
		pi.sendUserMessage(`Mode is now Implement. Carry out the agreed task for this branch from the conversation and the Plan / Next sections of workspace.md (${s.wsFile}). If no concrete task is agreed or the scope conflicts, say so and stop. Otherwise, make routine decisions without asking and keep working until the agreed finish line or a blocker that requires user input. If one step is blocked, complete any independent work before reporting the blocker. Record progress and the next step in that workspace so a later session can resume. Stay within the authorized scope, and finish with a PR as the mode instructions describe. Report results and remaining blockers at the end.`);
	};

	pi.registerCommand("mode", {
		description: "Show or set workspace mode: Research (r), Implement (i)",
		handler: async (args: string, ctx: ExtensionCommandContext) => {
			const s = state(ctx.cwd);
			const raw = args.trim().split(/\s+/)[0] ?? "";

			if (!raw) {
				if (!ctx.hasUI) { ctx.ui.notify(`mode: ${modeLabel(s.mode)}`, "info"); return; }
				const choice = await ctx.ui.select(`Current mode: ${modeLabel(s.mode)}`, MODES.map(modeLabel));
				const selected = MODES.find(mode => modeLabel(mode) === choice);
				if (selected) await applyMode(selected, s, ctx);
				return;
			}

			const next: Mode | null = raw in MODE_ALIASES ? MODE_ALIASES[raw]! : (MODES as readonly string[]).includes(raw) ? (raw as Mode) : null;
			if (!next) {
				ctx.ui.notify("mode must be: research (r), implement (i)", "error");
				return;
			}
			await applyMode(next, s, ctx);
		},
	});

	for (const command of ["i", "e"]) {
		pi.registerCommand(command, {
			description: "Shortcut: switch to Implement mode",
			handler: async (_args, ctx) => applyMode("edit", state(ctx.cwd), ctx),
		});
	}

	pi.registerCommand("r", {
		description: "Shortcut: switch to Research (read-only)",
		handler: async (_args: string, ctx: ExtensionCommandContext) => {
			await applyMode("read-only", state(ctx.cwd), ctx);
		},
	});

	pi.registerCommand("ws", {
		description: "Update workspace.md. /ws [section] to target a section, /ws to pick from menu.",
		handler: async (args: string, ctx: ExtensionCommandContext) => {
			const s = state(ctx.cwd);
			const parts = args.trim().split(/\s+/);
			let section = parts[0]?.toLowerCase() ?? "";
			const extra = parts.slice(1).join(" ").trim();
			if (s.ref === "main" && section !== "commit") {
				ctx.ui.notify("Workspace notes are disabled on main. Use the work branch instead.", "warning");
				return;
			}

			// No args → show selector
			if (!section) {
				const headers = parseHeaders(s.wsFile);
				const SEP = "─────";
				const options = [...headers, SEP, "refine", "commit", "new section..."];
				const choice = await ctx.ui.select("Update workspace section:", options);
				if (!choice || choice === SEP) return;

				if (choice === "new section...") {
					const name = await ctx.ui.input("Section name:", "");
					if (!name?.trim()) return;
					section = name.trim().toLowerCase();
				} else {
					section = choice.toLowerCase();
				}
			}

			await ctx.waitForIdle();

			let prompt: string;
			if (section === "commit") {
				prompt = `Commit all uncommitted changes in this repo with bash: \`git add -A\` then \`git commit -m "wip: <summary>"\` where <summary> is your own one-line summary of what changed (run \`git status\` and \`git diff\` first to write it). Nothing else.${extra ? ` Context: ${extra}.` : ""}`;
			} else if (section === "refine") {
				prompt = `Refine the writing in workspace.md (${s.wsFile}) — fix grammar, improve clarity and conciseness. Do not change meaning or content. Preserve all # H1 headers exactly as-is.`;
			} else {
				const label = section.charAt(0).toUpperCase() + section.slice(1);
				const exists = parseHeaders(s.wsFile).some(h => h.toLowerCase() === section);
				const hint = extra ? ` Focus on this in particular: ${extra}.` : "";
				prompt = exists
					? `Based on our conversation, update the **# ${label}** section in workspace.md (${s.wsFile}). Keep other sections untouched. High-level and concise.${hint}`
					: `Append a new **# ${label}** section at the end of workspace.md (${s.wsFile}) based on our conversation. High-level and concise.${hint}`;
			}

			pi.sendUserMessage(prompt);
		},
	});
}
