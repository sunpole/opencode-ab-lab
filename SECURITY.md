# Security policy

## Supported versions

Security fixes are provided for the latest released version on the `main` branch. Older releases are kept as tags for
history only.

## Reporting a vulnerability

Please do **not** open a public issue for security problems.

Use GitHub private vulnerability reporting in this repository (**Security → Advisories → Report a vulnerability**), or
contact the maintainer [@sunpole](https://github.com/sunpole) privately. Include:

- affected plugin version or commit, OpenCode Desktop version, and the server/CLI version if it differs;
- steps to reproduce and potential impact (for example: network access, secret access, overwriting a foreign project
  config, writing outside the plugin data folder, wrong arm attribution);
- any suggested fix.

Never include real API keys, tokens, provider credentials, private prompts, or unredacted `report.md` / `events.jsonl`
files. The maintainer aims to acknowledge reports within 7 days and to publish a fix and advisory once the issue is
confirmed.

## Surface (0.2.0)

- The GUI part (`gui/`) declares only the `server-rpc` capability and talks to the server part over RPC (`u-ab-lab`).
- RPC methods validate their input; they may read/write only the plugin data folder, `<project>/.opencode/ab-lab.jsonc`
  and the AB Lab-managed `<project>/.opencode/opencode.jsonc` (with `.bak` backups). A foreign project config is never
  overwritten.
- No network calls, no telemetry, no subprocess spawning, no `eval`. Prompt previews are not stored by default
  (`promptPreviewChars: 0`).
- A vulnerability report that shows a way to break these limits (for example, writing outside those files or activating
  tested plugins in arm A without a mismatch warning) is in scope.
