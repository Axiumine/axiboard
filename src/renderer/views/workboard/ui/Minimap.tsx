// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Minimap.tsx — the whole board small, with what is in sight: press or drag on it to go there.
import { useEffect, useRef, type PointerEvent, type ReactElement } from 'react';
import { around } from '../../../../../shared/src/workboard/geometry';
import type { Box } from '../../../../../shared/src/workboard/types';
import { useKit, useUi, type Kit } from '../board/kit';

const WIDE = 150;
const TALL = 92;

interface Scale {
  scale: number;
  x: number;
  y: number;
}

function draw(kit: Kit, canvas: HTMLCanvasElement): Scale | null {
  const pen = canvas.getContext('2d');
  const paint = kit.engine.paint();
  if (!pen || !paint) return null;
  const view = kit.engine.seen();
  const shown = kit.store.doc.all().filter(({ kind, hidden }) => kind !== 'connector' && kind !== 'group' && !hidden);
  const boxes = shown.map((element) => element.box);
  const [x, y, w, h] = around([...boxes, view]) as Box;
  const scale = Math.min(WIDE / w, TALL / h);
  const at: Scale = { scale, x: x - (WIDE / scale - w) / 2, y: y - (TALL / scale - h) / 2 };
  const ratio = window.devicePixelRatio;
  canvas.width = WIDE * ratio;
  canvas.height = TALL * ratio;
  pen.setTransform(scale * ratio, 0, 0, scale * ratio, -at.x * scale * ratio, -at.y * scale * ratio);
  // Frames pale, so that what they hold is seen in them.
  for (const { kind, box } of shown) {
    pen.fillStyle = kind === 'frame' ? paint.veil : paint.faint;
    pen.fillRect(...box);
  }
  pen.strokeStyle = paint.ink;
  pen.lineWidth = 1 / scale;
  pen.strokeRect(...view);
  return at;
}

function useMap(kit: Kit): { canvas: React.RefObject<HTMLCanvasElement | null>; scale: React.RefObject<Scale | null> } {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scale = useRef<Scale | null>(null);
  useEffect(() => {
    let frame = 0;
    // Once a frame at most, however often the view moves.
    const later = (): void => {
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        if (canvas.current) scale.current = draw(kit, canvas.current);
      });
    };
    const stops = [kit.engine.moved.on(later), kit.engine.subscribe(later), kit.store.doc.changed.on(later)];
    later();
    return () => {
      cancelAnimationFrame(frame);
      for (const stop of stops) stop();
    };
  }, [kit]);
  return { canvas, scale };
}

function Map_(): ReactElement {
  const kit = useKit();
  const { canvas, scale } = useMap(kit);
  const go = (event: PointerEvent<HTMLCanvasElement>): void => {
    const at = scale.current;
    if (!at || event.buttons === 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - rect.left) / at.scale + at.x;
    const y = (event.clientY - rect.top) / at.scale + at.y;
    const { z } = kit.engine.view;
    kit.engine.show({ z, x: kit.engine.size.width / 2 - x * z, y: kit.engine.size.height / 2 - y * z });
  };
  return (
    <div className="wb-float wb-minimap" title="Map of the board: press or drag to move">
      <canvas
        ref={canvas}
        style={{ width: WIDE, height: TALL }}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          go(event);
        }}
        onPointerMove={go}
        aria-hidden="true"
      />
    </div>
  );
}

export function Minimap(): ReactElement | null {
  const isShown = useUi((state) => state.isMinimapShown);
  const { store } = useKit();
  return isShown && store.doc.size > 0 ? <Map_ /> : null;
}
