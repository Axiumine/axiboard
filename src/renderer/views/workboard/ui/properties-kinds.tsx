// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// properties-kinds.tsx — the properties of each kind of element.
import type { ReactElement } from 'react';
import { COLORS } from '../../../../../shared/src/workboard/colors';
import { SHAPES } from '../../../../../shared/src/workboard/shapes';
import type { BoardElement, Cap, ElementWith, End } from '../../../../../shared/src/workboard/types';
import { useKit } from '../board/kit';
import { titleOf } from '../board/model/names';
import { fillColor, lineColor } from '../board/views/colors';
import { SHAPE_NAMES } from './Dock';
import { Choices, Select, Swatches } from './properties-parts';
import { change, recolor } from './quick-items';

const WIDTHS = [
  [1, '1 px'],
  [1.5, '1.5 px'],
  [3, '3 px'],
  [5, '5 px'],
] as const;
const SIZES = [
  [13, '13'],
  [15, '15'],
  [20, '20'],
  [28, '28'],
] as const;
const ALIGNS = [
  ['left', 'Left'],
  ['center', 'Centre'],
  ['right', 'Right'],
] as const;
const DASHES = [
  ['solid', 'Solid'],
  ['dashed', 'Dashed'],
  ['dotted', 'Dotted'],
] as const;
const CAPS: readonly (readonly [Cap, string])[] = [
  ['none', 'None'],
  ['arrow', 'Arrow'],
  ['triangle', 'Triangle'],
  ['circle', 'Circle'],
  ['diamond', 'Diamond'],
  ['bar', 'Bar'],
];
const ROUTES = [
  ['straight', 'Straight'],
  ['elbow', 'Elbow'],
  ['curve', 'Curve'],
] as const;

function Fill({ element, value }: Readonly<{ element: BoardElement; value: string }>): ReactElement {
  const kit = useKit();
  const colors = element.kind === 'sticky' ? COLORS : ['none', ...COLORS];
  return <Swatches title={element.kind === 'sticky' ? 'Colour' : 'Fill'} value={value} colors={colors} css={fillColor} set={(color) => change(kit, recolor(color))} />;
}

function TextSize({ value }: Readonly<{ value: number }>): ReactElement {
  const kit = useKit();
  return <Choices title="Text size" value={value} options={SIZES} set={(size) => change(kit, () => ({ size }))} />;
}

function Sticky({ element }: Readonly<{ element: ElementWith<'sticky'> }>): ReactElement {
  const kit = useKit();
  const { color, size } = element.props;
  return (
    <>
      <Fill element={element} value={color} />
      <Choices title="Text size" value={size} options={[['auto', 'Auto'] as const, ...SIZES]} set={(next) => change(kit, () => ({ size: next }))} />
    </>
  );
}

function TextBox({ element }: Readonly<{ element: ElementWith<'text'> }>): ReactElement {
  const kit = useKit();
  const { size, align, font, color } = element.props;
  return (
    <>
      <TextSize value={size} />
      <Choices
        title="Font"
        value={font}
        options={[
          ['sans', 'Sans'],
          ['serif', 'Serif'],
          ['mono', 'Mono'],
        ]}
        set={(next) => change(kit, () => ({ font: next }))}
      />
      <Choices title="Alignment" value={align} options={ALIGNS} set={(next) => change(kit, () => ({ align: next }))} />
      <Swatches title="Colour" value={color} colors={['ink', ...COLORS]} css={lineColor} set={(next) => change(kit, () => ({ color: next }))} />
    </>
  );
}

function LineOf({ element }: Readonly<{ element: ElementWith<'shape'> | ElementWith<'connector'> }>): ReactElement {
  const kit = useKit();
  const { line } = element.props;
  return (
    <>
      <Choices title="Line" value={line.width} options={WIDTHS} set={(width) => change(kit, () => ({ line: { ...line, width } }))} />
      <Choices title="Stroke" value={line.dash ?? 'solid'} options={DASHES} set={(dash) => change(kit, () => ({ line: { color: line.color, width: line.width, ...(dash !== 'solid' && { dash }) } }))} />
    </>
  );
}

function Shape({ element }: Readonly<{ element: ElementWith<'shape'> }>): ReactElement {
  const kit = useKit();
  const { shape, fill, size = 14 } = element.props;
  return (
    <>
      <Select title="Shape" value={shape} options={SHAPES.map((name) => [name, SHAPE_NAMES[name]] as const)} set={(next) => change(kit, () => ({ shape: next }))} />
      <Fill element={element} value={fill} />
      <LineOf element={element} />
      <TextSize value={size} />
    </>
  );
}

const endValue = (end: End): string => ('el' in end ? end.el : '');

/** Either end is chosen from the list of the elements: a way to connect with no dragging. */
function EndSelect({ element, which }: Readonly<{ element: ElementWith<'connector'>; which: 'from' | 'to' }>): ReactElement {
  const kit = useKit();
  const { doc } = kit.store;
  const targets = doc.all().filter(({ kind, id }) => id !== element.id && kind !== 'connector' && kind !== 'group' && kind !== 'frame');
  const options = [['', 'A point of the board'] as const, ...targets.map((one) => [one.id, titleOf(one, doc.get)] as const)];
  const set = (id: string): void => {
    if (id) change(kit, () => ({ [which]: { el: id, anchor: 'auto' } }));
  };
  return <Select title={which === 'from' ? 'From' : 'To'} value={endValue(element.props[which])} options={options} set={set} />;
}

function Connector({ element }: Readonly<{ element: ElementWith<'connector'> }>): ReactElement {
  const kit = useKit();
  const { route, start, end, line } = element.props;
  return (
    <>
      <EndSelect element={element} which="from" />
      <EndSelect element={element} which="to" />
      <Choices title="Route" value={route} options={ROUTES} set={(next) => change(kit, () => ({ route: next }))} />
      <Select title="Start" value={start} options={CAPS} set={(next) => change(kit, () => ({ start: next }))} />
      <Select title="End" value={end} options={CAPS} set={(next) => change(kit, () => ({ end: next }))} />
      <Swatches title="Colour" value={line.color} colors={['gray', ...COLORS.filter((name) => name !== 'gray')]} css={lineColor} set={(color) => change(kit, recolor(color))} />
      <LineOf element={element} />
    </>
  );
}

export function KindProperties({ element }: Readonly<{ element: BoardElement }>): ReactElement | null {
  switch (element.kind) {
    case 'sticky':
      return <Sticky element={element} />;
    case 'text':
      return <TextBox element={element} />;
    case 'shape':
      return <Shape element={element} />;
    case 'connector':
      return <Connector element={element} />;
    case 'frame':
      return <Fill element={element} value={element.props.fill} />;
    default:
      return null;
  }
}
