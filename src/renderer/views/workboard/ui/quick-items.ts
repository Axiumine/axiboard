// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// quick-items.ts — what the bar over the selection offers, by what is chosen.
import { COLORS } from '../../../../../shared/src/workboard/colors';
import type { BoardOp } from '../../../../../shared/src/workboard/ops';
import { isEmpty, joined } from '../../../../../shared/src/workboard/rich';
import type { BoardElement, ElementWith, Rich } from '../../../../../shared/src/workboard/types';
import { lineUp, order, setLock, spread } from '../board/commands/edit';
import { elementMenu } from '../board/commands/menus';
import { openWidget, partOf } from '../board/commands/open';
import type { Kit } from '../board/kit';
import { chosen } from '../board/session/select';
import { startWriting } from '../board/session/writing';
import type { MenuEntry } from '../board/session/state';
import { fillColor, lineColor } from '../board/views/colors';
import type { ButtonProps } from './Button';
import { openMenu } from './open-menu';

export type QuickItem = Omit<ButtonProps, 'children'> & { swatch?: string };

const named = (name: string): string => name.charAt(0).toUpperCase() + name.slice(1);

type Set_ = (element: BoardElement) => Readonly<Record<string, unknown>> | null;

/** Changes the props of each chosen element that `set` answers for. */
export function change(kit: Kit, set: Set_): void {
  kit.store.commit(
    chosen(kit).flatMap((element): BoardOp[] => {
      const props = element.lock ? null : set(element);
      return props ? [{ op: 'patch', id: element.id, set: { props }, ver: element.ver }] : [];
    }),
  );
}

export function recolor(color: string): Set_ {
  return (element) => {
    if (element.kind === 'sticky') return { color: color === 'none' ? 'gray' : color };
    if (element.kind === 'frame') return { fill: color };
    if (element.kind === 'shape') return { fill: color, line: { ...element.props.line, color: color === 'none' ? 'gray' : color } };
    if (element.kind === 'connector') return { line: { ...element.props.line, color: color === 'none' ? 'gray' : color } };
    return element.kind === 'text' ? { color: color === 'none' ? 'ink' : color } : null;
  };
}

const colorMenu = (kit: Kit): MenuEntry[] => [{ heading: 'Colour' }, ...['none', ...COLORS].map((name) => ({ label: named(name), swatch: name === 'none' ? 'transparent' : fillColor(name), run: () => change(kit, recolor(name)) }))];

const SIZES = [
  ['Small', 13],
  ['Medium', 15],
  ['Large', 20],
  ['Huge', 28],
] as const;

const sizeMenu = (kit: Kit): MenuEntry[] => SIZES.map(([label, size]) => ({ label, run: () => change(kit, (element) => (element.kind === 'sticky' || element.kind === 'text' || element.kind === 'shape' ? { size } : null)) }));

const allBold = (rich: Rich): boolean => rich.p.every(({ r }) => r.every(([, marks]) => marks?.b));

function bolded(kit: Kit): void {
  const words = chosen(kit).flatMap((element) => (element.kind === 'sticky' || element.kind === 'text' || element.kind === 'shape' ? (element.props.text ?? []) : []));
  const isOn = !words.filter((rich) => !isEmpty(rich)).every(allBold);
  change(kit, (element) => {
    if (element.kind !== 'sticky' && element.kind !== 'text' && element.kind !== 'shape') return null;
    const p = (element.props.text?.p ?? []).map((one) => ({ ...one, r: joined(one.r.map(([text, marks]) => [text, { ...marks, b: isOn ? true : undefined }] as never)) }));
    return { text: { p } };
  });
}

const alignMenu = (kit: Kit): MenuEntry[] => [
  ...(['left', 'center', 'right', 'top', 'middle', 'bottom'] as const).map((how) => ({ label: `Align ${how === 'center' ? 'centre' : how}`, icon: 'align', run: () => lineUp(kit, how) })),
  { label: 'Distribute horizontally', icon: 'align', disabled: chosen(kit).length < 3, run: () => spread(kit, 'x') },
  { label: 'Distribute vertically', icon: 'align', disabled: chosen(kit).length < 3, run: () => spread(kit, 'y') },
];

const layerMenu = (kit: Kit): MenuEntry[] => [
  { label: 'Bring to front', icon: 'layers', keys: '⇧]', run: () => order(kit, 'front') },
  { label: 'Bring forward', icon: 'layers', keys: ']', run: () => order(kit, 'forward') },
  { label: 'Send backward', icon: 'layers', keys: '[', run: () => order(kit, 'backward') },
  { label: 'Send to back', icon: 'layers', keys: '⇧[', run: () => order(kit, 'back') },
];

const menuItem = (kit: Kit, icon: string, label: string, items: (kit: Kit) => MenuEntry[]): QuickItem => ({ icon, label, onClick: (event) => openMenu(kit, event.currentTarget, label, items(kit)) });

const ROUTES = { elbow: 'curve', curve: 'straight', straight: 'elbow' } as const;

function wireItems(kit: Kit, { props, id }: ElementWith<'connector'>): QuickItem[] {
  return [
    { ...menuItem(kit, 'widget', 'Colour', colorMenu), swatch: props.line.color === 'gray' ? 'var(--wb-faint)' : lineColor(props.line.color) },
    { icon: 'route', label: 'Route: straight, elbow, curve', onClick: () => change(kit, () => ({ route: ROUTES[props.route] })) },
    { icon: 'swap', label: 'Swap ends', onClick: () => change(kit, () => ({ from: props.to, to: props.from })) },
    { icon: 'dash', label: 'Dashed', isOn: props.line.dash === 'dashed', onClick: () => change(kit, () => ({ line: { ...props.line, dash: props.line.dash ? undefined : 'dashed' } })) },
    { icon: 'label', label: 'Label', onClick: () => startWriting(kit, id) },
  ];
}

function colorOf(element: BoardElement | undefined): string {
  if (element?.kind === 'sticky') return element.props.color;
  return element?.kind === 'shape' || element?.kind === 'frame' ? element.props.fill : 'none';
}

function drawingItems(kit: Kit, elements: readonly BoardElement[]): QuickItem[] {
  const all = (...kinds: string[]): boolean => elements.every(({ kind }) => kinds.includes(kind));
  const [first] = elements;
  const color = colorOf(first);
  const items: QuickItem[] = [];
  if (all('sticky', 'shape', 'frame')) items.push({ ...menuItem(kit, 'widget', 'Colour', colorMenu), swatch: fillColor(color) });
  if (all('sticky', 'shape', 'text')) items.push(menuItem(kit, 'size', 'Text size', sizeMenu), { icon: 'bold', label: 'Bold', onClick: () => bolded(kit) });
  if (elements.length > 1) items.push(menuItem(kit, 'align', 'Align and distribute', alignMenu));
  items.push(menuItem(kit, 'layers', 'Layer', layerMenu));
  return items;
}

function widgetItems(kit: Kit, element: ElementWith<'widget'>): QuickItem[] {
  if (partOf(element)) return [{ icon: 'open', label: 'Open full', onClick: () => openWidget(kit, element) }];
  return [
    { icon: 'layout', label: 'Open beside', onClick: () => openWidget(kit, element, 'beside') },
    { icon: 'open', label: 'Open in a window', onClick: () => openWidget(kit, element, 'window') },
  ];
}

function kindItems(kit: Kit, elements: readonly BoardElement[]): QuickItem[] {
  const [first, more] = elements;
  if (first?.kind === 'widget' && !more) return widgetItems(kit, first);
  if (first?.kind === 'connector' && !more) return wireItems(kit, first);
  return drawingItems(kit, elements);
}

/** At most seven, and More. */
export function quickItems(kit: Kit): QuickItem[] {
  const elements = chosen(kit);
  const isLocked = elements.every(({ lock }) => lock);
  return [
    ...(isLocked ? [] : kindItems(kit, elements)),
    { icon: isLocked ? 'lock' : 'unlock', label: isLocked ? 'Unlock' : 'Lock', isOn: isLocked, onClick: () => setLock(kit, !isLocked) },
    { icon: 'sliders', label: 'Properties', onClick: () => kit.ui.setState({ right: 'properties' }) },
    menuItem(kit, 'more', 'More', elementMenu),
  ];
}
