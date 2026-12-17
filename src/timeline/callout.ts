import { quoteFilterArg as q } from '../ffmpeg/escape.js';
import { type Shot, TargetSchema } from './shot.js';

// A single transparent pointer sprite. Draw it once and let framesync reuse
// it. The tip is at (0,0), so the overlay coordinates are the click point.
function pointer() {
  // Triangular head and tilted stem. Inset the white fill for a dark outline
  // that remains visible on both light and dark product screens.
  const arrow =
    'min(1,gte(Y,0.84*X)*lte(Y,max(18,26-X))+gte(Y,16)*between(2*X-Y,-5,7)*lte(X+2*Y,74))';
  const inside =
    'gte(X,2)*gte(Y,0.84*X+3)*lte(Y,max(16,23-X))+gte(Y,14)*between(2*X-Y,-1,3)*lte(X+2*Y,70)';
  const fill = q(`if(${inside},255,20)`);
  return `color=black:s=24x32,trim=end_frame=1,format=gbrap,geq=r=${fill}:g=${fill}:b=${fill}:a=${q(`255*${arrow}`)}[pointer]`;
}

// Paint before framing. Source-relative coordinates follow zooms, alternate
// pictures, trims and splits without storing a second set of canvas keys.
export function calloutInput(
  input: string,
  callout: NonNullable<Shot['callout']>,
  sourceIn: number,
) {
  const { x, y, width, height, cursor, color } = TargetSchema.parse(callout);
  const start = callout.sourceStart - sourceIn;
  const span = callout.sourceEnd - callout.sourceStart;
  const time = `(t-(${start}))`;
  const active = `gte(${time},0)*lt(${time},${span})`;
  const phase = `(${time}/${Math.min(1, span)})`;
  const click = `(between(${phase},0.42,0.52)+between(${phase},0.64,0.74))`;
  const rect = `drawbox=x=iw*${x}:y=ih*${y}:w=iw*${width}:h=ih*${height}`;
  const accent = '0x' + color.slice(1);
  const boxes = [
    `${rect}:color=black@0.60:t=5:enable=${q(active)}`,
    `${rect}:color=${accent}:t=3:enable=${q(active)}`,
    `${rect}:color=${accent}@0.28:t=fill:enable=${q(active + '*' + click)}`,
  ].join(',');
  if (!cursor) return input + boxes + ',';
  const ease = `pow(1-clip(${phase}/0.42,0,1),3)`;
  const left = `W*${x + width / 2}+W*${x < 0.5 ? 0.12 : -0.12}*${ease}`;
  const top = `H*${y + height / 2}+H*${y < 0.5 ? 0.15 : -0.15}*${ease}+3*${click}`;
  return `${input}${boxes}[focus];${pointer()};[focus][pointer]overlay=x=${q(left)}:y=${q(top)}:enable=${q(active)}:eval=frame:eof_action=repeat,`;
}
