# Editorial evaluation

The success measure is the human review time needed to find three distinct shorts worth keeping. Track cold processing time separately. Candidate scores order the shortlist and can be less informative than the playback.

## Run the comparison

1. Use a fresh workspace and import the source. Keep model, language, duration range, and optional analysis settings the same across runs. Save the original tool output and cold processing time.
2. With the established transcript available, run each ranker. Save the coverage, the source revision, and all five candidate IDs and ranges. Track cached run times separately.

```powershell
node dist/cli.js timeline candidates CLIP_ID --min 18 --max 45 --limit 5 --language es --ranking baseline
node dist/cli.js timeline candidates CLIP_ID --min 18 --max 45 --limit 5 --language es --ranking editorial
```

3. Shuffle previews and withhold the ranker, scores and order. The reviewer marks keep or reject, notes crosstalk, and groups accepted clips by idea. Time playback and adjustment to the third distinct keeper, or note that fewer than three were found. Record how many manually initiated renders were needed.
4. Repeat with a second representative recording. Keep the candidate files, transcript and scoring key in the local evaluation workspace.

## Compare optional backends

Chopify supports local keyword and semantic search through Ollama. A fair semantic comparison uses the same transcript, explicit queries, the same time window, and a recorded model and machine. Save the five ranges with model preparation time, cold time and cached time. The editor's current ranker uses local transcript terms and a diversity penalty. [Chopify semantic search](https://github.com/mehbul/chopify#semantic-search-and-optional-local-ai)

The editor can measure overlap from a local RTTM sidecar saved as `analysis/overlap/<media-id>.rttm` inside the workspace. An offline diarizer can produce the sidecar. Match it to the current source, then verify the candidate report says `local-diarization`. Without it, rapid turns and repeated words are marked as review cues. Trial pyannote only when the model is available for local use and the added processing time can be measured against the same review. [pyannote.audio](https://github.com/pyannote/pyannote-audio)
