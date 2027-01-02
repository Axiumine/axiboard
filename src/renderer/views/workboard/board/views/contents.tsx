// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// contents.tsx — what is inside the frame of each kind of element.
import { memo, type CSSProperties, type ReactElement } from 'react';
import { fitSize } from '../../../../../../shared/src/workboard/fit';
import { EMPTY } from '../../../../../../shared/src/workboard/rich';
import { shapePath, textRoom } from '../../../../../../shared/src/workboard/shape-paths';
import type { BoardElement, ElementWith, Line, Rich } from '../../../../../../shared/src/workboard/types';
import { Editor } from '../text/Editor';
import { TitleInput } from '../text/TitleInput';
import { lineColor, fillColor } from './colors';
import { Picture } from './Picture';
import { RichText } from './RichText';
import { WidgetCard } from './WidgetCard';

interface ContentProps {
  element: BoardElement;
  isEditing: boolean;
  isSelected: boolean;
}

const FONTS = { sans: 'var(--ui-font, system-ui, sans-serif)', serif: 'Georgia, "Times New Roman", serif', mono: 'var(--code-font, ui-monospace, Menlo, monospace)' } as const;

function Words({ element, rich, isEditing }: { element: BoardElement; rich: Rich; isEditing: boolean }): ReactElement {
  return isEditing ? <Editor id={element.id} /> : <RichText rich={rich} />;
}

export function stickySize({ box: [, , w, h], props: { text, size } }: ElementWith<'sticky'>): number {
  return size === 'auto' ? fitSize(text, w - 28, h - 28) : size;
}

function Sticky({ element, isEditing }: Readonly<{ element: ElementWith<'sticky'>; isEditing: boolean }>): ReactElement {
  return (
    <div className="wb-words" style={{ fontSize: stickySize(element) }}>
      <Words element={element} rich={element.props.text} isEditing={isEditing} />
    </div>
  );
}

function TextBox({ element, isEditing }: Readonly<{ element: ElementWith<'text'>; isEditing: boolean }>): ReactElement {
  const { font, size, color, align, text } = element.props;
  return (
    <div className="wb-words" style={{ fontFamily: FONTS[font], fontSize: size, color: lineColor(color), textAlign: align }}>
      <Words element={element} rich={text} isEditing={isEditing} />
    </div>
  );
}

const DASHES = { dashed: '6 4', dotted: '2 4' } as const;

function outline({ width, color, dash }: Line, fill: string): CSSProperties {
  return { fill: fillColor(fill), stroke: lineColor(color), strokeWidth: width, ...(dash && { strokeDasharray: DASHES[dash] }) };
}

function Shape({ element, isEditing }: Readonly<{ element: ElementWith<'shape'>; isEditing: boolean }>): ReactElement {
  const { shape, fill, line, text, size = 14, color, valign = 'middle' } = element.props;
  const [, , w, h] = element.box;
  const [x, y, width, height] = textRoom(shape, w, h);
  return (
    <>
      <svg className="wb-outline" width={w} height={h} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true">
        <path d={shapePath(shape, w, h)} style={outline(line, fill)} />
      </svg>
      <div className="wb-words" data-valign={valign} style={{ left: x, top: y, width, height, fontSize: size, ...(color && { color: lineColor(color) }) }}>
        {text || isEditing ? <Words element={element} rich={text ?? EMPTY} isEditing={isEditing} /> : null}
      </div>
    </>
  );
}

function Frame({ element, isEditing }: Readonly<{ element: ElementWith<'frame'>; isEditing: boolean }>): ReactElement {
  return <div className="wb-frame-title">{isEditing ? <TitleInput id={element.id} /> : element.props.title || 'Frame'}</div>;
}

export const Contents = memo(function Contents({ element, isEditing, isSelected }: ContentProps): ReactElement | null {
  switch (element.kind) {
    case 'sticky':
      return <Sticky element={element} isEditing={isEditing} />;
    case 'text':
      return <TextBox element={element} isEditing={isEditing} />;
    case 'shape':
      return <Shape element={element} isEditing={isEditing} />;
    case 'frame':
      return <Frame element={element} isEditing={isEditing} />;
    case 'image':
      return <Picture element={element} />;
    case 'widget':
      return <WidgetCard element={element} isSelected={isSelected} />;
    default:
      return null;
  }
});
