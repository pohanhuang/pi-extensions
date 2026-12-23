# branch-workspace

Pi extension that keeps notes on work branches and provides Research (read-only) and Implement modes.

## Install

```bash
pi install npm:@po.dev/pi-branch-workspace
```

Or load locally:

```bash
pi -e ./branch-workspace/index.ts
```

## Features

- Work branches get `.pi/<branch>/workspace.md` as context. On `main`, the extension skips creating or loading notes, disables note commands, and blocks `write`/`edit` calls to `.pi/main/workspace.md`. Existing notes are left untouched.
- **Research mode (read-only)** — read code, discuss ideas, and refine plans without implementing them. Before finalizing a plan, when a material concern comes up, or when the design is too complex to explain in one pass, use the grilling skill if installed, or ask focused questions with recommendations. Read-only means the checkout stays unchanged: Pi can run any information-gathering command without asking and use scratch directories outside the checkout. The `write`/`edit` tools are blocked except for work-branch workspace notes and plan files under `docs/superpowers/plans/`. Shell commands are not filtered, so this is an instruction to Pi, not a sandbox.
- **Implement mode** — `/i` starts the agreed task, also from `main`, and tells Pi to make routine decisions without asking, continue until done or genuinely blocked, and record progress. While in this mode Pi is also told not to stop between steps to ask whether to continue.
- Agree on the scope and finish line before `/i`. If there's no task or the scope conflicts, Pi stops rather than guessing. `/i` doesn't restart Pi after a crash or reboot.
- **Plan notes** — once a plan is agreed, Pi is told to create the target branch's `workspace.md`, even when that branch is in another worktree, and keep it up to date.
- **Finish with a PR** — in Implement mode, when implementation is done Pi is told to run the PR checks, commit, push the work branch, create the PR, and fix failing checks. It never pushes to the default branch, force-pushes, or merges. Your instructions and the repository's (for example no PR, draft, or preview first) take precedence.
- Both are instructions to Pi; only the PR gate below is enforced.
- **PR gate** — before any `gh pr create` (in either mode), the extension runs `.pi/pr-check` and blocks the PR if it fails or doesn't exist. Lint, format and test failures go back to Pi to fix and retry.
- **Plans (`/p`)** — `/p <idea>` writes a new plan (with the writing-plans skill if installed) into the main checkout's `docs/superpowers/plans/`, so removing a worktree doesn't lose it. `/p` alone lists plans from every worktree, newest first; picking one loads it and reports what's left. Both stay in Research mode. The next `/i` carries out that plan.
- `AGENTS.md` (or `.pi/agents.md`) injected as shared repo instructions

## PR gate

Put the repository's PR checks in `.pi/pr-check`, a shell script run with `sh -e` (15 minute timeout):

```sh
npm run lint
npm test
```

It runs from the top of the checkout where `gh pr create` runs. A worktree without its own file uses the main checkout's. It only catches `gh pr create` typed in a Bash command; `gh api`, `gh` aliases and wrapper scripts get past it.

## Commands

```
/mode                  show current mode
/mode research, /mode r   switch to Research (read-only)
/mode implement, /mode i  switch to Implement mode
/r                        shortcut for Research mode
/i                        shortcut for Implement mode
/p                        pick an existing plan, or write a new one
/p <idea>                 write a plan for <idea>
/ws                    pick a workspace section to update (work branches only)
/ws plan               update the Plan section
/ws <section>          update or create any section
/ws commit             commit all uncommitted changes as "wip: <agent summary>"
```

## Workspace layout

```
.pi/
  agents.md                   shared repo instructions
  <branch>/
    workspace.md              plan, discussion, progress notes (not on main)
  pr-check                    checks that must pass before gh pr create
```

## Mode rules

- The mode is kept in memory per Pi session, so another Pi session on the same branch can't change it.
- Every session start / `/reload` resets the mode to `read-only` (Research). `/mode read-only`, `/mode discuss`, `/e`, and `/mode edit` still work as aliases.
