// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// WidgetCard.tsx — a widget on the board: its header, and the view its registry gives it; with none, what it says of itself.
// One that this version does not know stays as it is.
import type { ReactElement } from 'react';
import type { ElementWith } from '../../../../../../shared/src/workboard/types';
import { isWidgetId, readWidget } from '../../../../../../shared/src/workboard/widgets/registry';
import { Icon } from '../../ui/icons';
import { WIDGET_VIEWS } from '../../widgets/registry';

type Known = ReturnType<typeof readWidget>;

function Body({ element, known }: Readonly<{ element: ElementWith<'widget'>; known: Known }>): ReactElement {
  if (!known) return <p>This widget comes from a newer version.</p>;
  const View = isWidgetId(element.props.widget) ? WIDGET_VIEWS[element.props.widget] : null;
  return View ? <View element={element} data={known.data} /> : <p>{known.def.title}</p>;
}

export function WidgetCard({ element }: Readonly<{ element: ElementWith<'widget'> }>): ReactElement {
  const known = readWidget(element.props);
  const title = known ? known.def.summary(known.data) : element.props.widget;
  return (
    <>
      <div className="wb-card-head">
        <Icon name={known?.def.icon ?? 'widget'} size={14} />
        <b>{element.name ?? title}</b>
      </div>
      <div className="wb-card-body">
        <Body element={element} known={known} />
      </div>
    </>
  );
}
