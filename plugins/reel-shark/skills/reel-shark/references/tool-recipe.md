# ReelShark tool recipe

Use this example when wiring the shortlist into the editor. Replace example IDs and indices with the current tool results.

## Find candidates and open review

Call `timeline_show` to get the clip IDs and existing timeline names. Then call `timeline_candidates` with a clip ID and, for example, `minSec: 20`, `maxSec: 45`, `limit: 5`, and `ranking: "editorial"`. With short source material, adjust the search window to the available span. Read `revision`, `coverage`, `reviewPath`, and `candidates`. Use `startSec` and `endSec` to audition and request framing suggestions. The `range` contains source-word indices, which are separate from timeline seconds.

## Create a reversible draft

Send the following arguments to `timeline_edit`. For a reordered draft, pass ranges in playback order and review each join. Use a simple lower-case name with words separated by hyphens.

```json
{
  "timeline": "onboarding-review-1",
  "verbs": [
    {
      "verb": "make_short",
      "source": "main",
      "sourceRevision": 4,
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
      "captions": true,
      "targetLufs": -14
    }
  ]
}
```

Use a named destination distinct from the source and from `main`. For a speech-free edit made from time ranges, use `add_media` with the original workspace path, then `trim` using source-file time, and `reframe` on the named destination. Check the source-to-timeline time mapping if the recording was already trimmed or split. `-14` LUFS is the editor's social preset. For a speech edit, inspect the `make_short` warnings and audition any mid-sentence boundary. For later fixes use the draft revision, and call `timeline_show` again to get the new revision.

## Correct subtitles

Map the verified source-time corrections to the visible cues on the named draft. Use local playback and the caption inspector, or read the cue IDs and timing from `timeline_show`. Match repeated phrases by time and source word range when available. Edit only the intended text cues. For example, send this to `timeline_edit` after checking the draft's current revision.

```json
{
  "timeline": "onboarding-review-1",
  "expectedRevision": 5,
  "verbs": [
    {
      "verb": "correct_caption",
      "clipId": "subtitle-cue-id-from-draft",
      "text": "The pilot starts on 15 June."
    }
  ]
}
```

`correct_caption` saves confirmed wording and accepts optional `startSec` and `durationSec`. Replay adjacent cues after a timing change. Use `timeline_transcript_suggestion` for fresh recognition of a bounded passage when media context is enabled, or **Recheck speech** in the local editor. Regeneration retains uniquely matched corrections and reports conflicts on the existing track. Export the newly reviewed revision.

## Review and deliver

- Check the first caption at phone size, framing at a representative point for each shot, and the final words and frame. On screen shares, check the exact UI region the narration refers to. On interviews, check every speaker change for cropped faces and crosstalk.
- For an MP4, call `timeline_check`, then pass the reviewed `rev` to `timeline_export` as `expectedRevision`. Use a `profile` from `timeline_social_profiles` and `subtitles` mode `burn`, `srt`, or `both`. Read the verification report and inspect any destination or caption warnings.
- Save a cover with `set_cover`. The destination export returns a frame time for YouTube Shorts and TikTok, and a JPEG for Reels, LinkedIn and Shared Vertical when a cover is saved. Review the crop in the editor and on the target app before posting.
- Deliver existing output paths and draft IDs. For public copy, use the verified opening and payoff as evidence. Include a short title, post text and cover line only as useful for the requested destination.
