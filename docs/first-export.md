# First export and editing controls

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

## First edit controls

| Task | What to do |
| --- | --- |
| Check MP4 support | Run `pnpm start doctor`. Fix any missing ffprobe, libx264 or AAC check before rendering. The verifier looks beside the selected FFmpeg first and then searches the system. Whisper is optional for timed cuts. |
| Check the media folder | Choose **Copy path** in the header. If clipboard access is blocked, select the path and copy it manually. Compare it with the folder reported by the assistant before you start. |
| Preview a copy | Drop files or choose **Browse…**. For multiple files or a single file of at least 100 MiB, review the file count, input bytes and destination before confirming. Cancel to leave the workspace untouched. Allow extra space for exports. |
| Split the selected clip | Move the playhead inside the clip and press **S** once. The shortcut ignores held keys, text entry, dialogs, busy edits and clip edges. **Ctrl/Cmd+S** still saves a snapshot. |

To compare folders, ask your assistant the following after replacing the placeholder. A folder path can contain your username. Only share it with a trusted host.

> Run the editor’s doctor tool with expectedWorkspace set to `<copied folder>`. Stop if it differs. Otherwise show my timeline and revision without editing.

A mismatch leaves both folders in place. Check which folder holds your project, set `VIDEO_EDITOR_WORKSPACE` to that absolute path in both launch environments, restart the editor and assistant connection, then compare again.

## Check the workflow

After building, contributors with Playwright and Chromium available can run `node scripts/verify-first-edit.mjs`. Set `BROWSER_EXECUTABLE` to a compatible browser executable if needed. The test creates isolated folders under `.test-workspace/`, compares assistant connections, cancels and retries an import, and verifies that a single split changes the timeline once. It uses generated media and intercepts clipboard writes.

## What informed these changes

The [video editing directory](https://awesome-repositories.com/f/graphics-multimedia/video-production/video-editing) includes tools with different jobs. These comparisons use project documentation, without benchmarking runtime performance.

- [SharkCut](https://github.com/KyoSharkCode/SharkCut) emphasizes long recordings, proxies and keyboard trimming. The import confirmation and split shortcut focus on those workflows. Profile actual playback stalls before adding a proxy cache or GPU-specific pipeline.
- [LosslessCut](https://github.com/mifi/lossless-cut#video-demos) shows concrete workflows on the project page. A quick visual example could explain editable revisions faster than another feature list.
- [video-use](https://github.com/browser-use/video-use) gives an assistant a setup prompt and a clear output file. Show the path from the brief to the reviewable edit and its verified file.
- [OpenCut](https://github.com/OpenCut-app/OpenCut#status) describes a rewrite. Treat announced capabilities as plans. A cross-platform rewrite would add release risk without addressing the setup gaps above.
