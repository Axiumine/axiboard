// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Dock.tsx — the tools, at the bottom in the middle, and the way to insert anything.
import type { MouseEvent, ReactElement } from 'react';
import { SHAPES, type ShapeName } from '../../../../../shared/src/workboard/shapes';
import { useKit, useUi, type Kit } from '../board/kit';
import type { Tool } from '../board/session/state';
import { Button } from './Button';
import { Icon } from './icons';
import { openMenu } from './open-menu';

const TOOLS: readonly (readonly [Tool, string, string] | null)[] = [['select', 'Select', 'V'], ['hand', 'Hand', 'H'], null, ['sticky', 'Sticky note', 'N'], ['text', 'Text', 'T'], ['shape', 'Shape', 'R'], ['connector', 'Connector', 'C'], ['frame', 'Frame', 'F']];

export const SHAPE_NAMES: Readonly<Record<ShapeName, string>> = {
  rect: 'Rectangle',
  roundRect: 'Rounded rectangle',
  ellipse: 'Ellipse',
  diamond: 'Diamond',
  triangle: 'Triangle',
  parallelogram: 'Parallelogram',
  hexagon: 'Hexagon',
  cylinder: 'Cylinder',
  document: 'Document',
  cloud: 'Cloud',
  star: 'Star',
  arrow: 'Arrow',
  callout: 'Callout',
};

function shapeMenu(kit: Kit, button: Element): void {
  const { shape } = kit.ui.getState();
  openMenu(
    kit,
    button,
    'Shapes',
    SHAPES.map((name) => ({ label: SHAPE_NAMES[name], checked: name === shape, run: () => kit.ui.setState({ shape: name, tool: 'shape' }) })),
  );
}

function ToolButton({ tool, label, keys }: Readonly<{ tool: Tool; label: string; keys: string }>): ReactElement {
  const kit = useKit();
  const isOn = useUi((state) => state.tool === tool);
  const isLocked = useUi((state) => state.isToolLocked && state.tool === tool);
  const onClick = (event: MouseEvent): void => {
    // A second press on the shape tool chooses the shape; a double click keeps a tool.
    if (tool === 'shape' && isOn && event.detail < 2) shapeMenu(kit, event.currentTarget);
    else kit.ui.setState({ tool, isToolLocked: event.detail > 1 });
    if (tool !== 'shape') kit.focus();
  };
  return (
    <Button icon={tool} label={isLocked ? `${label}, kept` : label} keys={keys} isOn={isOn} size={17} onClick={onClick}>
      {tool === 'shape' ? <span className="wb-more-mark" /> : null}
    </Button>
  );
}

export function Dock(): ReactElement {
  const kit = useKit();
  return (
    <div className="wb-float wb-dock" role="toolbar" aria-label="Tools">
      {TOOLS.map((one) => (one ? <ToolButton key={one[0]} tool={one[0]} label={one[1]} keys={one[2]} /> : <span key="line" className="wb-rule" />))}
      <span className="wb-rule" />
      <button type="button" className="wb-button wb-insert-button" title="Insert anything (/)" onClick={() => kit.ui.setState({ popup: { kind: 'insert', mark: '/' } })}>
        <Icon name="plus" size={15} />
        <span>Insert</span>
      </button>
    </div>
  );
}
