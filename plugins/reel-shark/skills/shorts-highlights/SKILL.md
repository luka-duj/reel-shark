---
name: shorts-highlights
description: Find and shortlist distinct, self-contained moments in long recordings using the ReelShark. Use to rank excerpts, review context, or hand off exact edit ranges without creating or exporting drafts.
---

# Shorts Highlights

For landscape highlights, set "aspect" to "16:9" in timeline_candidates and carry the aspect to the draft. For an entire recording, use the [standard video workflow](../reel-shark/references/standard-video.md) without shortening it.

1. Read the source timeline with `timeline_show`. Call `timeline_candidates` for relevant clip IDs with the brief's duration window and language. Use `query` for a topic and `scenes` when cuts may help. Keep the candidate's exact `range`, source timeline ID and response `revision` together. Report analysis coverage and the `reviewPath` on the confirmed local editor origin. [Candidate tool recipe](../reel-shark/references/tool-recipe.md#find-candidates-and-open-review)
2. Audition each promising excerpt with the preceding question or setup and the following sentence. When available, consider transcript meaning, clarity of speech, visual proof, and scene changes together. Check the subject and qualifiers, whether a statement refers to something earlier, and whether the ending delivers what the opening promises. Reject or extend excerpts that would reverse a claim, detach an example from its caveat, or miss essential visual proof.
3. Order the eligible moments by audience fit, opening clarity, strength of the payoff, recording quality, and effort to finish. Use the editor score to prioritize auditions. Treat it as a ranking signal that needs editorial judgment. Cluster overlapping excerpts and clips that repeat the same idea. Choose a set with distinct takeaways, even when the moments come from the same section. A contiguous passage usually makes the speaker's meaning easiest to preserve.
4. Keep `includeExcerpts` off unless the operator enabled media context and text is useful. With sharing off, use the local review queue and describe candidates by time, coverage, and review cues. Mark editorial judgments pending if nobody auditioned the excerpt. If the speech shortlist is thin, try source-language search terms or change the search window. For speech-free footage, use locally reviewed time ranges, scene cues, and the user's markers. Describe which signals were available.

Return the shortlist with exact source and edit ranges, the target viewer and destination, the verified hook, proof and payoff when known, and the review status. Identify the timestamp where the proof appears and any setup the draft needs to retain. Flag crosstalk, a weak crop, or dependence on surrounding context. Report a smaller set when fewer excerpts meet the brief.
