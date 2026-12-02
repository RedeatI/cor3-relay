# COR3 Relay

[简体中文](README.zh-CN.md) · [Upstream](https://github.com/SaltApocalypse/cor3-helper) · [MIT license](LICENSE)

**COR3 Relay** is a browser companion extension for [COR3](https://cor3.gg) on **Google Chrome** and **Microsoft Edge**.
It automates page-local puzzle solvers, market job batches, Daily Ops scheduling, loadout management, mercenary and personal drone expeditions, and WebSocket/runtime diagnostics with strict per-account storage isolation.

An independent public fork of **SaltApocalypse/cor3-helper**, originally based on **Femtoce11/cor3-helper**. Upstream history and copyright notices are retained. This is not an official COR3 or Salta release.

Only **Chrome and Edge** builds are published and supported here. The Relay runtime lives in [`relay/`](relay/README.md) (version in [`relay/package.json`](relay/package.json)). The upstream TypeScript reference (`src/`, based on **2.0.5**) builds separately; see [the architecture decision](docs/architecture/relay-runtime-import.md) for the compatibility boundary.

## Supported Browsers

- **Google Chrome** (Chromium-based unpacked extension)
- **Microsoft Edge** (Chromium-based unpacked extension)

Public releases provide separate **Chrome** and **Edge** archives. Both use the same extension setup, with the browser name shown in the toolbar.

## Install and Upgrade

### Option 1: Install from GitHub Releases (Recommended)

1. Download the Chrome or Edge archive from [GitHub Releases](https://github.com/RedeatI/cor3-relay/releases).
2. Extract it to a **permanent local folder** that you will not move or rename later.
3. Open `chrome://extensions` (Chrome) or `edge://extensions` (Edge) and turn on **Developer mode**.
4. Click **Load unpacked** and select the extracted folder containing `manifest.json`.

### Option 2: Build from Source

Requires Node.js 24 or newer.

```sh
npm ci
npm run relay:check
npm run relay:lint
npm run relay:test
npm run relay:build
```

Load `build/relay/Chrome/extension` (Chrome) or `build/relay/Edge/extension` (Edge) as an unpacked extension.

### Upgrading Safely

- **Extract or overwrite the new files into the exact same folder**, then click **Reload** on the extension card in `chrome://extensions` or `edge://extensions`.
- Keep the original installation folder and reload the installed extension in place. Loading a second copy or moving the folder can change its identity. Uninstalling can clear saved settings even if the extension retains its ID.
- Finish or verify any active market batch or timed minigame before reloading, and reopen or refresh the `cor3.gg` tab afterwards.
- No personal profiles, account data, logs, or extension signing keys are bundled in this repository.

## Following the Game Language

**C3** follows the game page it is on. The **toolbar popup** and **side panel** follow the active game tab in their window, or the only game tab if none is active. **DevTools** follows the tab it is inspecting. The **Log Viewer** follows its source tab, or the game tab in its own window when opened directly.

- **Supported languages (7)**: English, Simplified Chinese (`简体中文`), Russian (`Русский`), German (`Deutsch`), Japanese (`日本語`), French (`Français`), and Spanish (`Español`).
- **How switching works**: Change your language inside the game's header menu on `cor3.gg`, and open Relay views switch to match.
- **Fallback**: Before a game tab or supported game language can be read, the UI falls back to **English**.

## Where to Configure Strategies and Features

Relay splits quick controls from full in-game automation configuration:

- **In-page C3 panel (`C3` button in the bottom-left of `cor3.gg`)**:
  - **Tasks**: Run or monitor single market batches, view batch results, inspect market reputation and reset timers, and toggle auto-run after market refresh.
  - **Operations** (*Primary Expedition & Loadout Strategy Hub*):
    - **Mercenary expeditions** & **Drone expeditions**: Enable automation, pick an **Expedition goal** (`Use current rules`, `Prefer shorter missions`, `Prefer lower risk`, `Prefer lower cost`, plus **Renown sprint** for mercenaries and **Endurance cycling** for drones), set smart budgets, per-run caps, credit balance floors, auto-repair thresholds, event decision weights, and reward auto-sell keep rules.
    - **Loadout**: Inspect hardware/software power impact, preview owned gear suggestions, and save or apply loadout presets.
  - **Status**: Inspect active queue ownership, cached summaries, and live page logs.
- **Toolbar Popup & Side Panel** (click the Relay icon in the browser toolbar, or click the Side Panel icon in the popup header):
  - Pin active Daily Ops, market resets, and expedition countdowns; view cached market lots/contracts, inventory, loadout, and diagnostics; toggle solvers, Daily Ops, quality-of-life switches, and basic expedition options.
  - *Note*: Saving a setting or enabling auto-dispatch confirms your saved preference only — confirm real departures and settlements via active expeditions, balance changes, or game mail.
- **Browser DevTools (`COR3 Relay` tab + Popout Log Viewer)**: Inspect live/historical WebSocket frames, filter logs, and export/import diagnostics tied to the inspected game tab.

## Core Guarantees and Test Scope

[GitHub Releases](https://github.com/RedeatI/cor3-relay/releases) · [Upstream review](relay/UPSTREAM-REVIEW.md)

- Account/document isolation, persistent browser-account binding, and serialized settings writes. Explicit off values remain authoritative.
- Three puzzle solvers operate on the active game page without waiting for account identification.
- Daily Ops, market refresh, and automatic market jobs support sensible defaults, catch up missed uncovered market pools after browser restart, and defer when timed minigames or occupied endpoints are active.
- Market reads pause during a batch; completion checks cached absolute deadlines against the system clock and preserves unknown outcomes for review instead of blind retries.
- Coalesced reads, compact summaries, bounded log persistence, correlated batch tickets, responsive in-page C3 layout, and expedition goal selection (`Renown sprint` / `Endurance cycling`) within confirmed budgets.

Tests use isolated fixtures and production modules; they do not prove live in-game rewards, real FPS/CPU gains, extended background runs, or OS sleep recovery. See [`relay/README.md`](relay/README.md).

## Upstream reference

```sh
npm run typecheck
npm run lint
npm test
npm run build
```

These check and build the original typed rewrite into `dist/`, separately from
Relay. See [ARCHITECTURE.md](ARCHITECTURE.md), [MODULES.md](MODULES.md),
[upstream releases](https://github.com/SaltApocalypse/cor3-helper/releases)
and [contributor instructions](AGENTS.md).
