# ReelShark production skills

ReelShark 0.7.0 helps Codex and Claude Code edit [standard 16:9 videos](standard-video.md) and vertical Shorts. It uses this repository's `reel_shark` MCP server and browser review queue. Whisper and FFmpeg run in the configured local workspace. The plugin works with agent media sharing off, using candidate timings and reason codes for discovery and the local editor for playback.

## Install or update

Follow the [Codex or Claude Code installation guide](install.md). Examples below use Codex syntax. In Claude Code use the plugin namespace, for example `/reel-shark:shorts-brief`.

## Use the plugin

For a complete video, try “Use $reel-shark to edit this full presentation in 16:9, keep the slides visible and export a landscape MP4.” The [standard workflow](../plugins/reel-shark/skills/reel-shark/references/standard-video.md) keeps the requested duration separate from the aspect ratio. Ask explicitly for excerpts if you also want a highlight reel.

1. Use `$reel-shark` when a request spans several stages. For example, “Find three distinct onboarding lessons in `recording.mp4`. Show me the shortlist and one editable sample before making the batch.” Invoke a specialist directly when you need one stage.
2. Audition each selected excerpt with surrounding context. Compare the automated transcript against the recording, confirm names or numbers, and correct the draft cues. [Correct subtitles](../plugins/reel-shark/skills/reel-shark/references/tool-recipe.md#correct-subtitles)
3. Use **Production project** to approve the sample direction before assembling the batch. Approve each finished draft revision before production delivery. Give the draft names when requesting final exports and specify any LinkedIn 4:5 variant, cover, title, or post copy.

## Production skills

| Skill | Use it to |
| --- | --- |
| [ReelShark](../plugins/reel-shark/skills/reel-shark/SKILL.md) | Coordinate stages from the brief through delivery and share the source evidence with each specialist. |
| [Shorts Brief](../plugins/reel-shark/skills/shorts-brief/SKILL.md) | Define the viewer, outcome, recording, and deliverables. |
| [Shorts Production](../plugins/reel-shark/skills/shorts-production/SKILL.md) | Organize recordings, review a sample, and manage delivery approvals. |
| [Shorts Highlights](../plugins/reel-shark/skills/shorts-highlights/SKILL.md) | Audition complete ideas, reject misleading cuts, and shortlist distinct excerpts. |
| [Shorts Subtitles](../plugins/reel-shark/skills/shorts-subtitles/SKILL.md) | Verify automated transcription against audio and apply confirmed corrections to draft cues. |
| [Shorts Edit](../plugins/reel-shark/skills/shorts-edit/SKILL.md) | Assemble editable drafts and finish pacing, picture, and audio. |
| [Shorts Sound](../plugins/reel-shark/skills/shorts-sound/SKILL.md) | Clean up dialogue, duck the music bed, and place sound effects. |
| [Shorts Branding](../plugins/reel-shark/skills/shorts-branding/SKILL.md) | Apply approved assets, time callouts, and check mark and caption placement. |
| [Shorts Export](../plugins/reel-shark/skills/shorts-export/SKILL.md) | Review a named draft and verify an MP4, cover, or editable handoff. |
| [Shorts Packaging](../plugins/reel-shark/skills/shorts-packaging/SKILL.md) | Prepare platform copy, cover direction, and a publication handoff grounded in the footage. |
| [Shorts Performance](../plugins/reel-shark/skills/shorts-performance/SKILL.md) | Interpret supplied analytics and define one change to test on the next production. |

## Finish in the editor

Use the [production workbench](production-workbench.md) for a brief, several sources, mixed-aspect samples, a reviewer checkpoint, and a record of delivered versions. It also documents what is available locally and what needs an additional model or platform account.

ReelShark 0.6.0 uses shot purposes, crop estimates, synced camera comparisons, and bounded playback to review the story and finishing decisions together. Use the same review for a speaker-led clip, a demo with readable proof, or a scene where the reaction matters. [Review shots before export](production-workbench.md#review-shots-before-export)

1. In **Video finishing**, choose and apply a format. Standard 16:9 uses 1920 × 1080. Shared Vertical, YouTube Shorts, Instagram Reels, TikTok and LinkedIn Feed use 1080 × 1920. LinkedIn also offers 1080 × 1350. These presets set 30 fps and an editable −14 LUFS target. The placement guide and cover crop estimates follow the canvas and destination. [Profile catalog](../src/timeline/social-profiles.ts)
2. Keep approved PNGs and a brand kit JSON alongside the media in the editor workspace. Apply the kit in **Graphics track** to place the opening title, compact mark and optional end card in one undoable edit. Choose fade or rise for timed graphics. Add callouts at specific beats and review the logo, text and caption placement together.
3. Use **Subtitle review** to play a source cue, correct its wording or timing, and confirm it. A fresh recognition suggestion stays separate until the reviewer applies it. Regenerating captions carries matched corrections forward and stops on a conflict so the current cues stay available.
4. Save the cover frame and export the revision you checked. For YouTube Shorts and TikTok, use the saved in-video frame time. Reels, LinkedIn and Shared Vertical can return a cover JPEG. Choose burned captions, an SRT sidecar or both. The MP4 report records the profile revision, output measurements and destination review items.

An approved kit can use a workspace-local structure like this, with asset names relative to the kit JSON.

```json
{"version":1,"logo":"logo.png","mark":"mark.png","endCard":"outro.png","ground":"#EAEBE1"}
```

In the CLI, use `timeline social-profiles` to see the catalog and `timeline edit-json` to apply the same verbs as MCP. To deliver a saved draft, use `timeline export exports/example.mp4 --timeline example --revision 12 --profile instagram-reels --subtitles both`, substituting the reviewed revision. Use `--format srt` for captions alone. See the [MCP tool reference](codex-mcp.md#tool-reference).

## Research and selection

The skills use the editor's existing tools. They keep candidate scores as review signals and use paid creative guidance as a source of ideas while checking the actual destination's requirements for delivery.

The comparison focused on documented agent workflows and repositories that address excerpt selection, editorial control, captions, reframing and verification. Priority went to references that fit the existing local editor and let a reviewer revise the cut before rendering. Capabilities below come from the project sources. They were compared for fit with this workflow, with no cross-tool timing or keeper-rate benchmark.

| Source | Best fit | What informed ReelShark |
| --- | --- | --- |
| [Chopify agent skill](https://github.com/mehbul/chopify/blob/main/SKILL.md) and [repository](https://github.com/mehbul/chopify) | Closest long-to-shorts workflow. It analyzes recordings, supports editable review and can render selected clips in a batch. | Separate discovery, selection and rendering. Keep the candidate ranges reviewable and produce media only for the chosen drafts. |
| [MakeMyClip Editor skill](https://github.com/MakeMyClip/editor/blob/main/SKILL.md) and [repository](https://github.com/MakeMyClip/editor) | Strongest fit for this editor's non-destructive timelines, transcript edits, and native `make_short` operation. | Build each excerpt on a named, editable timeline. Keep source word indices tied to the transcript and carry source cuts into the draft. |
| [Video Editing Skill](https://github.com/social-media-skills/video-editing-skill) | Detailed talking-head cleanup with a reviewable cut plan, retake review, and cut-edge and audio handling. | Review context around proposed cuts, remove redundant speech selectively, and listen for rough transitions. These are editorial checks the current tools support. |
| [ffmpeg-skill](https://github.com/kajisho5/ffmpeg-skill) | Tool-backed media inspection, transformations, and delivery verification. | Check the actual export's streams and measurements through our editor's verification report. |
| [ClipsAI](https://github.com/ClipsAI/clipsai), [PySceneDetect](https://github.com/Breakthrough/PySceneDetect) and [AutoFlip](https://mediapipe.readthedocs.io/en/latest/solutions/autoflip.html) | Technical references for transcript-based clipping, scene boundaries, and saliency-aware framing. | Use scene boundaries as signals. Test the crop through the whole clip and preserve the full picture when a fixed crop loses important content. |
| [Remotion Agent Skills](https://github.com/remotion-dev/remotion/blob/main/packages/skills/README.md) and [HyperFrames skills](https://github.com/heygen-com/hyperframes/blob/main/docs/guides/skills.mdx) | Good references for custom motion graphics, animated layouts, and template-driven video. | Use when the brief calls for a separate graphics pass. The plugin uses the editor's native titles, captions, covers and panels for its standard workflow. |

### Editorial checks that carry across platforms

- **An opening and a payoff.** Lead with a clear subject, question, or consequence. Keep enough setup to understand the answer and end after the promised insight. TikTok's Creative Codes teach hook, body and close for ads. Treat this as a structure to test for organic clips, too. [TikTok Creative Codes](https://ads.tiktok.com/business/library/Creative_Codes_ENG.pdf#page=6)
- **A phone-sized frame.** Use 9:16 for a shared vertical deliverable, then review important text and action against each destination's controls. For demos, keep the relevant UI large enough to read. A portrait crop that obscures a slide or a second speaker is a good reason to test full-picture or stacked framing. [TikTok production and safe space](https://ads.tiktok.com/business/library/Creative_Codes_One_Pager_CA.pdf#page=8) · [University of Zurich social video guide](https://www.kommunikation.uzh.ch/dam/jcr%3Ac9f1ba68-b4af-402f-a3da-89bcb97bf4c6/20250714_Guidlines_Videos_Social_Media_EN.pdf#page=2)
- **Length follows the thought.** The 20–45 second range is the plugin's initial search window. YouTube accepts qualifying square or vertical Shorts up to three minutes. A LinkedIn feed variant may benefit from 4:5 where the source needs more width. Check the destination's current upload requirements when the brief names a specific channel. [YouTube Shorts eligibility](https://support.google.com/youtube/answer/15424877) · [LinkedIn video sharing](https://www.linkedin.com/help/linkedin/answer/a7494039)
- **Captions and clean cuts.** Play the cut with sound and muted. Check proper nouns, numbers, crosstalk, caption placement and the last phrase. Verify the exported file from the exact revision reviewed. [Editor tool and export reference](codex-mcp.md#tool-reference)
