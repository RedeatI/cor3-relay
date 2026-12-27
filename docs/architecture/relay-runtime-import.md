# ADR: Relay compatibility runtime

Date: 2026-11-18

## Decision

COR3 Relay is a public fork of SaltApocalypse/cor3-helper. The upstream `src/`
TypeScript architecture and its 2.0.5 history remain intact. Relay 2.2.1 is a
separate compatibility distribution under `relay/`, built for Chromium and Firefox.
Do not claim that the upstream TypeScript build generates the Relay runtime.
The import is based on upstream `v2` commit
`056a5999e5483ab8bdb08ffb767bce038622cb81` (`v2.0.5-salta`).

The imported `.js` runtime and `.mjs` regression fixtures are a retained legacy
boundary, an explicit exception to the upstream prohibition on restoring v1
source. They are included to make the working compatibility distribution
inspectable and reproducible. They are not a new replacement of the domain or
application layers in `src/`. New tooling and future extracted modules use
TypeScript; do not expand this exception into new legacy modules or duplicate
static protocol tables.

The import includes existing account/document scoping, three page-local puzzle
solvers, serialized settings writes, endpoint leases, Daily scheduling, expedition
selection, automatic market batches, missed-refresh catch-up, and bounded logs.
Runtime checksums in `relay/runtime-integrity.json` describe this public snapshot.
They are an integrity record, not a signature or proof of live game success.

## Packaged extension surfaces

Relay exposes page-loaded resources to the two game origins and exposes only
the relevant frame script to the puzzle service origin. The DevTools log
viewer is opened from an extension page. It has no public web entrypoint.
Extension pages load packaged scripts, reject embedded objects and ignore
changes to their base URL. The package check resolves manifest and HTML
entrypoints against the reviewed runtime inventory.

When browser-native document metadata is available, background checks apply
it alongside the Relay account and document proof. Follow-up requests target
that browser document. Browsers that omit the metadata use the existing
top-frame and page proof. Legacy popup messages are limited to the active
toolbar context for the current binding. Runtime and account console logs
use the same credential redactor before display or delivery to subscribers.

The toolbar enables the native side-panel button after resolving its own normal
browser window. The trusted click calls the browser API directly while the user
gesture is active. The native sidebar loads the same extension page with the
side-panel layout and independently verifies the existing window and account
binding before admitting game operations.

## Expedition roster transport outcome

A remote roster-only read or a standalone market read can release its own
lease when the page transport confirms that the queued endpoint request was
never sent. This closes the read listeners and pending flag and reports a
transport failure. The same confirmation ends an independent drone options
read. The read coordinator decides when to try again. When an endpoint change
remains uncertain, its lease awaits the correlated acknowledgement or the
established recovery path. An uncertain drone options read still uses its own
read timeout.

An automatic mercenary launch with a positive reserve checks the verified
post-payment balance while selecting a quote and again at the transport
boundary. A configure or endpoint timeout with explicit proof that dispatch
was never sent can schedule one earlier complete-list check per normal
interval. Recovery keeps the spending hold until the current list is verified.

## Background page recovery

The service worker also watches the already bound background game document
through an adaptive alarm. A verified hidden, idle reading arms a port to the
same browser document. Where native document metadata is unavailable, the
port targets the verified tab's top frame and requires the existing Relay
account and document proof on that connection. Two separated messaging
timeouts can trigger one tab
reload with fresh idle evidence, unchanged binding, and a final check of
browser activity, account settings, and recorded operations. Browser tab
discarding, active work, and document unload invalidate the evidence. The
worker uses browser metadata for its own keepalive; it does not send game
requests. A reload attempt is recorded before it is issued to avoid repeating
it after an uncertain result.

## Daily run ownership

The account store serializes Daily lock acquisition, release and schedule
writes with preference updates. A refreshed document may replace a lock from
the preceding document in its tab. A lock from another tab remains until the
browser verifies the tab has closed or the lease expires. Legacy locks without
document metadata keep the original lease. A disabled Daily setting suppresses
wakeup writes and cancels the stored schedule.

## C3 market and drone views

C3 reads level, progress, XP target and the locked or max flags from the
account's compact market summary. An older compact cache without those fields
can derive them from the stored market payload without a migration write or
another game request. Missing fields remain unknown.

The separate drone construction pane and its snapshot relay were retired.
Drone expedition data continues to use its own cache and settings.

The toolbar market details optionally project resource fit using fresh loadout
data from the already-bound account. The projection is read-only and can show
unknown values when a catalog or usage field is missing. A C3 preset suggestion
runs the existing optimizer only after a user selects a supported role. Its work
is bounded, uses only the verified local loadout, and returns display steps.
The Status feed sorts
and filters its existing scoped events locally. A transient read can retain a
previous verified cache or set of preferences for the same document, visibly
marked stale. The queue requires the latest successful read, and a binding loss
or document change clears the retained projection.

## Automatic market triggers

Market jobs replies use an explicit market ID or the matching socket request.
Ambiguous replies do not complete a market read or overwrite its job list.
The sender records the market identity once, including when the request is
encoded as MessagePack.
Automatic market rounds compare the current document's verified jobs receipt
with the list it identifies. Options and lot updates preserve the jobs
revision in their merged cache. The store writes each correlated jobs snapshot
and its receipt together. A transport timeout is logged and leaves the last
verified jobs revision intact. The page wakes the scheduler after the receipt
is persisted and again when the matching refresh ticket releases the endpoint.
The scheduler still waits for timed activity, respects explicit off settings
and retains a reservation when dispatch is uncertain.
Batch running markers are stamped with their document by the account store.
On page admission, the store can clear the running flag and pending list from
a previous document without changing its results or market coverage records.
This check is serialized with batch writes and preserves the current document's
marker, including while a batch is being admitted. A confirmed missing prerequisite
rules out repeated attempts through the same node. Independent alternatives
remain eligible. If every path is ruled out for missing software, the batch
records that reason and skips the job.
When the next complete market reply confirms a held job is still available,
the store may clear its hold and coverage for that market. A recent interruption
must first age by one minute. A pending dispatch, a matching recent game entry
or a recorded terminal outcome retains the hold. Releasing a hold does not
submit a job. Normal queue, account and market admission checks still apply.
When the batch still holds an expired endpoint lease, the panel shows this
state and waits for completion acknowledgement before allowing another batch.
The executor supplies its actual batch start and the start of the current
job attempt on the existing ticketed tracker. The panel computes elapsed
time locally. Queue and refresh timestamps cannot start that clock.
An account's recent job tracker remains historical even when the previous
document's batch flag is reconciled. Incomplete rows in history or a finished
batch are shown as unconfirmed. Only the current scoped queue and batch decide
whether execution is active or a new batch may be admitted. Existing market
coverage and game results are kept. The recovery monitor still requires a
current stall with fresh proof, and the next document logs the cause of a
Relay-initiated reload once.

## Terminal puzzle support lists

The page watcher accepts repeated support lists only when each complete copy
matches the original in field order, labels and choices. The visible control
count determines the expected size. Conflicting or partial copies leave the
puzzle untouched.

## Visible ICE Wall matches

Multiple complete SVG matches can occur for the same target. Select one in
board order. A new, explicit mismatch allows one other complete match in that
same round. An unconfirmed result leaves the first submission pending rather
than resubmitting.

## Public import changes

- Display name is COR3 Relay; protocol messages and storage namespaces remain
  compatible. No new browser permissions or runtime dependencies were added.
- Chrome and Edge share one archive. Firefox has its own manifest. Private
  distributions and their configuration are outside this repository.
- All literal account IDs in test fixtures are synthetic. No browser profiles,
  storage exports, personal logs, screenshots, local paths, or extension signing
  identity were imported.
- The historical r8 preference-reset factory defaults to an empty account list.
  Its old personal allowlist is removed. Tests explicitly inject synthetic
  accounts. The production migration entry remains superseded by the page profile,
  so a later identity probe cannot replay a reset over a user's choices.
- The upstream MIT notice is retained, including the notice bundled with the
  compatibility extension. This is an independent fork, not a Salta release.

## Consequences and follow-up

The 2.1.1 import adds TypeScript modules for language, loadout details and a pure
planner memo. `relay/tools/compile-language.ts` generates their browser artifacts.
Language alone uses the profile-wide `cor3RelayUiLanguage` storage key; account
settings retain the scoped store. Only owned extension documents and C3 shadows
are translated, never the game DOM. The language setting exists only in the
toolbar footer.

Data freshness is five minutes for loadout/Daily, one minute for expedition/drone,
and five minutes or the actual market deadline for markets. Initial page startup
still reads automatically; a closed C3 does not start full reads on expiry. Queue,
permission, progress and manual refresh do not use these freshness windows.

Relay 2.1.5 shares an in-flight C3 view read while the same document is open
or reopened. It discards obsolete views when the document changes or an action
starts, and rereads confirmed settings after the action settles. The scoped
store still verifies every request. Read transport deadlines release client-side
read slots, and the page loader backs off after a read transport error.
Mutations retain their existing queue, scope checks and acknowledgement rules.

Relay 2.1.7 checks the sender and its pinned document synchronously at the
scoped store boundary. The storage guard still takes a fresh proof before and
after the operation. Privileged UI keeps its post-response proof. A partial startup data read
gets one late-cache check per attempt, then waits for the existing retry deadline.
The first C3 view reads small status values and the larger local caches in one
request. Subsequent views reuse the larger data until their scope or stamp changes.

Relay 2.1.8 prioritizes relevant DOM mutations, page return and on-demand proofs
for account identity. Its connected idle fallback is one local scan per minute.
Unconfirmed binding announcements use separate monotonic retry timers. For a
market whose cached deadline has not advanced, automatic refresh uses per-market
retry intervals of 1, 2, 4, 8, and at most 15 minutes. Other markets retain their
own deadlines. Existing endpoint ownership and manual refresh still apply.
Concurrent drone option reads on the same transport generation share one request.
The minute fallback skips a recent response from the same document. A drone
options read that returns a busy error waits for the existing read schedule.

Relay 2.2 leaves the settled bootstrap on a one-minute fallback. Ready events
interrupt that wait; revocation fences a pending read before the next document
can consume it. A status snapshot reads compact market counts saved in the
same write as the rows, with a scoped fallback for older caches. A repair
acknowledgement never completes a drone status request. Log writers share a
pending IndexedDB open and close only the connection that changed version.

Daily session credentials reside in the content script for the admitted account
and document. Storage contains the synchronization timestamp and document ID.
A verified new session removes its account's former credential key. Concurrent
notifications share initialization. Replacing a session invalidates its pending
result. An expired socket cannot close other game sockets.

The C3 loadout view projects a fixed set of resource readings from the existing
account-scoped cache. Missing usage and capacities stay unknown. Candidate cards
use local selection drafts, retain their DOM nodes across polling, and use the
existing verified equipment actions for changes.

The planner memo is in-memory, bounded and generation-aware. It cannot dispatch
commands or bypass the existing execution service. See the selected changes and
deliberate deviations in [the upstream review](../../relay/UPSTREAM-REVIEW.md).

The compatibility runtime still has its older global bridge composition and
session/storage conventions. The rewrite and the retained runtime still have separate composition roots.

`npm run build` continues to build the upstream reference into `dist/`.
`npm run relay:build` builds Relay into `build/relay/{Chromium,Firefox}/extension`.
`npm run relay:test` runs the retained production-function fixtures against both
generated browser packages. Upstream typecheck, lint, tests and build are checked
separately. No account is accessed by these commands.

Offline fixtures cover routing, queue tickets, races, settings, solver algorithms,
timers and recovery. They do not prove live task rewards, actual CPU/FPS gains,
long background operation, sleep recovery, or account progression.

## Background waits and startup roster reads

Startup and automatic panel reads request the mercenary roster and location configuration. A price quote is only requested by a caller that needs one. A roster result cannot stand in for a launch quote. The browser schedules transport and UI waits with positive-delay timers; a resumed tab checks the existing packet expiry and generation before sending. No timer catch-up replays an expired command.

The startup reader keeps the remaining delay when the wall clock moves
backwards. Opening the toolbar retries temporary proof transport failures for
the same window. Its post-read proof compares the complete binding, and
closing the toolbar cancels outstanding proof timers. Queue updates in C3
update the current batch and executor state while retaining the settings and
history from the verified view.

Toolbar expedition archive labels, locations and loot names render as text.
Their images use the existing game asset URL policy. When the outcome is
absent or unknown, the archive shows an unconfirmed result. Cached search
logs display text and line breaks without adopting markup from the cache.

## Relay 2.3.0 background lifetime

A refresh owns its listener until its ticket is released. Cancellation removes
the listener, while a timeout with an unknown outcome keeps the lease. A late
acknowledgement from a cancelled ticket has no effect. Correcting the system
clock cannot extend the socket pacing interval; packet age and generation are
checked again before a send.

Console batches from a bound document are appended under the same serialized
store guard as settings. Each subscriber materializes its own log copy only if
it requests that key. Database maintenance uses bounded timestamp-index reads
and trims by primary key atomically; aborts settle the pending operation.
The upstream selection and mapping ports are documented in relay/UPSTREAM-REVIEW.md.

## Relay 2.3.8 page recovery

A terminal or ICE Wall connection-only screen must remain on the same account,
document and window for three minutes before it is eligible for recovery.
The watchdog checks page permissions and independent Daily, maintenance and
valuable-item activity again after asynchronous page verification. The
stalled market batch can resume from its existing receipt after a reload.

When page binding is restored and an interrupted dispatch still has unresolved
offers, Relay schedules one jobs-only market read after the existing hold
expires, provided market refresh and automatic market jobs are enabled.
Only the fresh, complete game list may release a protected offer. A manual
batch that finds only protected offers reports unconfirmed results.
Automatic admission may continue from a later verified market read when the
previous batch stopped before requesting an executor.

A verified game desktop that loses its identity on a compact display can
request layout recovery. Native resizing requires the original single game
tab in an unfocused window. A maximized window returns to normal before
resizing, with one retry if the browser clamps the requested size.
When the available screen itself shrinks from desktop size, a browser with
document IDs and isolated tab zoom can instead use temporary per-tab zoom.
The original game document must still be live and unique in its window.
Unrelated tabs may be selected. Zoom starts only from 100% automatic origin
settings. The content script retains the applied factor and requests a reset
after desktop space and verified identity return. Manual changes take priority.
Timed windows and modal dialogs defer both steps. Layout operations grant
no account admission and never refresh or resubmit a game action.

The last connection recovery is kept in tab session storage and enforces a
ten-minute interval between connection reloads across documents. Routine
idle and read recovery keep their existing limits.

The Data Partition calibration window uses the same three-minute observation
and connection cooldown while showing only its connection message. A visible
play surface, another timed window, active work or a pending operation that
the page cannot safely recreate keeps the tab open. A refresh returns to the
current game page. Calibration attempts and payments remain user-initiated.

The ICE Wall solver observes rendered board changes and the round counter.
The visible game clock bounds both glyph matching and acknowledgement waits,
with finite fallbacks while the clock is unavailable. The solver confirms a
round advance before progressing and does not replay clicks when the outcome
is unknown. A repeated target in reused SVGs requires changed glyphs at
previously revealed positions to distinguish a redeal from the old board.

Standalone market reads with a confirmed expired lease use the existing
three-minute recovery check and page reload permission. Active batches and
uncertain writes retain their leases. Mercenary dispatch ignores explicit
`FAILED` and `EXPIRED` rows when checking slot occupancy. Completed rows
remain subject to the existing claim flow, and unknown rows hold the slot.

Automatic drone dispatch requires a positive durability reading. A durability refusal from the game suspends launches for that drone and document until its condition changes. Claiming rewards and the configured repair path remain available. Reading unchanged options does not acknowledge a pending launch or repair.

## Runtime entry points and read boundaries

The source manifest in `relay/extension/manifest.json` defines the public
background worker, content script worlds, toolbar popup, side panel and
DevTools entry points. The public build adds the browser label to the same
manifest and toolbar footer. The build and package audit use the same manifest
loader. The TypeScript reference under `src/` still builds independently.

The account and storage bridge admits the current document before returning
data. Concurrent storage notifications share an outstanding scope proof only
within the same document context. A completed proof is never reused for a
later notification, and each subscriber keeps an independent change payload.

C3 uses a document-scoped cache for large read fields. One request combines
lightweight settings and timestamps with missing fields. Storage events and
changed timestamps invalidate only their dependent fields. If a relevant
change arrives during a read, C3 makes at most one targeted follow-up, and
does not cache a value invalidated during that follow-up. The inventory
projection depends on loadout data and is cleared on document changes.

## Passive UI reads and rendering in Relay 2.3.26

| Layer | Responsibility |
| --- | --- |
| Account-scoped store | The existing admission guard owns account and document proof. Legacy market summary hydration shares work by market within that binding generation. A request for both the full record and its summary derives missing reputation from the same read. A changed market invalidates its own fallback. |
| C3 Tasks, Operations and Status | Open views do periodic full reads while visible. Foreground restoration rechecks the current scope and data before enabling controls. Explicit reads can still be requested, and the launcher keeps its lightweight status snapshot. The game DOM observer is attached while C3 is open so new timed overlays can close it. |
| View and clock rendering | C3 updates market rows in place. The toolbar runs a shared visual clock for visible sections and updates the warehouse countdown in place. Daily status and rewards are read together, with cache notifications and request ordering determining which values can be shown. |
| Language | Mutation delivery coalesces duplicate work on the owned tree and skips detached nodes. Browser history keeps the language observer alive when the document is cached. Restoration rechecks one stored preference, and a newer preference event takes precedence over the read. |

The UI read lifecycle uses Page Visibility and actual document transitions. Its
performance counters count local storage replies, UI reads, DOM visits and
replacements in controlled fixtures. The language history check also exercises
real browser history caching on loopback pages.

## Passive UI scheduling in Relay 2.3.27

The C3 Status view renders page preferences and account cache independently as
replies arrive. Each reply checks the current document, account and open view
before rendering. An open Status view starts its read when it is visible.

The browser language control keeps one verified write active and replaces any
pending choice with the latest selection. An older confirmation cannot replace
a newer storage event. The offline log viewer reuses sanitized summaries for the
current page. A filter that matches the same rows preserves the list and the
selected row. Large payloads remain searchable with bounded summary storage.

The toolbar reads the saved expedition warning at open and on return to the
foreground. It uses scoped storage notifications between reads and shares the
visible countdown clock. The gameplay page owns the persisted warning. The
toolbar only updates its presentation.

## Expedition goals and loadout presets in Relay 2.3.28

C3 saves an optional goal in each account's existing mercenary and drone
settings. Automatic selection can rank eligible options by quoted duration,
risk or cost. It uses the existing order for ties and when fewer than two
candidates report the selected metric. Mercenary costs are explicit quoted
totals. Drone ranking uses current battery, mission duration and recorded
location risk. The available inputs do not establish expected Renown or
Reliability. The goals do not enable dispatch; the existing toggles,
eligibility, budget checks and confirmation paths still apply.

C3 stores named loadouts in the same bound account namespace. A preset holds
equipment identifiers, and its preview uses the current inventory to show the
exact changes. The planner checks available hardware, software requirements
and the power of each intermediate hardware configuration. Apply rechecks
the plan with a fresh loadout and uses one equipment queue ticket. Each
confirmed step precedes the next, and an uncertain step ends the remaining
sequence. A separate command can restore the loadout captured before a
switch using the same preview, preflight and confirmation rules.

The C3 loadout suggestion uses a verified recent inventory and explicit
role metadata on equipment owned by the account. The existing calculator
compares up to 4,096 hardware and ability combinations on an explicit click.
The result shows the calculated power and equipment differences. It neither
changes the account's presets nor dispatches equipment or network commands.
An inventory revision, read error or pending equipment change also retires the
previous recommendation, even when its displayed timestamp has not changed.
The panel carries the revision read with its data. A later notification cannot
make an earlier inventory eligible for a suggestion.

## Runtime audit changes in Relay 2.3.29

C3 saves only the expedition form fields the user changed. A temporarily absent
roster entry keeps its saved identifier until the user selects a replacement.
A goal-only save reads the settings without loading the roster and destinations.
Expedition ranking reads each eligible quote once. Under a confirmed battery
reading, an unknown battery cost cannot qualify as a zero-cost mission.

Preset application uses equipped-only checks when waiting for a receipt. A
scoped loadout notification prompts another read, and a slower fallback still
runs when events are absent. A late observation can settle a stopped step, without
replaying or continuing the preset. Changing the restore point invalidates its
preview even when the current loadout is unchanged.

Toolbar refreshes share one wait for a scoped expedition-cache update. The prior
list and timestamp survive uncertainty. A cached queue is idle only when its
fields explicitly show a settled state. Returning through browser history
requires a new verification of the panel's original binding.

Diagnostics retain a batch on confirmed IndexedDB abort. Live follows committed
record IDs, which advance even when wall time changes. Historical ordering still
uses timestamps. The public package preflight checks optional as well as required
permissions and keeps the worker's imported code outside web-accessible resources.

## C3 artwork and visual hierarchy in Relay 2.3.30

The C3 shell loads one local WebP through the extension runtime, from the same
game origins that can access the faction icons. The image is decorative and
applied only to an open, standard-height shell. Compact and forced-colors views
use the plain header. The Tasks, Operations and Status visuals are owned by
their existing shadow roots. Focus, dragging and the command paths retain their
existing entry points.

## Preference and diagnostics boundaries

When an older profile has no migration marker, an existing Daily or market
preference keeps its saved value. An account's first ownership record is written
serially, and a page preference can only be saved while the same document
identity still holds after its initial read.

The toolbar expedition configuration coalesces bursts of cache changes and
reuses options when their values and labels match. Toolbar and page diagnostics
allow one request to be in flight per open view and discard results from an
older view. Polling waits for visibility and stops when the view is disposed.
The quote reader uses a bounded traversal and accepts an explicit total from
an own field before a configured budget can be satisfied.

Legacy error entries go through one redaction routine for storage, subscriptions
and export. The background serializes appends through the existing scoped
storage guard, and the main error log retains at most 200 bounded entries.
Language changes walk only the changed local attribute during an attribute
mutation. Full translation walks still occur when the selected language changes.

## Historical diagnostics and package preflight

DevTools and toolbar export normalize historical diagnostics before display or
copy. Redaction recognizes structured session fields and credential header
pairs. Imports and exports have size limits. A stale history result cannot
replace the selected view, and live cursor paging uses the timestamp and the
record's primary key so equal timestamps retain their ordering.

A packaged build verifies generated content and public inputs before replacing
old output. Every existing segment of the output directory must resolve to its
expected repository-local path, with Windows junctions and symlinks rejected
before recursive removal. The CLI audit can additionally parse every runtime
script, while the package preflight shares the integrity and release-input checks.

A child document proof has its own deadline and revocation cancellation. A
malformed read-only roster response settles the attempt as partial and drops
its listeners. The market clock uses the live settings gate after saving its
snapshot, and an invalid Daily alarm due time clears the matching alarm.

## Retained engine acknowledgements and settings

The content bridge treats in-page engine activation messages as hints. It
checks the current origin and lifecycle, then confirms the saved preference
before loading an already enabled engine. The hints cannot write preferences.
Solver diagnostics are bounded and normalized on receipt and again at the
storage boundary, including records from the retained child-frame bridge.

A retained engine clears its one-shot observers when it completes or exits
early. Endpoint and loadout reads distinguish a confirmed state from a timed-out
request. The existing workflows leave uncertain outcomes for inspection and keep
a failed follow-up refresh separate from a completed task. Daily checks confirm
a submission's outcome through an explicit result or a scoped claim read.

The retained sale flow submits only download IDs originally checked in the
popup. Newly downloaded items have no reliable selection acknowledgement and
remain available for review. An unknown sale result stops subsequent sales
during that run, since an uncorrelated late acknowledgement could otherwise be
treated as the next item's result.

The separate TypeScript reference build rejects linked output directories before
removal. Its tab-bound reads reuse only requests from the same tab, and UI
callbacks scope delayed results to the current item, run, or snapshot.

## Market and status receipt attribution

The passive market observer tracks lots and jobs separately for each socket.
Only an attributable, well-formed result can refresh the corresponding cache.
A partial or cancelled aggregate refresh retains the prior success time.
A generic maintenance notice is informational. Only the target row in the
existing read-only network map can confirm a maintenance expiry.

The retained Simple child frame can read its own viewer preference and status
and publish status only. Its storage proof has a deadline and checks the
browser document identifier when supplied. Legacy log labels and entries are
sanitized before the account status projection returns them.

The C3 launcher distinguishes an unconfirmed queue from a confirmed idle
queue. Confirmation of a software change requires an equipment snapshot that
contains the relevant collections. Invalid optional cache rows are skipped
independently by the view.

## History restore and long-idle reads

On a trusted persisted page hide, the isolated identity and automation layers
revoke the previous generation. The page retains the closed C3 shell for browser
history. On a persisted page show it creates new document proofs. Old reads and
diagnostics cannot complete the restored page's session, and the saved pause
remains authoritative. A non-persisted navigation still disposes the view.

The passive market observer tracks options, jobs, and lots by their attributable
socket and request. A request that timed out can still make an unlabeled late
response ambiguous. A newer matching cache entry cannot be replaced by an old
socket response. A read accepted before its options can be held without claiming
freshness, and a local Relay refresh acknowledges its own request only.

The pinned-market timer coalesces due checks and verifies the same account,
document and preference after reading and again on queue admission. Busy status
belongs to the admitted ticket. A cached preference or deadline cannot supply the
proof needed to release an unconfirmed read lease.

## Expedition reward confirmation and warehouse space

Expedition and drone reward mail defaults to collection independently of
dispatch. Explicit claim preferences, drone pause, account verification, and the
current document still apply. A confirmed message, an attributable receipt, or
observed attachment progress can advance the mail state. Silence is never
treated as an empty or completed reward. For a paid mercenary container,
unconfirmed payment is retained per account and expedition. A compatible
receipt, confirmed reward mail, or an authoritative active-list result resolves
the corresponding state. Drone launch and repair timeouts trigger read-only
verification of the same document.

Optional warehouse clearance defaults to off. One account-scoped intent for a
pending message is recorded before sale. The selector requires a fresh,
internally consistent stash snapshot and a complete placement plan after
removing one eligible reward stack. The default sale tiers are Common and Rare.
Players can select Common, Rare, Superrare, or Epic for their account. A clearance considers
aggregate space and whether an attachment fits the remaining cells. The
price limits default to off. Players can manually set per-item and per-stack
limits for their account. The suggested amounts are 5,000 CR and 20,000 CR.
A sale can remove at most one stack of up to five items.
Unselected tiers, protected or ambiguous items, and stock affected by sorting
remain untouched. An uncertain sale leaves its
intent in place to prevent repetition across reloads. Claiming can resume from a
newly verified warehouse snapshot without another sale for that message.
C3 can also save exact full-name minimum quantities per account. Sale planning
counts known quantities across matching stacks and compares the remaining total
after removing the entire candidate. Invalid keep rules or an ambiguous named
count cannot authorize a sale. Saving rules rechecks eligibility before sale
reservation can proceed and invalidates a queued sale in the active page.

C3 and the toolbar edit the same account-scoped expedition settings. The C3
forms stage changes and save one patch. Mercenary budget protections are
independent. Validation applies to the protection being turned on or edited,
and new dispatch settings are checked against the selected protections. A
drone mission pin must belong to the chosen location. Moving to another
location clears the old mission unless it is replaced by a matching one in
the same patch. Unchanged saved settings survive incomplete option lists.

Mercenary smart budgeting is an opt-in account preference. The spendable
balance excludes the configured reserve when balance protection is enabled.
The per-expedition fraction rises from 20 percent to the full spendable amount
at 100,000 CR. An enabled fixed cap can lower the limit. Candidate selection
uses the existing goal ranking and the existing quote reads. The MAIN-world
configuration receipt must include a real total for guarded dispatch. Its final
send checks the latest observed balance and rejects an above-limit total
before writing, including packets waiting in the existing throttle queue.

## Expedition write boundaries in Relay 2.3.32

A change to the saved mercenary configuration cancels an unsubmitted launch
associated with that dispatch ID. Work already handed to the game keeps its
pending result and is reconciled before another launch can use the endpoint.
A retired dispatch ID cannot complete a newer launch.

Reward sales must still match the warehouse observation when the queued
packet reaches the game socket. A newer observation, changed transport,
sorting, timed activity, or revoked preference can make a queued sale
ineligible. An exact, positively unsent receipt allows only the matching
reservation to be removed. A late or unknown result retains its reservation.
Before queueing, the planner can use a newer warehouse observation when the
same candidate still satisfies the current rules. A settings change observed
during the final read invalidates that read. Equivalent newer warehouse proof
can trigger one retry after an exact unsent receipt. Read failures use capped
backoff before reevaluating mail and rules.
An expired pre-send observation also allows one bounded fresh read. Each
reward settings read is checked against intervening claim and sale edits.
Disabling automatic claims cancels queued automatic packets for that source
at transport. An explicit manual claim remains available.
Only a confirmed unsent reward claim can receive one retry after a fresh
mailbox state. Missing drone reward pushes trigger bounded read-only recovery.

In Relay 2.4.4 the native inventory view can remove the account display. C3
explains that reward processing requires the active game's identity and will
check again after the desktop is restored. A verified account document
coalesces overlapping mailbox reads and retries a missing reply twice at
20-second intervals. A valid mailbox response, including an empty one, ends
that retry sequence. Browser reconnection or a newly ready game socket can
start another read. Mail reads stay with the original game socket through the
room transition. Switching accounts or revoking page permission cancels the
pending retries.

Mailbox reads normalize supported nested and keyed payloads. A claim requires
consistent expedition provenance on the current message and correlated
receipts. An expired full-warehouse snapshot cannot block an ordinary claim
attempt. A confirmed space error still requires fresh warehouse evidence for
placement or any separately authorized sale.

Relay 2.4.5 accepts valid mailbox state pushes with an omitted action. Such
frames must parse as mailbox state and cannot confirm a claim merely because
they have no action. The dedicated mailbox read leaves and rejoins the mail
room on the same game connection even if the native game joined independently.
A completed read records only pending and eligible mail counts. Exhausted
reads record a diagnostic event. Neither diagnostic includes message contents
or item identifiers.

Relay 2.4.6 can use the native warehouse room to receive mailbox state on one
of the existing spaced retries. The recovery remains bound to the same game
connection and checks sorting and timed activity before using the warehouse
route. A game or plugin sorting hold continues to stop reward claims. The
Status view reports the read, its recognized counts, the fallback, exhaustion,
and any sorting hold without exposing message contents or arbitrary log data.

Relay 2.4.7 verifies a stale sorting hold with a throttled stash state read
on the current game connection. A full snapshot with an explicitly empty
sorting table can release an old hold for ordinary mail claims. Partial
warehouse replies cannot release it. New sorting activity takes precedence
and the send queue rechecks it before sending. Warehouse sales and placement
still require their stricter warehouse evidence.

Relay 2.4.8 prioritizes mail from the expedition currently waiting for its
reward. Confirmed receipts retain bounded provenance in the current document
so a late watcher can reconcile them even after the mailbox row is removed.
A new reward that arrives during an older mailbox read can trigger one
follow-up read. The Status view distinguishes the send outcome, confirmed
game receipts, mailbox contents, and inventory blockers. It exposes no
mail text, credentials, or message identifiers.

Relay 2.4.9 sends the game’s native mail envelope and keeps its transport
nonce within the extension. It distinguishes an unmatched reply, a rejected
claim, and a confirmed inventory block with no eligible item to sell.

Relay 2.4.11 reconciles sort progress left by an earlier document after a
fresh, complete warehouse reply confirms an empty sorting table. Live sorting
and active staging still block sales. A native mail reply with a server UUIDv7
can match a sent claim by its actual message or attachment evidence. The
game's skipped attachment with a no-space reason initiates the verified
inventory placement or clearance path. Relay 2.4.12 also verifies rotated
stock whose reported base dimensions would cross a warehouse edge. Only an
in-bounds, non-overlapping layout with the reported total occupancy can
authorize clearance.

The toolbar writes only the selected expedition preference. Setting a drone
mission is conditional on the saved location and the latest known mission
list inside the storage write queue. A conflicting location change leaves
unrelated draft fields available for the next save.

## Mercenary destination quotes in Relay 2.3.33

The existing CORE and USOL quote reads use the saved destination and insurance
captured for that dispatch round. A market that confirms it has no matching
destination supplies an empty batch, so the other market can still be read.
The ranking step uses only returned candidates and quotes from that round.
It carries the winning market, location, zone, goal and insurance selection
directly to the final configure-and-launch checks. Changing the destination
or insurance discards the old batch and checks the new settings. Manual
refreshes and initial roster-only reads keep their existing behaviour.

## Queue confirmation and read-only views in Relay 2.3.35

The market scheduler requires a current queue snapshot before recording market
coverage. It can restore the previous coverage if the batch rejects admission
before a task is created because the queue is unreadable. It keeps the durable
reservation whenever the result of admission is unknown.

An incomplete or missing mercenary dispatch receipt keeps the active lease.
A matching late acknowledgement or a complete, current expedition list with
the matching expedition can reconcile the lease. An empty or partial list is
insufficient. The existing toolbar roster refresh requests a complete list
while this lease is waiting for confirmation.

The Status event feed marks stale account events inside the filtered view and
checks the current document before handling a filter click. Daily events from
the run log and its short-lived duplicate in Daily diagnostics appear once.
The market details dialog maintains keyboard focus and uses only compatible
resource ranges from a dated, scoped loadout snapshot.

## Late confirmations in Relay 2.3.36

When the verification read after recording market coverage fails before any
admission is attempted, the current document can restore only that exact
reservation from a fresh scoped snapshot. A superseding reservation or an
unknown admission outcome is left intact.

A handed-off mercenary launch can reconcile from a newer complete active list
even if no direct receipt or transport error arrives. Contradictory location
evidence or an incomplete list cannot release its endpoint lease. Drone repair
evidence is matched to the drone identity when available. A full matching
acknowledgement can settle the repair before the ordinary options refresh.

## Locale registry and keyed messages

The compatibility runtime has one locale registry under `relay/src/locales/`.
English is the default. C3 reads the selected option or the localized title
of the COR3 desktop's Language menu. It can use the game's `i18nextLng`
setting before the header loads. Chinese maps to the Simplified Chinese
catalog. English, Russian, German, Japanese, French and Spanish each have
their own catalog, and an unknown game language uses English. Relay
follows the game language automatically.

Popup and side-panel views read the active game tab in their own window, or
the only game tab there. DevTools uses its inspected tab. The independent log
viewer keeps an explicit source tab across reloads after the worker verifies
the extension page and the exact game tab. Without an explicit source it uses
the same window rule as the popup. It reads only the locale. Views without a
verified source use English. Tab events and page-local language changes update
the current view without polling or contacting the game server.

The English catalog defines the stable keys. All seven shipped catalogs must
cover those keys. The locale registry still defines the fallback chain.
The build checks unknown keys, cycles, ambiguous aliases and placeholder parity. Message values
are interpolated without scanning the result for translatable source text.
Compact plural templates use the grammar of the pack that supplies the message.
Numeric formatting uses the selected locale. C3 and Status keep their existing
Shanghai timezone.

Each extension view uses explicit message keys. Use `data-i18n-key` on an
owned, text-only label. Use `data-i18n-title-key`, `data-i18n-aria-label-key`,
`data-i18n-aria-description-key`, `data-i18n-placeholder-key` or
`data-i18n-alt-key` for attributes. Dynamic labels use
`Cor3UiLanguage.setMessage(node, key, values)` or
`Cor3UiLanguage.setMessageAttribute(node, attribute, key, values)`.
For a string needed outside the DOM, use `Cor3UiLanguage.message(key, values)`.
Use a child label when a button also contains an icon or another element.

The observer renders only explicitly keyed labels on extension pages and
Relay-owned shadow roots. The C3, popup, side panel and diagnostics views
repaint their current data when the preference changes. Game identifiers,
item names and raw log data pass through unchanged. Keep DevTools export
headings, protocol fields and UTC data independent of the display catalog.

To add a locale, register its metadata, map the game menu labels in
`relay/src/game-ui-language.ts`, and import its complete dictionary in
`relay/src/locales/index.ts`. The view transport validates IDs against the registry.
Review the layout before enabling the pack. Set `extensionLocale` when a locale also has a supported
browser package locale. The build emits its native `_locales` assets from
the same catalog for the extension manager description. The browser owns
language selection for that description. The TypeScript reference extension
in `src/` has a separate release path.

## Relay 2.4 beta release identifiers

The Relay package uses SemVer `2.4.0-beta`. The browser manifest uses numeric
`2.4.0` for extension updates and `2.4-beta` as the displayed version across
the toolbar, C3, and extension management. Chrome and Edge labels identify the
package in the toolbar header. Local BitFox keeps its own manifest identity
and background registration.

The public update check keeps using GitHub's latest stable release. It uses
the semantic display version when available and considers a stable release
newer than the beta with the same base version. A later installable stable
release can set a higher numeric `browserVersion` in the Relay package, such
as `2.4.0.1`, while displaying `2.4.0`.

## Relay 2.4.0 completion and release

The stable release displays `2.4.0` and uses browser version `2.4.1.1`. This
also upgrades local previews with browser versions `2.4.0.1` and `2.4.1`.
Both public packages share the same runtime and use platform-specific toolbar
labels.

C3 renders the batch summary, progress bar and result rows from one scoped
snapshot when the panel reopens. Stored history stays within its original
account and document. A reward receipt that matches the current expedition or
drone mission remains valid while its cached read model is reconciled. The
mercenary recovery releases a persisted payment hold only after an authoritative
expedition list in the same scope. The drone recovery still requires fresh
options and the usual readiness, settings and dispatch checks for the next
flight. An uncertain or unrelated receipt cannot authorize either recovery.

Goal ranking uses verified candidate values. Ties on duration use risk, and
risk ties use duration, when the secondary metric is available for every tied
candidate. Otherwise the existing ordering resolves the tie. Budget, battery,
readiness and explicit destination selection continue to filter eligible options.

## Expedition sprint goals

The existing account-scoped goal setting accepts the opt-in value `sprint`.
Mercenary sprint ranks the quoted CORE and USOL candidates by known risk, then
by confirmed flight time and total CR. Missing duration among the lowest-risk
candidates falls back to verified cost. Estimates alone cannot authorize a
sprint dispatch. The selected quote also caps the final pre-dispatch quote,
combined with the existing fixed cap, smart budget and balance floor.

Drone endurance cycling considers only currently affordable missions. Among
comparable base risks it uses mission duration plus an estimate of time to
replenish its battery cost. The estimate uses the matching options snapshot's
time to full and remaining battery capacity. With no usable refill data it
compares battery cost, then known duration. Pinning a mission, full-charge
preference, repair, account binding and the independent in-flight checks keep
their existing behavior. The ranking does not model account XP.

Changing automatic drone preferences revokes a queued request while it is still
unsent. A potentially sent action keeps its hold until matching evidence
arrives. Only an authoritative expedition list can satisfy the startup read.
The final mercenary quote is dated at receipt and checked again immediately
before transport. An expired or future-dated quote stops the dispatch. A
confirmed unsent dispatch can schedule one bounded read-only retry.

Final review keeps account and document generations separate for presentation
and binding. A revoked identity no longer waits for the previous binding
announcement to time out; the new generation still needs its own proof.
Scoped route, reward and loadout views discard data after their context changes.
Credential redaction covers HTTP and WebSocket userinfo in exported diagnostics.

During language changes C3 can repaint scoped held or stale presentation without
authorizing actions or rereading game caches. The closed panel and inactive
tabpanels are inert. Extension-owned activity and expedition log records can
be displayed by code in the current locale, while arbitrary protocol log text
and game-provided identifiers remain raw.

Toolbar and side-panel refreshes share one read per dataset. They keep the
prior data visible while waiting for a verified account-scoped timestamp. An
unconfirmed refresh shows the last successful read and never clears the cache.
Toolbar expedition preferences show saving, verified, or unconfirmed. The
current goal is read from the same account store and edited in C3. Drone
launch confirmation carries the document, receipt timestamp and mission ID
when available. A matching receipt replaces the unconfirmed warning even
while the detailed options read is pending. Other documents cannot use that
receipt to present a confirmed launch.

The first C3 view can render its account, queue, markets and expeditions
before any loadout is available. An absent inventory has no reusable
equipment projection until the first read creates one. Later storage changes
invalidate it for the current account and document.

An idle or unrelated drone options read can update availability, but cannot
settle an in-flight launch or erase an unconfirmed outcome. The launch bridge
relates replies to the recorded socket and generation without adding fields to
the game protocol. A direct launch receipt also needs a concrete flight ID
and the chosen mission and location. A new active flight on the same drone can
reconcile a sparse reply via options, provided any returned target fields agree.
C3 and the toolbar display the same scoped warning until proof resolves it.

The toolbar Daily check time is rendered from the last observed value on a game
language change. Locale repaint does not request another schedule or reset its
countdown.

## Market executor lease recovery

An expired market execution requests a cooperative stop for the exact account,
document and executor ticket once visible timed activity has cleared. The
in-flight job ID is saved before requesting the stop. If the first tracker has
not arrived, all dispatched IDs with unknown outcomes are held. Later rounds
can work on other IDs. A held job is eligible for claim-only handling when a
fresh market reply explicitly reports it as ready to complete.

The endpoint remains owned until the scoped executor confirms its exit. The
batch preserves verified results and reports any other results as unconfirmed.
If the stop itself remains unconfirmed for three minutes, the existing page
recovery path can reload after validating the same ticket, account, page,
quiet period and reload setting. Visible timed activity, drafts, and queued
manual work defer the reload. An already admitted market pool retains its
existing coverage record across navigation. A server error cooldown sends a
tracker checkpoint during the wait and allows only one retry per job.

The toolbar and C3 share the active executor receipt. A fresh tracker
checkpoint also cancels a watchdog stop while the persistence check is pending.
C3 only counts results delivered by its executor ticket. A cached tracker from
an older run still belongs to history, even if both runs contain the same job.
The dispatcher checks for visible timed activity after engine and storage reads.
A held job can enter the verified C3 claim-only flow. A toolbar selection from
the ordinary market cache does not establish current claim eligibility.
An acknowledged admission is also preserved on an in-round retry so a later
step failure cannot issue a second take for the same job.

The account store reserves the accepted set of job IDs before the game page
starts the executor, including toolbar runs. A replacement document merges
IDs without confirmed success into the existing unknown-outcome hold before
clearing that handle. A matching executor exit clears its own reservation and
preserves any still-unconfirmed active job.

History writes require the reserved document and executor ticket. The store
merges results and prunes expired market history in the same serialized queue,
retaining active jobs and results at or after the reset. The toolbar waits for
the executor's state update instead of marking a requested stop as complete.

Relay ports the game outcome classification from upstream `b50e5d4` and
the expired-loot release behavior from `3eae066`. Partial and full success
enter the existing reward flow. Only a confirmed terminal state in the
authoritative active list releases a stale payment hold for a row that is
still present. A partial update or unfamiliar status keeps the hold.

### Interrupted market rounds and expedition observations (2.4.21)

An automatic stop can release the remaining offers only after a matching executor
finish. The account store checks dispatch membership, prior execution, claim and
completion evidence. It marks untouched offers as not started and holds them for
a later full market receipt. The existing minimum hold and recent-job conflict
checks apply before coverage is removed. A user stop never requests continuation.
Timed game windows retain priority. Their close waits use wall time and a scoped
removal observer so background throttling cannot multiply the timer budget.

An authoritative RUNNING expedition with a nested mercenary and goalConfigId
can confirm the matching destination. Contradictory identifiers stay unresolved.

### Market admission and dispatch feedback (2.4.22)

The existing batch module owns a pure projection of current offers and history.
The worker, toolbar and page load it before evaluating selections. Only the
table keeps historical rows for display. A terminal result supersedes an open
copy, and an accepted job keeps its accepted state. A server-confirmed ready
row may still be shown after the offer deadline, but automation continues to
require an unexpired row.

Within one market reset, the scheduler admits only new IDs or newly verified
claim-only transitions. The coverage record tracks those transitions separately.
The second read may drop a changed claim but cannot turn it into a new take.
A matching successful result retires its own uncertainty hold in the same
serialized write. Sibling offers, unknown replies and other documents retain
their existing protection.

Drone charge feedback uses a fresh battery and quoted mission costs. A pinned
route reports its selected cost. Automatic selection reports the lowest
reachable threshold only when no quoted mission is affordable. Missing options
do not imply a zero-cost mission. The selector and dispatch settings are unchanged.

### Accepted job details and interrupted history

The executor listens before reading the market, checks the market and job
identity, and retries missing injection details once without replaying admission.
Overlapping reads never establish whole-market freshness. An exact TAKEN row
from the same socket may answer the scoped detail request only. After a quiet
interval of two response windows, an old missing jobs packet no longer poisons
new reads. Known rows belonging to a different market are rejected.
A verified inventory can exclude a single unsupported format or a confirmed
missing prerequisite before admission. Inconclusive offers remain eligible.
On reload, protected legacy pending rows re-arm the bounded market read.
Only a complete, current market receipt after the hold may settle interrupted
tracker rows or return an untouched offer to scheduling.

### Late batch receipts and unrelated market work

A finished uncertain batch with an exact dispatch list may yield to newer
verified market reads after the endpoint is idle. Keep previous IDs covered,
including attempted claims. A new verified delivery can follow a take.
Watchdog recovery retains its existing interrupted-offer reconciliation.
The panel may settle a finished uncertain batch from a matching account and
document tracker dated within the batch lifetime or later only if the entire
ID set matches, all results are final and no known result conflicts.

### Drone repair feedback

Automatic repair checks the 100 point request target and the reported maximum.
A durability-already response for a pending repair suppresses unchanged repairs
on that drone until wear or a confirmed launch. Re-read options and preserve
charging, dispatch, ordinary repair failures and the explicit pause preference.

### Market heartbeat (2.4.27)
A one-minute extension alarm checks the bound game document. A lost worker binding allows only a fresh handshake. The page checks sender, identity, age and idle state before revisiting overdue timers through the existing market clock and batch scheduler. No forced navigation or foreground activation. Frozen or discarded pages and system sleep cannot be repaired by a timer.

### Relay 2.5.0 — scoped ports and panel state

The release reviewed upstream v2 through bc0229b. See relay/UPSTREAM-REVIEW.md.
The existing coordinator still owns writes. A candidate mercenary slot requires a fresh active-list check before quoting. Pending events occupy a slot, archives do not. The optional market-highest goal uses explicit non-elite quotes within the configured market order and budget. A selected eligible mercenary remains preferred. The quote bounds the final payment. A socket change invalidates room membership. Drone push and options events share the same decision guards. Ambiguous results are read back rather than replayed.

The optional manual game sort checks the current stash and closes an open sorting table only after confirmation, waits five seconds and verifies closure before one sort. No automatic sale or mailbox action initiates this path. Batch sale uses the same filter as the visible stock list and requires a newly read matching set of IDs, quantities and prices before dispatch. Acknowledgements of dispatch are not proof of inventory changes.

Popup and side panel shortcuts are local navigation. Stopping a refresh affects only the remaining reads in that popup. Inventory and loadout wait on cache revisions. C3 result filters and per-tab scroll offsets are ephemeral and do not change the executor. Consecutive diagnostic entries within five minutes are grouped only for display; timestamps are available on the count.

Log localization happens at display time. Shared daily event codes are disambiguated by their recorded outcome. Unknown diagnostics retain their code and text in status views. Raw records are unchanged.

### Display name changes

The top-frame observer can remember up to 128 full desktop item UUIDs in
extension-local storage when a visible default identifier matches the saved
profile. A custom display name needs the same profile and at least five
distinct matching desktop items. Position numbers and nicknames are ignored.
This is a continuity heuristic, not a server account identifier. No match
means no binding. Profile changes and history restores recheck local proof.

### Explicit enrollment after a rename

Only the toolbar popup may request the top frame's recovery preview. It requires
one active game tab in the window, a visible custom name, eight distinct desktop
UUIDs and no previous proof. A trusted confirmation rechecks the page nonce,
name, item set, profile, tab and window under a popup enrollment lock. A saved
profile keeps its existing ID. A fresh install gets a random local namespace
using the retained ID format. The nickname is used only for confirmation.
Existing or malformed proof blocks replacement. Normal binding, migration and
automation checks still apply after storage changes.

## Relay 2.5.3 · Platform manifests and server reconciliation (2026-12-26)

This decision supersedes browser-specific toolbar branding and separate Chrome
and Edge artifacts. `relay/tools/release-paths.ts` derives a Chromium manifest
and a desktop Firefox manifest. Every other file, including the C3 and toolbar
views, is shared. Firefox gets an event page with the same ordered imports as
the Chromium worker, an explicit Gecko ID, declared data uses and a native
sidebar. Unknown import shapes fail the build. Native sidebar APIs run inside
the user's click. A detached desk uses a browser-session registration pinned to
the original window, tab, document, account and epoch. Its URL contains only a
mode. A replaced document invalidates the desk. A toolbar or sidebar can reopen
its own extension view on a trusted click. The fresh view proves the binding
again. Commands from the previous view stay invalid.

### What may be repeated

- Read-only requests get bounded retries. A missing endpoint acknowledgement
  triggers one map read after 16 seconds. A verified target allows the read to
  proceed. Otherwise the operation releases the queue at its deadline. A
  response from an old transport cannot complete a different request.
- A missed terminal navigation key can be retried only after checking the
  complete visible field state and current puzzle. A submitted answer has a
  different receipt and never follows the navigation retry path.
- For a missing job acceptance or completion, `autoJobsReceiptHoldsV1` retains
  the job, market, time and pending phase across batches. Only matching evidence
  can clear the corresponding hold. Other eligible jobs may run.
  `autoJobsCooldownsV1` scopes a deferred attempt to a market reset and job ID.
  A fresh complete list must still support admission before another attempt.
  A worker reservation records optional game resource searches for that dispatch.
- Mercenary configuration reads expire per connection. The dispatch decision
  pins the selected offer, budget, current credits and insurance policy. Missing
  launch results trigger reads of active expeditions. Drone acknowledgements
  require matching flight evidence. Observations cannot launch another trip.
- Equipment changes reserve `equipmentReceiptV1` through the serialized store.
  A new inventory read confirms the requested state before the next step.
  Uncertain changes retain the restore path. The shop guide may repeat opening
  a menu or item card once. It never presses the game's purchase button. A
  trusted purchase starts a separate inventory check, tracked in
  `loadoutPurchaseCheckV1`. A changed balance alone cannot prove delivery.
  The warehouse rental flow uses `stashRentalIntentV1` to hold an unresolved
  purchase. Pending purchases do not run again on navigation or restart.

### Decisions, storage and diagnostics

`relay/src/mercenary-value.ts` ranks eligible uninsured quotes by total CR
divided by the probability of avoiding death and nonfatal failure. Partial
success counts. If all candidates have a duration, multiply by its square root.
Use reported risk as a relative penalty when full odds are unavailable, then
price if no risk scores exist. For optional per-trip insurance compare the
premium to the lower prepayment and reported refund, weighted by the lower
death probability. Discount estimates by 10% when a refund is missing. Reject
a changed base price and enforce the original spending limits. C3 and the
toolbar display the same last decision. The formula estimates cost per outcome.
It does not assign a price to loot or renown.

The account store holds seven UTC+8 calendar days of bounded activity counters
under `activityHistoryV1`. Dated results can initialize the summary. Raw frame
payloads, handles and logs stay out of that export. Settings migration accepts
only supported fields. It omits identity, queues, receipts, currency and private
history. Free bonus mail, automatic rental renewal, optional job recovery and
decisions on manually dispatched trips are independently opt-in. The new
loadout catalog uses names and reference values. Only fresh game data can
identify a listing, verify ownership or authorize a change.

## Relay 2.5.6 · Kit navigation and view state

### Choosing equipment

`relay/src/loadout-choices.ts` groups the catalog by the player's task. Every
choice maps to an existing build, ability and target. Two CPUs may qualify for
one file extension. The recommendation, preview and apply paths still pass the
exact triple to the existing optimizer. The panel remembers choices while open
and retains keyboard focus on the active control across quote refreshes.

The public market shortcut stays in the original game document. It matches
the unique visible map node by the adjacent server name and checks the selected
server panel before using its market control. A disconnected public shop can
receive one Connect click when that is the sole action on its online panel.
If a node does not select, the map's empty search field can resolve the name.
A player's query, a competing selection or an unfinished item view takes
precedence. A read-only click can retry once with a current account, document
and matching action. The connection can cause the game to replace its entire
action row. Resolve the unique market icon in the same selected server panel
again after each asynchronous check. Recheck the title, price, stock and level
on the current product card before opening it. A different server, ambiguous
match or changed offer stops navigation.

Each available part carries the earlier expiry of its market's lots and
account data. If fewer than 20 seconds remain during preflight, the finder
uses the existing queue to request just that market. It reads local snapshots
for up to 14 seconds, then checks the account, document, queue and original
offer again before moving on. A queue acknowledgement alone establishes
neither a usable quote nor a purchase.

C3 distinguishes trusted outside clicks from its own game navigation clicks.
The former still dismiss the panel and cancel work. The latter keep it available
to show progress. The shortcut opens the item title and checks the detail pane,
stock, level and price. Only a trusted click by the player on the matching
confirmation starts the existing inventory reconciliation. Retry logic never
submits that confirmation. When the panel reopens after Cancel, the finder
clears the prompt if the matching native review is gone.

### Presentation and lifetime

The extension injects the compiled `relay/src/relay-motion.ts` before the C3
shell and popup. One shared stylesheet per document or shadow root covers
native disclosure transitions. Custom collapses make the closing content inert,
can reverse direction and remove their listeners on completion. Success and
theme feedback use temporary, non-interactive layers. Hiding the document or
changing motion preferences retires them. Data updates restore the final state
without replaying user actions. The popup preserves expanded history, software
details and an active hardware filter when its equipped part is unchanged.

C3 reads the existing account-scoped `selectedTheme` preference with its normal
snapshot. The popup owns writes. The effects have no account, network, storage
or scheduling authority. The independent Preact app under `src/` keeps its
color mode local to its document. Its build remains separate from both Relay
packages.

The toolbar and side panel reuse the first game-language read. The brand
appears immediately. Controls become visible on the first usable answer, with
a 520 ms fallback from DOM readiness for offline tabs. Later game-language
changes still reach the visible panel. Diagnostic entries share the daily
action row so the first log does not shift the sections below it.

## Relay 2.5.7 · Market reads and game cooldowns

### Confirm the route before reading jobs

The game can acknowledge a route change with a map. When a response contains a
server list, exactly one row must mark itself as the endpoint and its ID must
agree with any explicit server ID. A contradictory map always fails this check.
After an endpoint timeout, a later read needs a named endpoint. A map summary
and its full snapshot use the same observation time.

The read reports a delay at five seconds. At 16 seconds it can ask for the
map once. It releases the lease at 30 seconds if the endpoint remains unknown.
The fallback never repeats the route change. The bridge tracks actual sends on
each socket, keeping at most 16 pending map reads. A probe accepts its own
echoed ID, or a server-assigned UUID when the read was exclusive throughout.
Another route change invalidates the probe. It must still be live within 14
seconds of sending, in the original scope, with the requested endpoint selected.
The bridge discards duplicate route receipts by action and UUID using a bounded
two-minute cache.

### Keep one attempt per game challenge

A started challenge retains its pending move through visibility changes,
overlapping views and delayed responses. ICE Wall checks the visible timer,
target and board together before acting. A new preview alone cannot turn an
old board into another round. A missing response allows status reads. Only a
confirmed refusal before a challenge starts can trigger an equipment retry.
If the game reports unmet conditions on file delivery, Relay can retry delivery
once with fresh evidence that the same job is still taken and ready. That
retry never opens the game again.

Manual and automatic collection and the final reservation check honor game
deadlines for jobs and shared servers. An affected offer waits before paying
a deposit. Independent jobs and verified reward claims remain available.
The account store keeps up to 1,000 lock records, including routes and recent
expirations from the last day, so a reload cannot turn an old market snapshot
into permission to start. Only the market clock sees the intersection of
locked server IDs and current market summaries.

When automatic reads and runs are enabled, the clock schedules a fresh read
two seconds after a known expiry that falls before the market reset. Recovery
requires a complete read in the current document and matching acceptance
state. The existing single automatic resumption limit still applies. C3
displays the earliest applicable unlock time and records each deadline once
per page without including job, file or server identifiers.
