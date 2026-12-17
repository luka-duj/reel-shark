import { pathToFileURL } from 'node:url';
import { clipFraming, isDefaultFraming } from './compile.js';
import { type Composition, findClip } from './composition.js';
import { type Layout, mediaName, toFrames } from './interchange-layout.js';
import { writeLayoutCaptions } from './interchange-xmeml.js';

export function writeOtio(layout: Layout, name: string, comp: Composition) {
  const rate = layout.rate.den / layout.rate.num;
  const time = (value: number) => ({ OTIO_SCHEMA: 'RationalTime.1', value, rate });
  const range = (start: number, duration: number) => ({
    OTIO_SCHEMA: 'TimeRange.1',
    start_time: time(start),
    duration: time(duration),
  });
  const gap = (duration: number) => ({
    OTIO_SCHEMA: 'Gap.1',
    name: '',
    metadata: {},
    effects: [],
    markers: [],
    source_range: range(0, duration),
  });
  const notes = new Set<string>();
  const makeTrack = (kind: 'Video' | 'Audio') => ({
    OTIO_SCHEMA: 'Track.1',
    name: kind,
    kind,
    metadata: {},
    effects: [],
    markers: [],
    source_range: null,
    children: layout.spine.flatMap((item, index) => {
      const source = item.kind === 'media' ? layout.media.get(item.mediaId) : undefined;
      const trackHasSource = kind === 'Video' ? source?.video : source?.audio;
      let child: Record<string, unknown> = gap(item.duration);
      if (item.kind === 'media' && source && trackHasSource) {
        const clip = findClip(comp, item.clipId)?.clip;
        const framing = clip ? clipFraming(comp, clip) : undefined;
        if (framing && !isDefaultFraming(framing)) {
          notes.add(
            'Reframing is stored in clip metadata. Reapply the crop in the receiving editor if needed.',
          );
        }
        if (item.gain !== 1 || item.fades.in || item.fades.out) {
          notes.add(
            'Clip gain and fades are stored in metadata. Apply them in the receiving editor as needed.',
          );
        }
        child = {
          OTIO_SCHEMA: 'Clip.2',
          name: mediaName(source.path),
          metadata: {
            video_editor: { clipId: item.clipId, framing, gain: item.gain, fades: item.fades },
          },
          effects: [],
          markers: [],
          source_range: range(toFrames(item.sourceInSec, layout.rate) + item.head, item.duration),
          active_media_reference_key: 'DEFAULT_MEDIA',
          media_references: {
            DEFAULT_MEDIA: {
              OTIO_SCHEMA: 'ExternalReference.1',
              name: mediaName(source.path),
              metadata: {},
              available_range:
                source.durationSec > 0 ? range(0, toFrames(source.durationSec, layout.rate)) : null,
              target_url: pathToFileURL(source.path).href,
            },
          },
        };
      } else if (item.kind === 'color' || item.kind === 'title') {
        notes.add('Generated cards are represented as gaps. Their duration is preserved.');
      }
      const transition = layout.transitions.find((entry) => entry.afterIndex === index);
      if (!transition) return [child];
      const left = transition.cut - transition.offset;
      return [
        child,
        {
          OTIO_SCHEMA: 'Transition.1',
          name: 'Cross dissolve',
          metadata: {},
          transition_type: 'SMPTE_Dissolve',
          in_offset: time(left),
          out_offset: time(transition.duration - left),
        },
      ];
    }),
  });
  const tracks = [makeTrack('Video')];
  if ([...layout.media.values()].some((source) => source.audio)) tracks.push(makeTrack('Audio'));
  const captions = writeLayoutCaptions(layout);
  if (captions.length)
    notes.add('Text is included as timed SRT sidecars. Import them as subtitle tracks.');
  const document = {
    OTIO_SCHEMA: 'Timeline.1',
    name,
    global_start_time: time(0),
    metadata: { video_editor: { width: layout.width, height: layout.height, revision: comp.rev } },
    tracks: {
      OTIO_SCHEMA: 'Stack.1',
      name: 'Tracks',
      metadata: {},
      effects: [],
      markers: [],
      source_range: null,
      children: tracks,
    },
  };
  return { content: `${JSON.stringify(document, null, 2)}\n`, captions, notes: [...notes] };
}
