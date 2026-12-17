---
name: shorts-export
description: Review and export standard 16:9 videos or Shorts in ReelShark. Use for preview, cut and subtitle QA, revision-guarded MP4 and cover export, or an editable timeline handoff.
---

# Shorts Export

For a [standard 16:9 delivery](../reel-shark/references/standard-video.md) use `standard-landscape`, check the full runtime, widescreen safe area and JPEG cover, and inspect chapter joins. Use `subtitles: "burn"` when there are no caption cues.

1. Open the intended draft with `timeline_show`. Capture its `rev` and check for export blockers. Confirm the destination, aspect and any hard duration constraint. When a named destination has a required upload spec, verify the current requirements for the applicable placement, account and paid or organic use.
2. Review the opening, changed picture and audio joins, corrected cues, and the complete payoff through the last frame. Use `production quality` to locate large crops and `review_preview` to play specific beats or the full ending with the draft mix. Listen for a clipped word, a missing reaction that supplies the payoff, or a music tail that competes with the close. Use `timeline_check` for cut edges. Confirm captions and visual proof at phone size with sound and muted. Report any playback a reviewer still needs to perform. [Shot review and finishing recipes](../reel-shark/references/production-recipes.md#shot-review-and-finishing)
3. Read `timeline_social_profiles` and select the catalog ID. Call `timeline_export` with the reviewed `expectedRevision`, `profile`, `subtitles` mode and a fresh workspace-relative path. Verify actual dimensions, duration, cadence, streams, sync, loudness and the reported profile revision. If the timeline changed, review the affected beats and cues before exporting again. [Export tool recipe](../reel-shark/references/tool-recipe.md#review-and-deliver)
4. Check the returned cover JPEG or saved in-video cover time, as specified by the destination. Use `format: "srt"` for a standalone subtitle export. Keep the SRT with the matching MP4 when handing off both. For an editable handoff, use the receiving editor's supported format and confirm access to source media.

Deliver the reviewed revision, timeline ID, source spans, MP4 and verification report paths, any requested cover or sidecars, and outstanding playback or delivery checks. Keep the report associated with the exact render.
