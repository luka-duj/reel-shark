# Using Codex with the editor

For a guided installation, [ask your assistant to set up ReelShark](easy-install.md).

The local MCP server exposes timeline and media tools to Codex through standard input and output. Codex can inspect a timeline, choose edit operations, and ask the editor to export. The editor reads the workspace and runs FFmpeg or optional analysis tools on the machine. You can open the same timelines in the browser to review the result.

## Compare the active workspace

Use **Copy path** in the browser header and pass the absolute path as `expectedWorkspace` to the MCP `doctor` tool. A mismatch fails the workspace check without switching folders. [How to reconnect](first-export.md#first-edit-controls)

## Register the server

Build the editor and set up the [media workspace](using-the-editor.md#set-up-the-workspace) first. Use either the repository's [example project configuration](../.codex/config.example.toml) with the absolute paths for your checkout, or register the server in your user configuration. Use the same workspace path as the browser.

Run this user-level example from the repository root in PowerShell. Add another `--env "NAME=value"` before `--` for each tool or model override your MCP process needs. In a project configuration, the example file sets a 30-minute tool timeout. When using user-level registration, set `tool_timeout_sec = 1800` for the server in Codex configuration if lengthy exports need it.

```powershell
$entry = Join-Path (Get-Location) 'dist/cli.js'
$workspace = Join-Path (Get-Location) '.media'
$serverArgs = @('mcp', 'add', 'reel_shark',
  '--env', "VIDEO_EDITOR_WORKSPACE=$workspace",
  '--env', 'VIDEO_EDITOR_MCP_MEDIA_CONTEXT=0',
  '--', 'node', $entry, 'mcp')
codex @serverArgs
codex mcp get reel_shark
```

For example, set `MAKEMYCLIP_FFMPEG_PATH` when FFmpeg is outside the Codex process's PATH. Add `MAKEMYCLIP_WHISPER_PATH` and `MAKEMYCLIP_WHISPER_MODEL` for transcription, and `VIDEO_EDITOR_PYTHON` and `VIDEO_EDITOR_YUNET_MODEL` for the optional face detector. Start a fresh Codex session after changing the MCP configuration. Ask Codex to run the editor's `doctor` and show `main` to check the connection. For repeatable verification, run `node scripts/verify-native-mcp.mjs` after building. [Codex MCP setup](https://developers.openai.com/codex/mcp) · [Project skill](../.agents/skills/video-editor/SKILL.md)

When updating an existing checkout, rebuild `dist/cli.js`. A registration that already points at that file can keep its workspace and tool settings. Open a fresh Codex chat and check that `production` returns the project list with `{"request":{"action":"list"}}`.

## Ask for a first edit

Place a recording in the configured media workspace as `recording.mp4`. Open the browser editor for that same workspace and start a fresh Codex session. You can give Codex this brief.

> Use the `reel_shark` tools. Inspect the main timeline and add `recording.mp4` if it is empty. Find five self-contained 20–45 second moments about onboarding and give me the local review link. I want to audition them and keep three distinct drafts before export.

If topic matching returns too few candidates, try terms from the recording or review the transcript in the browser and choose the range there. After checking the crop, captions, and content, ask Codex to export the chosen timeline by name, or click **Export** in the browser. Ask for a new filename on each final revision.

## Tool reference

The timeline tools use `main` by default. Pass the timeline ID for a named short. Times are in seconds. Use workspace-relative paths for media and outputs when invoking tools.

| Tool | Purpose and inputs |
| --- | --- |
| `doctor` | Check available binaries and workspace setup. |
| `production` | Run project, source evidence, assembly, review, quality, and delivery actions. `quality` includes shot geometry, `review_preview` produces a short local playback, and `camera_compare` compares aligned pictures when media sharing allows images. Pass one `request` object. [Production recipes](../plugins/reel-shark/skills/reel-shark/references/production-recipes.md) |
| `timeline_show` | Read canvas, clips, revision, and export blockers. Opt in to media context to get a frame with `atSec`. |
| `timeline_check` | Check hard cuts for loud edges. A contact sheet requires media context. |
| `timeline_edit` | Apply an ordered list of `verbs` as one undoable edit. Pass `expectedRevision` to guard an edit based on a prior read of the target timeline. |
| `timeline_candidates` | Find local speech ranges for a `clipId`. Accepts `minSec`, `maxSec`, `limit`, `query`, `language`, `scenes`, and `ranking`. Set `aspect` to `16:9` for a widescreen review queue. Returns analysis coverage, candidate IDs, reason codes and a `reviewPath`. Request `includeExcerpts` only with media context enabled. |
| `timeline_suggest_reframe` | Return fit, x, y and confidence for the selected source span and target aspect. Defaults to 9:16. |
| `timeline_transcript` | With media context enabled, return words or sentences from local speech recognition. |
| `timeline_transcript_suggestion` | Run local recognition on a bounded passage for comparison, with media context enabled. |
| `timeline_social_profiles` | Read the shared delivery catalog. For [standard video](standard-video.md) use `standard-landscape` and the master inside that profile. The top-level master is the vertical default. |
| `timeline_undo` | Reverse the latest undoable edit of the selected timeline. |
| `timeline_redo` | Reapply the most recently undone edit of the selected timeline. |
| `timeline_export` | Export `mp4`, `srt`, `fcpxml`, `xmeml`, `otio`, or a `cover` JPEG to an optional workspace path. Use `expectedRevision` for the version you reviewed. For MP4, set a `profile` and `subtitles` mode for destination delivery. |

[Tool schemas and responses](../src/mcp/server.ts) · [Edit verbs](../src/timeline/verbs.ts)

## Example tool sequence

1. Call `timeline_show` for `main` and read its revision and media clip ID. If the timeline is empty, send an `add_media` verb with `path: "recording.mp4"` to `timeline_edit`, then read the current state.
2. Call `timeline_candidates` with that clip ID, your duration window, and an optional `query`. Append the returned `reviewPath` to the loopback origin printed by `ui`. A reviewer can play the shortlist with context, extend the opening, tighten the ending, and keep each choice as a draft. For an automated edit, pass the range with its `transcriptId` and the response revision as `sourceRevision`.
3. Use `timeline_edit` to create the short. This sample JSON shows the shape of the arguments. Substitute the current candidate's actual values. The target is a new timeline named `onboarding-1` and the selected words come from `main`.

```json
{
  "timeline": "onboarding-1",
  "verbs": [
    {
      "verb": "make_short",
      "source": "main",
      "ranges": [
        {
          "clipId": "clip-id-from-candidate",
          "fromIndex": 24,
          "toIndex": 81,
          "transcriptId": "transcript-id-from-candidate"
        }
      ],
      "aspect": "9:16",
      "fit": "contain",
      "captions": true
    }
  ]
}
```

4. Open the short tab in the browser for review. In Codex, call `timeline_show` and `timeline_check` for `onboarding-1`. The latter reports cuts to listen to. If a revision check fails, reload the named timeline and review the current edit before retrying.
5. To export the reviewed short, pass its current revision to `timeline_export` with a fresh workspace-relative output such as `exports/onboarding-1.mp4`. The MP4 response gives you the output path and verification report.

The `make_short` verb also supports multiple selected ranges in the order you want them played. Pick complete sentences for each. You can use `fit: "cover"` and a horizontal `x` from 0 to 1 after inspecting a crop. Short creation can work with media context disabled because local candidate results include the indices needed for the edit.

## Run a production project

Use `production` when several sources, a sample checkpoint, or delivery approvals need to stay with the edit. Start with `create` and `import_sources` or `add_sources`. Then use `discover` and `evidence` to prepare a shortlist and `assemble` for the sample. Use `timeline_edit` for changes to the draft itself. The project keeps the brief, source rights, review notes, approved revisions, and export history.

The reviewer records direction and delivery approvals in **Production project** in the local browser or runs the corresponding CLI request with `--reviewer`. MCP can read approvals and export an already approved revision. `expectedProjectRevision` guards updates to the project record, and `expectedRevision` identifies the named timeline reviewed. Read both before preparing a request. [Production tool recipes](../plugins/reel-shark/skills/reel-shark/references/production-recipes.md) · [Request schema](../src/production/schema.ts)

## Control what enters the agent context

With `VIDEO_EDITOR_MCP_MEDIA_CONTEXT=0` or unset, MCP returns timeline metadata, revisions, cut measurements, and short-candidate indices. Short warnings use a code, one-based range number, and an applicable zero-based word index. You can see the full warning, transcript, and local preview in the browser.

Setting `VIDEO_EDITOR_MCP_MEDIA_CONTEXT=1` allows the connected agent to receive transcript text or images when the corresponding tools request them. Change that setting and restart the session only when you want those details in agent context. FFmpeg and whisper.cpp still run locally. Codex itself runs according to its own client and service configuration. [MCP implementation](../src/mcp/server.ts)

## Make a launch video

Use the [launch workflow](launch-videos.md) for a `production` timing preview, 30-second variant and `timeline_edit` examples. The production request uses normalized source coordinates. Confirm the result with a frame or bounded playback at the new revision.

## Finish a short

Send these example verbs to `timeline_edit` using the draft's timeline ID and current revision. Replace the file path, clip ID, and times with the ones in your draft.

```json
[
  {
    "verb": "set_music",
    "path": "music/bed.wav",
    "mode": "mix",
    "duck": true,
    "gain": 0.22,
    "automation": [{"atSec": 0, "gain": 1}, {"atSec": 12, "gain": 0.7}]
  },
  {
    "verb": "set_panels",
    "clipId": "clip-id",
    "panels": {
      "topShare": 0.56,
      "top": {"fit": "cover", "scale": 1.15, "x": 0.16, "y": 0.5},
      "bottom": {"fit": "contain", "scale": 1, "x": 0.5, "y": 0.5},
      "bottomHoldSec": 23.8
    }
  },
  {"verb": "set_cover", "atSec": 3.2}
]
```

- `set_music` changes the existing bed when you omit `path`. Gain keyframes are timeline seconds and multiply the master `gain`, so lowering that gain lowers the whole bed. Export the mixed revision, then change `mode` to `music-only` and export under a fresh filename. Use `remove: true` to clear the music.
- `set_panels` makes two stacked views of the same source. Set `bottomHoldSec` to a source-file time to keep a slide visible throughout that clip. Use `panels: null` for normal framing.
- `edit_text` can correct a speech caption by clip ID. Source word ranges keep speech captions aligned through trims and splits. Confirm cue corrections in Subtitle review so regeneration can retain matching cues and report conflicts. Use `production` with `source_review` for corrections to the underlying transcription.
- `set_dialogue` applies the Gentle or Noisy room cleanup preset. `put_sound_cue` adds an independently timed effect. `set_picture_source` switches an aligned shot to an alternate picture while retaining the primary audio and caption timing. [Sound and alternate-camera examples](../plugins/reel-shark/skills/reel-shark/references/production-recipes.md)
- `set_shot` sets the purpose, viewport, motion, and picture fades of a clip. `set_camera_grade` applies a reusable grade to its primary or active picture source. Check the draft geometry and play the affected section at the new revision. [Shot review and finishing](../plugins/reel-shark/skills/reel-shark/references/production-recipes.md#shot-review-and-finishing)
- `set_cover` saves a timeline time. Export it with `timeline_export`, `format: "cover"`, the current revision, and a new `.jpg` filename.
