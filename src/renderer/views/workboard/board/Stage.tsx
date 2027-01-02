// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Stage.tsx — the open board with all that floats over it, and the panels beside it.
import { type ReactElement, type RefObject } from 'react';
import { Actions } from '../ui/Actions';
import { HistoryButtons, ZoomBar } from '../ui/Corners';
import { Dock } from '../ui/Dock';
import { ElementList } from '../ui/ElementList';
import { ActivityPanel, DeletedPanel } from '../ui/HistoryPanels';
import { InsertMenu } from '../ui/InsertMenu';
import { Menu } from '../ui/Menu';
import { Minimap } from '../ui/Minimap';
import { Notices } from '../ui/Notices';
import { Properties } from '../ui/Properties';
import { QuickBar } from '../ui/QuickBar';
import { SearchBox } from '../ui/SearchBox';
import { Switcher } from '../ui/Switcher';
import { keyDown, keyUp } from './hands/keys';
import { useKit, useUi } from './kit';
import type { Shelf } from './shelf/shelf';
import { EditorBeside, EditorHere } from './views/EditorFrame';
import { Surface } from './views/Surface';

const PANELS = { properties: Properties, activity: ActivityPanel, deleted: DeletedPanel } as const;

function Popups(): ReactElement | null {
  const popup = useUi((state) => state.popup);
  if (!popup) return null;
  if (popup.kind === 'menu') return <Menu key={`${popup.label}${popup.at.x},${popup.at.y}`} popup={popup} />;
  return popup.kind === 'insert' ? <InsertMenu mark={popup.mark} /> : <SearchBox />;
}

export function Stage({ shelf, surface, isLoaded }: Readonly<{ shelf: Shelf; surface: RefObject<HTMLDivElement | null>; isLoaded: boolean }>): ReactElement {
  const kit = useKit();
  const left = useUi((state) => state.left);
  const right = useUi((state) => state.right);
  const Right = right ? PANELS[right] : null;
  return (
    // The keys are heard where the focus is in the board, whatever part of it has it.
    <div className="wb-board" role="presentation" onKeyDown={(event) => keyDown(kit, event)} onKeyUp={(event) => keyUp(kit, event)}>
      {left ? <ElementList /> : null}
      <div className="wb-stage">
        <Surface surface={surface} />
        <Switcher shelf={shelf} />
        <Actions shelf={shelf} />
        <HistoryButtons />
        <Dock />
        <ZoomBar />
        <Minimap />
        <QuickBar />
        <EditorHere />
        <Notices isLoaded={isLoaded} />
        <Popups />
      </div>
      {Right ? <Right /> : null}
      <EditorBeside />
    </div>
  );
}
