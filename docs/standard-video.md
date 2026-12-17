# Standard 16:9 video

Ask Codex or Claude Code to “Edit the whole tutorial as a standard 16:9 video. Keep the slides visible, clean up the dialogue, add captions and export a widescreen MP4 with a cover.” For both formats, try “Keep the complete interview in 16:9 and make two separate 9:16 Shorts from it.”

The **Standard 16:9** profile ID is `standard-landscape`. Applying it sets 1920 × 1080 at 30 fps and a −14 LUFS target. It has no Shorts duration limit. You can also deliver an existing 16:9 canvas at its own size and frame rate. Choosing the profile at export validates the current picture without resizing it. Delivery includes progressive BT.709 video, square pixels, 48 kHz audio, a verification report and a JPEG when you save a cover frame.

## Choose a starting point

| What you have | Browser | Agent |
|---|---|---|
| A recording or trimmed source clip | Select the media clip, choose **New draft → Standard · 16:9 → Use full clip in 16:9** | Use `production` with `selection.unit` set to `clip` |
| A highlight | Select **Standard · 16:9**, then **Show transcript** and keep a candidate or select words | Use `timeline_candidates` and `make_short`, both with `aspect: "16:9"` |
| An existing edited sequence | Choose **Video finishing → Standard 16:9 → Apply format** | Use `timeline_edit` with `apply_social_profile` on the intended timeline |
| Several recordings | Review each source and the assembled timeline in the browser | Use `production` with a range for each shot, in playback order |

**Full clip** keeps the selected source span, including silence, without requiring Whisper. It creates a new named timeline with the full picture and uses available stored transcripts to generate captions. The source remains editable. This is a new assembly from media, so separate tracks, clip effects, transitions and manually edited titles or captions stay on the original timeline. For an existing cut with those elements, apply the profile directly and recheck framing, titles and captions. Format changes can be undone.

Choosing a format and choosing a duration are independent. Standard video can be a short excerpt or an entire recording. The Shorts workflow still defaults to 9:16. A call to `make_short` with `aspect: "16:9"` keeps the source canvas's short side and frame rate. Apply the preset for a 1080p30 master. Discovery and speech evidence windows run up to 180 seconds. Use chapters, full clips or explicit time ranges for longer edits.

## Assemble with MCP or the CLI

Read `timeline_show` first. Substitute the current timeline, revision and clip ID below. The example creates a separate draft from the entire selected clip. For a time range use `{"unit":"seconds","from":15,"to":315}` in source timeline seconds. For a transcript range include the reviewed transcript ID and word indices.

```json
{
  "action": "preview_assembly",
  "timeline": "tutorial-wide",
  "aspect": "16:9",
  "fit": "contain",
  "ranges": [
    { "timeline": "main", "expectedRevision": 1, "clipId": "recording", "selection": { "unit": "clip" } }
  ]
}
```

Pass this object as the `request` argument of `production`. For the CLI, save it in the default media workspace as `.media/wide.json` and run `node dist/cli.js timeline production .media/wide.json` from the repository root. Inspect the reported ranges, duration and warnings. Change the action to `assemble` and repeat to create the timeline. Omit launch labels and ad variants for ordinary videos. To assemble several shots, supply up to 24 ranges per request.

To format an existing edit, pass these arguments to `timeline_edit` with the correct revision.

```json
{
  "timeline": "tutorial-wide",
  "expectedRevision": 1,
  "verbs": [
    { "verb": "apply_social_profile", "profile": "standard-landscape" },
    { "verb": "set_cover", "atSec": 1 }
  ]
}
```

## Finish and deliver

1. Start with **Keep full picture** for slides or portrait footage. **Fill 16:9** crops to the canvas. For local face analysis use `timeline_suggest_reframe` with `aspect: "16:9"` or `node dist/cli.js timeline suggest-frame recording --from 0 --to 20 --aspect 16:9`. Inspect the proposed x and y before cropping. Use short windows around speaker changes. Low-confidence suggestions preserve the full picture.
2. Apply the usual dialogue, music, graphics, chapter review and [shot controls](production-workbench.md#review-shots-before-export). Widescreen title guides reserve 5% at the sides and top and 8% at the bottom. These are editor estimates. Check captions and important controls across the whole cut.
3. In **Video finishing**, save a cover and check the crop. For a tracked project set `brief.profile` to `standard-landscape` on creation. Assign `handoff.profile` for variants that use another destination. Track and approve the exact revision of each draft independently. Use `production export` for recorded delivery.
4. For a standalone timeline use `timeline_export` with the reviewed revision, profile, fresh output path and subtitle mode. Use `burn` for MP4 alone, including videos without speech. Both `srt` and `both` require reviewed caption cues. For example, after checking revision 2 use the following command.

```powershell
node dist/cli.js timeline export .media/tutorial-wide.mp4 --timeline tutorial-wide --revision 2 --profile standard-landscape --subtitles burn
```

Inspect the MP4, audio, runtime, sidecars and manifest. Review long edits in sections and allow enough time for rendering and full-file verification. When using an MCP client with a short timeout, extend it for the render or use the CLI. Keep separate timelines for vertical and landscape outputs.

## Verify the installation

Follow the [plugin update instructions](social-shorts.md#install-or-update) for ReelShark 0.7.0. After building, `node scripts/smoke-landscape.mjs --long` exercises a 185-second synthetic recording through the actual stdio MCP server. It verifies all 5,550 frames, audio duration, cover and source revision. Omit `--long` for a five-second test. The existing `node scripts/smoke.mjs` checks vertical delivery. Test outputs stay under `.test-workspace/`.
