---
type: Fixed
pr: 1
---
**`/msd-update` and the update check work again** — they asked npm for a package that was never published, so they could never find an update. Releases are now `vX.Y.Z` git tags with a `stable` branch at the latest one: the update check reads those tags, `/msd-update --next` also considers `-rc.N` tags, and the update reruns the one-line installer pinned to the version it checked, showing that release's changelog first.
