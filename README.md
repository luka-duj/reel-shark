![ReelShark. Bro Shark in sunglasses sits in a director’s chair with a clapperboard and coffee above an editing timeline.](art/reel-shark.png)

# ReelShark

Turn a recording into an editable video with **Codex or Claude Code**. Review the cut in a local browser, fix a subtitle or change the framing, then export the revision you approved. The browser and command line work on their own, too.

Developed by [lukadujmovic.com](https://lukadujmovic.com) · Powered by **Bro Shark**

*Your friendly director. Ruthless with the rough cut.*

[Easy install](docs/easy-install.md) · [Manual setup](docs/install.md) · [First edit](docs/using-the-editor.md) · [Production skills](docs/social-shorts.md) · [How it works](docs/how-it-works.md) · [Changes](CHANGELOG.md)

## Ask your assistant to install it

Open Codex or Claude Code **on your computer** and paste this message.

```text
Install ReelShark from https://github.com/luka-duj/reel-shark for the assistant I’m using. Follow docs/easy-install.md in the repository. Set up the missing essentials, connect the plugin and editing tools, test with a generated clip, then open the editor. Keep my footage private. Ask before changing an existing setup or downloading optional models.
```

[See the three-step guide](docs/easy-install.md) for what to expect, how to check the connection and what to ask for next. You only need this repository. After setup, ask “Open my ReelShark editor” or run `pnpm studio` in the ReelShark folder.

## Try a real brief

[Try a generated clip in portrait and landscape](docs/first-export.md) and learn how to [check your workspace, review imports and split clips](docs/first-export.md#first-edit-controls).

> Keep the full tutorial in 16:9. Make a separate vertical clip where the demo first works. Keep the cursor visible and show me the cut before you export.

ReelShark stores both edits as timelines that point back to the original recording. You can compare the excerpt with the surrounding footage, adjust its boundaries and undo changes. Speech-based selection requires local Whisper. You can cut by time without a transcript.

| Goal | Start here |
| --- | --- |
| Keep a whole presentation, interview or tutorial | [Standard video, mixed aspect ratios and widescreen delivery](docs/standard-video.md) |
| Pull highlights from a long recording | [Shortlists, corrections, branding and vertical edits](docs/social-shorts.md) |
| Show a product in action | [Launch videos, shot timing, zooms and click highlights](docs/launch-videos.md) |
| Manage a batch of videos | [Brief, shot review, approvals, quality checks and delivery](docs/production-workbench.md) |
| Continue editing elsewhere | [FCPXML, Premiere XML, OpenTimelineIO and SRT](docs/how-it-works.md#editable-handoff) |

## Start the editor

Install Git, Node.js 24+, pnpm 11.25.0 and FFmpeg with ffprobe, libx264, AAC and drawtext on PATH. Use a recent browser. Run from a terminal in a directory you control.

```sh
git clone https://github.com/luka-duj/reel-shark.git
cd reel-shark
pnpm install --frozen-lockfile
pnpm build
```

Set a persistent workspace **in every terminal** that runs the editor. In PowerShell use `$env:VIDEO_EDITOR_WORKSPACE = Join-Path $PWD '.media'`. In Bash or Zsh use `export VIDEO_EDITOR_WORKSPACE="$PWD/.media"`.

```sh
pnpm start doctor
pnpm start ui
```

Open the loopback URL the editor prints. Use **Browse…** to copy a recording into the workspace. Add it to the timeline, preview a cut and export to a fresh filename. [Walk through the first edit](docs/using-the-editor.md).

## Edit from the command line

With the workspace set as above, put a copy of a video named `recording.mp4` in `.media/`. Run these commands in a new workspace. The first command initializes the main timeline.

```sh
pnpm start timeline new --width 1920 --height 1080 --fps 30
pnpm start timeline add-media .media/recording.mp4
pnpm start timeline show
pnpm start timeline frame 1 .media/review.jpg
pnpm start timeline export .media/first-cut.mp4
```

Use `pnpm start timeline --help` for operations and options. The help text uses the package command name `reel-shark`. In a source checkout, use `pnpm start` in its place.

## Connect an agent

The plugin supplies 11 editing skills. The local Model Context Protocol (MCP) server supplies 13 tools. **Install both** using the same checkout and media workspace.

| Host | Setup | First request |
| --- | --- | --- |
| Codex | [Register MCP and install the plugin](docs/install.md#codex) | `$reel-shark` Check my setup and list the current timelines without making changes. |
| Claude Code | [Register MCP and install the plugin](docs/install.md#claude-code) | `/reel-shark:reel-shark` Check my setup and show the current timeline. |

For a GitHub marketplace install in Claude Code after setting up MCP, use `/plugin install reel-shark --marketplace luka-duj/reel-shark` on clients that support one-step installation. The local installation below the [Claude Code heading](docs/install.md#claude-code) keeps the plugin and editor together.

## What stays local

FFmpeg, transcription and optional face detection run on your machine. The agent can receive metadata such as filenames, timeline structure, timings and diagnostics. Frame and transcript sharing through MCP starts off. Your agent provider can process prompts and tool results, and separate shell or file permissions can expose additional data. Read [privacy and safe use](SECURITY.md) before connecting sensitive projects.

## Inside the editor

The React browser, TypeScript CLI and stdio MCP server use the same timeline operations. Zod validates requests. FFmpeg renders the edit and ffprobe checks the output. The agent can suggest choices, but you review the source, approve the cut and decide where to publish.

- [Libraries, system requirements, optional models, updates and troubleshooting](docs/install.md)
- [Tool catalog, JSON examples and privacy controls](docs/codex-mcp.md#tool-reference)
- [Compare the shortlist algorithms](docs/editorial-evaluation.md)
- [Development, testing and contributions](CONTRIBUTING.md)

## License

ReelShark software is licensed under [GPL-3.0-only](LICENSE). See [third-party notices](THIRD-PARTY-NOTICES.md) for the original MakeMyClip and Chopify MIT notices. **Bro Shark artwork and branding are reserved** and excluded from the software license. See [brand terms](BRANDING.md).
