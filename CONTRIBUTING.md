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

## Optional integration checks

The test runner clears inherited editor workspaces and media-sharing settings. Use a disposable workspace for manual checks too. Tests synthesize their own footage.

- To exercise transcription and caption export, set `MAKEMYCLIP_WHISPER_PATH` and `MAKEMYCLIP_WHISPER_MODEL` as described in [setup](docs/install.md). Use an English or multilingual model. The speech fixtures use macOS say or Windows PowerShell with System.Speech and an English voice. Run with CI enabled. In environments where speech synthesis is unavailable, leave the model unset.
- The check for a file without execute permission runs on POSIX systems. The Windows lookup tests use Windows paths separately.
- To validate Final Cut XML against Apple's schema, install xmllint and point `FCPXML_DTD` at a trusted local copy of FCPXMLv1_10.dtd. Other interchange tests run independently.
- With drawtext present, the integration check for a binary without drawtext skips by design. A separate simulated FFmpeg suite always checks the missing-filter error. For full coverage across environments run the filter-escape tests again with `MAKEMYCLIP_FFMPEG_PATH` pointing to a build without that filter.

## Offline Claude Code test

After building, put Claude Code on PATH or set `CLAUDE_CLI` to its executable. Run `node scripts/verify-claude.mjs`. The test uses a fresh host configuration, installs the local marketplace plugin and invokes its main skill through the real CLI. A loopback server supplies scripted responses in place of a hosted model. Only the test server's four editing tools are allowed and the CLI receives a synthetic credential for loopback. The script generates two seconds of video, checks the timeline revision and verifies 60 exported frames. It does not evaluate model judgement, account access or interactive trust prompts.

Use `node scripts/verify-native-mcp.mjs --exercise` with the registered Codex server for the equivalent model-free Codex export check.
