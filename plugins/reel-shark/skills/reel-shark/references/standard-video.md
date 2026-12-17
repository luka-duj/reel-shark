# Standard 16:9 video

Treat aspect and duration as independent choices. Keep a complete interview, tutorial or recording intact unless the user requests changes. For a landscape highlight use the intended excerpt. For both formats keep distinct timelines, approvals and filenames.

1. Inspect `timeline_show` for source clip IDs, edits and revision. For new production projects set `brief.profile` to `standard-landscape`. Keep source rights and editorial checks in place.
2. **Existing edit**. To retain an edited sequence, use `timeline_edit` on the intended timeline with `expectedRevision` and `{"verb":"apply_social_profile","profile":"standard-landscape"}`. Review clip-level crops and the positions of existing titles and captions. This sets a 1920 × 1080 canvas at 30 fps. For an already suitable 16:9 master at another resolution or cadence, keep the canvas and pass the profile at delivery.
3. **Full source span**. Use the following `production` call with the actual IDs and revision. It works without a transcript and retains the clip's in and out points, including pauses. It assembles a new cut from source media. Other tracks, manual captions, effects and transitions belong to the existing edit. Repeat the range object for more clips in playback order. Preview first, inspect warnings and then use `assemble` with a fresh name. Set `captions` to false if they are unwanted. When needed, transcribe and use `caption_speech` on the draft.
4. **Highlights**. Use `timeline_candidates` with `aspect: "16:9"` to carry widescreen framing to browser review. Pass the selected ranges to `make_short` with explicit `aspect: "16:9"`, source, sourceRevision and transcript IDs. For a longer story use `production chapters` or reviewed seconds and word ranges. Candidate and evidence windows are bounded review tools.
5. Start with `contain` for slides and portrait footage. Use `timeline_suggest_reframe` with `aspect: "16:9"` for a selected shot. Review both x and y before applying a crop. Review readability, chapter changes, joins, audio, caption timing and the entire ending in the target format. Use several bounded playback windows for a long timeline.
6. Confirm `timeline_social_profiles` with `profile: "standard-landscape"`. Check the 16:9 guide, save a representative cover frame and export the reviewed revision with that profile. Use `subtitles: "both"` for reviewed captions and an SRT or `"burn"` when there are no cues. For tracked projects use `track_draft` with matching `handoff.profile`, reviewer approval and `production export`. Verify actual dimensions, duration, audio, manifest and requested sidecars.

```json
{
  "request": {
    "action": "preview_assembly",
    "timeline": "tutorial-wide",
    "aspect": "16:9",
    "fit": "contain",
    "ranges": [
      { "timeline": "main", "clipId": "recording", "expectedRevision": 1, "selection": { "unit": "clip" } }
    ]
  }
}
```

If shortening, branding or platform packaging was not requested, leave those decisions with the user. For a long video with no delivery limit, skip launch pacing and ad presets.
