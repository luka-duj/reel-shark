// Mirrors the shape returned by /api/session — kept in sync manually with
// src/session/types.ts because the React build isn't aware of the parent
// editor package's types.

export interface SessionEntry {
  id: string;
  tool: string;
  args: Record<string, unknown>;
  result: Record<string, unknown>;
  timestamp: string;
}

export interface Session {
  version: 1;
  entries: SessionEntry[];
}

// ─── Composition document ────────────────────────────────────────────────────
// Mirrors the shape returned by /api/timeline (src/timeline/composition.ts),
// kept in sync manually like Session above. Only the fields the UI reads.

export type ClipKind = 'media' | 'text' | 'color';

export type Fit = 'contain' | 'cover';

/** A clip's placement. Absent fields are the defaults: the canvas fit, zoom 1,
 *  centered (x/y align the picture: 0 = left/top edges together, 1 = right/bottom). */
export interface Transform {
  fit?: Fit;
  scale?: number;
  x?: number;
  y?: number;
  rotationDeg?: number;
  opacity?: number;
}

interface ClipBase {
  id: string;
  startSec: number;
  effects?: unknown[];
  transform?: Transform;
}
export interface MediaClip extends ClipBase {
  kind: 'media';
  mediaId: string;
  sourceInSec: number;
  sourceOutSec: number;
  pictureSource?: { mediaId: string; offsetSec: number };
  shot?: Shot;
}
export type CameraGrade = {
  brightness: number;
  contrast: number;
  saturation: number;
  warmth: number;
  tint: number;
};
type MotionPoint = { scale: number; x: number; y: number };
export type Shot = {
  purpose?: 'speaker' | 'proof' | 'reaction' | 'context' | 'bridge' | 'close';
  note?: string;
  viewport?: { width: number; height: number };
  motion?: {
    sourceStart: number;
    sourceEnd: number;
    from: MotionPoint;
    to: MotionPoint;
    ease: 'linear' | 'smooth';
  };
  dipInSec?: number;
  dipColor?: string;
  callout?: {
    x: number;
    y: number;
    width: number;
    height: number;
    color: string;
    cursor: boolean;
    sourceStart: number;
    sourceEnd: number;
  };
  dipOutSec?: number;
};
export interface TextClip extends ClipBase {
  kind: 'text';
  text: string;
  durationSec: number;
  confirmedCaption?: boolean;
  speechAnchor?: { mediaId: string; originClipId?: string };
}
export interface ColorClip extends ClipBase {
  kind: 'color';
  color: string;
  durationSec: number;
}
export type Clip = MediaClip | TextClip | ColorClip;

export interface Transition {
  afterClipId: string;
  kind: string;
  durationSec: number;
}

export type TrackKind = 'video' | 'audio';

export interface Track {
  id: string;
  kind: TrackKind;
  clips: Clip[];
  transitions: Transition[];
  muted?: boolean;
}

export interface Composition {
  version: number;
  rev: number;
  width: number;
  height: number;
  fps: number;
  background: string;
  /** How media fill the canvas unless a clip's transform says otherwise. */
  fit: Fit;
  /** Loudness the mp4 export normalizes to, or null to keep the clips' levels. */
  loudness: { targetLufs: number } | null;
  tracks: Track[];
  socialProfile?: string;
  coverSec?: number | null;
  graphics?: Graphic[];
  blurredFill?: boolean;
  cameraGrades?: Record<string, CameraGrade>;
  dialoguePreset?: DialoguePreset | null;
  soundCues?: SoundCue[];
  music?: { gain: number; duck: boolean; mode: 'mix' | 'music-only' } | null;
}

export type DialoguePreset = 'gentle' | 'noisy-room';
export type SoundCue = {
  id: string;
  mediaId?: string;
  startSec: number;
  sourceInSec: number;
  durationSec: number;
  gain: number;
};

export interface Graphic {
  id: string;
  startSec: number;
  durationSec: number;
  x: number;
  y: number;
  width: number;
  height: number;
  entrance: 'none' | 'fade' | 'rise' | 'slide';
  role?: 'content' | 'background';
  color?: string;
  background?: string;
  path?: string;
  text?: string;
}

export type SafeGuide = { left: number; right: number; top: number; bottom: number };
