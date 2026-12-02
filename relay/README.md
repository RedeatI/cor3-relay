# COR3 Relay

Chrome and Edge compatibility runtime. See the [architecture decision](../docs/architecture/relay-runtime-import.md)
for its relationship to the upstream TypeScript rewrite.

Run these commands from the repository root.

```sh
npm ci
npm run relay:check
npm run relay:lint
npm run relay:test
npm run relay:build
```

Load `build/relay/Chrome/extension` or `build/relay/Edge/extension` as an unpacked
extension. One source manifest defines both packages. The build adds the browser
label. Packaged files use the public extension identity and settings. No native host or
additional browser component is required. The optional native bridge is disabled.

Keep an installation's folder and extension identity stable when updating.
Changing paths, uninstalling, or installing a second copy can give it separate
storage. This source publication does not update existing installations.

The extension reads its current game document automatically. Missing preferences
default the three puzzle solvers, Daily, market refresh and automatic market jobs
on; saved explicit off values remain authoritative. Puzzles use their current
page scope independently of account identification. Account actions require the
matching account and document.

Relay follows the game language. C3 follows its page, and the toolbar popup and
side panel follow the active or only game tab in their window. DevTools follows
the inspected tab. The independent log viewer follows its verified source tab or
uses its own window when opened without a source. The supported languages are
English, Simplified Chinese, Russian, German, Japanese, French and Spanish. The
fallback is English.

Expedition goals (including `Renown sprint` for mercenaries and
`Endurance cycling` for drones), smart budgets, repair thresholds, reward
retention rules, and loadout presets/suggestions live in the in-page **C3 →
Operations** drawer. The toolbar popup and side panel surface quick status,
cached market and expedition views, the saved expedition goal, and quick
settings with save feedback. To confirm a departure, check an in-flight mission
or the game's confirmation receipt.

Opening C3 reuses successful reads: loadout and Daily for up to five minutes,
expeditions and drone data for one minute, and markets for up to five minutes or
their next reset, whichever is sooner. Initial page connection still reads
automatically. Expiry while C3 is closed does not start another full read; the
next open fills expired or missing data. Live queue/permission state and manual
refreshes are independent of this data cache. C3 reads current settings and
timestamps without pulling unchanged large fields. A drone update, for example,
can refresh the drone field while keeping the existing inventory projection.

Loadout controls show actual hardware parameters, current/selected comparisons,
software ability ranges and resource demands. Missing values are not invented.
A binding change clears old details and progress. Inventory option nodes are
created on demand and reused; unchanged labels skip DOM writes.

Hardware choices are separated into CPU/GPU/RAM/PSU and software into ability
types. Candidate rows show their actual specs or ability ranges before selection.
Category changes are local view operations; saved per-category drafts are bounded
to the current document and cannot restore an item that is no longer owned.
Only the applicable equipment action is shown. Chooser closure happens after a
click so expanding/collapsing details cannot move its target between press/release.

See [the upstream review](UPSTREAM-REVIEW.md) for selected 1.11.0n fixes.

Automatic market work waits for timed challenges and occupied endpoints. An
uncovered current market pool can run after reopening the browser. Markets are
not refreshed during the batch; completion rechecks cached deadlines against
the system clock. Unknown outcomes remain available for review rather than
being blindly replayed. Expedition selection, budgets and saved settings remain
account scoped; automatic expeditions require the user's configured settings.

The public import includes no personal settings, account migrations or live logs.
All regression tests are isolated fixtures. Live rewards and long-running browser
behavior require separate authorized verification.
