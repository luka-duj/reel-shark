import { z } from 'zod';
import { FitSchema } from '../timeline/composition.js';
import { AspectSchema } from '../timeline/reframe.js';
import { TimelineIdSchema } from '../timeline/schema.js';
import { candidateOptions, EditorialGoal } from '../timeline/short-candidates.js';
import { TargetSchema } from '../timeline/shot.js';
import { SocialProfileSchema, SubtitleModeSchema } from '../timeline/social-profiles.js';
import { SourceReviewRequest } from '../timeline/source-review.js';
import { WhisperLanguageSchema } from '../transcribe/whisper.js';

const label = z.string().trim().min(1).max(240);
const note = z.string().trim().min(1).max(2500);
const revision = z.number().int().nonnegative();
const seconds = z.number().nonnegative();
export const ProjectId = TimelineIdSchema;
export const Rights = z.enum(['pending', 'cleared', 'restricted']);
const briefFields = z.object({
  viewer: label,
  outcome: label,
  goal: EditorialGoal,
  profile: SocialProfileSchema,
  brandKit: z.string().min(1).optional(),
  context: note.optional(),
  mustKeep: note.optional(),
  avoid: note.optional(),
});
export const Brief = briefFields.extend({
  goal: EditorialGoal.default('general'),
  profile: SocialProfileSchema.default('shared-vertical'),
});
const source = z.object({
  timeline: TimelineIdSchema,
  clipId: z.string().min(1).max(80),
  title: label,
  language: WhisperLanguageSchema.default('auto'),
  rights: Rights.default('pending'),
  rightsNote: note.optional(),
  origin: z
    .url()
    .refine((value) => /^https?:\/\//i.test(value))
    .optional(),
});
const requestScope = { project: ProjectId };
const writeScope = { ...requestScope, expectedProjectRevision: revision };
const draftScope = { timeline: TimelineIdSchema, expectedRevision: revision };
export const launchBeats = ['hook', 'demo', 'difference', 'close'] as const;
const editRange = z.object({
  callout: TargetSchema.optional(),
  pushIn: z.number().gt(1).max(4).optional(),
  launchBeat: z.enum(launchBeats).optional(),
  ...draftScope,
  clipId: z.string().min(1),
  selection: z.discriminatedUnion('unit', [
    z.object({ unit: z.literal('clip') }).strict(),
    z.object({ unit: z.literal('seconds'), from: seconds, to: seconds }),
    z.object({
      unit: z.literal('words'),
      from: revision,
      to: revision,
      transcriptId: z.string().min(1),
    }),
  ]),
  frame: z
    .object({
      fit: FitSchema,
      scale: z.number().min(0.1).max(4).optional(),
      x: z.number().min(0).max(1).optional(),
      y: z.number().min(0).max(1).optional(),
    })
    .optional(),
});
const comment = z.object({
  id: z.string(),
  revision,
  atSec: seconds,
  text: note,
  reviewer: label.optional(),
  open: z.boolean(),
  date: z.string(),
});
const approval = z.object({ revision, fingerprint: z.string(), reviewer: label, date: z.string() });
const handoff = z.object({
  caption: note.optional(),
  title: label.optional(),
  altText: note.optional(),
  profile: SocialProfileSchema,
  publishAt: z.iso.datetime({ offset: true }).optional(),
});
const draft = z.object({
  timeline: TimelineIdSchema,
  title: label,
  decision: z.enum(['review', 'keep', 'pass']).default('review'),
  rights: Rights.default('pending'),
  rightsNote: note.optional(),
  handoff: handoff.optional(),
  notes: z.array(comment).max(1000).default([]),
  noteReviews: z
    .array(z.object({ revision, date: z.string(), open: revision, missed: revision }))
    .optional(),
  approval: approval.optional(),
});
const deliverable = z.object({
  timeline: TimelineIdSchema,
  revision,
  date: z.string(),
  profile: SocialProfileSchema,
  output: z.string(),
  manifest: z.string(),
  srt: z.string().optional(),
  cover: z.string().optional(),
  coverSec: seconds.nullable(),
  reviewer: label,
});
const observation = z
  .object({
    timeline: TimelineIdSchema,
    windowDays: z.number().int().min(1).max(365),
    profile: SocialProfileSchema,
    surface: z.enum(['organic', 'paid']).default('organic'),
    asOf: z.iso.date(),
    views: revision.optional(),
    engagedViews: revision.optional(),
    stayedToWatch: z.number().min(0).max(100).optional(),
    averageViewSec: seconds.optional(),
    shares: revision.optional(),
    clicks: revision.optional(),
  })
  .refine(
    (value) =>
      [
        value.views,
        value.engagedViews,
        value.stayedToWatch,
        value.averageViewSec,
        value.shares,
        value.clicks,
      ].some((metric) => metric !== undefined),
    'Supply at least one reported metric.',
  );

export const ProjectSchema = z.object({
  version: z.literal(1),
  rev: revision,
  id: ProjectId,
  title: label,
  brief: Brief,
  sources: z.array(source).max(150).default([]),
  drafts: z.array(draft).max(200).default([]),
  exports: z.array(deliverable).default([]),
  observations: z.array(observation).default([]),
  direction: z
    .object({
      timeline: TimelineIdSchema,
      revision,
      reviewer: label,
      date: z.string(),
      notes: note.optional(),
    })
    .optional(),
});

const assembly = z.object({
  variant: z.enum(['full', 'ad30']).default('full'),
  project: ProjectId.optional(),
  role: z.enum(['sample', 'batch']).default('sample'),
  timeline: TimelineIdSchema,
  aspect: AspectSchema,
  fit: FitSchema.default('contain'),
  blurredFill: z.boolean().default(false),
  captions: z.boolean().default(true),
  ranges: z.array(editRange).min(1).max(24),
});

export const ProductionRequest = z.discriminatedUnion('action', [
  z.object({ action: z.literal('list') }),
  z.object({ action: z.literal('create'), ...requestScope, title: label, brief: Brief }),
  z.object({ action: z.literal('show'), ...requestScope }),
  z.object({ action: z.literal('update_brief'), ...writeScope, brief: briefFields.partial() }),
  z.object({
    action: z.literal('add_sources'),
    ...writeScope,
    sources: z.array(source).min(1).max(25),
  }),
  z.object({
    action: z.literal('import_sources'),
    ...writeScope,
    sources: z
      .array(source.omit({ clipId: true }).extend({ path: z.string().min(1) }))
      .min(1)
      .max(25),
  }),
  assembly.extend({ action: z.literal('preview_assembly') }),
  assembly.extend({ action: z.literal('assemble') }),
  z.object({
    action: z.literal('discover'),
    ...requestScope,
    only: z
      .array(z.object({ timeline: TimelineIdSchema, clipId: z.string() }))
      .min(1)
      .max(25)
      .optional(),
    options: z
      .object({
        minSec: candidateOptions.minSec.unwrap(),
        maxSec: candidateOptions.maxSec.unwrap(),
        limit: candidateOptions.limit.unwrap(),
        scenes: candidateOptions.scenes.unwrap(),
        query: candidateOptions.query,
        ranking: candidateOptions.ranking.unwrap(),
        goal: EditorialGoal,
      })
      .partial()
      .optional(),
  }),
  z.object({
    action: z.literal('evidence'),
    ...draftScope,
    clipId: z.string(),
    transcriptId: z.string().min(1),
    fromIndex: revision,
    toIndex: revision,
  }),
  z.object({
    action: z.literal('source_review'),
    timeline: TimelineIdSchema,
    ...SourceReviewRequest,
  }),
  z.object({
    action: z.literal('chapters'),
    ...draftScope,
    clipId: z.string().min(1),
    transcriptId: z.string().min(1),
  }),
  z.object({
    action: z.literal('track_draft'),
    ...writeScope,
    ...draftScope,
    title: label,
    decision: draft.shape.decision,
    rights: draft.shape.rights,
    rightsNote: note.optional(),
    handoff: handoff.optional(),
  }),
  z.object({
    action: z.literal('comment'),
    ...writeScope,
    ...draftScope,
    atSec: seconds,
    text: note,
    reviewer: label.optional(),
  }),
  z.object({
    action: z.literal('resolve_comment'),
    ...writeScope,
    timeline: TimelineIdSchema,
    expectedRevision: revision.optional(),
    id: z.string().min(1),
  }),
  z.object({
    action: z.literal('reopen_comment'),
    ...writeScope,
    ...draftScope,
    id: z.string().min(1),
  }),
  z.object({
    action: z.literal('finish_note_review'),
    ...writeScope,
    ...draftScope,
    visitedIds: z.array(z.string().min(1)).max(1000),
  }),
  z.object({ action: z.literal('approve'), ...writeScope, ...draftScope, reviewer: label }),
  z.object({
    action: z.literal('approve_direction'),
    ...writeScope,
    ...draftScope,
    reviewer: label,
    notes: note.optional(),
  }),
  z.object({
    action: z.literal('quality'),
    ...draftScope,
    profile: SocialProfileSchema.optional(),
    output: z.string().optional(),
  }),
  z.object({ action: z.literal('caption_cues'), ...draftScope }),
  z.object({
    action: z.literal('camera_compare'),
    ...draftScope,
    clipId: z.string().min(1),
    atSec: seconds,
  }),
  z.object({
    action: z.literal('review_preview'),
    ...draftScope,
    proxy: z.boolean().optional(),
    fromSec: seconds,
    toSec: seconds,
  }),
  z.object({
    action: z.literal('translated_srt'),
    ...draftScope,
    language: z.string().regex(/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,3}$/),
    reviewed: z.literal(true),
    text: z.array(z.string().trim().min(1).max(400)).min(1).max(2000),
    output: z.string().min(1),
  }),
  z.object({
    action: z.literal('export'),
    ...requestScope,
    ...draftScope,
    profile: SocialProfileSchema.optional(),
    subtitles: SubtitleModeSchema.default('both'),
    output: z.string().min(1),
  }),
  z.object({
    action: z.literal('record_metrics'),
    ...writeScope,
    rows: z.array(observation).min(1).max(200),
  }),
  z.object({
    action: z.literal('compare'),
    ...requestScope,
    profile: SocialProfileSchema,
    surface: z.enum(['organic', 'paid']).default('organic'),
    windowDays: observation.shape.windowDays,
  }),
]);

export type ProductionRequest = z.infer<typeof ProductionRequest>;
export type Project = z.infer<typeof ProjectSchema>;
