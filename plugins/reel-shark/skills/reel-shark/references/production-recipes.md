# Production tool recipes

Call MCP `production` with `{ "request": { "action": "…", … } }`. The same request object works through `timeline production request.json`. Read the current project and timeline revisions before writes. Use the browser for local playback, project review, and approval.

## Brief and source evidence

- `create` takes `project`, `title`, and `brief` with `viewer`, `outcome`, `goal`, `profile`, and optional `mustKeep` and `avoid`. Goals include `education-story`, `product`, and `questions`. Pick the goal from the actual brief.
- Use `update_brief` with the current project revision when the viewer, outcome, or editorial constraints change. Review the sample again before continuing the batch.
- `import_sources` takes `project`, `expectedProjectRevision`, and `sources` with `timeline`, `title` and local `path`. It creates a source timeline with the clip ID `recording`. Use `add_sources` for existing `timeline` and `clipId` pairs. Both accept `rights`, `rightsNote`, `origin` and `language`. Register an authorized local copy of cloud or web media.
- `discover` returns candidates grouped by source, exact word ranges, coverage, reason codes, and local review links. Use `only` for the next group or to retry failed sources. A report of fewer candidates is useful when the recording cannot support the requested cut.
- `evidence` takes `timeline`, `expectedRevision`, `clipId`, `transcriptId`, `fromIndex`, and `toIndex`. If media context is enabled, it includes nearby sentences and the selected words. Use the prior question, qualifiers, visible proof and the next line to check meaning. With sharing off, ask for a human judgment from the local review or work from user-provided excerpts.
- `chapters` gives suggested listening sections from the current transcript by speech gaps and topic shifts. Verify the scene or discussion boundary before naming a chapter or cutting on it.
- `source_review` takes `timeline`, `clipId`, `rawTranscriptId` and `expectedReviewRevision` with corrected `words` containing `index` and `text`, optional speaker `names` containing `speaker` and `label`, or `rttm` pointing to an aligned local diarization file. Read the updated transcript ID before assembling or cutting.

## Mixed sources and review

```json
{
  "action": "assemble",
  "project": "workshop",
  "role": "sample",
  "timeline": "workshop-sample-portrait",
  "aspect": "9:16",
  "blurredFill": true,
  "ranges": [
    {"timeline":"talk-wide","expectedRevision":1,"clipId":"recording",
     "selection":{"unit":"seconds","from":15.2,"to":22.7},
     "frame":{"fit":"contain"}},
    {"timeline":"phone-demo","expectedRevision":1,"clipId":"recording",
     "selection":{"unit":"seconds","from":41.2,"to":50.5},
     "frame":{"fit":"cover","scale":1.1,"x":0.65,"y":0.48}}
  ]
}
```

For word cuts, use `selection: { "unit": "words", "from": 12, "to": 49, "transcriptId": "…" }`. Use a fresh timeline and `aspect: "16:9"` to review the wide version. Test the final framing at the opening, the visual proof, and each movement or speaker change. A visible face alone is weak evidence of the active speaker.

To replace a shot's picture while keeping the primary audio, use `timeline_edit` with `{ "verb": "set_picture_source", "clipId": "shot-2", "path": "camera-b.mp4", "offsetSec": 1.24 }`. The offset is the alternate source time minus the primary source time for the same event. Check it at two points and keep the range inside both recordings. Split the shot first when the visual change should cover only part of it.

Use `track_draft` with `expectedProjectRevision` and `expectedRevision` to attach the sample or draft. The reviewer can **Approve sample direction** in the project panel. If the sample changes, review the new direction before assembling the batch. Use `comment` and `resolve_comment` for timestamped issues. Browser approval or an operator-issued CLI request with `--reviewer` records approval for delivery. Choose `decision: "keep"` and verify usage rights for the picture, branding, music, and effects before asking for final approval.

## Sound and graphics

Send these examples through `timeline_edit` as one undoable edit on the current draft. Substitute approved files, cue names and timing.

```json
[
  {"verb":"set_dialogue","preset":"gentle"},
  {"verb":"set_music","path":"audio/approved-bed.wav","gain":0.12,"duck":true},
  {"verb":"put_sound_cue","id":"reveal","path":"audio/approved-chime.wav","startSec":8.4,"durationSec":0.45,"gain":0.18},
  {"verb":"set_background_fill","enabled":true}
]
```

Use `apply_brand_kit` for logos and a closing card. Use `put_graphic` for a title, timed callout or PNG. Listen to the complete mix and check images at phone size. A reviewer can toggle cleanup off to compare the original audio.

## Shot review and finishing

1. Assign a purpose and a short note to consequential shots. Check the `shots` array in `production quality` for source, crop and display sizes and enlargement per axis. Compare sequential cuts and simultaneous panels only when the two layouts give the viewer different information. Keep the scale warning advisory and check whether the essential detail is readable.
2. If a clip uses an aligned alternate picture, use `camera_compare` with the timeline, `expectedRevision`, `clipId`, and a timeline `atSec` inside the shot. Compare the before and after frames at the same action. Judge room midtones, bright surfaces and faces where comparable. `set_camera_grade` applies shared brightness, contrast, saturation, warmth and tint to the selected camera in the timeline. Use `camera: "primary"` to adjust the original recording on an alternate shot. The browser comparison works with agent media sharing off.
3. Apply source-time motion and picture-only fades with `set_shot`. Its `shot` object replaces the existing shot settings as one undoable edit. Preserve fields you still want. Motion fills a single picture window. Use a smaller `viewport` for low-resolution landscape footage when the full-height crop would be too soft. Motion uses the primary source's time even when an alternate provides the picture.

```json
{
  "verb": "set_shot", "clipId": "shot-3",
  "shot": {
    "purpose": "proof", "note": "Keep the settings panel readable",
    "viewport": {"width": 1, "height": 0.45},
    "motion": {"sourceStart": 41.2, "sourceEnd": 44.6,
      "from": {"scale": 1, "x": 0.5, "y": 0.5},
      "to": {"scale": 1.12, "x": 0.62, "y": 0.5}, "ease": "smooth"},
    "dipOutSec": 0.18
  }
}
```

4. Call `review_preview` with `timeline`, `expectedRevision`, `fromSec`, and `toSec` for a window up to 12 seconds. Open its `playback` path on the local editor URL. Use it for picture changes, the full spoken ending, reaction, captions, and music. The preview includes a small lead-in and the draft mix. Full export applies the delivery loudness pass. Legacy speed effects and overlapping transitions use full timeline playback.

## Delivery and learning

- `quality` checks the current draft. Give it the exported MP4 path to inspect the rendered picture and audio as well. Use `timeline_check` for dialogue joins. Treat reading speed, dark frames, and quiet passages as review findings.
- `caption_cues` gives the reviewed timing and, where permitted, cue text. Translate and review every cue. Use `translated_srt` with `language`, `reviewed: true`, `text` in original cue order, `expectedRevision` and a fresh `.srt` path. Inspect timing and readability in the target language.
- `export` uses the project's approved revision and destination, writes verification and subtitles, and records the output in export history. For a different aspect or destination handoff, review the variant separately.
- `track_draft` accepts a `handoff` with destination, title, caption, visual description, and optional ISO publication time. Check platform support for each field. Capture actual results with `record_metrics` and filter comparable rows with `compare` by profile, surface and observation window.
