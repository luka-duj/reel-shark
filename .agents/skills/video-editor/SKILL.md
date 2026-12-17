---
name: video-editor
description: Edit local video with the repository's typed timeline, FFmpeg renderer, and Codex MCP server. Use for cuts, captioned shorts, framing, editable timeline changes, and verified export.
---

# ReelShark

Use the existing editor commands and MCP operations. Repository setup, supported formats, and CLI examples are in `README.md`.

For repurposing long recordings into social clips, use the ReelShark plugin if it is available. The [ReelShark workflow](../../../plugins/reel-shark/skills/reel-shark/SKILL.md) also works directly with the connected editor tools.

For multi-source work or a requested sample checkpoint, use `production` to keep the brief, source evidence, sample, and approvals together. If the tool is missing, verify that the checkout was rebuilt and the chat loaded the current MCP process. Hand the sample and final approval back to the local reviewer. [Production tool recipes](../../../plugins/reel-shark/skills/reel-shark/references/production-recipes.md)

1. Run `doctor` for setup problems. Use `timeline_show` to get clip IDs, revision, and export blockers. Put the source in the configured media workspace before ingesting it through MCP.
2. For a request like “give me three distinct shorts,” call `timeline_candidates` with a shortlist of five and report the source coverage. Open the returned `reviewPath` using the local UI origin from `pnpm start ui`. The user can audition a range with surrounding context, adjust its edges, keep it as a draft, or reject it. For automated edits, keep `range`, `transcriptId`, and the reviewed `sourceRevision` together. Only request shortlisted excerpts or frames in agent context when the owner enabled media context for this work.
3. Use `timeline_edit` with `expectedRevision` for an existing timeline. Send the candidate range to `make_short` on a new named timeline. Group related changes in one batch so the user can undo them together. Use `timeline_show` after a change and check blockers and framing.
4. Use per-shot framing or a checked alternate-camera offset to clarify the picture. Finish with reviewed captions, the approved brand kit, and dialogue cleanup or sound cues when the cut calls for them. Review joins with `timeline_check` and the draft with `production` quality checks. Export the reviewed revision with a fresh destination. Return the MP4, verification report, and applicable caption and cover deliverables.
