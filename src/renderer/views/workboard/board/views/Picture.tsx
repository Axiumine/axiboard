// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Picture.tsx — an image of the project, shown only through <img>: what an SVG holds never runs.
import { useEffect, useState, type ReactElement } from 'react';
import type { ElementWith } from '../../../../../../shared/src/workboard/types';
import { useKit } from '../kit';

export function Picture({ element }: Readonly<{ element: ElementWith<'image'> }>): ReactElement {
  const { assets } = useKit();
  const { path, radius, decorative } = element.props;
  const [source, setSource] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let isGone = false;
    void assets.get(path).then((found) => {
      if (!isGone) setSource(found);
    });
    return () => {
      isGone = true;
    };
  }, [assets, path]);
  if (!source) return <div className="wb-missing">{source === null ? `Missing picture: ${path}` : ''}</div>;
  return <img src={source} alt={decorative ? '' : (element.alt ?? path)} draggable={false} style={radius === undefined ? undefined : { borderRadius: radius }} />;
}
