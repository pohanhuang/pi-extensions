# branch-workspace

Pi extension that gives each git branch its own workspace and a read-only / edit mode guard.

## Install

```bash
pi install npm:@po.dev/pi-branch-workspace
```

Or load locally:

```bash
pi -e ./branch-workspace/index.ts
```

## Features

- Each git branch gets `.pi/<branch>/workspace.md` injected as context every session
- **read-only mode** — blocks all file writes and mutating bash (planning only)
- **edit mode** — full access; auto-commits written files after each agent turn with a changelog entry
- Switching to edit mode automatically kicks off whatever was agreed on in the conversation
- `AGENTS.md` (or `.pi/agents.md`) injected as shared repo instructions

## Commands

```
/mode                  show current mode
/mode read-only        switch to read-only (planning only)
/mode edit             switch to edit (auto-commit on) and start implementing
/ws                    pick a workspace section to update from conversation
/ws plan               update the Plan section
/ws <section>          update or create any section
/ws commit             commit all uncommitted changes as "wip: <agent summary>"
```

## Workspace layout

```
.pi/
  agents.md                   shared repo instructions
  <branch>/
    workspace.md              plan, discussion, progress notes
    changes.md                auto-generated commit log
    .mode                     current mode (read-only | edit)
```

## Mode rules

- Every session start / `/reload` resets `.mode` to `read-only` — `/mode edit` only lasts the current session
- Missing `.mode` → defaults to `read-only`
- Invalid value → resets to `read-only` with a warning
- Only `/mode` can change `.mode` — direct file writes are blocked
