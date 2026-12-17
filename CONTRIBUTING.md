# Contributing to ReelShark

Follow [the setup guide](docs/install.md). Use synthetic media in a fresh workspace. Keep recordings, transcripts, model weights, credentials, generated builds, local agent settings and reserved art out of contributions.

```sh
pnpm lint
pnpm type-check
pnpm test
pnpm build
node scripts/smoke.mjs
node scripts/smoke-landscape.mjs
```

Run the integration suite with FFmpeg and ffprobe on PATH. In PowerShell set `$env:CI='true'`, or in Bash run `export CI=true`, then run `pnpm test --maxWorkers=4 --testTimeout=30000`. Some checks require specific fonts, filters or tools. Pass `--long` to the landscape smoke test to verify 185 seconds. Use `node scripts/smoke.mjs path/to/speech.wav` with local Whisper for the optional speech path. Generated fixtures live under `.test-workspace/`.

For plugin changes keep the portable and Claude manifests in sync, validate both [client installations](docs/install.md), and check skill links and tool names. For editor changes include a regression test covering the affected operation. Describe the starting timeline, expected result and checks run. For visual changes include a screenshot with synthetic data and no workstation paths.

Contributions to the software are under GPL-3.0-only. Preserve third-party notices and keep the [reserved artwork](BRANDING.md) separate.
