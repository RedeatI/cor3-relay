# Relay runtime

Read `../docs/architecture/relay-runtime-import.md` before changing this boundary.
The imported JavaScript and Node test fixtures are existing compatibility code;
new tooling and extracted modules must be TypeScript. Keep upstream `src/` rules
and layering intact. Document any runtime contract change in the ADR.

Public builds target Chromium (Chrome and Edge share a package) and Firefox. Do not import private browser bundles,
profile identifiers, local logs, screenshots, account allowlists or manifest keys.
Use synthetic `FREEL_FFxxxxxx-xxxx` identifiers in fixtures.

Preserve account/document checks, explicit off settings, request correlation,
endpoint leases and unknown-outcome handling. Never test by operating a real
account unless the user explicitly authorizes that account and the operation.

Before publishing: `npm run relay:check`, `npm run relay:lint`,
`npm run relay:test`, plus the upstream checks listed in root `AGENTS.md`.
Update `runtime-integrity.json` only for reviewed runtime changes; do not refresh
it to conceal a failing retained-engine regression.

For a bug report, establish what the user saw and which installed version
handled it. Trace the failure through the affected entry point. Keep the
feature usable and preserve the user's explicit switches. Exercise the original
failure, a healthy path and the relevant recovery boundaries, such as a lost
acknowledgement, a still-running job or a changed document. Verify that recovery
does not repeat a committed action. Distinguish package checks from evidence
on the affected page. If a live check must wait, record its owner, the next
safe opportunity and the observable result that will close it.
