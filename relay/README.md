# Build COR3 Relay

For a ready-to-use copy, follow the [installation guide](../README.md#install).

## Build and load the extension

Use Node.js 24 or later. Run these commands from the repository root.

```sh
npm ci
npm run relay:check
npm run relay:lint
npm run relay:test
npm run relay:build
```

| Browser | Load from | Build directory |
| --- | --- | --- |
| Chrome | `chrome://extensions` → Developer mode → Load unpacked | `build/relay/Chromium/extension` |
| Edge | `edge://extensions` → Developer mode → Load unpacked | `build/relay/Chromium/extension` |
| Firefox 140+ desktop | `about:debugging#/runtime/this-firefox` → Load Temporary Add-on → manifest.json | `build/relay/Firefox/extension` |

The [build adapter](tools/release-paths.ts) derives both manifests from the [public manifest](extension/manifest.json). The two directories share every other runtime file. Chrome and Edge keep the four-part browser version. Firefox uses the release version and starts the same background modules as scripts in dependency order. The [package metadata](package.json) tracks both versions.

To package a release, keep the `extension/` directory inside the Chrome-Edge ZIP. Put `manifest.json` directly at the root of the Firefox ZIP. For an existing installation, finish the current action before reloading the extension and game tab.

## How Relay gets its data

**Accounts.** Relay reads the game page on connection. The puzzle solvers can start as soon as the page allows them. Account actions wait until the account and page match. Switching accounts clears the previous loadout details and progress.

**C3.** Opening the panel reuses recent data. If a value is missing or has expired, Relay reads that part again. For example, a drone update can refresh the drone section while leaving the inventory alone.

| Data | How long C3 reuses a successful read |
| --- | --- |
| Loadout and Daily Ops | 5 minutes |
| Expeditions and drones | 1 minute |
| Markets | 5 minutes or until the next reset, whichever comes first |

These time limits apply when you open C3. Queue status, page permissions and manual refreshes update independently. When C3 is closed, cache expiry alone leaves the panel idle.

**Market jobs.** A timed puzzle or busy connection can delay a batch. Once the batch ends, Relay checks which markets are due for a refresh. After a browser restart it can pick up available jobs it missed. If a reply goes missing, check the job in the game and look under **C3 → Status → Recent events** before starting another batch.

**Loadouts.** Compare hardware by component and software by ability. The picker shows the specs the game provides and creates inventory rows as you open it. It remembers choices by category on the current page and checks that you still own each item.

## Trace an event

Start with **C3 → Status** for the queue and recent events. For more detail, open **DevTools → COR3 Relay** on the game tab. Filter WebSocket traffic around the event time. When sharing a report, include the browser, Relay version and a short redacted excerpt.

C3 follows the language of its game page. The popup and side panel follow the active or only game tab in their window. DevTools follows the inspected tab. The log viewer follows its source tab or, when opened on its own, the game tab in its window.

[Architecture](../docs/architecture/relay-runtime-import.md) · [Upstream review](UPSTREAM-REVIEW.md) · [Test results](VALIDATION.md) · [Contributing](../CONTRIBUTING.md)
