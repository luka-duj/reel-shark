import { resolve } from 'node:path';
import { quoteFilterArg } from '../ffmpeg/escape.js';
import { fontFileFor } from '../ffmpeg/font.js';
import { glyphWidthsFor, textWidthEm } from './captions.js';
import type { FfmpegStep } from './compile.js';
import type { Composition } from './composition.js';
import { graphicPng } from './graphic-assets.js';

/** Both the frame monitor and the timeline renderer use this same compositor.
 * A still has a fixed animation phase; a video evaluates it on its frame clock. */
export function graphicsStep(
  comp: Composition,
  input: string,
  output: string,
  dir: string,
  tag: string,
  atSec?: number,
  scale = 1,
): FfmpegStep {
  const inset = Math.max(1, Math.round(12 * scale));
  const args = ['-y', '-i', input];
  const graph: string[] = [];
  const textFiles: FfmpegStep['textFiles'] = [];
  let upstream = '0:v';
  let inputNumber = 1;
  for (const [index, item] of (comp.graphics ?? []).entries()) {
    const start = item.startSec;
    const end = start + item.durationSec;
    if (atSec !== undefined && (atSec < start || atSec >= end)) continue;
    const clock = atSec === undefined ? 't' : String(atSec);
    const intro = Math.min(0.24, item.durationSec);
    const opacity = item.entrance === 'none' ? '1' : `clip((${clock}-${start})/${intro},0,1)`;
    const x = Math.round(comp.width * item.x);
    const horizontal =
      item.entrance === 'slide'
        ? `${x}-${Math.round(comp.width * 0.045)}*pow(1-(${opacity}),3)`
        : String(x);
    const y = Math.round(comp.height * item.y);
    const w = Math.max(2, 2 * Math.floor((comp.width * item.width) / 2));
    const h = Math.max(2, 2 * Math.floor((comp.height * item.height) / 2));
    const position =
      item.entrance === 'rise' ? `${y}+${Math.round(20 * scale)}*pow(1-(${opacity}),2)` : String(y);
    const outputLabel = `graphic${index}`;
    const window =
      atSec === undefined ? `:enable=${quoteFilterArg(`gte(t,${start})*lt(t,${end})`)}` : '';
    if (item.path) {
      args.push('-loop', '1', '-framerate', String(comp.fps), '-i', graphicPng(item.path));
      const alpha =
        atSec === undefined
          ? item.entrance === 'none'
            ? ''
            : `,fade=t=in:st=${start}:d=${intro}:alpha=1`
          : ',colorchannelmixer=aa=' +
            (item.entrance === 'none' ? 1 : Math.min(1, (atSec - start) / intro));
      const image = `asset${index}`;
      graph.push(
        '[' +
          inputNumber +
          ':v]format=rgba,scale=' +
          w +
          ':' +
          h +
          ':force_original_aspect_ratio=decrease,pad=' +
          w +
          ':' +
          h +
          ':(ow-iw)/2:(oh-ih)/2:color=black@0' +
          alpha +
          '[' +
          image +
          ']',
      );
      graph.push(
        '[' +
          upstream +
          '][' +
          image +
          ']overlay=x=' +
          quoteFilterArg(horizontal) +
          ':y=' +
          quoteFilterArg(position) +
          ':eval=frame:shortest=1' +
          window +
          '[' +
          outputLabel +
          ']',
      );
      inputNumber++;
    } else if (item.text) {
      const file = resolve(dir, `graphic-${tag}-${index}.txt`);
      textFiles.push({ path: file, content: item.text });
      const font = fontFileFor(item.text, { always: true });
      const lines = item.text.split('\n');
      const widths = glyphWidthsFor(item.text);
      const longest = Math.max(...lines.map((line) => textWidthEm(line, widths)));
      const size = Math.max(
        1,
        Math.floor(
          Math.min(
            comp.width * 0.071,
            (w - 2 * inset) / Math.max(1, longest),
            (h - 2 * inset) / (lines.length * 1.15),
          ),
        ),
      );
      graph.push(
        '[' +
          upstream +
          ']drawtext=textfile=' +
          quoteFilterArg(file) +
          (font ? `:fontfile=${quoteFilterArg(font)}` : '') +
          ':expansion=none:fontsize=' +
          size +
          ':fontcolor=0x' +
          item.color.slice(1) +
          `:box=1:boxborderw=${Math.max(1, Math.round(10 * scale))}:boxcolor=0x` +
          item.background.slice(1) +
          ':x=' +
          quoteFilterArg(`${horizontal}+${inset}`) +
          ':y=' +
          quoteFilterArg(`${position}+${inset}`) +
          ':alpha=' +
          quoteFilterArg(opacity) +
          window +
          '[' +
          outputLabel +
          ']',
      );
    }
    upstream = outputLabel;
  }
  if (graph.length)
    args.push(
      '-filter_complex_threads',
      '2',
      '-filter_complex',
      graph.join(';'),
      '-map',
      `[${upstream}]`,
    );
  else args.push('-map', '0:v:0');
  args.push(
    ...(atSec === undefined
      ? [
          '-map',
          '0:a:0',
          '-c:a',
          'copy',
          '-c:v',
          'libx264',
          '-preset',
          'fast',
          '-crf',
          '18',
          '-pix_fmt',
          'yuv420p',
          '-movflags',
          '+faststart',
        ]
      : ['-an', '-frames:v', '1', '-q:v', '2']),
    output,
  );
  return { label: 'graphics', args, output, textFiles };
}
