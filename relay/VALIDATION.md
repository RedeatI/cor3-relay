# Relay test results

## 2.5.7

### Chrome game page

On 2.5.6, a market refresh stopped for 30 seconds before it requested any
jobs. Both the route reply and the later map read showed the requested
endpoint in the server list. Neither supplied the flat server ID the reader
expected after a timeout. The map listener also threw a separate error when
it referenced a missing timestamp.

After reloading 2.5.7 on the same page, one automatic **Decrypt & Extract**
job finished successfully in 24 seconds. The queue returned to idle. A
separate **Refresh all markets** check received all four job lists in 4.51
seconds, with no new console errors and no job accepted by the read.

The calendar style was applied to the running page after the reload. A visual
check confirmed the glyph beside **Last 7 days** with all four status headings
visible. The packaged panels were tested separately below.

### Automated and isolated checks

| Check | Result |
| --- | --- |
| Relay and reference app type checks and linters | Passed |
| Relay source tests | 51 passed |
| Chromium and Firefox packages | 1,370 passed per package, none skipped |
| Release ZIPs | Each archive contained 107 files. All matched the build's SHA-256 digests. |
| Reference app | 573 passed across 109 files, both builds passed |
| Additional puzzle and delayed-map replays | 69 passed |
| Packaged status panel in isolated Chrome 159, Edge 159 and Firefox 162 | 840 layout cases passed |

The status checks covered all seven languages, ten themes, 300 and 450 px
viewports, and both states of the history section. All four headings displayed
their icons. Mouse and keyboard toggles passed in each browser.

Controlled cases covered delayed and duplicate map replies, overlapping reads,
late puzzle results, a 20-minute cooldown, shared routes, reloading during
a lock, and a fresh read after expiry. The live check did not trigger a new
lock. The prior daily totals combine maintenance and cooldowns, so they cannot
identify the cause of each reported lock.

**Next live check.** The Relay maintainer should observe the next naturally
occurring cooldown on an eligible Chrome job. Check that the affected node
stays idle while other jobs continue, then verify a fresh eligible result
before a single resumption, with no second deposit.

## 2.5.6

Tested on Windows with Node.js 24.14.1. Both archives contain 107 runtime files.
After extraction every file matched its build digest. The two sets of runtime
files differ only in `manifest.json`.

| Check | Result |
| --- | --- |
| TypeScript checks and linters for Relay and the reference app | Passed |
| Relay source tests | 51 passed |
| Chromium package | 1,341 passed, none skipped |
| Firefox package | 1,341 passed, none skipped |
| Reference app | 573 passed across 109 files, both builds passed |

### Package and UI checks

- Chrome for Testing 160 loaded the extracted Chromium package with a local game fixture. Account binding, changing the game language, reloading and reconnecting the sidebar passed. The first usable menus opened in Chinese on a Chinese fixture. An unresponsive tab fell back to English in about 0.6 seconds.
- Firefox 162 accepted the original unsigned ZIP as a temporary add-on. A separate instrumented copy checked startup, settings access and the panel with no game tab. Mozilla's `web-ext lint` reported zero errors and two existing warnings, for Android compatibility of the data declaration and the toolbar template renderer.
- Isolated Chrome 159, Edge 159 and Firefox 162 ran the toolbar, sidebar and popout with simulated game data. Layout checks covered all seven languages, narrow panels from 300 to 420 px and popouts at 680 and 1,100 px. Tests exercised keyboard navigation, filtering, live updates, reduced motion, theme changes and closing disclosures mid-transition.
- The DevTools panel and log viewer passed 1,176 layout checks across the same three browsers. No horizontal overflow was observed.

### Shopping and recovery

In all three browsers the C3 fixture exercised the four task categories, six file extensions and alternate CPUs. The USOL path recovered from a dropped node click, connected once, selected the shop and opened the requested product title. The CORE fixture recovered from a missed title click. The guide sent zero purchase clicks.

Additional fixtures replaced the live market button during verification, expired an offer, changed the price, lot, balance or stock, dropped the quote response and changed the active document. Checks covered cancellation, stale review cleanup and preventing a second purchase before inventory reconciliation.

### Live Edge check

With Relay 2.5.6 loaded in Edge, the test started on an idle game desktop with the network map and market both closed. One **Go to item** click on **Search → CEDRT public → 8Pro Series 1870** reached the USOL purchase dialog via URM7-M in about four seconds. The game showed 61,320 CR, CRL 2.0 and one unit in stock. After **Cancel**, reopening C3 showed no stale prompt. The account stayed connected and the queue was idle. No purchase was submitted.

## 2.5.3 (withdrawn)

Verified on Windows with Node.js 24.14.1. The two generated extensions have 105 files each. A file-by-file comparison found one platform-specific file, `manifest.json`. Both release archives were extracted and compared with their build hashes.

| Check | Result |
| --- | --- |
| Chromium extension | 1,335 passed, none skipped |
| Firefox extension | 1,335 passed, none skipped |
| Language suite | 27 passed |
| Upstream reference | 570 passed across 108 files |
| Both TypeScript checks, linters and builds, including the minified reference | Passed |

### Browser checks

- Isolated Chrome 159, Edge 159 and Firefox 162 ran the UI with simulated game data. The toolbar and side panel covered seven languages at 300, 340, 398 and 420 px. C3 covered actions, all five kits and a narrow viewport. A dropped navigation key recovered without a duplicate terminal submission. A dropped item-detail click opened the item on the second attempt. The helper sent zero purchase clicks.
- Chrome for Testing 160 loaded the extension extracted from the shared ZIP. A local page exercised account binding, language changes, game reload and sidebar reconnection. Reopening the panel kept the new game document intact.
- Firefox 162 accepted the unsigned ZIP as a temporary add-on. A separate instrumented copy checked startup, background imports and panel behavior. The native Firefox driver could observe the reconnect button but could not click inside the privileged view. A separate page using the packaged view logic verified trusted and synthetic click behavior in all three browsers.
- Mozilla's `web-ext lint` reported zero errors and two warnings. One concerns data declarations on Android before 142. This package targets desktop Firefox. The second concerns the retained toolbar template renderer in `popup.js`. The template inputs use escaped values and have dedicated rendering tests.

### Failure and recovery checks

The fixtures cover missing, delayed, duplicate and conflicting replies, a new document or account, cooldown expiry, changed market offers, unaffordable insurance, failed equipment changes and delayed delivery. An independent comparison against the [catalog](LOADOUT.md) used 64 owned inventories and 26 targets each. All 1,664 results agreed with the exhaustive comparison, including cases where no compatible combination existed.

Live game observations informed the terminal failure case and the shop selectors. The failure injections, purchases and launch decisions used controlled fixtures. The next live check for a maintainer is to observe one scheduled batch and the next eligible expedition after reloading, verify a single dispatch and compare the final C3 result with the game.

## 2.5.0

| Check | Result |
| --- | --- |
| Chrome package | 1,244 tests passed |
| Edge package | 1,244 tests passed |
| Language suite | 27 tests passed |
| Upstream TypeScript reference | 570 tests passed across 108 files |

Type checks, lint and builds passed for both projects. Each [published ZIP](https://github.com/RedeatI/cor3-relay/releases/tag/v2.5.0-relay) contains 95 entries. We compared the files with the tested builds and checked both uploaded archives against their SHA-256 digests.

The log tests cover seven languages, including the difference between a daily status check and a failed request. They also check that unfamiliar events keep their diagnostic codes in status views.

## 2.3.8

Chrome and Edge each passed 635 regression tests from their generated packages.
The typed reference passed 450 tests. Type checking, lint and builds passed for
both the public runtime and the typed reference.

Each public archive contains 82 extension files. The archive entries matched the
tested build hashes. The Chrome and Edge manifests request the same permissions
and hosts as their corresponding 2.3.0 manifests.

The ICE Wall module extracted from each ZIP completed three rounds with three
clicks in its browser engine on a local synthetic page with the module's timer
callbacks suspended. The recovery fixtures exercised repeated connection stalls
and independent Daily and maintenance activity. The browser tests used local fixtures.

## 2.3.0 validation

On Windows with Node 24.14.1 the Chrome and Edge package suites each passed 600
tests. The typed reference suite passed 450 tests across 93 files.
Both type checks, lint checks, ordinary and minified reference builds passed.

A fresh headless Chrome profile and a fresh headless Edge profile ran the built
log module against native IndexedDB on loopback. Each processed 1,800 records
with gaps and mixed ages, bounded age cleanup to 512 out of 800 records on the
first pass, removed the remaining 288 on the next pass and wrote a new record
after an intentional transaction abort. The account fixtures also covered
clock rollback, cancelling a refresh before a late reply, and simultaneous
console writers at the 5,000-entry limit.

## 2.2.1 validation

Verified locally on Windows with Node 24.14.1. The Chrome and Edge builds each
passed 561 regression tests. The separate upstream reference passed 448 tests
across 93 files. Both projects passed type checking and lint, and both builds
completed. The public runtime inventory covers 81 files per browser.

- A burst of 12 session notifications caused one Daily state request in the fixture.
  A stale response after a session change could not overwrite the new session.
  A 503 or malformed payload did not overwrite the last good result.
- A simulated startup at rest scheduled its next local check 60 seconds later.
  Readiness after account revocation woke the new scope immediately.
- Four markets with current compact summaries required no full market rows for
  the status count. A legacy summary fetched only that market's rows.
- Repair acknowledgements could not satisfy a drone status reader. Twenty
  concurrent log opens shared one IndexedDB open. An obsolete connection's
  close event left its replacement usable.
- A simulated expiry on one game socket left its peers open. The paused and
  timed-puzzle cases did not initiate recovery of unrelated sockets.
- In isolated Chrome (500 CSS px) and Edge (492 CSS px) windows, the production
  C3 controls and toolbar markup ran with synthetic data. Switching CN/EN and
  opening Tasks, Operations and Status produced the expected labels and no panel
  overflow, page errors or game actions. Closing C3 collapsed the panel.
- In isolated Chrome and Edge windows, the toolbar connection message, account
  section heading and account status all switched together. The English setting
  survived reopening and a new status message. Selecting Chinese restored all
  three labels. The test used a synthetic account and browser language settings.

## Previous 2.1.1 checks


2026-11-18, Node.js 24, Windows. Local test run.

| Check | Result |
| --- | --- |
| Chrome production-function regression fixtures | 525 passed |
| Edge production-function regression fixtures | 525 passed |
| Upstream 2.0.5 TypeScript rewrite tests | 448 passed, 93 files |
| Upstream strict typecheck, lint and build | Passed |
| Relay tooling typecheck and lint | Passed |
| Runtime JavaScript syntax and 81-file inventory | Passed |
| Public-input checks and synthetic account fixtures | Passed |

The isolated browser fixture uses production C3 and original-popup renderers
against mock ports. CN/EN, language persistence across popup recreation, native
submenus, CPU/GPU/RAM/PSU and ability categories, candidate spec previews,
per-category drafts, binding-loss cleanup and 320px/640px layouts were checked.
No current-page errors were observed in the final fixture. The fixture's view-read
counter is not a game-request counter. The fixture uses mock ports; no equipment command or task was sent to a real game.

Cache fixtures check initial automatic reads, closed-panel expiry, fast reopening,
per-kind freshness and market-deadline invalidation. A 500-item closed chooser
creates no option nodes; reopening reuses its rendered nodes. Repeated unchanged
live text produces one DOM write. The fixture measures DOM writes and option creation.
