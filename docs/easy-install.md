# Set up ReelShark by asking your assistant

Use **Codex on your computer** or **Claude Code** with permission to work with local files and run commands. A browser chat without local computer access cannot install the editor. Sign in to your assistant normally. Never put passwords or access tokens in a prompt.

## 1. Copy this into a new chat

```text
Install ReelShark from https://github.com/luka-duj/reel-shark for the coding assistant I'm using now. Follow docs/easy-install.md and docs/install.md in that repository. Check what I already have and install the missing essentials. Connect the editing tools and the plugin. Keep my footage local and transcript and frame sharing off. Test with a generated clip, open the editor, and tell me how to start it again. Ask before changing an existing setup, spending money, or downloading optional models. Explain any decisions in plain language.
```

Your assistant may ask to install software, write its settings or open the editor. Check that the request matches the steps below. If a folder trust prompt appears, review the folder before deciding. If GitHub asks for access, use your normal GitHub sign-in. A private copy requires repository permission.

## 2. Open a fresh chat after setup

Use the line for your assistant. These checks do not need your recordings.

**Codex**

```text
$reel-shark Check the editor connection, show the current timeline and tell me where to put my video. Don't edit anything yet.
```

**Claude Code**

```text
/reel-shark:reel-shark Check the editor connection, show the current timeline and tell me where to put my video. Don't edit anything yet.
```

You should see a workspace folder and a timeline, which can be empty. In the editor, choose **Browse…** and select a recording. This makes a local copy. When you need the editor again, ask “Open my existing ReelShark editor with the same media folder.”

## 3. Make the first cut

> Make an editable first cut of the video I just added. Keep the whole picture visible. Show me a preview before exporting. Keep my original.

For speech editing, ask “Set up local transcription in ReelShark. Tell me the download size and languages before installing anything.” For face framing, ask “Add local face detection and show me a suggested crop.” Both are optional. If you have trouble, ask your assistant to run the setup checks again and explain the first failed step.

## Setup checklist for the assistant

1. **Find the existing installation.** Check the active host, registered server and plugin, current checkout and available disk space. Reuse an existing installation when appropriate. Keep other video editors and agent settings intact. For a new installation, clone only [ReelShark](https://github.com/luka-duj/reel-shark) into a stable user-owned folder. Inspect the repository and scripts before running them. No upstream editor clones or extra skills are required.
2. **Check the essentials.** Follow [requirements](install.md#prerequisites). Use trusted packages for this OS. Check Git, Node.js 24+, pnpm 11.25.0, FFmpeg and ffprobe with the needed codecs, drawtext and fonts. Use existing compatible installations. Explain any system-wide change. Build with `pnpm install --frozen-lockfile` and `pnpm build`. Stop on errors and give a specific remedy. Leave optional models out unless requested.
3. **Choose a media folder.** The default for `pnpm studio` is the checkout's `.media` folder. Create it if missing. Set the same absolute `VIDEO_EDITOR_WORKSPACE` for the server and the UI. Respect a previously configured folder and confirm any conflict. Keep this folder out of Git and warn the user before replacing or moving the checkout. Use a separate workspace for private projects. Never use a whole home directory.
4. **Connect this host.** Follow [Codex](install.md#codex) or [Claude Code](install.md#claude-code) in the checkout. Register the skills and the local MCP server. Use absolute paths and set `VIDEO_EDITOR_MCP_MEDIA_CONTEXT=0`. Keep unrelated registrations. Record how to undo setup. Never request a secret in chat.
5. **Verify before handing over.** With the selected workspace set, run `pnpm start doctor`. Distinguish optional models from missing editor requirements. Run `node scripts/smoke.mjs` for a disposable synthetic export. Check the host plugin list and server registration. If the current chat cannot see new tools, explain how to open a fresh chat and complete step 2 above. Never claim a successful live connection from a manifest check.
6. **Open and explain.** Start `pnpm studio` from the checkout in a persistent local process. Give the user the actual loopback address, the media folder, the simplest way to stop and reopen the editor and any optional features still unavailable. On later launches, reuse the checkout and workspace. Do not reinstall by default.

[Manual installation](install.md) · [First edit and troubleshooting](using-the-editor.md) · [Privacy](../SECURITY.md)
