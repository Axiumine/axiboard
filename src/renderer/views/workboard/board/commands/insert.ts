// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// insert.ts — what the Insert menu offers: the drawing things and, from the registry, every widget.
import type { WidgetData } from '../../../../../../shared/src/workboard/widgets/widget';
import { WIDGETS, WIDGET_IDS, type WidgetId } from '../../../../../../shared/src/workboard/widgets/registry';
import { place, type Placed } from '../hands/create';
import type { Kit } from '../kit';
import { tell } from '../session/select';
import type { Tool } from '../session/state';
import { pickPictures } from './images';
import { add, centred, element, middle, SIZES } from './make';

export interface Insertable {
  section: string;
  label: string;
  icon: string;
  run?: (kit: Kit) => void;
  /** The widget whose existing things are chosen from next. */
  lists?: WidgetId;
}

export function placeWidget(kit: Kit, id: WidgetId, data: WidgetData): void {
  const { size, version } = WIDGETS[id];
  add(kit, [element(kit, 'widget', centred(middle(kit), size), { widget: id, v: version, data })]);
  kit.focus();
}

async function makeWidget(kit: Kit, id: WidgetId): Promise<void> {
  const answer = await kit.host.widget(kit.projectId, { widget: id, do: 'make', fields: { name: 'untitled', text: '' } });
  if (answer.ok && answer.data) placeWidget(kit, id, answer.data);
  else tell(kit, answer.ok ? 'Nothing was made.' : answer.error);
}

const placed =
  (kind: Placed) =>
  (kit: Kit): void => {
    const [x, y] = middle(kit);
    const [w, h] = SIZES[kind];
    place(kit, kind, [x - w / 2, y - h / 2, w, h]);
  };

const tool =
  (wanted: Tool) =>
  (kit: Kit): void => {
    kit.ui.setState({ tool: wanted });
    kit.focus();
  };

const BASICS: readonly Insertable[] = [
  { section: 'Basics', label: 'Sticky note', icon: 'sticky', run: placed('sticky') },
  { section: 'Basics', label: 'Text', icon: 'text', run: placed('text') },
  { section: 'Basics', label: 'Shape', icon: 'shape', run: placed('shape') },
  { section: 'Basics', label: 'Connector', icon: 'connector', run: tool('connector') },
  { section: 'Basics', label: 'Frame', icon: 'frame', run: placed('frame') },
  { section: 'Basics', label: 'Image…', icon: 'image', run: pickPictures },
];

const SECTIONS = { documents: 'Documents', content: 'Diagrams and content', data: 'Data', project: 'Project objects', overview: 'Overview' } as const;

function widgets(): Insertable[] {
  return WIDGET_IDS.flatMap((id): Insertable[] => {
    const { title, group, icon, edits } = WIDGETS[id];
    const section = SECTIONS[group];
    const existing: Insertable = { section, label: edits === 'place' ? `Existing ${title.toLowerCase()}…` : `${title}…`, icon, lists: id };
    return edits === 'place' ? [{ section, label: title, icon, run: (kit) => void makeWidget(kit, id) }, existing] : [existing];
  });
}

/** With `@`, only what exists already. */
export function insertables(mark: '/' | '@'): Insertable[] {
  const all = [...BASICS, ...widgets()];
  return mark === '@' ? all.filter(({ lists }) => lists !== undefined) : all;
}
