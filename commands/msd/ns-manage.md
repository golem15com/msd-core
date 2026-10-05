---
name: msd-manage
description: "config workspace | workstreams thread update ship inbox"
argument-hint: ""
allowed-tools:
  - Read
  - Skill
requires: [config, workspace, workstreams, thread, pause-work, resume-work, update, ship, inbox, pr-branch, undo, cleanup, health, manager, settings, stats, surface, help]
---

Route to the appropriate management skill based on the user's intent.
`msd-config` (settings + advanced + integrations + profile) and `msd-workspace`
(new + list + remove) are post-#2790 consolidated entries.

| User wants | Invoke |
|---|---|
| Configure MSD settings (basic / advanced / integrations / profile) | msd-config |
| Manage workspaces (create / list / remove) | msd-workspace |
| Manage parallel workstreams | msd-workstreams |
| Continue work in a fresh context thread | msd-thread |
| Pause current work | msd-pause-work |
| Resume paused work | msd-resume-work |
| Update the MSD installation | msd-update |
| Ship completed work | msd-ship |
| Process inbox items | msd-inbox |
| Create a clean PR branch | msd-pr-branch |
| Undo the last MSD action | msd-undo |
| Archive accumulated phase directories | msd-cleanup |
| Diagnose planning directory health | msd-health |
| Open the interactive command center | msd-manager |
| Configure workflow toggles and model profile | msd-settings |
| Show project statistics | msd-stats |
| Toggle which skills are surfaced | msd-surface |
| Show the MSD command guide | msd-help |

Invoke the matched skill directly using the Skill tool.
