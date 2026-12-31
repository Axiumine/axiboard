// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// When a limit of the CLI of the session in front is reached, the status bar offers to continue that session in another
// one (Settings › Features). The limits are those the gauge has read (status-bar.ts): nothing is asked for them. The
// setting and the CLIs are read only while a limit is reached. The window that opens is the caller's (install.ts).
import { useCallback, useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { fieldsIn } from '../../../common/unknown-values';
import { sessionInFront } from '../../state/claude-accounts';
import { ContinueAt } from '../../views/unattended/ContinueAt';
import { ObservableValue } from '../../state/observable';
import { useIpcEvent } from '../../state/useIpcEvent';
import { useValue } from '../../state/useStore';
import { harnessLabel } from '../../ui/utils';
import type { QuotaRow } from './StatusBar';
import { sessionMap } from './state';
import { projectWindow, sessionWindow } from './window-mode';

export interface LimitsReached {
  claude: boolean;
  codex: boolean;
}

/** Which CLIs have no quota left, as the gauge last read it. */
export const limitsReached = new ObservableValue<LimitsReached>({ claude: false, codex: false });

/** Claude stops at its 5-hour or weekly window; a model's own window leaves the other models. */
export const claudeLimitReached = (rows: QuotaRow[]): boolean => rows.some((row) => (row.kind === 'session' || row.kind === 'weekly_all') && row.percent >= 100);

/** Codex says it itself; else a window of the whole account is full. */
export const codexLimitReached = (limitReached: boolean | undefined, rows: QuotaRow[]): boolean => limitReached === true || rows.some((row) => !row.model && row.percent >= 100);

/** Opens "Continue in…" for `sessionId`, on the CLI `cli`. */
type Opener = (sessionId: string, cli: string) => unknown;

let opener: Opener | null = null;

export function offerContinuationWith(open: Opener): void {
  opener = open;
}

/** The CLI of an agent's session; null for a terminal and for a session the page does not know. */
function cliOf(sessionId: string): string | null {
  const session = sessionMap().get(sessionId);
  if (!session || session.type === 'terminal') return null;
  return typeof session.runtime === 'string' && session.runtime ? session.runtime : 'claude';
}

// The preload's listeners, each one function for the component's whole life.
const onSettings: typeof window.api.onGlobalSettingsChanged = (callback) => window.api.onGlobalSettingsChanged(callback);
const onHarnesses: typeof window.api.onHarnessesChanged = (callback) => window.api.onHarnessesChanged(callback);

const isOn = (settings: unknown): boolean => fieldsIn(settings).offerOtherCli !== false;

/** The setting, off until it has been read. */
function useOfferOn(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    window.api
      .getSetting('global')
      .then((settings) => {
        setOn(isOn(settings));
      })
      .catch(() => {});
  }, []);
  useIpcEvent(onSettings, ({ settings }) => {
    setOn(isOn(settings));
  });
  return on;
}

/** The first CLI switched on that is not `cli`. */
function useOtherCli(cli: string): string | undefined {
  const [other, setOther] = useState<string>();
  const load = useCallback((): void => {
    window.api
      .getHarnesses()
      .then((list) => {
        setOther(list.find((item) => item.enabled && item.id !== cli)?.id);
      })
      .catch(() => {
        setOther(undefined);
      });
  }, [cli]);
  useEffect(load, [load]);
  useIpcEvent(onHarnesses, load);
  return other;
}

interface OfferProps {
  sessionId: string;
  cli: string;
  open: Opener;
}

function Offer({ sessionId, cli, open }: Readonly<OfferProps>): ReactElement | null {
  const other = useOtherCli(cli);
  if (!other) return null;
  const text = `${harnessLabel(cli)} limit reached. Continue in another CLI`;
  // The title has it whole, for a bar too narrow for it.
  return (
    <button
      type="button"
      className="limit-offer-btn"
      title={text}
      onClick={() => {
        open(sessionId, other);
      }}
    >
      {text}
    </button>
  );
}

function WhenOn(props: Readonly<OfferProps>): ReactElement | null {
  return useOfferOn() ? <Offer {...props} /> : null;
}

export function LimitOffer(): ReactElement | null {
  const reached = useValue(limitsReached);
  const sessionId = useValue(sessionInFront);
  // A project's and a session's window have no status bar.
  if (!sessionId || projectWindow() || sessionWindow()) return null;
  const cli = cliOf(sessionId);
  if ((cli !== 'claude' && cli !== 'codex') || !reached[cli]) return null;
  return (
    <>
      <ContinueAt key={sessionId} sessionId={sessionId} />
      {opener ? <WhenOn key={cli} sessionId={sessionId} cli={cli} open={opener} /> : null}
    </>
  );
}
