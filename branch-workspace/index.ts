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

function normalizeMode(value: string): Mode {
	const m = value.trim();
	if (m in MODE_ALIASES) return MODE_ALIASES[m]!;
	return (MODES as readonly string[]).includes(m) ? (m as Mode) : "read-only";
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

function ensure(cwd: string): { ref: string; dir: string; wsFile: string; mode: Mode; reset: boolean } {
	const ref = branch(cwd);
	const dir = workspaceDir(cwd, ref);
	mkdirSync(dir, { recursive: true });
	writeMissing(join(cwd, ".pi", "agents.md"), AGENTS_TEMPLATE);
	if (ref !== "main") migrateWorkspace(dir);
	const wsFile = join(dir, "workspace.md");

	const modePath = join(dir, ".mode");
	let reset = false;
	if (!existsSync(modePath)) writeFileSync(modePath, "read-only\n", "utf8");
	const raw = readFileSync(modePath, "utf8");
	const mode = normalizeMode(raw);
	if (mode !== raw.trim()) { writeFileSync(modePath, "read-only\n", "utf8"); reset = true; }
	return { ref, dir, wsFile, mode, reset };
}

function isModeFile(cwd: string, filePath: string | undefined): boolean {
	if (!filePath) return false;
	return resolve(cwd, filePath) === resolve(join(workspaceDir(cwd), ".mode"));
}

function writesModeViaBash(command: string): boolean {
	const c = command.replace(/\d?>>?\s*\/dev\/null/g, "");
	return /\.mode\b/.test(c) && /(>+|tee\b|sed\s+-i|perl\s+-pi|mv\b|cp\b|rm\b)/.test(c);
}

function mutatingBash(command: string): boolean {
	// `2>/dev/null` and friends discard output — not a mutation, so strip them
	// before the redirect check. Interpreters (python/node) are read-only in
	// practice here (JSON parsing in pipelines) and stay allowed.
	// ponytail: heuristic, not a sandbox — the prompt guard is the real contract.
	const c = command.replace(/\d?>>?\s*\/dev\/null/g, "");
	return /(^|[;&|()\s])(rm|mv|cp|touch|mkdir|rmdir|ln|chmod|chown|npm|pnpm|yarn|git\s+(commit|add|reset|checkout|switch|merge|rebase|clean|stash|push|pull|apply|am))\b|>>?|\btee\b/.test(c);
}

// =============================================================================
// Extension
// =============================================================================

export default function (pi: ExtensionAPI) {
	// On session start / reload: always drop back to read-only.
	pi.on("session_start", (_event, ctx) => {
		const s = ensure(ctx.cwd);
		if (s.mode !== "read-only") writeFileSync(join(s.dir, ".mode"), "read-only\n", "utf8");
		if (ctx.hasUI && (s.reset || s.mode !== "read-only")) ctx.ui.notify(`mode: ${modeLabel("read-only")}`, "info");
	});

	// Inject branch workspace context into every agent turn.
	pi.on("before_agent_start", (event, ctx) => {
		const s = ensure(ctx.cwd);
		const agentsMd = existsSync(join(ctx.cwd, "AGENTS.md")) ? join(ctx.cwd, "AGENTS.md") : join(ctx.cwd, ".pi", "agents.md");
		const guard = s.mode === "read-only"
			? `\n\nMODE GUARD: mode is read-only — maximize reading, minimize output. ALWAYS read actual files first (use read/grep/bash). Trace real code paths. Verify every assumption with evidence from the codebase. Discuss ideas and propose plans after reading the relevant files, but do not implement them. Before finalizing a plan or when you identify a material concern, use the grilling skill if available; otherwise ask focused questions with recommendations. Absolutely no code changes, writes, installs, commits, or any mutation to project files.${s.ref === "main" ? "" : ` You MAY write to workspace.md (${s.wsFile}) to capture notes.`}`
			: "";
		const notes = s.ref === "main" ? "" : `\n\n### workspace.md\n${read(s.wsFile)}`;
		return {
			systemPrompt: `${event.systemPrompt}\n\n## Per-Branch Workspace\nBranch: ${s.ref}\nWorkspace: ${s.dir}\nCurrent mode: ${modeLabel(s.mode)}${guard}\n\nNever write workspace notes to .pi/main/workspace.md. Keep notes on the work branch only.\n\n### ${agentsMd.endsWith("AGENTS.md") ? "AGENTS.md" : ".pi/agents.md"}\n${read(agentsMd)}${notes}`,
		};
	});

	// Gate tool calls based on current mode.
	pi.on("tool_call", (event, ctx) => {
		const s = ensure(ctx.cwd);
		const input = event.input as { path?: string; command?: string };

		// Always block direct mode-file manipulation
		if ((event.toolName === "write" || event.toolName === "edit") && isModeFile(ctx.cwd, input.path))
			return { block: true, reason: "Use /mode research|implement to change the mode file." };
		if (event.toolName === "bash" && input.command && writesModeViaBash(input.command))
			return { block: true, reason: "Use /mode research|implement to change the mode file." };

		if (event.toolName === "write" || event.toolName === "edit") {
			const target = input.path && resolve(ctx.cwd, input.path.replace(/^@/, ""));
			if (target === resolve(ctx.cwd, ".pi", "main", "workspace.md"))
				return { block: true, reason: "Workspace notes are disabled on main. Use the work branch instead." };
			if (s.mode === "read-only" && target !== resolve(s.wsFile))
				return { block: true, terminate: true, reason: s.ref === "main" ? "Blocked: no file writes in read-only mode on main." : "Blocked: in read-only mode, file writes are limited to workspace.md." };
		}
		if (s.mode === "read-only" && event.toolName === "bash" && input.command && mutatingBash(input.command))
			return { block: true, terminate: true, reason: "Blocked mutating bash: read-only mode." };
	});

	// =============================================================================
	// Commands
	// =============================================================================

	const applyMode = async (next: Mode, s: ReturnType<typeof ensure>, ctx: ExtensionCommandContext) => {
		writeFileSync(join(s.dir, ".mode"), `${next}\n`, "utf8");
		const manual = next === "edit" && s.ref === "main";
		ctx.ui.notify(`mode: ${modeLabel(next)}${manual ? " (manual on main)" : ""}`, "info");
		if (next !== "edit" || manual) return;
		await ctx.waitForIdle();
		pi.sendUserMessage(`Mode is now Implement. Carry out the agreed task for this branch from the conversation and the Plan / Next sections of workspace.md (${s.wsFile}). If no concrete task is agreed or the scope conflicts, say so and stop. Otherwise, make routine decisions without asking and keep working until the agreed finish line or a blocker that requires user input. If one step is blocked, complete any independent work before reporting the blocker. Record progress and the next step in that workspace so a later session can resume. Stay within the authorized scope; do not commit, push, or open a PR unless authorized. Report results and remaining blockers at the end.`);
	};

	pi.registerCommand("mode", {
		description: "Show or set workspace mode: Research (r), Implement (i)",
		handler: async (args: string, ctx: ExtensionCommandContext) => {
			const s = ensure(ctx.cwd);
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
			handler: async (_args, ctx) => applyMode("edit", ensure(ctx.cwd), ctx),
		});
	}

	pi.registerCommand("r", {
		description: "Shortcut: switch to Research (read-only)",
		handler: async (_args: string, ctx: ExtensionCommandContext) => {
			await applyMode("read-only", ensure(ctx.cwd), ctx);
		},
	});

	pi.registerCommand("ws", {
		description: "Update workspace.md. /ws [section] to target a section, /ws to pick from menu.",
		handler: async (args: string, ctx: ExtensionCommandContext) => {
			const s = ensure(ctx.cwd);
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
