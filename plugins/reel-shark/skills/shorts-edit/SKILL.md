---
name: shorts-edit
description: Assemble editable 16:9 or vertical drafts in ReelShark. Use for full-length videos, highlights, pacing, framing, panels and dialogue-first mixes.
---

# Shorts Edit

For a [standard video](../reel-shark/references/standard-video.md), use the full-clip or reviewed-range workflow below as appropriate. Keep a single continuous timeline for a full edit. Apply the landscape format before captions and graphics. Use the existing timeline to retain other tracks and prior edits.

1. For separate highlights, make each chosen moment into a fresh named draft. Use `timeline_edit` with `make_short`, including `source`, the discovered `sourceRevision`, the requested `aspect` and exact reviewed `ranges` with `transcriptId`. Enable speech captions when appropriate. For complete media clips or time-only visual moments use `production assemble` with `clip` or `seconds` selections. Check the mapping between source-file times and the displayed timeline. Refresh the selection on stale source errors. Guard draft edits with `expectedRevision`. [Draft tool recipe](../reel-shark/references/tool-recipe.md#create-a-reversible-draft)
2. Make the opening legible quickly and reveal the payoff before ending. Keep the setup needed for the story. Remove redundant takes, long dead air and filler when it improves pace. Preserve breaths, useful pauses and complete sentence boundaries. If combining ranges, listen across each join and check chronology and qualifiers. Use B-roll, text, punch-ins or transitions where they clarify an idea or cover a distracting cut. Check that illustrations or demonstrative footage match the narration.
3. Give consequential shots a purpose. Use `set_shot` to mark speaker, proof, reaction, context, bridge, or close and record what the viewer needs to see. Choose the simplest treatment that makes the purpose clear. Use `set_panels` when both views contribute distinct information at the same instant. Check actual crop dimensions before enlarging a wide or low-resolution source. Try a full picture or inset when a vertical fill softens a face, slide, or demo.
4. Keep dialogue intelligible through the cut. Listen at hard edges flagged by `timeline_check`. Use a music bed or ducking only when it serves the brief and the music is authorized for the intended use. Treat −14 LUFS as an editor preset unless the brief sets another target. Review peak, clarity and actual measured loudness at export. [Finishing tools](https://github.com/luka-duj/reel-shark/blob/main/docs/codex-mcp.md#finish-a-short)

Return the draft ID, revision, source ranges, aspect and unresolved edit decisions. Apply confirmed text corrections with [Shorts Subtitles](../shorts-subtitles/SKILL.md) after the main cut and caption generation. Keep optional variants tied to the same source claims.

Use native `split` and `set_framing` or `set_panels` to time a visual change while retaining contiguous source dialogue. Preview that seam and listen across true dialogue joins. Apply the destination format with `apply_social_profile` and finish editable graphics with [Shorts Branding](../shorts-branding/SKILL.md).

Use `production assemble` for a cut across recordings or when individual shots need different crops. Compare tight vertical framing with `contain`, optional blurred fill, or a separately composed wide cut when the original shot contains visual proof or multiple speakers. Give the reviewer one editable sample before building variants or a batch.

When two cameras captured the same action, verify the sync from a shared audio or visual marker. Split at the desired picture changes and apply `set_picture_source` to the alternate shot so the primary dialogue and captions continue. Check alignment near both ends of the shot, especially when recordings have a different cadence.

For a decision that could change the story or picture, show one short editable sample with the relevant beats and the complete ending. Use bounded playback around a cut before rendering a full draft. Compare camera color at the same event time. Prefer picture-only motion or fades for a visual change across continuous speech. [Shot review and finishing recipes](../reel-shark/references/production-recipes.md#shot-review-and-finishing)
