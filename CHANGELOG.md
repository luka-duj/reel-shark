# Changelog

## Unreleased

- [Review and adjust cuts](docs/using-the-editor.md#review-and-adjust-a-cut) with linked clips, ripple previews, crop keyframes, proxy playback and a queue of unresolved notes.

- Added [first edit controls](docs/first-export.md#first-edit-controls). Copy the active workspace, check it with your assistant, confirm large or multi-file imports and press **S** to split a selected clip.
- Setup checks now flag missing ffprobe, libx264 and AAC before MP4 export.

- Added [plain-language installation](docs/easy-install.md) for Codex and Claude Code. Run `pnpm studio` to open the editor with persistent media storage.
- Added an offline Claude Code test for plugin installation, skill loading, MCP edits and a verified MP4 export.
- Made FFmpeg test fixtures portable across Windows and Unix. Enabled local speech tests on Windows and corrected stale protocol and path checks.
- Isolated tests from the user's current workspace and expanded ignore rules for local footage, settings and sidecars.
- Resolved 35 lint warnings and updated the build dependency tree to esbuild 0.28.2 for [GHSA-g7r4-m6w7-qqqr](https://github.com/advisories/GHSA-g7r4-m6w7-qqqr).

## 0.7.0 · Initial ReelShark edition

- Brought the browser editor, CLI, local MCP server and eleven production skills into a single distribution for Codex and Claude Code.
- Added a shared plugin directory with separate marketplace manifests, the `reel_shark` MCP registration and a distinct default temporary workspace.
- Included full 16:9 edits, vertical shorts, launch video planning, transcript corrections, shot review, approval history, export checks and editable project interchange.
- Added Bro Shark artwork, setup and privacy guides, GPLv3 software terms and separate brand terms. Retained the original upstream notices.

If you already run another editor, select a new media workspace for ReelShark. Install this plugin and register its server separately. No existing agent settings or media migrate automatically.
