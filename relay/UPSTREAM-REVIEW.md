# Relay 2.5.3 upstream review

Compared [v2.2.4-salta through v2.2.8-salta](https://github.com/SaltApocalypse/cor3-helper/compare/bc0229b...a06b911). The retained engine and its account checks remain the public runtime. The TypeScript tree at the repository root remains a separately tested reference.

| Upstream change | How it works in Relay |
| --- | --- |
| fe62a53, 67e6d0a, 612df28 | Drone repair now has a start threshold and a separate target. Both views check the target and put the warning next to the setting. |
| 4cb251b | Preserve eligible jobs through cooldowns, reconnects and mixed batches. Confirm the market reset, offer and recent receipts before admitting a retry. |
| 8bc3deb | Optional recovery for a missing in-game job target. Verify that the target is absent and reserve a single search for this dispatch. |
| ccac363, 8663d38 | Settings actions, filtered preference import and export, and export of item definitions from owned inventory. |

Other features reviewed against the upstream application include the detached dashboard, section ordering, searchable help, game map counts, optional event handling for manual expeditions, visible item highlights, warehouse rental and renewal, free bonus mail and cleanup of failed or expired jobs. Relay reuses its own queue, browser permissions and account store for these actions. Free bonus mail never triggers a warehouse sale.

The Gitee release workflow, distribution-specific updater and branch switcher stay upstream. Relay keeps game-driven language selection, its three puzzle controls and its own release channel. The retired drone construction view and helper-only label stay retired.

# Relay 2.5.0 upstream review

Compared [v2.1.0 through v2.2.4-salta](https://github.com/SaltApocalypse/cor3-helper/compare/b387052...bc0229b). The v2-dev branch pointed at the same head. Relay keeps its separate runtime and ports compatible behavior.

- bc11929, bf1e376, f12ec96, 307b39e — exclude archived history from active slots, retain pending in-mission events, recheck empty slots and offer the optional highest-price non-elite strategy.
- a6c7894, 7f94e28, a1ec0cb, 4add047 — align drone event processing, invalidate room state across socket changes and reject obsolete decisions. Reuse Relay's lease and confirmation guards.
- 6065da0, 73a39d8, f7c512c, 26927f0 — manual game sort with table checks, searchable stock, compact inventory layout. No expansion purchase flow exists here. Existing manual smart and compact methods remain available.
- Branch-directory positioning, release signing experiments and rewrite-only coordinator changes do not fit this distribution. No automatic updater, additional permissions or new runtime dependencies.

# Community feature review for Relay 2.3.34

| Feature reviewed | Relay outcome |
| --- | --- |
| Companion market equipment preview | The toolbar market item details compare the lot with the current account's loadout cache. Software shows spare capacity and demand ranges. Hardware shows estimated usage against replacement capacity. Incomplete figures stay unknown. Only opening a supported item's details reads the cache. |
| Companion expedition probabilities, market countdown, and lightweight rendering | The runtime has no verified whole-expedition probabilities. Relay already uses reported market deadlines and confirmed refresh receipts for catch-up. Existing cosmetic toggles already cover backgrounds and map fog. Game-wide style overrides need evidence that they improve performance and preserve timed UI. |
| Nightingale13 minimum retained quantities | C3 accepts account-scoped keep rules keyed by the full item name. Sale candidates retain the existing single-stack quantity and value limits and the warehouse placement check. An item can be sold only if its sale leaves the minimum across all matching stacks. |
| Nightingale13 and Azd325 equipment planners | The C3 preset section can request a bounded, read-only suggestion for a supported role in current owned inventory. It uses Relay's optimizer and verifies the proposed steps through the existing preset planner. Saved presets still cover applying and restoring a chosen kit. |
| UnSpoty module lifecycle and logs | Status can filter recent events by module without a new game request or additional log writes. Writes still go through Relay's bounded log and shared queue. |
| SaltApocalypse expedition reserve and preparation timer | The ordinary and smart mercenary modes now check that the reserve survives the verified charge. Relay uses its existing admission and final transport boundary, with no added delay before dispatch. |
| huoyan1231 partial status, retry, and forced reload | A transient Status read failure retains last verified settings or cache for the same page, with a stale marker. Live queue state stays unconfirmed. Mercenary configuration or endpoint timeouts accompanied by an explicit not-sent receipt can schedule one earlier list read within the normal check interval. Active work and unknown dispatch results keep their existing protection. |
| Melaviryas mail and warehouse handling | Relay already preserves unresolved mail and correlates the claim and sale replies. The new quantity rule adds a narrower inventory protection to the existing warehouse geometry. |
| RecepDev drone economics, Firefox/Windows/Android variants, and language forks | Estimated repair expense needs verified attribution to be useful as net proceeds. Extra platform ports and new localization catalogs do not change the functionality of the current targets. |

Sources reviewed include [Companion market previews](https://github.com/nvanderwaal/cor3-companion/blob/e02b4f8035ee4bb3d457027126534563c6e1aea2/src/helpers/loadout/loadout.js),
[Nightingale13 inventory protection](https://github.com/Nightingale13/cor3-helper/blob/v1.8.2/src/shared/inventory-protection.js),
[UnSpoty logging](https://github.com/UnSpoty/cor3-helper-auto-job-solver/blob/main/src/core/logger.js),
[Salta dispatch](https://github.com/SaltApocalypse/cor3-helper/blob/v2/src/contexts/background/automation/expedition-launch.ts),
[huoyan1231 workspace reads](https://github.com/huoyan1231/cor3-helper-v2/blob/v2.5.16/src/application/workspace/bootstrap-service.ts),
[Melaviryas mail selection](https://github.com/Melaviryas/cor3-helper/blob/main/src/shared/expedition-mail-policy.js),
[RecepDev drone accounting](https://github.com/RecepDev/cor3-helper-birlesik/blob/main/src/popup/drone-ekonomi.js),
and [Azd325 loadout calculations](https://github.com/Azd325/coregg-solver/blob/main/public/loadout.js).

# Upstream UI review for Relay 2.3.25

Checked SaltApocalypse [v2.0.15-salta](https://github.com/SaltApocalypse/cor3-helper/releases/tag/v2.0.15-salta)
and the current [v2 head](https://github.com/SaltApocalypse/cor3-helper/commit/ba680d18211bbe56b87311688fc67c11a8f945e3).
Adapted the market [reputation presentation](https://github.com/SaltApocalypse/cor3-helper/blob/ba680d18211bbe56b87311688fc67c11a8f945e3/src/ui/pages/ProgressPage.tsx)
and [faction mapping](https://github.com/SaltApocalypse/cor3-helper/blob/ba680d18211bbe56b87311688fc67c11a8f945e3/src/ui/market-icons.ts)
to C3's layout. Its icon assets are already included in the Relay package.
The [bounded history layout](https://github.com/SaltApocalypse/cor3-helper/commit/ca1cd1a9afca14559ef0ff8b29f8a559f215c7cc)
informed the keyboard-accessible history viewport.

# Upstream review for Relay 2.3.13

Compared the installed Relay 2.3.12 with SaltApocalypse
[v2.0.15-salta](https://github.com/SaltApocalypse/cor3-helper/releases/tag/v2.0.15-salta)
(`530f4d3`), the `v2` tip (`ba680d1`), and the community fork
[v2.5.16](https://github.com/huoyan1231/cor3-helper-v2/releases/tag/v2.5.16)
(`2605417`).

- Adapted the published-release check from `4ab6844` to Relay's own release
  channel. The existing check button shows the installed and published versions.
- Adapted the section preference behavior from the community fork
  (`238320b`, `d5d7f35`, `8525f17`, `5c2fa8a`). C3 restores only the
  current tab's open sections using session storage. Game settings use the
  existing account-scoped store.
- The credit-floor policy in `49c323a` uses the balance after payment. Relay's
  existing slider describes a pause below the current balance. This update
  surfaces the existing retry deadline in Operations.
- The game-tab restriction in `c7d6c7b` already exists in Relay's binding
  runtime. The warehouse, expedition policy, and typed lifecycle changes use
  their upstream contracts and need separate compatibility testing.

# Relay 2.3.1 upstream adaptations

The review compared SaltApocalypse v2.0.7-salta (already integrated below)
and huoyan1231/cor3-helper-v2 v2.4.3. The latter contributes the Wings of
Mars history, current requirements and 15-stage materials reference, the
expedition retry interval, credit-shortage handling and maintenance selection.
Relay displays Daily and drone timestamps from the account cache and reuses
its existing scoped settings store, read coordinator and session checks.

# Upstream review for Relay 2.3.0

Reviewed SaltApocalypse v2.0.6 and v2.0.7 through commit
`66a8f166a8ab500d7b670aa5dea8b1ee0ab88813` against v2.0.5.
The shipped Relay content scripts accept top-level risk and loot deltas and
derive baseline expedition or drone risk from an option when the event lacks
an explicit risk score. A reported zero takes precedence. Relay continues to
use the player's saved decision weights. Both expedition readers preserve an
already selected or automatically resolved decision.

The typed reference remains based on 2.0.5. The specialist offer ownership
fix and its tests were imported from 2.0.7. Relay retained its account-bound
market receipts, write queue and explicit user update process. The upstream
market state repository and upstream-specific update checker have different
storage and release identities.

# Upstream review, 2026-11-18

SaltApocalypse `v2` was fetched again after its new release appeared. The latest
reviewed tag is **v2.0.5-salta**, commit
`056a5999e5483ab8bdb08ffb767bce038622cb81`. The typed reference tree, version and
release metadata were updated from that tag; Relay scripts and documentation
were preserved. Prior local files were backed up before the import.

Adapted into the compatibility runtime:

- Fresh, taken, claimable jobs bypass stale completion history and minigame
  lock records. Disabled task types, expiry, document proofs and queue ownership
  still apply; the executor claims without taking another deposit.
- After a verified decrypt loadout, an explicit zero/null-power analysis can
  try opening the exact file and obtain the game's authoritative result. Missing
  analysis, failed loadout verification and positive insufficient power still
  stop before opening. No blind minigame replay was added.
- The planner caches a selection for 60 seconds, with at most 32 entries. Relay
  fingerprints all relevant capacities, demands and abilities as well as inventory,
  current equipment, request/policy and binding generation. Clock rollback expires
  entries. It stores selected ids/scalars and resolves current inventory objects
  on a hit. Fingerprints and request keys have byte limits.
- Loadout reads and equipment observation allow 35 seconds, preserving reply
  correlation and endpoint ownership. Slow replies do not cause mutation replay.
- Post-loadout analysis logs make zero-power fallback distinguishable from
  genuine insufficient power.

The upstream preflight change is not copied as an unconditional lock bypass:
Relay still waits for a live timed challenge before starting a market batch.
The typed reference includes the upstream implementation; runtime behavior uses
Relay's existing page and queue contracts.

The separately supplied **1.11.0n** is a legacy community branch, not a Salta 2.x
release. Its archive was extracted into an ignored review directory and read as
source; the supplied extension was not installed or run.

Adopted in Relay 2.1.1:

- Simple Decrypt searches only inside the identified game container. No
  document-wide or generated-class fallback can reach another dialog.
- Force, brute-force, bypass, skip and cancel controls are excluded, including
  metadata labels. Input values and the semantic styled Decrypt control work.
- An admitted external game can show a localized start control before rendering
  English Decrypt text. The document lifecycle checks remain in force.
- One persistent game appearance is handled once. A new appearance or document
  can start separately. External 100% readings settle for three seconds.
- Loadout display accepts single software spec objects as well as spec arrays.

Kept Relay's existing implementations:

- Account/document binding, correlated replies, leases and explicit off settings.
  The archive's global tab lookup and storage routes would discard these checks.
- Loadout/file analysis verification, scoped Downloads discovery and unconfirmed
  completion reconciliation. Repeated decrypt attempts and unconditional
  download-success messages are not adopted.
- The terminal solver's rendered-parameter and fresh-feedback checks.
- Saved expedition insurance and budgets; no changed insurance default is imposed.
- One C3 surface; extra toast stacks would reintroduce overlapping controls.

No permissions, browser components or dependencies were added. Tests use isolated
data; this comparison does not establish live puzzle success.
