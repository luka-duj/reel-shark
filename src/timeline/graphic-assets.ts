import { closeSync, openSync, readSync } from 'node:fs';
import { extname } from 'node:path';
import { resolveInWorkspace } from '../workspace.js';

export function graphicPng(path: string) {
  const resolved = resolveInWorkspace(path);
  if (extname(resolved).toLowerCase() !== '.png') throw new Error('Graphics require a local PNG.');
  const signature = Buffer.alloc(24);
  const handle = openSync(resolved, 'r');
  try {
    const bytes = readSync(handle, signature, 0, signature.length, 0);
    if (
      bytes < 24 ||
      signature.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
      signature.toString('ascii', 12, 16) !== 'IHDR' ||
      Math.min(signature.readUInt32BE(16), signature.readUInt32BE(20)) === 0 ||
      Math.max(signature.readUInt32BE(16), signature.readUInt32BE(20)) > 8192
    ) {
      throw new Error('Graphic must be a PNG no larger than 8192 pixels on either side.');
    }
  } finally {
    closeSync(handle);
  }
  return resolved;
}
