# pi-extensions

Personal [pi](https://github.com/earendil-works/pi) extensions.

## Extensions

| Extension | Description |
|-----------|-------------|
| [usage-dashboard](./usage-dashboard/) | Token, cost, and prompt-source dashboard with persistent session footer |
| [branch-workspace](./branch-workspace/) | Research mode (`/r`) for discussing plans, `/p` to write or pick a plan, Implement mode (`/i`) for following through to a PR, a `.pi/pr-check` gate on `gh pr create`, and notes on work branches only |
| [pi-ask-me](./pi-ask-me/) | `ask_me` tool that blocks the turn until you answer, reports blocked state to herdr |
| [file-ref-links](./file-ref-links/) | Clickable `path:line` lines in the File references section |

## Releasing

Bump the extension's `package.json` version, push, then run **Actions → publish → Run workflow** and pick the extension (or `gh workflow run publish.yml -f package=<dir>`). Tick *dry run* to check first. Publishing uses npm Trusted Publishing, so no token is stored; each package needs a Trusted Publisher on npmjs.com for this repo and workflow `publish.yml`. A new extension (including `model-settings` once it has been published) must be added to the `package` options in `.github/workflows/publish.yml`.
