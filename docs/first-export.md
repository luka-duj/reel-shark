# First export and release priorities

## Try the editor without your own footage

After [setup](../README.md#start-the-editor), open a terminal in the built checkout with FFmpeg and ffprobe on PATH. These checks use generated video and audio. No model or assistant account is needed.

```sh
node scripts/smoke.mjs
node scripts/smoke-landscape.mjs
```

1. Open the first command's printed `export` path. Expect a 1080 × 1920 H.264 file named `review.mp4`. Its adjacent JSON report records the timeline revision and verification results. The script also checks that the original file stayed unchanged.
2. Open `lecture-final.mp4` in the second command's printed workspace. Expect five seconds of 1920 × 1080 video, 150 frames and a JPEG cover. Add `--long` to the second command to exercise 185 seconds.
3. To practice a real edit, use **Browse…** in a separate practice workspace to copy `source fixture.mp4` from the first check. Add it to the timeline if needed, select the clip, move inside it and choose **Split at playhead**. Follow the [first edit guide](using-the-editor.md) to review the result.

Each run leaves a new folder under `.test-workspace/`. An empty studio after the checks is expected. If a render fails, run `pnpm start doctor` in the intended workspace, check that ffprobe runs and confirm the selected FFmpeg build has libx264 and AAC.

For ReelShark, [Studio](../scripts/studio.mjs) defaults to `.media` while the [CLI](../src/workspace.ts) can fall back to a temporary directory. Set `VIDEO_EDITOR_WORKSPACE` to the same absolute folder in both processes and in the agent configuration before editing.

## What to improve before launch

These are proposals. The ranking favors getting a new user from setup to a verified export without losing track of their work. Effort estimates assume reuse of the current editor. We have no first-run user measurements yet.

| Rank | Change and reason | Effort | How to verify |
| --- | --- | --- | --- |
| 1 | **Catch missing export tools early.** [Doctor](../src/tools/doctor.ts) checks filters but skips the [export verifier's ffprobe](../src/timeline/run-plan.ts) and MP4 encoders. Reuse the renderer's binary selection and show one fix per missing tool. | Small | Simulate absent ffprobe, libx264 and AAC separately. Each case must flag MP4 export before editing. Missing Whisper alone must still allow a timed cut. |
| 2 | **Make the active media folder unmistakable.** Add a copyable path beside the [existing header](../src/ui/web/src/components/Header.tsx) and a matching assistant check. Different launch environments can make a saved edit appear missing. | Small | Point the browser and agent at different folders, spot the mismatch, reconnect to the original and recover the same timeline revision without copying files. |
| 3 | **Show the edit before asking for setup.** Add a short, captioned README demo of one source, a full tutorial and a vertical excerpt. Show a corrected crop and the approved export. | Small | A first-time viewer can identify which timeline changed and find both outputs. Use original or cleared footage and hide local paths. |
| 4 | **Explain large imports.** The [import area](../src/ui/web/src/components/ImportZone.tsx) says “Importing…” while copying. Show file count, total bytes and destination before a large copy. | Small to medium | Pick two files, cancel before transfer and verify no import. Retry and check the displayed total against both file sizes. Label the total as input size. |
| 5 | **Speed up repeated splits.** Bind S to the [existing split action](../src/ui/web/src/components/ClipInspector.tsx) and label the button. Reuse the [shortcut guards](../src/ui/web/src/hooks/useKeyboardShortcuts.ts) and ignore repeats and open dialogs. | Small | One keypress creates one split. Holding the key must never add extra cuts. Ignore S during caption entry, while busy and at clip boundaries. |

**Suggested cutoff.** Do 1–3 first. Watch three new users try the walkthrough with no coaching. Record time to first playable export, any help needed and whether each can reopen the right edit. Prioritize 4 if copying causes retries and 5 if repeated cutting slows review. Three sessions can reveal obstacles but cannot establish a conversion rate.

## What informed the ranking

The [video editing directory](https://awesome-repositories.com/f/graphics-multimedia/video-production/video-editing) includes tools with different jobs. These comparisons use project documentation, without benchmarking runtime performance.

- [SharkCut](https://github.com/KyoSharkCode/SharkCut) emphasizes long recordings, proxies and keyboard trimming. Test the smaller import and split changes first. Profile actual playback stalls before adding a proxy cache or GPU-specific pipeline.
- [LosslessCut](https://github.com/mifi/lossless-cut#video-demos) shows concrete workflows on the project page. A quick visual example could explain editable revisions faster than another feature list.
- [video-use](https://github.com/browser-use/video-use) gives an assistant a setup prompt and a clear output file. Show the path from the brief to the reviewable edit and its verified file.
- [OpenCut](https://github.com/OpenCut-app/OpenCut#status) describes a rewrite. Treat announced capabilities as plans. A cross-platform rewrite would add release risk without addressing the setup gaps above.
