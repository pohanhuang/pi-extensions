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
- **Research mode (read-only)** — read code, discuss ideas, and refine plans without implementing them. Before finalizing a plan or when a material concern comes up, use the grilling skill if installed, or ask focused questions with recommendations. Only work-branch workspace notes can be edited.
- **Implement mode** — on a work branch, `/i` starts the agreed task and tells Pi to make routine decisions without asking, continue until done or genuinely blocked, and record progress. On `main`, `/i` enables manual editing without starting a task.
- Agree on the scope and finish line before `/i`. If there's no task or the scope conflicts, Pi stops rather than guessing. `/i` doesn't authorize commits, pushes, or PRs on its own and doesn't restart Pi after a crash or reboot.
- `AGENTS.md` (or `.pi/agents.md`) injected as shared repo instructions

## Commands

```
/mode                  show current mode
/mode research, /mode r   switch to Research (read-only)
/mode implement, /mode i  switch to Implement mode
/r                        shortcut for Research mode
/i                        shortcut for Implement mode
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
    .mode                     current mode (read-only | edit)
```

## Mode rules

- Every session start / `/reload` resets `.mode` to `read-only` (Research). `/mode read-only`, `/mode discuss`, `/e`, and `/mode edit` still work as aliases.
- Missing `.mode` → defaults to `read-only`
- Invalid value → resets to `read-only` with a warning
- Use the mode commands to change `.mode`; direct file writes are blocked.
