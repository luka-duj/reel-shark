---
name: shorts-production
description: Run a local production project in ReelShark. Use for batch source registration, review checkpoints, mixed-source edits, approvals and publishing handoff.
---

# Shorts Production

For [standard videos](../reel-shark/references/standard-video.md) set `brief.profile` and any widescreen handoff to `standard-landscape`. Pass `aspect: "16:9"` to preview and assembly. Use chapters for long recordings and reserve candidate discovery for excerpt requests.

Bundle material decisions about the story, framing, and ending into the sample checkpoint. Show alternate treatments around the same beat when a comparison could change the decision. Recheck affected beats after edits and keep the delivery review attached to the exact approved revision. [Shot review and finishing](../reel-shark/references/production-recipes.md#shot-review-and-finishing)

1. Establish the viewer, desired takeaway, destination, and source. If the intent is vague, ask one or two short questions with concrete choices. Ask about editorial direction, who the video is for, or what must stay visible. Resolve the decision that would change the cut first. Keep constraints and examples with the brief.
2. Use the MCP `production` tool with a `request` object. Create the project and register existing source clips with `add_sources`, or import workspace recordings with `import_sources`. Record usage rights and any limits. Use `discover` for the batch, then get exact source evidence for the promising results. [Production tool recipes](../reel-shark/references/production-recipes.md)
3. Offer a small shortlist and one editable sample before assembling the batch. Put a practical payoff and a story-led hook side by side when both fit. Give each option a one-line premise, exact time range, and reason to keep it. If a tight crop loses evidence, show the full-picture or alternate aspect version so the reviewer can judge it. Wait for feedback on the direction before committing effort to the batch. Ask follow-up questions only when the answer changes the edit.
4. Use `assemble` with `role: "sample"` to join full clips, reviewed seconds or word ranges from multiple timelines. Pass each source revision. Set a crop for each shot and keep the sample editable. Use an alternate canvas for a different composition. The reviewer can record sample direction from the browser or CLI before MCP assembles with `role: "batch"`.
5. Track each chosen draft, key review notes, usage rights, and intended destination. Ask the reviewer to approve the exact timeline revision after sound and captions are checked. Use the project export for recorded, revision-guarded delivery. A planned publication date is a handoff for a person.
