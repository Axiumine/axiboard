// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// DrawingView.tsx — the card of a diagram or a layout: what its file holds, read again when the board changes, as an agent
// rewrites the file with no change to the card.
import { useEffect, useState, useSyncExternalStore, type ReactElement } from 'react';
import { same } from '../../../../../shared/src/workboard/same';
import type { DrawingRead } from '../../../../../shared/src/workboard/widgets/requests';
import { useKit } from '../board/kit';
import { Drawing } from './Drawing';
import type { WidgetViewProps } from './view';

function useDrawing({ element, data }: WidgetViewProps): DrawingRead | null {
  const { host, projectId, store } = useKit();
  const rev = useSyncExternalStore(store.changed.on, () => store.board.rev);
  const [read, setRead] = useState<DrawingRead | null>(null);
  const { widget } = element.props;
  useEffect(() => {
    let isOld = false;
    void host.widget(projectId, { widget, do: 'read', data }).then((answer) => {
      const next = answer.ok ? (answer.value as DrawingRead) : { error: answer.error };
      // The same file keeps the same drawing.
      if (!isOld) setRead((before) => (same(before, next) ? before : next));
    });
    return () => {
      isOld = true;
    };
  }, [host, projectId, widget, data, rev]);
  return read;
}

export function DrawingView(props: Readonly<WidgetViewProps>): ReactElement | null {
  const read = useDrawing(props);
  if (!read) return null;
  if ('missing' in read) return <p>The file is not there any more.</p>;
  if ('error' in read) return <p>{read.error}</p>;
  const path = props.data['path'];
  return <Drawing elements={read.elements} label={typeof path === 'string' ? path : 'Drawing'} />;
}
