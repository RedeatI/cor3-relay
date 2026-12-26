# Contributing to COR3 Relay

Start from the `v2` branch. If you're changing the extension people download from Releases, work in [relay/](relay/README.md).

| Project | Source | Build command | Output |
| --- | --- | --- | --- |
| COR3 Relay for Chrome, Edge and Firefox | `relay/` | `npm run relay:build` | `build/relay/{Chromium,Firefox}/extension` |
| Upstream TypeScript reference | `src/` | `npm run build` | `dist/` |

## Set up a checkout

Use Node.js 24+ and npm 11+. If you're working from a fork, substitute its URL below.

```sh
git clone --branch v2 https://github.com/RedeatI/cor3-relay.git
cd cor3-relay
npm ci
git switch -c my-change
```

## Make a change

Start with the browser, installed version and steps that triggered the problem. Add a test that reproduces it, then check the normal path and what happens after a delay or reconnect. For example, a late reply should never cause a second purchase.

- **Relay** keeps the existing extension code in `relay/extension/`. Write new modules and tools in TypeScript. See the [Relay guide](relay/AGENTS.md) and [runtime decisions](docs/architecture/relay-runtime-import.md) for account checks, request handling and integrity checks.
- **Upstream reference** uses the layers in [ARCHITECTURE.md](ARCHITECTURE.md). The [module map](MODULES.md) and [project rules](AGENTS.md) explain where each change belongs.
- Use synthetic accounts and sample data in tests. Keep credentials, personal logs and generated builds out of commits.

## Check your work

Run the Relay checks from the repository root. The [build guide](relay/README.md) lists the folders to load in Chrome, Edge and desktop Firefox.

```sh
npm run relay:check
npm run relay:lint
npm run relay:test
npm run relay:build
```

For changes to the upstream reference, run its checks too. Run both sets before publishing a release.

```sh
npm run typecheck
npm run lint
npm test
npm run build
```

Open a pull request against `v2`. Explain what changed for users, how to reproduce the original problem and what you checked in each browser. Update the relevant guide when a workflow changes.

## Packaging Relay

Check [relay/package.json](relay/package.json) against the built manifests. Share one Chrome-Edge ZIP with an `extension/` folder and put the Firefox manifest at the root of a separate Firefox ZIP. Verify both archives against their build hashes. Use a tag such as `v2.5.3-relay` and write the release notes in English and Simplified Chinese.

## Reporting a problem

The [bug report template](.github/ISSUE_TEMPLATE/bug_report.md) lists the details that help reproduce a problem. For security concerns, follow the [security policy](SECURITY.md).
