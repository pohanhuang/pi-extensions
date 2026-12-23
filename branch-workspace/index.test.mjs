import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import branchWorkspace from "./index.ts";

function setup(t, branch, sharedCwd) {
	const cwd = sharedCwd ?? mkdtempSync(join(tmpdir(), "branch-workspace-"));
	if (!sharedCwd) {
		t.after(() => rmSync(cwd, { recursive: true, force: true }));
		execFileSync("git", ["init", "-q", "-b", branch], { cwd });
	}
	const events = new Map();
	const commands = new Map();
	const messages = [];
	branchWorkspace({
		on: (name, handler) => events.set(name, handler),
		registerCommand: (name, { handler }) => commands.set(name, handler),
		sendUserMessage: (message) => messages.push(message),
	});
	const ctx = { cwd, hasUI: false, ui: { notify() {} }, waitForIdle: async () => {} };
	return {
		cwd,
		ctx,
		start: () => events.get("session_start")({}, ctx),
		prompt: () => events.get("before_agent_start")({ systemPrompt: "" }, ctx).systemPrompt,
		command: (name, args = "") => commands.get(name)(args, ctx),
		write: (path) => events.get("tool_call")({ toolName: "write", input: { path } }, ctx),
		bash: (command) => events.get("tool_call")({ toolName: "bash", input: { command } }, ctx),
		notes: join(cwd, ".pi", branch, "workspace.md"),
		messages,
	};
}

test("main does not create notes or allow note commands and writes", async (t) => {
	const pi = setup(t, "main");
	pi.start();
	assert.equal(existsSync(pi.notes), false);
	await pi.command("ws", "plan");
	assert.equal(pi.messages.length, 0);
	assert.equal(pi.write(".pi/main/workspace.md")?.block, true);
	await pi.command("e");
	assert.equal(pi.write("@.pi/main/workspace.md")?.block, true);
	assert.equal(pi.write("README.md"), undefined);
	await pi.command("ws", "commit");
	assert.equal(pi.messages.length, 2);
	assert.equal(existsSync(pi.notes), false);
});

test("another session starting on the same branch does not reset this session's mode", async (t) => {
	const a = setup(t, "main");
	a.start();
	await a.command("i");
	assert.equal(a.write("README.md"), undefined);
	setup(t, "main", a.cwd).start();
	assert.equal(a.write("README.md"), undefined);
});

test("existing main notes are ignored without being deleted", (t) => {
	const pi = setup(t, "main");
	pi.start();
	writeFileSync(pi.notes, "Old plan from main");
	assert.doesNotMatch(pi.prompt(), /Old plan from main/);
	assert.equal(readFileSync(pi.notes, "utf8"), "Old plan from main");
});

test("Research lets Pi discuss and stress-test plans without enabling code edits", async (t) => {
	const pi = setup(t, "feature");
	pi.start();
	await pi.command("e");
	assert.equal(pi.write("README.md"), undefined);
	await pi.command("mode", "research");
	assert.match(pi.prompt(), /Current mode: Research · read-only/);
	assert.match(pi.prompt(), /grilling/);
	assert.match(pi.prompt(), /too complex/);
	assert.equal(pi.write("README.md")?.block, true);
	assert.equal(pi.write(pi.notes), undefined);
	assert.equal(pi.messages.length, 1);
});

test("Research does not block shell commands by keyword, but still blocks direct edits", (t) => {
	const pi = setup(t, "main");
	pi.start();
	assert.equal(pi.bash('f=a.go:69; ln=${f##*:}; echo "$ln"'), undefined);
	assert.equal(pi.bash("npm view pi version"), undefined);
	assert.equal(pi.bash("mkdir -p /tmp/scratch && echo x > /tmp/scratch/out"), undefined);
	assert.equal(pi.write("README.md")?.block, true);
});

test("every mode asks for notes on a plan's branch, only Implement finishes with a PR", async (t) => {
	const pi = setup(t, "main");
	pi.start();
	assert.match(pi.prompt(), /another worktree/);
	assert.doesNotMatch(pi.prompt(), /create the PR/);
	await pi.command("i");
	assert.match(pi.prompt(), /another worktree/);
	assert.match(pi.prompt(), /create the PR/);
	assert.match(pi.prompt(), /Never push to the default branch/);
});

test("gh pr create is blocked until .pi/pr-check passes", async (t) => {
	const pi = setup(t, "feature");
	pi.start();
	const check = join(pi.cwd, ".pi", "pr-check");
	assert.match((await pi.bash("git push && gh pr create --fill")).reason, /\.pi\/pr-check/);
	writeFileSync(check, "echo lint-error\nfalse\ntrue\n");
	const failed = await pi.bash("gh pr create --fill");
	assert.equal(failed.block, true);
	assert.equal(failed.terminate, undefined, "Pi must keep going so it can fix the failure");
	assert.match(failed.reason, /lint-error/);
	writeFileSync(check, "true\n");
	assert.equal(await pi.bash("gh pr create --fill"), undefined);
});

test("only real gh pr create commands are gated", async (t) => {
	const pi = setup(t, "feature");
	pi.start();
	assert.equal(await pi.bash('rg "gh pr create" README.md'), undefined);
	assert.equal(await pi.bash("cat > notes <<'EOF'\ngh pr create\nEOF\necho done"), undefined);
	assert.equal((await pi.bash("cat > body <<'EOF'\ntext\nEOF\nurl=$(gh pr create --body-file body)")).block, true);
});

test("the check runs in the worktree the command cds into, using the main checkout's pr-check", async (t) => {
	const pi = setup(t, "feature");
	pi.start();
	const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { cwd: pi.cwd });
	git("commit", "-qm", "init", "--allow-empty");
	git("worktree", "add", "-q", "wt", "-b", "other");
	writeFileSync(join(pi.cwd, "wt", "only-in-worktree"), "");
	writeFileSync(join(pi.cwd, ".pi", "pr-check"), "test -f only-in-worktree\n");
	assert.equal(await pi.bash("cd wt && gh pr create --fill"), undefined);
	assert.equal((await pi.bash("gh pr create --fill")).block, true);
	assert.equal((await pi.bash('cd "$W" && gh pr create --fill')).block, true);
});

function addWorktree(cwd, name) {
	const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { cwd });
	git("commit", "-qm", "init", "--allow-empty");
	git("worktree", "add", "-q", name, "-b", name);
}

function addPlan(root, name) {
	const dir = join(root, "docs", "superpowers", "plans");
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, name), name);
	return join(realpathSync(dir), name);
}

test("/p <idea> asks for a plan in the main checkout, and /i then runs it even on main", async (t) => {
	const pi = setup(t, "main");
	pi.start();
	await pi.command("i");
	pi.messages.length = 0;
	await pi.command("p", "chunk big reports");
	const plans = join(realpathSync(pi.cwd), "docs", "superpowers", "plans");
	assert.match(pi.prompt(), /Current mode: Research/);
	assert.match(pi.messages[0], /writing-plans/);
	assert.ok(pi.messages[0].includes("chunk big reports"));
	assert.ok(pi.messages[0].includes(plans));
	const plan = join(plans, "2026-01-01-chunks.md");
	assert.equal(pi.write(plan), undefined);
	assert.equal(pi.write("README.md")?.block, true);
	await pi.command("i");
	assert.ok(pi.messages[1].includes(plan));
	assert.doesNotMatch(pi.messages[1], /\.pi\/main/);
});

test("/p lists plans from every worktree, newest first, and loads the picked one", async (t) => {
	const pi = setup(t, "main");
	pi.start();
	addWorktree(pi.cwd, "other");
	addPlan(pi.cwd, "2026-01-01-old.md");
	const picked = addPlan(join(pi.cwd, "other"), "2026-02-02-new.md");
	let options;
	pi.ctx.hasUI = true;
	pi.ctx.ui.select = async (_title, list) => { options = list; return list[0]; };
	await pi.command("p");
	assert.match(options[0], /2026-02-02-new.*other/);
	assert.match(options[1], /2026-01-01-old.*main/);
	assert.equal(options.length, 3);
	assert.ok(pi.messages[0].includes(picked));
	assert.equal(pi.write("other/.pi/other/workspace.md"), undefined);
	assert.equal(pi.write("other/.pi/main/workspace.md")?.block, true);
	await pi.command("i");
	assert.ok(pi.messages[1].includes(picked));
});

test("/i on main continues the agreed task, and Implement keeps going between steps", async (t) => {
	const pi = setup(t, "main");
	pi.start();
	assert.doesNotMatch(pi.prompt(), /do not stop between steps/);
	await pi.command("i");
	assert.match(pi.messages[0], /^Mode is now Implement\./);
	assert.match(pi.messages[0], /without asking/);
	assert.doesNotMatch(pi.messages[0], /\.pi\/main/);
	assert.match(pi.prompt(), /do not stop between steps/);
});

test("/i starts Implement mode using only the current work branch's notes", async (t) => {
	const pi = setup(t, "feature");
	pi.start();
	assert.equal(existsSync(pi.notes), true);
	assert.equal(pi.write(pi.notes), undefined);
	await pi.command("i");
	assert.match(pi.prompt(), /Current mode: Implement/);
	assert.match(pi.messages[0], /^Mode is now Implement\./);
	assert.ok(pi.messages[0].includes(pi.notes));
	assert.match(pi.messages[0], /without asking/i);
	assert.match(pi.messages[0], /blocker/i);
	assert.doesNotMatch(pi.messages[0], /unless authorized/);
	assert.equal(pi.write(".pi/main/workspace.md")?.block, true);
	await pi.command("ws", "plan");
	assert.ok(pi.messages[1].includes(pi.notes));
});
