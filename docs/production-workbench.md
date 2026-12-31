# Long-form to shorts production workbench

## What the editor can do

| Brief area | Available workflow |
|---|---|
| Import and organize | Import a batch of local video or audio files into named source timelines. Record an origin, rights notes, language, and campaign brief. Run bounded discovery jobs with per-source results and resumable source caching. |
| Understand the source | Search transcript terms, review a passage with context, suggest chapters from topic shifts and speech gaps, correct source words, import RTTM turns, and map speaker labels. |
| Select clips | Use brief-specific ranking, source evidence, candidate review, and a sample checkpoint. Assemble selected or manual ranges across recordings. |
| Edit and reframe | Use a separate portrait or wide draft, change fit and zoom per shot, use blurred fill for a full-picture crop, and use an aligned alternate picture while retaining the primary dialogue. |
| Captions and accessibility | Correct timing and words, add reviewed speaker labels, check reading speed, overlap, size, contrast, and safe area. Supply reviewed translations as revision-bound SRTs. |
| Branding | Apply approved workspace PNGs and a brand kit. Keep title, callout and outro timing editable. |
| Finish | Apply reversible dialogue cleanup, a ducked music bed, and timed sound effects. Check loudness, picture darkness, silence, caption warnings and upscaling. |
| Review and collaborate | Record timestamped notes, approve a sample direction and then approve delivery for a particular draft revision. Track export history. |
| Deliver | Export approved MP4, SRT, and destination cover at the reviewed revision. Record titles, copy, visual description, and intended publication time. |
| Learn | Record supplied metrics and compare rows by destination, surface, and observation window. Ask Codex to select a single follow-up test. |
| Reliability | Keep source and draft revisions, immutable source media, reversible composition edits, and input checks at delivery. Local browser review works with agent media context off. |

## Run a production

For [standard video](standard-video.md), use `standard-landscape` on the project brief and `aspect: "16:9"` in assembly. Use `selection: {"unit":"clip"}` for each full clip in the sequence. A widescreen draft tracked alongside vertical edits gets its own landscape delivery profile unless a handoff already specifies another destination. Review each format at its own approved revision.

1. Define who should watch and what the clip should deliver. Our first editorial mix is practical takeaways and strong story moments. Ask the user about a crop or a framing decision when an answer could change what the clip communicates.
2. Register local sources, run discovery, and use the exact word and time ranges to prepare a small shortlist. Compare the opening, needed setup, proof, and ending. Review nearby speech and the shot that carries the evidence.
3. Use `production assemble` for one sample. Frame every shot for its canvas. If the vertical crop hides the evidence, compare a contained crop with blur or prepare the same cut at 16:9. The reviewer's decision on that sample authorizes the project batch. [Copyable MCP requests](../plugins/reel-shark/skills/reel-shark/references/production-recipes.md)
4. Finish the approved direction with dialogue cleanup, music, cues, and the brand kit. Review the real source and muted phone-sized output. Confirm captions and inspect unresolved findings. Use separate review passes for changed captions, major crops, or destinations.
5. Approve an exact revision in **Production project** in the local browser. When approving from the CLI, send an `approve` request with `timeline production request.json --reviewer`. The project export checks rights, open comments, revision, and file identity. Legacy timeline export remains available for ordinary editing and review renders.

## Preview a launch cut

See [Product launch videos](launch-videos.md) for a 30-second version, animated focus and brand kit instructions.

Ask Codex to “Preview a launch cut from my selected ranges. Show me the hook, demo, difference and close with their timings before creating a draft.”

The `production` tool accepts the following as its `request`. For the CLI, save the object in the default media workspace and run `node dist/cli.js timeline production .media/launch.json` from the repository root. Replace the example source, clip, revision and times with your own.

```json
{
  "action": "preview_assembly",
  "timeline": "launch-sample",
  "aspect": "16:9",
  "ranges": [
    { "timeline": "walkthrough", "expectedRevision": 1, "clipId": "recording", "launchBeat": "hook", "selection": { "unit": "seconds", "from": 0, "to": 6 } },
    { "timeline": "walkthrough", "expectedRevision": 1, "clipId": "recording", "launchBeat": "demo", "selection": { "unit": "seconds", "from": 10, "to": 46 } },
    { "timeline": "walkthrough", "expectedRevision": 1, "clipId": "recording", "launchBeat": "difference", "selection": { "unit": "seconds", "from": 50, "to": 70 } },
    { "timeline": "walkthrough", "expectedRevision": 1, "clipId": "recording", "launchBeat": "close", "selection": { "unit": "seconds", "from": 74, "to": 86 } }
  ]
}
```

This gives a 74-second timing report without creating a timeline or rendering video. Read `launch.sections` for the cut boundaries and `launch.notes` for suggestions. Use the hook to show a problem, demonstrate the outcome, explain why the product stands out, then give one next step. The [launch-video skill](https://github.com/Ameliawampler/launch-video-skill/blob/main/SKILL.md) inspired the pacing checks. They assume a 60–95 second launch with up to eight seconds for the hook and 10–15 for the close.

Label every range or omit all labels for a general preview. Adjacent ranges with the same label form one section. The checks use your labels and timing only. They never reorder shots or block assembly for pacing. Change the action to `assemble` with a fresh draft name to create the edit. The report describes that request and does not update after later edits.

## Review shots before export

Use the shot's purpose to decide what to see. In an interview, one angle can carry the speaker and another the listener's reaction. For a tutorial, use the speaker for the explanation and a legible screen or insert for the proof. A shot can be marked speaker, proof, reaction, context, bridge, or close. Include the complete payoff and any meaningful reaction in the same sample review as the key framing choices.

- In **Shot purpose, motion and color**, set an inset window or an eased crop. A smaller window preserves detail when filling portrait would magnify a wide source. In **Production project**, **Check current draft** estimates source, crop and displayed dimensions for the window or each pane. A scale above 1× means enlargement. Inspect the shot at delivery size if important content is soft.
- Use **Alternate camera** to align a second recording to the primary shot. Compare synchronized cameras before and after the shared grade on a moment where both see comparable subjects. Judge bright detail, midtones and faces. The current controls adjust brightness, contrast, saturation, warmth and tint by source within the timeline. Use a clip adjustment if one shot has different lighting.
- Set a picture fade out and in on adjacent shots for a dip over the existing cut. Motion and dips change picture while preserving the original dialogue and caption clock. Keep standard overlapping transitions for treatments that intentionally blend sound and shorten the joined picture.
- Use **Play around cut** or **Play ending** to review bounded sections against the current revision. Preview rendering reuses identical windows when the inputs and render operations match, including after note-only edits. Final export adds the delivery loudness pass and verification. Retimed footage and overlapping transitions use full timeline playback.

The TypeScript timeline and production schema handle placement, review data and timing. FFmpeg handles scale, crop, color balance, HDR conversion, fades, compositing and audio. Keep optional YuNet crop suggestions and whisper.cpp recognition as evidence for the edit. Reviewers decide what makes the point legible, whether cameras match well enough, and whether the ending lands. [FFmpeg filters](https://ffmpeg.org/ffmpeg-filters.html) · [MCP and CLI examples](../plugins/reel-shark/skills/reel-shark/references/production-recipes.md#shot-review-and-finishing)

## What may be missing or uncertain

The built-in selection scores are deterministic editorial signals. Codex reasons over the brief and available media evidence. Final judgment depends on someone confirming phrasing, pronunciation, visual proof, and intended audience.
