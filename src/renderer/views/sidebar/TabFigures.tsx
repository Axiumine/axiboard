// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Draws the numbers of tab-figures.ts, each in the lower part of its icon. A
// number takes no room of its own: it is drawn over the icon, in its box, and
// the stylesheet (.tab-figure) opens the icon behind the digits, as wide as
// they are (--figure-side, what is left of the icon at each side).
import { useLayoutEffect } from 'react';
import type { ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { FIGURE, figureShape } from '../../../../shared/src/icon-figure';
import { mountIsland } from '../../app/mount';
import { claudeAccounts } from '../../state/claude-accounts';
import { useValue } from '../../state/useStore';
import { queryInPage } from './page-lookups';
import { refreshSidebarCounts } from './sidebar-counts';
import { TAB_BUTTONS, setTabFigure, tabFigures } from './tab-figures';
import type { TabFigureName } from './tab-figures';

const SIDE = '--figure-side';

function TabFigure({ text, button }: Readonly<{ text: string; button: HTMLElement }>): ReactElement {
  const { fitted, side } = figureShape(text);
  useLayoutEffect(() => {
    button.style.setProperty(SIDE, `${(side * 100).toFixed(1)}%`);
    return () => { button.style.removeProperty(SIDE); };
  }, [button, side]);
  return (
    <>
      {createPortal(
        <svg className="tab-figure" viewBox={`0 0 ${FIGURE.box} ${FIGURE.box}`} aria-hidden="true">
          <text x={FIGURE.box / 2} y={FIGURE.baseline} fontSize={FIGURE.fontSize} {...(fitted ? { textLength: FIGURE.box, lengthAdjust: 'spacingAndGlyphs' } : {})}>{text}</text>
        </svg>,
        button,
      )}
    </>
  );
}

type Buttons = [TabFigureName, HTMLElement][];

function TabFigures({ buttons }: Readonly<{ buttons: Buttons }>): ReactElement {
  const texts = useValue(tabFigures);
  return <>{buttons.map(([name, button]) => (texts[name] ? <TabFigure key={name} text={texts[name]} button={button} /> : null))}</>;
}

/** Draws the numbers in the strip and follows the ones the shell does not tell: the version, the accounts, a file the system opened. */
export async function startTabFigures(): Promise<void> {
  const buttons = (Object.entries(TAB_BUTTONS) as [TabFigureName, string][])
    .map(([name, selector]) => [name, queryInPage<HTMLElement>(selector)])
    .filter((entry): entry is Buttons[number] => !!entry[1]);
  if (!buttons.length) return;
  mountIsland(document.createElement('div'), <TabFigures buttons={buttons} />, { sync: true });
  const countAccounts = (): void => setTabFigure('stats', claudeAccounts.get().length || '');
  claudeAccounts.subscribe(countAccounts);
  countAccounts();
  window.api.onOpenedFilesChanged(() => { void refreshSidebarCounts(); });
  setTabFigure('settings', await window.api.getAppVersion() as string);
}

/** Called by islands/index.tsx after the shell's install: the shell draws the icons first, as the page is parsed. */
export function installTabFigures(): void {
  window.addEventListener('DOMContentLoaded', () => { void startTabFigures(); }, { capture: true, once: true });
}
