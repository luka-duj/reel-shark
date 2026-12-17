# How the editor works

The editor records the choices that make up an edit, such as which source interval to play, where to put it, and how to frame it. A trim changes the timeline's references. Frame preview and export read those references and generate new files. The source footage stays available for later revisions.

```mermaid
flowchart LR
    Browser["Browser · React and local Hono API"] --> Timeline["Shared revisioned timeline"]
    CLI["TypeScript CLI"] --> Timeline
    Codex["Codex or Claude Code · local stdio MCP"] --> Timeline
    Timeline --- Project["Production brief, approvals, and export history"]
    Source["Source media"] --> Analysis["Local speech, audio and framing analysis"]
    Analysis --> Timeline
    Source --> Render["FFmpeg render and ffprobe verification"]
    Timeline --> Render
    Timeline --> Handoff["Editable project and caption sidecars"]
    Render --> Output["MP4 and verification report"]
```

## What it is based on

| Component | Role |
| --- | --- |
| MakeMyClip Editor | MIT-licensed upstream for the TypeScript editing core, local browser UI, initial MCP server, and tests. |
| Chopify | MIT-licensed reference for generating short candidate windows and penalizing overlapping suggestions. |
| FFmpeg and ffprobe | External executables for media probing, frame extraction, audio and scene analysis, and rendering. |
| whisper.cpp | Optional local speech recognition using a compatible GGML model. |
| OpenCV YuNet | Optional face detection for crop recommendations on sampled frames. |
| OpenTimelineIO | An interchange format for handing off editorial timing and source references. The TypeScript exporter writes the file directly. |

This repository builds on those pieces with local topic search, editable short timelines, Codex and Claude Code workflows, and revision-checked, verified MP4 exports. The browser uses React and Vite and talks to a Hono server bound to the local loopback interface. [Upstream revisions and licenses](../THIRD-PARTY-NOTICES.md)

The [plugin](social-shorts.md) supplies workflow guidance for both agents, including how to inspect a timeline and review an export. The MCP server supplies the executable tools.

## Timeline and storage

Each timeline has a canvas, a frame rate, tracks, clips, and a revision. A media clip maps an interval of a source file to a position on the timeline. Text and color clips store generated content. Timeline edits such as trim, split, move, remove, and reframe update the document. An edit batch creates one undoable history entry, and successful writes advance the revision. The browser, CLI, and MCP all read and write this project state. [Timeline schema and operations](../src/timeline/composition.ts) · [Storage and revision handling](../src/timeline/document-store.ts)

| Workspace data | Role |
| --- | --- |
| `composition.json` and `composition-ops.json` | Main edit and its operation history. |
| `timelines/<id>/composition.json` and `composition-ops.json` | Named timelines, including shorts, and their individual histories. |
| `session.json` | Source registrations and file-oriented operation results. |
| `imports/` | Copies created by browser uploads. |
| `transcripts/<media-id>.json` | Cached local speech timings and text. |
| `transcripts/review/<media-id>/<raw-transcript-id>.json` | Reviewed word corrections, speaker labels, and imported speaker turns tied to the recognition result. |
| `analysis/speech/`, `analysis/activity/`, and `analysis/scenes/` | Completed source-analysis windows. The editor reuses them when a run is retried or a shortlist changes. |
| `production/<id>.json` | Revisioned brief, sources, draft references, comments, approvals, export history, and supplied metrics. |
| `.review-previews/` | Reusable draft playback windows keyed by render operations and source file metadata. |
| Exported files and their sidecars | Rendered or editable deliverables saved inside the workspace by browser and MCP. |

The browser and MCP confine media access to the configured workspace. Keep source files available at their recorded paths. Backing up the timeline files preserves the edit decisions. Back up referenced media too if the edit needs to remain renderable. [Workspace path handling](../src/workspace.ts)

## From a recording to a portrait short

1. Whisper.cpp transcribes audio locally. For recordings longer than ten minutes, the editor saves each five-minute speech window with a little context across the boundary. Transcription can resume at the next missing window. A transcript ID identifies the recognition result used by word-based edits.
2. The ranker favors independent openings and complete endings, and uses duration, pacing and optional scene boundaries. Repeated fragments or rapid turn markers lower the score. It penalizes shared vocabulary across selected candidates and overlapping time ranges. A local RTTM diarization sidecar lets it measure simultaneous speech by distinct speakers. Candidate results report the evidence and coverage available for that recording.
3. Optional YuNet detection samples frames in the selected span and uses face placement to suggest a fixed crop. With weak coverage or a crop that cannot comfortably hold the detected faces, it can suggest keeping the full picture. Use a manual crop when the speaker or important visual detail changes position.
4. Creating a short copies the selected ranges into a named timeline, carrying over source edits within those ranges. The default is a 9:16 canvas with editable transcript captions and a target of −14 LUFS for the MP4. New speech captions tie the corrected text to a source interval and word indices so edits to the picture keep the correction associated with that interval.

[Transcription](../src/timeline/transcript.ts) · [Candidate ranking](../src/timeline/short-candidates.ts) · [Framing suggestions](../src/analysis/reframe.ts) · [Short assembly](../src/timeline/shorts.ts)

## Production and review

The browser, CLI, and MCP call the same production service. It can rank speech ranges for the brief, return evidence tied to the source timeline and transcript revisions, and assemble cuts from multiple recordings. Codex uses those signals and any authorized excerpts to propose the cut. The reviewer chooses the sample direction and approves delivery of an exact revision. The local project stores both decisions and records verified exports. [Production service](../src/production/service.ts) · [Production workflow](production-workbench.md)

## Preview, render, and verify

The browser shows a composited still at the playhead. The short review queue plays a bounded source preview with context. Render an MP4 to review the finished sound and transitions. The renderer supports one continuous picture track, adjustable split panes, per-clip alternate picture, and timed PNG and text graphics. The alternate recording supplies picture at a specified source offset while dialogue and captions use the primary clip clock. Optional blurred fill uses the selected shot as the background. Use a color clip for an intentional blank section. [Timeline compiler](../src/timeline/compile.ts)

The render can apply a dialogue cleanup preset, mix a ducked music bed with gain keyframes, and place separate timed cues with fades. Native quality checks report draft caption placement and readability or scan a rendered output for dark and quiet passages. The checks surface items for human review alongside the measured export properties. [Render quality checks](../src/timeline/quality.ts)

MP4 export compiles a revision into an FFmpeg plan and renders in staging. The plan keeps source in-points and distributes fraction-of-a-frame rounding across cuts. It caps audio to the planned sample count during joins and loudness normalization. ffprobe verifies frame counts and audio end times at each step, then counts decoded video frames in the final MP4. A drift error names the step and stream. The adjacent JSON report includes the revision, source file details, planned and measured stream timing, FFmpeg version, and loudness when measured. [Verified render implementation](../src/timeline/run-plan.ts)

## Editable handoff

| Format | Intended use | What to check in the receiving editor |
| --- | --- | --- |
| MP4 and optional SRT | Playback, sharing, and publishing | Choose burned captions, an SRT sidecar, or both. Check the completed video and its verification report. |
| FCPXML | Project handoff to Final Cut Pro or another compatible importer | Check timing, media relinking, captions, and effects after import. |
| Premiere XML (`xmeml`) and SRT | Project handoff to Adobe Premiere Pro or another compatible importer | Import the timed SRT alongside the project if captions are needed. |
| OpenTimelineIO (`otio`) and SRT | Interchange with an editor or pipeline that reads OTIO | Check crop, gain, fades, generated cards, and transitions. Some features are stored as metadata or approximated. Generated cards can come across as timing gaps. |

Project interchange keeps source references. Check the export's notes for any adjustments it reports and relink media if the paths change. The OTIO file generator has been checked with the OpenTimelineIO parser. Playback and effect compatibility depend on the receiving editor and its importer. [Interchange implementation](../src/timeline/interchange.ts) · [OTIO implementation](../src/timeline/interchange-otio.ts)

## Verify the installation

After building, `node scripts/smoke.mjs` generates a local video fixture and exercises CLI edits, frame preview, stdio MCP, and a verified portrait MP4. To include real speech recognition, supply a local WAV as the script's first argument and configure whisper.cpp. With Codex and `reel_shark` registered, `node scripts/verify-native-mcp.mjs` checks tool discovery and calls through Codex App Server. Add `--exercise` with FFmpeg available for the native timeline edit and export exercise. [Smoke test](../scripts/smoke.mjs) · [Native Codex test](../scripts/verify-native-mcp.mjs)
