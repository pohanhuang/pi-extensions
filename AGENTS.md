# Bump
- default bump patch version, only bump minor / major when I ask for it.

# Update
- when update the extention, ensure the major README and extension readme is up-to-date

# Unattended work

- Keep task plans and progress in the target branch’s workspace, not in the `main` workspace. Start Pi on the target branch or worktree and run `/i` there after agreeing on the ticket, scope, finish line, and allowed actions.
- Once an unattended task is authorized, make routine decisions without asking. Record progress and the next step in the target workspace so a later session can resume. If blocked, continue any independent work and report blockers at the end; never go beyond the authorized scope.
- Example finish line: run relevant tests, create a signed-off commit, push the branch, and open a draft PR. Report the PR URL and test results. Do not merge or post to Jira unless explicitly authorized.
- To disconnect without stopping Pi, run it inside `tmux` and detach with `Ctrl-b d`.

# Delivery
- Push finished changes in this repo straight to `main`, without a PR, once `sh -e .pi/pr-check` passes. Publishing to npm still needs an explicit ask.
