# Install ReelShark

Prefer to skip the terminal? [Copy this setup request into Codex or Claude Code](easy-install.md).

[Back to the editor](../README.md) · [Codex](#codex) · [Claude Code](#claude-code) · [Troubleshooting](#troubleshooting)

## Prerequisites

| Component | Purpose |
| --- | --- |
| [Git](https://git-scm.com/downloads), [Node.js](https://nodejs.org/) 24 or newer, [pnpm](https://pnpm.io/installation) 11.25.0 | Clone, install the locked dependencies, build and run the local process. Check `node -v` and `pnpm -v`. |
| [FFmpeg and ffprobe](https://ffmpeg.org/download.html) | Put both on PATH. Use a build with libx264, AAC and drawtext. Check `ffmpeg -version`, `ffprobe -version` and `pnpm start doctor`. Install fonts covering the languages you caption. |
| A modern browser | Review drafts through the loopback UI. Keep free disk space for imported copies, previews and exports. |
| Codex CLI or Claude Code CLI | Optional for agent editing. Use a current client with plugin and MCP support, signed in according to the host's instructions. Host account and usage charges are separate. |
| [whisper.cpp](https://github.com/ggml-org/whisper.cpp) and a [compatible GGML model](https://huggingface.co/ggerganov/whisper.cpp) | Optional for speech recognition, transcript editing and candidate search. Point `MAKEMYCLIP_WHISPER_PATH` at whisper-cli and `MAKEMYCLIP_WHISPER_MODEL` at the model file. Use a multilingual model for non-English audio. |
| Python 3.10+, OpenCV and [YuNet](https://huggingface.co/opencv/opencv_zoo/blob/39a1451/models/face_detection_yunet/face_detection_yunet_2023mar.onnx) | Optional face-based crop suggestions. In a compatible virtual environment run `python -m pip install opencv-python-headless==4.12.0.88`. Set `VIDEO_EDITOR_PYTHON` to its Python executable and `VIDEO_EDITOR_YUNET_MODEL` to the ONNX file. Manual framing works independently. |

## Build once

Follow [Start the editor](../README.md#start-the-editor). Use a stable checkout location. Keep the terminal in the repository root with `VIDEO_EDITOR_WORKSPACE` set. These examples use absolute paths so the host can start the server from another folder. Change `.media` to your chosen dedicated workspace if needed. Avoid running two agents against the same timeline at once.

After building, `pnpm studio` opens the browser with the checkout’s `.media` folder unless a workspace environment variable overrides it. The plain `pnpm start ui` command needs an explicit workspace to avoid temporary storage.

Run the commands below **in a shell**, choosing your client. The plugin holds workflow instructions and references. The server runs the built editor on your computer. Installing the plugin alone cannot produce a video. Both registrations below are user-level. Review the [security notes](../SECURITY.md) before granting tools access.

## Codex

PowerShell, Bash or Zsh

```sh
codex plugin marketplace add .
codex plugin add reel-shark@reel-shark --json
codex mcp add reel_shark --env "VIDEO_EDITOR_WORKSPACE=$PWD/.media" --env VIDEO_EDITOR_MCP_MEDIA_CONTEXT=0 -- node "$PWD/dist/cli.js" mcp
```

Check `codex plugin list` and `codex mcp get reel_shark`. Start a new chat. Ask `$reel-shark` to run `doctor` and `timeline_show`. For a model-free test run `node scripts/verify-native-mcp.mjs --exercise` in the checkout with FFmpeg on PATH. It creates a separate generated workspace and exports an MP4 through Codex App Server.

For project configuration or long exports see the [TOML example](../.codex/config.example.toml) and [Codex guide](codex-mcp.md#register-the-server). Choose one registration per server. [Official plugin guide](https://developers.openai.com/codex/plugins/build) · [Codex MCP](https://developers.openai.com/codex/mcp)

## Claude Code

Run in PowerShell, Bash or Zsh. Use the absolute marketplace path. Some Claude versions reject a single dot.

```sh
claude plugin marketplace add "$PWD"
claude plugin install reel-shark@reel-shark
claude mcp add --scope user --transport stdio reel_shark --env "VIDEO_EDITOR_WORKSPACE=$PWD/.media" --env VIDEO_EDITOR_MCP_MEDIA_CONTEXT=0 -- node "$PWD/dist/cli.js" mcp
claude plugin list
claude mcp get reel_shark
```

Open Claude Code in a folder you trust. Check `/mcp` for the connected server and `/plugin` for ReelShark. A shell check may defer connection until you review folder trust. Start a new session after changes.

- Use `/reel-shark:reel-shark` for a complete edit. Ask it to run `doctor` and show `main` first.
- Use `/reel-shark:shorts-brief` to plan without editing or `/reel-shark:shorts-subtitles` for caption review. Each [skill folder name](../plugins/reel-shark/skills) follows the same prefix.
- Validate a checkout with `claude plugin validate ./plugins/reel-shark` and `claude plugin validate .`.

For an optional local check with generated footage, run `node scripts/verify-claude.mjs`. See [what the offline test covers](../CONTRIBUTING.md#offline-claude-code-test).

[Claude Code plugins](https://code.claude.com/docs/en/discover-plugins) · [Plugin manifests](https://code.claude.com/docs/en/plugins-reference) · [Claude Code MCP](https://code.claude.com/docs/en/mcp)

## Configure media tools

The legacy `MAKEMYCLIP_*` environment names are intentional. Add one `--env "NAME=absolute-path"` per setting before the standalone `--` in your MCP registration. Set matching environment variables for the browser process. Use `MAKEMYCLIP_FFMPEG_PATH` for a specific FFmpeg executable and keep ffprobe on PATH. The lockfile configuration disables ffmpeg-static's binary download. You supply FFmpeg separately. Review [versions and model checksums](../THIRD-PARTY-NOTICES.md).

## Libraries

| Layer | Packages |
| --- | --- |
| Browser | React and React DOM render the timeline. Vite and its React plugin build the static UI. |
| Local API | Hono and @hono/node-server serve the UI and endpoints. get-port selects a port and open launches the browser. |
| Agent | @modelcontextprotocol/sdk handles stdio. Zod validates typed inputs. |
| Media | execa starts local programs. ffmpeg-static provides a possible executable path when available. |
| Development | TypeScript, type declarations, tsx and tsup build and run the CLI. Biome checks source. Vitest runs tests and @xmldom/xmldom parses interchange XML in tests. |

[Package versions](../package.json) · [Locked dependency graph](../pnpm-lock.yaml) · [Architecture](how-it-works.md)

## Update or uninstall

Stop active renders first. From the checkout run `git pull --ff-only`, `pnpm install --frozen-lockfile` and `pnpm build`. Refresh the plugin with `codex plugin add reel-shark@reel-shark --json` or `claude plugin update reel-shark@reel-shark`. Restart the UI and agent. If you moved the checkout, remove and re-add the MCP registration with the new paths.

To disconnect, remove the plugin in the client's plugin manager and run `codex mcp remove reel_shark` or `claude mcp remove reel_shark --scope user`. Keep your workspace and original recordings backed up separately.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Plugin appears but cannot edit | Confirm the server points to the built `dist/cli.js`, the host sees Node 24+, and the process starts with `mcp`. Restart after changing settings. |
| Empty timeline in one client | Compare absolute workspace paths. Without an explicit path the normal default is temporary storage. Check the named timeline too. |
| No transcript or highlights | Check model and executable paths in the server environment and confirm the source contains speech. Use the local UI for transcript text. |
| Missing filters or blank glyphs | Run `doctor`, verify the chosen binary and install fonts supporting your script. Inspect an exported frame. |
| Stale revision | Reopen the timeline, review changes and submit its current revision. Use a fresh output name. |
| Slow render | Check local disk space, review a short window first and allow enough client timeout for the full export. |
