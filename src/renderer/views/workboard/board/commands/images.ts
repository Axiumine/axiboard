// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// images.ts — pictures from outside: kept in the project's folder, then shown on the board.
import { LIMITS } from '../../../../../../shared/src/workboard/limits';
import type { NewElement, Point } from '../../../../../../shared/src/workboard/types';
import type { Kit } from '../kit';
import { tell } from '../session/select';
import { add, centred, element, middle } from './make';

const KINDS: Readonly<Record<string, string>> = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp', 'image/svg+xml': '.svg', 'image/avif': '.avif' };
const LARGEST_SIDE = 8192;
const SHOWN_SIDE = 400;

export const isPicture = (file: File): boolean => Object.hasOwn(KINDS, file.type);

/** The size of a picture, and the picture scaled down when a side is too long. */
async function read(file: File): Promise<{ blob: Blob; size: Point }> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const width = image.naturalWidth || SHOWN_SIDE;
    const height = image.naturalHeight || SHOWN_SIDE;
    const scale = Math.min(1, LARGEST_SIDE / Math.max(width, height));
    if (scale === 1 || file.type === 'image/svg+xml') return { blob: file, size: [width, height] };
    const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(width * scale), height: Math.round(height * scale) });
    canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, file.type));
    return { blob: blob ?? file, size: [canvas.width, canvas.height] };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function keep(kit: Kit, file: File, at: Point): Promise<NewElement | null> {
  const ext = KINDS[file.type];
  if (!ext) return null;
  const { blob, size } = await read(file);
  if (blob.size > LIMITS.imageBytes) {
    tell(kit, 'This picture is too large: at most 20 MB.');
    return null;
  }
  if (blob !== file) tell(kit, 'The picture was made smaller.');
  const name = `${file.name.replace(/\.[a-z0-9]+$/i, '') || 'picture'}${ext}`;
  const answer = await kit.host.addAsset(kit.projectId, name, new Uint8Array(await blob.arrayBuffer()));
  if ('error' in answer) {
    tell(kit, answer.error);
    return null;
  }
  const scale = Math.min(1, SHOWN_SIDE / Math.max(...size));
  return element(kit, 'image', centred(at, [size[0] * scale, size[1] * scale]), { path: answer.path, natural: size });
}

export async function addPictures(kit: Kit, files: readonly File[], at: Point = middle(kit)): Promise<void> {
  let [x, y] = at;
  for (const file of files.filter(isPicture)) {
    const made = await keep(kit, file, [x, y]).catch(() => {
      tell(kit, `${file.name} could not be read as a picture.`);
      return null;
    });
    if (made) add(kit, [made]);
    x += 24;
    y += 24;
  }
}

/** Asks the system for pictures. */
export function pickPictures(kit: Kit): void {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: Object.keys(KINDS).join(','), multiple: true });
  input.addEventListener('change', () => void addPictures(kit, [...(input.files ?? [])]));
  input.click();
}
