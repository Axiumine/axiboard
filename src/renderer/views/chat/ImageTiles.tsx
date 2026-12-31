// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The images of a message and of a tool's result, and the viewer a click opens.
import { createContext, useContext, useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import type { ChatImage } from '../../../../shared/src/chat/transcript';
import { ZoomableImage } from '../../ui/ZoomableImage';
import { present } from '../../../common/present';

export type OpenImages = (images: ChatImage[], index: number) => void;

/** How a tile opens the viewer: ChatView provides it. */
export const ImageViewerContext = createContext<OpenImages | null>(null);

function Tile({ images, index, more }: Readonly<{ images: ChatImage[]; index: number; more?: number | undefined }>) {
  const open = useContext(ImageViewerContext);
  return (
    <button type="button" className="chat-tile" onClick={() => open?.(images, index)} aria-label={more ? `${more} more images` : `Image ${index + 1} of ${images.length}, opens full screen`}>
      <img src={present(images[index], 'image of the tile').uri} alt="" />
      {more ? <span className="chat-tile-more">+{more}</span> : null}
    </button>
  );
}

/** A message's images, above its text: one picture, or a 2x2 grid with "+N" on the fourth tile. */
export function ImageTiles({ images }: Readonly<{ images: ChatImage[] }>) {
  if (!images.length) return null;
  const shown = images.slice(0, 4);
  const extra = images.length - 4;
  return (
    <div className={'chat-tiles' + (images.length === 1 ? ' chat-tiles-single' : '')}>
      {shown.map((_, index) => (
        <Tile key={index} images={images} index={index} more={index === 3 && extra > 0 ? extra + 1 : undefined} />
      ))}
    </div>
  );
}

/** An image in a tool's result (a screenshot). */
export function ResultImage({ images, index }: Readonly<{ images: ChatImage[]; index: number }>) {
  const open = useContext(ImageViewerContext);
  return (
    <button type="button" className="chat-shot" onClick={() => open?.(images, index)} aria-label="Screenshot, opens full screen">
      <img src={present(images[index], 'image of the result').uri} alt="" />
    </button>
  );
}

/** The pictures full size over the conversation; arrows go through them, Escape or a click closes. */
export function ImageViewer({ images, index, onIndex, onClose }: Readonly<{ images: ChatImage[]; index: number; onIndex: (index: number) => void; onClose: () => void }>): ReactNode {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    root.current?.focus();
  }, []);
  const image = images[index];
  if (!image) return null;
  const step = (by: number) => onIndex((index + by + images.length) % images.length);
  return (
    <div
      ref={root}
      className="chat-viewer"
      role="dialog"
      aria-label="Image"
      tabIndex={-1}
      onClick={onClose}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          onClose();
        } else if (event.key === 'ArrowRight' && images.length > 1) step(1);
        else if (event.key === 'ArrowLeft' && images.length > 1) step(-1);
      }}
    >
      <div className="chat-viewer-box">
        <ZoomableImage key={index} src={image.uri} alt="" onClick={(event) => event.stopPropagation()} />
      </div>
      {images.length > 1 ? (
        <div className="chat-viewer-count">
          {index + 1} / {images.length}
        </div>
      ) : null}
    </div>
  );
}
