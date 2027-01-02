// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The picture of a page, drawn when it comes into sight and again after a write to it. It is not turned: its frame is.
import { useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import type { DocumentHandle, PageLayout } from '@embedpdf/engine';

/** Whether the element is in sight or close to it. */
function useNear(element: React.RefObject<HTMLElement | null>): boolean {
  const [near, setNear] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver((entries) => setNear(entries.some((entry) => entry.isIntersecting)), { rootMargin: '600px' });
    if (element.current) observer.observe(element.current);
    return () => observer.disconnect();
  }, [element]);
  return near;
}

export function PageImage({ handle, page, width, version }: Readonly<{ handle: DocumentHandle; page: PageLayout; width: number; version: number }>): ReactElement {
  const frame = useRef<HTMLDivElement>(null);
  const near = useNear(frame);
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!near || width < 1) return;
    const wanted = { still: true };
    let revoke = (): void => {};
    void (async () => {
      const image = await handle.page(page.ref).render.image({ viewport: { kind: 'width', width: Math.round(width * window.devicePixelRatio) } });
      const made = await image.objectUrl();
      revoke = () => made.revoke();
      if (wanted.still) setUrl(made.url);
      else revoke();
    })().catch(() => {});
    return () => {
      wanted.still = false;
      // The picture shown stays until the next one is ready.
      setTimeout(revoke, 1000);
    };
  }, [handle, page.ref, width, version, near]);
  return (
    <div className="pdf-picture" ref={frame}>
      {url ? <img src={url} alt="" draggable={false} /> : null}
    </div>
  );
}
