// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The donation box (donate-box.js) in React: the box pinned at the foot of
// the Projects tab (#donate-bar, which app/shell/tabs.ts shows with that tab), which
// comes after an hour of use, whose X puts it away for a month and which does
// not come back once Donate was pressed; and the same box, without the X, at
// the end of the global Settings (buildDonateBox). donate.ts has the amounts,
// the PayPal pages and when it shows. Its goldens
// (testing/golden/r6/__goldens__/donate-*.json) pin it.
import * as React from 'react';
import * as Donate from '../../../../shared/src/donate';
import { projectWindow, sessionWindow } from '../../app/shell/state';

const STORAGE_KEY = 'donateBox';
const STEP_MS = 60 * 1000;

type State = ReturnType<typeof Donate.donateState>;

function loadState(): State {
  try { return Donate.donateState(JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')); }
  catch { return Donate.donateState(null); }
}

/** Every box and the bar follow one saved state: a change made in one shows in the bar. */
const listeners = new Set<() => void>();

/** Each change starts from what is saved, so a project window's Donate does not undo the time the main window counted. */
function change(step: (state: State) => State): void {
  const state = step(loadState());
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch { /* as the legacy box */ }
  for (const listener of [...listeners]) listener();
}

const HEART = (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.4 2.9 4.5 6.6 4.5c2.1 0 3.6 1.1 4.4 2.6.8-1.5 2.3-2.6 4.4-2.6 3.7 0 5.7 3.9 4.2 7.3C19.5 16.4 12 21 12 21z" /></svg>
);
const CROSS = (
  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
);

type DonateApi = { openExternal(url: string): void };
const api = (): DonateApi => (window as unknown as { api: DonateApi }).api;

/** What is inside a box: `closable` adds the X of the one under the projects list. */
export function DonateBoxContent({ closable = false }: { closable?: boolean }): React.ReactElement {
  const [amount, setAmount] = React.useState<string>(Donate.DONATE_DEFAULT_AMOUNT);
  return (
    <>
      {closable ? <button type="button" className="donate-close" title="Close" aria-label="Close" onClick={() => change(Donate.closeDonateBox)}>{CROSS}</button> : null}
      <div className="donate-copy">
        <span className="donate-title">Enjoying Axiboard?</span>
        <span className="donate-sub">Support the work done so far with a donation.</span>
      </div>
      <div className="donate-row">
        <select className="donate-amount session-filter-select" title="Donation amount" aria-label="Donation amount" value={amount} onChange={(event) => setAmount(event.target.value)}>
          {Donate.DONATE_AMOUNTS.map(a => <option key={a} value={a}>{Donate.donateLabel(a)}</option>)}
        </select>
        <button type="button" className="donate-btn" onClick={() => { api().openExternal(Donate.donateUrl(amount)); change(Donate.markDonated); }}>{HEART}<span>Donate</span></button>
      </div>
    </>
  );
}

/** A donation box, as its own element. */
export function DonateBox({ closable = false }: { closable?: boolean }): React.ReactElement {
  return <div className="donate-box"><DonateBoxContent closable={closable} /></div>;
}

/**
 * The box under the projects list, drawn in `bar` (#donate-bar): the bar is
 * `due` when the box should show, and the main window counts its time of use.
 */
export function DonateBar({ bar }: { bar: HTMLElement }): React.ReactElement {
  React.useLayoutEffect(() => {
    const refresh = () => { bar.classList.toggle('due', Donate.donateBoxDue(loadState())); };
    listeners.add(refresh);
    refresh();
    return () => { listeners.delete(refresh); };
  }, [bar]);
  React.useEffect(() => {
    // The time of use is the main window's, while it is not minimized. A project
    // window or a session window has no sidebar and does not count.
    const mainWindow = !projectWindow() && !sessionWindow();
    if (!mainWindow) return undefined;
    let last = Date.now();
    const id = setInterval(() => {
      const now = Date.now();
      const step = now - last;
      last = now;
      if (!document.hidden) change(saved => Donate.addDonateUsage(saved, step));
    }, STEP_MS);
    return () => clearInterval(id);
  }, []);
  return <DonateBox closable />;
}
