---
name: shorts-sound
description: Improve dialogue for standard 16:9 videos and Shorts, preserve audio across picture cuts, and mix licensed music and timed sound effects in ReelShark.
---

# Shorts Sound

1. Listen to the unprocessed opening, quietest speech, loudest speech, and all true dialogue joins. Note whether the main problem is rumble, room noise, crosstalk, clipping, or the music bed. Keep intentional breaths and room tone. If the recording is damaged, describe the audible limit and test a short section before committing.
2. Apply `set_dialogue` with `gentle` for light cleanup. Audition `noisy-room` when steady noise obscures speech. Compare against `preset: null` at similar loudness and keep the version with clear consonants and natural breaths. These are deterministic FFmpeg presets. They apply to the assembled source audio before music and effects.
3. Use `set_music` for a user-provided or approved bed. Start quiet, duck under dialogue, and check the first and last phrase. Add a `put_sound_cue` only where it supports a real event, reveal, or transition. Keep effects below speech and trim them to the intended beat. Use timeline edits to adjust or remove each layer. [Audio tool recipes](../reel-shark/references/production-recipes.md#sound-and-graphics)
4. Check for clicks at actual dialogue joins. Use contiguous windows for visual-only cuts and avoid changing the voice mix across the picture cut. Run the draft quality and cut checks, then listen to the rendered mix. Use the measured loudness and peak as evidence. Note whether the output was auditioned by a reviewer.
