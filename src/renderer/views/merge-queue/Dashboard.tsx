// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The program's own dashboard in a terminal inside the tab, read only. It ends when the tab goes.
import { useEffect, useRef, useState } from 'react';
import type { ReactElement, RefObject } from 'react';
import { present } from '../../../common/present';
import { TerminalSlot } from '../../terminal/TerminalSlot';
import { dashboardRegistry, holdDashboard } from './dashboard-terminals';
import type { DashboardView } from './dashboard-terminals';

/** The dashboard held for a project's terminal: started once the slot took it, and opened again after it ended. */
function useDashboard(projectId: string, onClose: () => void): { host: RefObject<HTMLDivElement | null>; view: DashboardView | null; over: string | null; again: () => void } {
  const host = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<DashboardView | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const held = holdDashboard(projectId);
    setOver(null);
    setView(held);
    return () => held.release();
  }, [projectId, round]);

  // The slot has taken the terminal by now (its layout effect runs first).
  useEffect(() => {
    if (!view) return undefined;
    view.start();
    const stop = view.watch(setOver);
    const element = present(host.current, 'dashboard element');
    // Another tab replaces the page's body without unmounting this root: the terminal is then out of the page.
    const observer = new ResizeObserver(() => {
      if (element.isConnected) view.fit();
      else close.current();
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      stop();
    };
  }, [view]);

  const again = (): void => {
    view?.end();
    setRound((before) => before + 1);
  };
  return { host, view, over, again };
}

export function Dashboard({ projectId, onClose }: Readonly<{ projectId: string; onClose: () => void }>): ReactElement {
  const { host, view, over, again } = useDashboard(projectId, onClose);

  return (
    <section aria-label="Live dashboard">
      <div className="fx-toolbar">
        <p className="fx-note">The queue's own dashboard, read only. Arrows and Tab move in it, q quits it, Shift+Tab leaves it.</p>
        <button type="button" className="fx-btn" onClick={onClose}>
          Close the dashboard
        </button>
      </div>
      {over ? (
        <div className="fx-note" role="status">
          {over}{' '}
          <button type="button" className="fx-link-btn" onClick={again}>
            Open again
          </button>
        </div>
      ) : null}
      <div ref={host} className="mq-dashboard">
        {view ? <TerminalSlot id={view.key} registry={dashboardRegistry()} fit={false} className="mq-terminal-slot" /> : null}
      </div>
    </section>
  );
}
