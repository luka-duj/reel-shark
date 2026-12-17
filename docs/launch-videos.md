# Product launch videos

Ask Codex or Claude Code to “Preview a launch cut from these selections. Show the problem, demonstrate the product, explain the difference and close with the offer. Make a separate 30-second ad and highlight the control I select in the demo.”

The [launch-video skill](https://github.com/Ameliawampler/launch-video-skill) inspired the story structure and visual cues. The editor uses your local recordings, approved assets and FFmpeg. No external service or additional skill is required.

## Plan two versions

Follow [setup](../README.md#start-the-editor) and register a source recording. Start with the [74-second example](production-workbench.md#preview-a-launch-cut). Reuse its ranges for the ad or save the following as `.media/ad.json`. Replace the timeline, revision, clip IDs, times and target rectangle with your own. The example assumes a recording at least 86 seconds long.

```json
{
  "action": "preview_assembly",
  "variant": "ad30",
  "timeline": "product-ad",
  "aspect": "16:9",
  "ranges": [
    { "timeline": "walkthrough", "expectedRevision": 1, "clipId": "recording", "launchBeat": "hook", "selection": { "unit": "seconds", "from": 0, "to": 6 } },
    {
      "timeline": "walkthrough", "expectedRevision": 1, "clipId": "recording",
      "launchBeat": "demo", "selection": { "unit": "seconds", "from": 10, "to": 46 },
      "callout": { "x": 0.3, "y": 0.4, "width": 0.25, "height": 0.2, "cursor": true },
      "pushIn": 1.2
    },
    { "timeline": "walkthrough", "expectedRevision": 1, "clipId": "recording", "launchBeat": "difference", "selection": { "unit": "seconds", "from": 50, "to": 70 } },
    { "timeline": "walkthrough", "expectedRevision": 1, "clipId": "recording", "launchBeat": "close", "selection": { "unit": "seconds", "from": 74, "to": 86 } }
  ]
}
```

Pass the object as `production.request` in Codex or run `node dist/cli.js timeline production .media/ad.json` from the repository root. Preview resolves selections, checks source revisions and returns a timing report. Inspect `pieces`, `warnings`, `launch.sections` and `launch.notes`. To create the draft, change the action to `assemble` and run the same command with a fresh timeline name. Keep the original ranges to generate another version. To create a portrait cut, set `aspect` to `9:16` and recheck framing.

| Section | Ad timeline | Source seconds used |
|---|---|---|
| Hook | 0–4 | 0–4 |
| Demo | 4–18 | 10–24 |
| Difference | 18–25 | 50–57 |
| Close | 25–30 | 81–86 |

The full version keeps the selected ranges. Its optional labels enable launch timing suggestions. Omit all labels for an ordinary preview. The ad requires all four groups in order and at least 900 usable frames at 30 fps. It shares each section's budget across its shots and redistributes unused time when a selection is short. It keeps the beginning of each shot except in the close, where it keeps the end. Word selections resolve before trimming. **Listen to each cut** because the frame budget can split speech or an action. Adjust the selections and preview again if needed. The report describes the request, and subsequent timeline edits can change the duration.

## Highlight the product

Select a media clip in the browser. Under **Shot purpose, motion and color**, enable **Highlight a product control**. Enter the rectangle as percentages of the uncropped source. Set the time window, color and pointer, choose **Set smooth zoom to highlight** if desired, then **Save shot**. The zoom preset replaces the current crop animation. Review the first and last frame of the move.

In JSON the top-left origin is (0, 0) and fractions run from 0 to 1. An assembly callout covers its selected shot. The pointer glides in and the box pulses twice during the first second or less. Set `cursor` to false for pulses alone. The target follows the crop, including after a split. It stays at fixed source coordinates. For a moving control, split the shot and set a new rectangle. Use a single picture without split panels. A `pushIn` greater than 1 and at most 4 uses a smooth cover crop, which can hide edge details when switching aspect ratios.

For a narrower time window use `timeline_edit` with the draft timeline, current `expectedRevision` and a `verbs` array. The following example replaces the complete shot treatment, so include any existing purpose, motion, viewport or fades you want to keep. Times refer to the primary source in seconds.

```json
[
  {
    "verb": "set_shot", "clipId": "shot-2",
    "shot": {
      "callout": { "x": 0.3, "y": 0.4, "width": 0.25, "height": 0.2, "sourceStart": 11, "sourceEnd": 14, "cursor": true, "color": "#29d3ff" },
      "motion": {
        "sourceStart": 11, "sourceEnd": 14, "ease": "smooth",
        "from": { "scale": 1, "x": 0.425, "y": 0.5 },
        "to": { "scale": 1.2, "x": 0.425, "y": 0.5 }
      }
    }
  }
]
```

## Apply approved branding

In **Graphics track** choose the workspace kit, enter the title, select **Slide in sequence** and set the brand color duration per side. Disable **End card** to keep a 30-second ad at its original length. Adding a kit end card extends the picture by 1.2 seconds.

A version 1 kit can include optional six-digit hex fields `ink` for the title and `accent` for the dip. With no accent, dips use `ground`. Keep approved PNG paths relative to the kit. The example below uses an existing kit at `.media/brand/kit.json`. Save this array as `.media/brand-edit.json`.

```json
[
  { "verb": "apply_brand_kit", "path": "brand/kit.json", "title": "Review a selection", "entrance": "slide", "transitionSec": 0.14, "endCard": false }
]
```

`slide` brings in the logo before the title. A positive `transitionSec` up to 2 replaces the picture dips at contiguous media cuts, skipping existing overlap transitions. Each side is limited to half the shot. The dip color is shared by both edges of a shot. Zero or omission preserves existing fades. Use **Undo** to roll back the edit or change individual picture fades in shot controls.

## Review and export

For a fresh revision 1 assembly, run these from the repository root. Use your actual revision after any other edits. CLI request filenames are relative to the working directory. Kit paths are relative to the media workspace.

```powershell
node dist/cli.js timeline edit-json .media/brand-edit.json --timeline product-ad --revision 1
node dist/cli.js timeline frame 4.5 .media/ad-focus.jpg --timeline product-ad
node dist/cli.js timeline export .media/product-ad.mp4 --timeline product-ad --revision 2
```

Check the [review playback](production-workbench.md#review-shots-before-export) for cropped controls, caption collisions and clipped speech. Verify the MP4 duration and audio in its export report. For tracked projects use the existing sample and delivery approval workflow. Use the rendered MP4 to review effects when handing an edit to another editor.
