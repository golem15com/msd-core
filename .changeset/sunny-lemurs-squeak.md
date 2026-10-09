---
type: Changed
pr: 1
---
**MSD is a hard fork of GSD, renamed to MSD (Make Software Done)** — commands are now `/msd-*`, the CLI is `msd-tools`, the package is `@golem15/msd-core`, and the project lives at https://git.golem15.com/golem15/msd-core. MSD is not published to npm: install it with `curl -fsSL https://msd.golem15.com | bash`, which clones the latest release, builds it and installs it for Claude Code (pass `--codex`, `--opencode`, … or `--local` after `bash -s --`).
