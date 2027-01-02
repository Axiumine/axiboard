// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// WidgetCard.tsx — a widget on the board: its header, and what it shows. Loading, a file that is gone, an error and a
// widget of a newer version are drawn here, once for all of them; a view only draws what was read.
import { useMemo, useSyncExternalStore, type ReactElement } from 'react';
import type { ElementWith } from '../../../../../../shared/src/workboard/types';
import { isWidgetId, readWidget, type WidgetId } from '../../../../../../shared/src/workboard/widgets/registry';
import type { WidgetData } from '../../../../../../shared/src/workboard/widgets/widget';
import { Icon } from '../../ui/icons';
import { readingOf, targetOf } from '../../widgets/reading';
import { WIDGET_VIEWS } from '../../widgets/registry';
import type { Place } from '../../widgets/view';
import { openWidget } from '../commands/open';
import { useKit } from '../kit';

interface Known {
  element: ElementWith<'widget'>;
  widget: WidgetId;
  data: WidgetData;
  isSelected: boolean;
}

function Body({ element, widget, data, isSelected }: Readonly<Known>): ReactElement | null {
  const kit = useKit();
  const { host, projectId } = kit;
  const reading = readingOf({ host, projectId, widget, data });
  const read = useSyncExternalStore(reading.subscribe, reading.snapshot);
  const target = useMemo(() => targetOf(data), [data]);
  const { View } = WIDGET_VIEWS[widget];
  if (read.state === 'loading') return <p>Loading…</p>;
  if (read.state === 'missing') {
    return (
      <div className="wb-state">
        <b>This file is no longer there</b>
        <span>{target?.path}</span>
      </div>
    );
  }
  if (read.state === 'error') return <p role="alert">{read.error}</p>;
  if (!View) return null;
  const act = async (action: Readonly<Record<string, unknown>>) => {
    const answer = await host.widget(projectId, { widget, do: 'act', data, action });
    reading.reload();
    return answer;
  };
  const open = (place?: Place): void => openWidget(kit, element, place);
  const keep = (next: WidgetData): void => {
    if (!element.lock) kit.store.commit([{ op: 'patch', id: element.id, set: { props: { data: next } }, ver: element.ver }]);
  };
  return <View element={element} data={data} value={read.value} host={host} projectId={projectId} target={target} isSelected={isSelected} reload={reading.reload} act={act} open={open} keep={keep} />;
}

export function WidgetCard({ element, isSelected }: Readonly<{ element: ElementWith<'widget'>; isSelected: boolean }>): ReactElement {
  const known = readWidget(element.props);
  const { widget } = element.props;
  const title = known ? known.def.summary(known.data) : widget;
  return (
    <>
      <div className="wb-card-head">
        <Icon name={known?.def.icon ?? 'widget'} size={14} />
        <b>{element.name ?? title}</b>
      </div>
      <div className="wb-card-body">{known && isWidgetId(widget) ? <Body element={element} widget={widget} data={known.data} isSelected={isSelected} /> : <p>Made with a newer version of Axiboard. It is kept as it is: you can move it, connect it and delete it.</p>}</div>
    </>
  );
}
