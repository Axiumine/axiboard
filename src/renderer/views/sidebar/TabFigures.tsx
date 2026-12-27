// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Draws the numbers of tab-figures.ts. On the strip's lower row each is in the
// lower part of its icon (ui/Figure.tsx) and takes no room of its own; on the
// upper row, whose icons are smaller, it stands beside its icon.
import { useLayoutEffect } from 'react';
import type { ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { mountIsland } from '../../app/mount';
import { claudeAccounts } from '../../state/claude-accounts';
import { useValue } from '../../state/useStore';
import { FIGURE_SIDE, Figure, figureSide } from '../../ui/Figure';
import { queryInPage } from './page-lookups';
import { refreshSidebarCounts } from './sidebar-counts';
import { BESIDE_ICON, TAB_BUTTONS, setTabFigure, tabFigures } from './tab-figures';
import type { TabFigureName } from './tab-figures';

function TabFigure({ text, button }: Readonly<{ text: string; button: HTMLElement }>): ReactElement {
  const side = figureSide(text);
  useLayoutEffect(() => {
    button.style.setProperty(FIGURE_SIDE, side);
    return () => {
      button.style.removeProperty(FIGURE_SIDE);
    };
  }, [button, side]);
  return <>{createPortal(<Figure text={text} />, button)}</>;
}

/** The number beside a small icon; the button's name says what it is, so it is not read out. */
function NumberBeside({ text, button }: Readonly<{ text: string; button: HTMLElement }>): ReactElement {
  return (
    <>
      {createPortal(
        <span className="tab-number" aria-hidden="true">
          {text}
        </span>,
        button,
      )}
    </>
  );
}

type Buttons = [TabFigureName, HTMLElement][];

function TabFigures({ buttons }: Readonly<{ buttons: Buttons }>): ReactElement {
  const texts = useValue(tabFigures);
  return (
    <>
      {buttons.map(([name, button]) => {
        const text = texts[name];
        if (!text) return null;
        return BESIDE_ICON.has(name) ? <NumberBeside key={name} text={text} button={button} /> : <TabFigure key={name} text={text} button={button} />;
      })}
    </>
  );
}

/** The tabs and the selector of their buttons (Object.entries, typed as the table's own names). */
function tabButtons(): [TabFigureName, string][];
function tabButtons(): unknown {
  return Object.entries(TAB_BUTTONS);
}

/** Draws the numbers in the strip and follows the ones the shell does not tell: the version, the accounts, a file the system opened. */
export async function startTabFigures(): Promise<void> {
  const buttons = tabButtons()
    .map(([name, selector]) => [name, queryInPage<HTMLElement>(selector)])
    .filter((entry): entry is Buttons[number] => !!entry[1]);
  if (!buttons.length) return;
  mountIsland(document.createElement('div'), <TabFigures buttons={buttons} />, { sync: true });
  const countAccounts = (): void => setTabFigure('stats', claudeAccounts.get().length || '');
  claudeAccounts.subscribe(countAccounts);
  countAccounts();
  window.api.onOpenedFilesChanged(() => {
    void refreshSidebarCounts();
  });
  setTabFigure('settings', await window.api.getAppVersion());
}

/** Called by islands/index.tsx after the shell's install: the shell draws the icons first, as the page is parsed. */
export function installTabFigures(): void {
  window.addEventListener(
    'DOMContentLoaded',
    () => {
      void startTabFigures();
    },
    { capture: true, once: true },
  );
}
