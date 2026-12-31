import type {
  CameraGrade,
  Composition,
  DialoguePreset,
  Fit,
  Graphic,
  Shot,
  SoundCue,
} from '../types.js';
import { withTimeline } from './timelines.js';

/** A timeline editing verb (mirrors CompositionVerb in src/timeline/verbs.ts).
 *  Loosely typed at the field level — the server validates with Zod, which is the
 *  real guardrail, so the UI only has to get the verb name + shape roughly right. */
export type Verb =
  | { verb: 'group_clips'; clipIds: string[] }
  | { verb: 'ungroup'; clipId: string }
  | { verb: 'move_group'; clipId: string; startSec: number }
  | { verb: 'ripple_lock'; trackId: string; locked: boolean }
  | { verb: 'ripple_delete'; clipId: string; revision: number }
  | { verb: 'set_picture_source'; clipId: string; path: string | null; offsetSec: number }
  | { verb: 'set_shot'; clipId: string; shot: Shot | null }
  | {
      verb: 'set_camera_grade';
      clipId: string;
      camera: 'active' | 'primary';
      grade: CameraGrade | null;
    }
  | { verb: 'set_dialogue'; preset: DialoguePreset | null }
  | { verb: 'set_background_fill'; enabled: boolean }
  | ({ verb: 'put_sound_cue'; path?: string } & SoundCue)
  | { verb: 'remove_sound_cue'; id: string }
  | {
      verb: 'set_music';
      path?: string;
      gain?: number;
      duck?: boolean;
      mode?: 'mix' | 'music-only';
      remove?: boolean;
    }
  | { verb: 'apply_social_profile'; profile: string; feedCrop: boolean }
  | {
      verb: 'apply_brand_kit';
      path: string;
      title: string;
      endCard: boolean;
      entrance: Graphic['entrance'];
      transitionSec?: number;
    }
  | { verb: 'set_graphics'; graphics: Graphic[] }
  | { verb: 'correct_caption'; clipId: string; text: string; startSec: number; durationSec: number }
  | { verb: 'set_cover'; atSec: number }
  | { verb: 'trim'; clipId: string; sourceInSec?: number; sourceOutSec?: number }
  | { verb: 'move'; clipId: string; startSec?: number; toTrack?: string }
  | { verb: 'split'; clipId: string; atSec: number }
  | { verb: 'remove'; clipId: string }
  | { verb: 'remove_silence'; clipId: string; sensitivity?: number }
  | { verb: 'cut_words'; clipId: string; fromIndex: number; toIndex: number; transcriptId: string }
  | { verb: 'remove_retakes'; clipId: string; transcriptId?: string }
  | {
      verb: 'caption_speech';
      clipId?: string;
      maxWords?: number;
      anchor?: string;
      color?: string;
      background?: string | null;
    }
  | {
      verb: 'reframe';
      aspect?: string;
      width?: number;
      height?: number;
      fit?: Fit;
      x?: number;
      y?: number;
    }
  | {
      verb: 'set_framing';
      clipId: string;
      fit?: Fit | 'inherit';
      scale?: number;
      x?: number;
      y?: number;
      reset?: boolean;
    }
  | { verb: 'set_loudness'; targetLufs: number | null }
  | {
      verb: 'transition';
      afterClipId: string;
      kind?: string;
      durationSec?: number;
      track?: string;
    }
  | {
      verb: 'make_short';
      aspect?: '9:16' | '16:9';
      y?: number;
      sourceRevision?: number;
      ranges: { clipId: string; fromIndex: number; toIndex: number; transcriptId?: string }[];
      source?: string;
      fit?: Fit;
      x?: number;
    };

/**
 * POST editing verbs to /api/timeline/verbs for `timeline` — the same op-aware,
 * undoable path the agent and CLI use. Throws with the server's message on a
 * 4xx/5xx (e.g. a 422 for a bad clip reference or a 403 for a workspace-boundary
 * violation) so the caller can surface it. `applied` is the op count; 0 means the
 * verbs changed nothing (e.g. remove_silence found no pause). `warnings` name what
 * a verb did that may not have been meant (a short cut mid-sentence).
 */
export async function applyTimelineVerbs(
  verbs: Verb[],
  timeline: string,
  expectedRevision?: number,
): Promise<{ document: Composition; applied: number; warnings: string[] }> {
  const res = await fetch(withTimeline('/api/timeline/verbs', timeline), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ verbs, expectedRevision }),
  });
  const json = (await res.json()) as {
    document?: Composition;
    applied?: number;
    warnings?: string[];
    error?: string;
  };
  if (!res.ok || !json.document) {
    throw new Error(json.error ?? `HTTP ${res.status}`);
  }
  return { document: json.document, applied: json.applied ?? 0, warnings: json.warnings ?? [] };
}
