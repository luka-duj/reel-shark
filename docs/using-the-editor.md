# Using the editor

Use the editor to cut a recording, turn selected speech into captioned shorts, and export an MP4 or an editable timeline handoff. The browser, CLI, Codex and Claude Code operate on the same local media workspace.

See [first edit controls](first-export.md#first-edit-controls) for the workspace check, import confirmation and **S** shortcut.

## Set up the workspace

| Requirement | Purpose |
| --- | --- |
| Node.js 24+ and pnpm 11 | Install and build the TypeScript editor and React browser UI. `package.json` pins the pnpm version. |
| FFmpeg and ffprobe | Probe media, build frame previews, analyze audio, render and verify exports. Use a build with `libx264`, AAC encoding, and the `drawtext` filter. |
| Optional whisper.cpp `whisper-cli` and compatible GGML model | Transcribe speech locally for captions, transcript edits, and ranked short suggestions. |
| Optional Python 3.10+, `opencv-python-headless==4.12.0.88`, and the March 2023 YuNet ONNX model | Suggest a crop for the selected aspect from faces detected in sampled frames. Manual framing works without these dependencies. |

From the repository root in PowerShell, install and build once. Set the same absolute workspace in each process that should share a timeline. The workspace holds media and editing data and can live outside the checkout.

```powershell
pnpm install --frozen-lockfile
pnpm build
$env:VIDEO_EDITOR_WORKSPACE = Join-Path (Get-Location) '.media'
New-Item -ItemType Directory -Force $env:VIDEO_EDITOR_WORKSPACE | Out-Null

# Configure any executables or models that need explicit paths on this machine.
# $env:MAKEMYCLIP_FFMPEG_PATH = 'C:\Tools\FFmpeg\bin\ffmpeg.exe'
# $env:MAKEMYCLIP_WHISPER_PATH = 'C:\Tools\whisper\whisper-cli.exe'
# $env:MAKEMYCLIP_WHISPER_MODEL = 'C:\Tools\whisper\ggml-base-q5_1.bin'
# $env:VIDEO_EDITOR_PYTHON = 'C:\Tools\video-env\Scripts\python.exe'
# $env:VIDEO_EDITOR_YUNET_MODEL = 'C:\Tools\face_detection_yunet_2023mar.onnx'

node dist/cli.js doctor
```

Set the optional values in the process that uses the feature. Run `doctor` there to check which tools and models it can find. The browser and the MCP server launch separately, so a change in one process's environment has to be applied to the other as needed. [Third-party tools and model sources](../THIRD-PARTY-NOTICES.md)

## Add your first recording

Copy a recording into the workspace as `.media/recording.mp4`. Start with a new workspace for this example. `timeline new` resets the chosen timeline if it already exists.

```powershell
node dist/cli.js timeline new --width 1920 --height 1080 --fps 30
node dist/cli.js timeline add-media '.media/recording.mp4'
node dist/cli.js ui
```

Open the loopback URL printed by the server, usually `http://127.0.0.1:5573/`. Select the clip in the editable timeline at the bottom. If you use **Browse…** or drag a file onto the import area, the browser copies it under `imports/` and registers it in the session. To place that copy on the editable timeline, pass its path to `timeline add-media` or ask Codex to add it. The **Render queue** above the viewer is for concatenating session outputs.

## Edit and make a short in the browser

For a [full recording or horizontal edit](standard-video.md), select **Standard · 16:9** in the clip inspector. **Use full clip in 16:9** creates a separate draft without requiring a transcript. For an excerpt, follow the steps below with your chosen format.

1. Select the clip and scrub the bottom timeline to inspect frames. Use the clip inspector to trim or split footage or adjust framing. Timeline **Undo** and **Redo** apply to the current timeline. The viewer reports whether the timeline is renderable.
2. Select **Show transcript** to transcribe. Long recordings are indexed in chunks, so a retry can reuse completed sections. To shorten the edit, review the silence and retake suggestions before applying them.
3. Use **Find a topic** and **Play with context** in **Highlights**. The player adds up to two seconds on either side. Use **Extend opening** or **Tighten ending** before playing again, then **Keep as draft** or **Reject**. Keeping a draft leaves the queue open for the next candidate. To select a range word by word, click the first word and Shift-click the last one.
4. Choose **Fill** to crop or **Keep full picture** to preserve the entire source inside the frame. Adjust the horizontal and vertical positions as needed. **Suggest framing** can propose a crop if the optional face detector is configured. Check frames near the beginning, middle, and end, especially around speaker changes.
5. Open a kept draft, or select **Make short from … words** to open a new short immediately. Review crop and timing, then correct the caption text. New speech captions follow their source words through trims and splits. Captions from older timelines and manually placed text keep their assigned timing.
6. Choose **Export** and play back the rendered MP4. **Export all drafts** exports the named timelines together and reports the result for each. To share the clip, use the exported MP4. To continue editing elsewhere, use the export menu to create a project handoff.

## Review and adjust a cut

Use **Previous cut** or **Next cut** beside the time display. With the ruler focused, Page Up and Page Down jump across track boundaries. The arrow keys advance one frame at a time.

For large canvases, select **Proxy preview** under the monitor. This reduces the long edge to 960 pixels for stills and new playback windows. In **Production project**, use **Play around cut** or **Play ending**. The label shows the size of the last rendered window. Clear the checkbox and request playback again to check fine details at full size. Export always uses the original media and project dimensions.

### Move or remove related clips

1. Select a clip, open **Group and ripple**, check the other clips and choose **Group clips**. Set **Group start (s)** and choose **Move group** to keep their offsets together. **Ungroup** separates them. Other inspector edits still affect the selected clip.
2. Lock any tracks that must stay fixed. Select an unlocked clip or group and choose **Preview ripple delete**. Review the intervals and every item marked for removal or movement. Overlapping intervals close once. The music bed stays fixed.
3. **Apply ripple delete** closes those intervals on unlocked tracks. Captions, graphics and sound cues inside the removed intervals disappear. Later ones move earlier. A change to the timeline requires a new preview. **Undo** restores the edit in one step.

Split items crossing the cut first. Include both sides of a transition or remove the transition. Remove speed changes on affected tracks before ripple editing. Check for picture gaps after moving a group. Export requires a continuous picture and supports the attached audio, music and sound cues. Separate audio tracks still prevent export.

### Change framing over time

Select a shot and open **Shot purpose, motion and color**. Enable **Animate the crop**, set the start and end positions, then move inside the shot and choose **Add keyframe at playhead**. Adjust zoom and horizontal or vertical position. Add up to eight intermediate points. Choose smooth or linear movement and **Save shot**. Use **Go to keyframe** to inspect a point. Source times stay attached to the footage, so trimming can leave points outside the visible range.

### Finish a note review

On a tracked draft, use **Next unresolved** or select a timestamp to visit a note. **Resolve** closes it and **Reopen** brings it back for review and clears draft approval. A stale label means the note refers to a different timeline revision. Check the footage again before relying on that timestamp.

Choose **Finish note review** before leaving the draft. The saved count shows how many open notes you did not visit using the note controls during this pass. Visiting and resolving are separate actions. Reloading or changing the timeline revision starts a fresh pass.

## Review a production in the browser

1. Open **Production project** and create a brief with the viewer, outcome, and destination. Register the source timelines and audition a shortlist before choosing a sample. Codex or the CLI can assemble a sample from several named source timelines. [Production workbench](production-workbench.md)
2. In the sample, split at each meaningful picture change and adjust **Framing** per shot. Compare a tighter speaker crop with a full-picture treatment for slides and group shots. For a second camera on the same event, use **Alternate camera** on the selected shot. Enter the alternate source time minus the primary source time at the same moment. Check the alignment at both ends of the shot.
3. Use **Shot purpose, motion and color** to mark what the viewer should see, compare aligned cameras, or add an inset, motion, and picture fades. In **Production project**, **Check current draft** reports the source, crop, and display dimensions. **Play around cut** and **Play ending** let you review the current revision in short windows. [Shot review workflow](production-workbench.md#review-shots-before-export)
4. Use **Subtitle review** to confirm words and timing. For repeated errors in a recording, correct the source transcript before regenerating captions. Use **Sound and background** for dialogue cleanup, sound effects, and blurred fill. Put the approved assets on the graphics track and review their placement with the captions.
5. Approve the sample direction in **Production project** before assembling the batch. After reviewing a draft, resolve its notes, confirm usage rights, and record approval for that revision. Export from the project to keep the media, cover or cover timestamp, subtitle file, and verification report in its delivery history.

## Make and verify a short from the CLI

The commands below assume `recording.mp4` is on the main timeline by itself and has a speech range between 12 and 60 seconds. Use `timeline show` to identify a clip if the timeline contains multiple recordings.

```powershell
$main = node dist/cli.js timeline show | Out-String | ConvertFrom-Json
$clipId = $main.tracks[0].clips[0].id
$result = node dist/cli.js timeline candidates $clipId --min 12 --max 60 --limit 5 |
  Out-String | ConvertFrom-Json
$result.candidates | Format-Table startSec, endSec, score, reasons
```

Review the timings in the browser and choose the candidate you want. The example uses the first candidate after review. Use `--query "your topic"` for local transcript matching or `--scenes` to consider scene boundaries. Try a different duration range or select words manually if there are no suitable suggestions.

```powershell
$range = $result.candidates[0].range
$shortArgs = @('timeline', 'short', 'short-1', $range.clipId, $range.fromIndex, $range.toIndex,
  '--transcript', $range.transcriptId, '--fit', 'contain')
node dist/cli.js @shortArgs --dry-run
node dist/cli.js @shortArgs
node dist/cli.js timeline frame 1 '.media/review.jpg' --timeline short-1
node dist/cli.js timeline check --timeline short-1
node dist/cli.js timeline export '.media/short-1.mp4' --timeline short-1
```

The first `short` command previews the planned edit. The second writes it. The word indices are inclusive and come from the source transcript. Keep the candidate's `transcriptId` with the indices so the editor can reject a stale selection. If you have a short named `short-1` already, choose a new ID. On subsequent MP4 exports, choose a fresh filename. The video and its `short-1.mp4.json` report are siblings.

| Task | Command pattern |
| --- | --- |
| Inspect clip or timeline state | `node dist/cli.js timeline show --timeline short-1` |
| Review potential silence cuts | `node dist/cli.js timeline silence CLIP_ID --sensitivity 0.5 --dry-run` |
| Inspect transcript sentences | `node dist/cli.js timeline transcribe CLIP_ID --sentences` |
| Undo or redo a named timeline edit | `node dist/cli.js timeline undo --timeline short-1` or `node dist/cli.js timeline redo --timeline short-1` |
| Export all short timelines | `node dist/cli.js timeline export --all .media/shorts` |
| Export an editable handoff | `node dist/cli.js timeline export .media/short-1.otio --timeline short-1` |

Read the handoff's returned notes and keep any SRT files alongside it. The project file references media on disk. If you move it to another machine, transfer the referenced media and relink it in the receiving editor. [Handoff formats and limits](how-it-works.md#editable-handoff)

For production finishing from Codex, set the music mode and gain, place any music gain keyframes, adjust the two panes, and save a cover time before exporting. Use a fresh filename for each audio variant and a JPEG filename for the cover. [Finishing with Codex](codex-mcp.md#finish-a-short)

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| The browser displays a different timeline from the CLI or Codex | Check the absolute `VIDEO_EDITOR_WORKSPACE` used by each process and the selected timeline's name. |
| The source appears under **Outputs**, but the editable timeline is empty | Add the source to the timeline through `timeline add-media` or Codex. |
| Transcription is unavailable | Run `doctor` in the relevant process environment. Check the whisper.cpp executable and model paths. |
| Topic search returns no candidates | Try words spoken in the recording, shorten the minimum duration, or make a manual word selection. |
| Framing leaves bars or crops a speaker | Review the shot boundaries. Use **Keep full picture** to preserve the source or adjust **Fill** and the horizontal or vertical position. |
| Export reports a gap, overlap, missing source, or unsupported track | Open the named timeline and check clip positions and source paths. Keep one picture track and put captions on text tracks above it. Use a color clip if you want an intentional blank section. |
| Export reports a file collision | Pick a fresh output filename for the next export. |
