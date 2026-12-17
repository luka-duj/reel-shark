---
name: shorts-subtitles
description: Review Whisper transcripts against the recording and correct subtitle text, timing, and readability on ReelShark drafts. Use for transcription QA, caption fixes, and checking subtitle cues before export.
---

# Shorts Subtitles

## Verify the words

Play the selected source audio alongside its local Whisper transcript. Check the immediate context of the opening and closing words. Prioritize names, brands, numbers, dates, units, negations and overlapping speech. Use spellings supplied by the user when applicable. When appropriate and enabled, `timeline_transcript` can retrieve the relevant words for reference. Establish accuracy through playback or user confirmation. With media sharing off, review in the local browser editor. If no one has heard the passage, flag consequential words for review and omit unverified claims from titles or copy.

Record a source timestamp, confirmed replacement and review status for each issue. Use the source language by default. Keep translation or speaker labels aligned with the user's deliverable and the audio evidence. Preserve the current source word indices and `transcriptId` for cuts. Refresh candidate ranges if retranscription changes the transcript.

## Correct and review subtitles

1. In Video finishing → Subtitle review, audition the selected cue and compare its words and timing. Investigate repeated-transcript warnings against audio. Use **Recheck speech** for a fresh local suggestion. Compare it before copying it into the editable cue. Use **Confirm cue** or the revision-guarded `correct_caption` verb to save approved words and timing. [Subtitle edit recipe](../reel-shark/references/tool-recipe.md#correct-subtitles)
2. Listen for early, late, duplicated or missing cues around cuts. Review muted at phone size for line breaks, contrast, readable dwell time, and placement clear of subjects, UI controls and graphics. Regeneration carries confirmed edits on matching cues and surfaces conflicts. Reconcile unmatched source windows before attempting regeneration again.
3. Return the reviewed revision, confirmed cues and unresolved words or timing conflicts. Coordinate with [Shorts Export](../shorts-export/SKILL.md) to burn captions, deliver an SRT, or export both from the same cues.

Use `production source_review` for upstream source corrections and named RTTM speaker turns. A corrected transcript has a new ID. Recheck evidence before using old word ranges. Use `caption_cues` and `translated_srt` to deliver reviewed translations on the same timeline clock. [Production tool recipes](../reel-shark/references/production-recipes.md)
