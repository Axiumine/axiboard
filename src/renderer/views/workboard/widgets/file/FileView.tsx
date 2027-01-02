// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// FileView.tsx — the card of any file: its name, kind, size and when it changed; a picture shows itself.
import { useEffect, useState, type ReactElement } from 'react';
import type { FileAbout } from '../../../../../../shared/src/workboard/widgets/requests';
import type { WidgetViewProps } from '../view';

const PICTURE = /\.(?:png|jpe?g|gif|webp|svg|avif)$/i;
const UNITS = ['bytes', 'KB', 'MB', 'GB'];

function sizeText(size: number): string {
  let value = size;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${unit === 0 ? value : value.toFixed(1)} ${UNITS[unit] ?? ''}`;
}

const kindOf = (path: string): string => {
  const ext = /\.([a-z0-9]{1,8})$/i.exec(path)?.[1];
  return ext ? `${ext.toUpperCase()} file` : 'File';
};

const when = (time: number): string => new Date(time).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** The picture itself, shown only through <img>. */
function Preview({ host, projectId, target, value }: Readonly<WidgetViewProps>): ReactElement | null {
  const [source, setSource] = useState('');
  const path = target?.path ?? '';
  useEffect(() => {
    if (!target || !PICTURE.test(path)) return;
    const name = path.split(/[\\/]/).at(-1) ?? '';
    // The card knows when the file changed: the address says so, and the picture is read again.
    void host.media(projectId, target).then((media) => setSource(`${media(name)}?t=${(value as { modified?: number }).modified ?? 0}`));
  }, [host, projectId, target, path, value]);
  return source ? <img className="wb-file-picture" src={source} alt={path} draggable={false} /> : null;
}

export function FileView(props: Readonly<WidgetViewProps>): ReactElement {
  const about = props.value as FileAbout;
  const path = props.target?.path ?? '';
  return (
    <div className="wb-file">
      <Preview {...props} />
      <p>{'size' in about ? `${kindOf(path)} · ${sizeText(about.size)} · ${when(about.modified)}` : kindOf(path)}</p>
      <p className="wb-file-path">{path}</p>
    </div>
  );
}
