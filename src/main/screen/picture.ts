// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A picture in memory, and what is painted over in it. It never goes to the
// disk or to a log.

import type { NativeImage } from 'electron';
import { MAX_IMAGE_BYTES } from '../tool-image';
import type { Area, Size } from './coordinates';
import type { Picture } from './eyes';

const JPEG_QUALITY = 85;
/** Black that hides, in the four bytes of a pixel. */
const BLACK = Buffer.from([0, 0, 0, 0xff]);

export class ImagePicture implements Picture {
  private readonly image: NativeImage;

  constructor(image: NativeImage) {
    this.image = image;
  }

  get size(): Size {
    return this.image.getSize();
  }

  encode(part: Area, size: Size): Buffer {
    const image = this.image.crop(part).resize({ ...size, quality: 'best' });
    const png = image.toPNG();
    return png.length > MAX_IMAGE_BYTES ? image.toJPEG(JPEG_QUALITY) : png;
  }

  pixels(part: Area): Buffer {
    return this.image.crop(part).toBitmap();
  }
}

/** A window over a picture, in its pixels. */
interface Over {
  area: Area;
  isOurs: boolean;
}

/** Paints Axiboard's windows black where nothing covers them. `windows` go from the front to the back. */
export function paintOver(pixels: Buffer, size: Size, windows: readonly Over[]): Buffer {
  const hidden = new Uint8Array(size.width * size.height);
  for (const { area, isOurs } of [...windows].reverse()) {
    const [left, right] = [Math.max(0, area.x), Math.min(size.width, area.x + area.width)];
    const bottom = Math.min(size.height, area.y + area.height);
    for (let y = Math.max(0, area.y); y < bottom && left < right; y += 1) hidden.fill(isOurs ? 1 : 0, y * size.width + left, y * size.width + right);
  }
  const painted = Buffer.from(pixels);
  hidden.forEach((isHidden, i) => {
    if (isHidden) BLACK.copy(painted, i * BLACK.length);
  });
  return painted;
}
