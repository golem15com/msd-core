# Issue tracker: GitHub

Issues for this repo live in **GitHub Issues** at `golem15/msd-core`.

## Auth

Use the configured GitHub CLI session for this checkout. Do not require a
repo-local `.envrc` before running `gh`.

## Conventions

- **Create**: `gh issue create --repo golem15/msd-core --title "..." --body "..."`
- **Read**: `gh issue view <number> --repo golem15/msd-core --comments`
- **List**: `gh issue list --repo golem15/msd-core --state open --json number,title,labels --jq '...'`
- **Comment**: `gh issue comment <number> --repo golem15/msd-core --body "..."`
- **Label**: `gh issue edit <number> --repo golem15/msd-core --add-label "..." --remove-label "..."`
- **Close**: `gh issue close <number> --repo golem15/msd-core --comment "..."`

Always pass `--repo golem15/msd-core` explicitly — the local clone has multiple remotes and `gh` may resolve to the wrong one.

## When a skill says "publish to the issue tracker"

Create a GitHub issue at `golem15/msd-core`.

## When a skill says "fetch the relevant ticket"

Run `gh issue view <number> --repo golem15/msd-core --comments`.
