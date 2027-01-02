// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What Claude Code asks a permission for, under the chat, as the desktop has it above the composer: the tool, all of what
// it is for, Deny, Allow and a way to the terminal. The computer tells it only when it is certain which call is asked
// for, and checks it again before a key is typed. A deny is one key; an allow is "y" and then Enter (ui/prepared.tsx).
import { askTitle } from '@axiboard/shared/overview/need-words';
import type { PermissionCall } from '@axiboard/shared/permission-call';
import { useTerminalDimensions } from '@opentui/react';
import { useState, type ReactNode } from 'react';
import type { KeyBinding } from '../../ui/contract';
import { useSettled } from '../../ui/guards';
import { messageOf, useKeys, useLoaded, useShell } from '../../ui/hooks';
import { useTheme } from '../../ui/kit';
import { Prepared, usePrepared, type Yes } from '../../ui/prepared';
import { ReadText, useReading } from '../../ui/read-text';
import { useEvery } from '../attempt';

/** The buttons sleep this long after a request appears: a key already on its way must not answer it. */
const GUARD_MS = 600;
/** How often it is read again: a request answered in the terminal may be followed by another. */
const LOOK_MS = 2000;

export interface Asked {
  /** null when the session asks none, or when it is not certain what for. */
  readonly call: PermissionCall | null;
  readonly look: () => void;
}

/** `waits`: the session waits for the user, and alone then is it asked what for. */
export function useAsked(sessionId: string, waits: boolean): Asked {
  // As the window reads it: the phones' setting on the agents' words binds the phones alone.
  const loaded = useLoaded(`asked:${sessionId}:${waits}`, (link) => (waits && link.has('get-asked-permission') ? link.computer('get-asked-permission', sessionId) : Promise.resolve(null)));
  useEvery(LOOK_MS, () => {
    if (waits) loaded.reload();
  });
  return { call: waits ? (loaded.data ?? null) : null, look: loaded.reload };
}

/** One answer at a time, and what the computer refused. */
function useAnswer({ sessionId, call, look }: Readonly<{ sessionId: string; call: PermissionCall; look: () => void }>) {
  const { link } = useShell();
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const answer = async (yes: boolean): Promise<void> => {
    setSent(true);
    const told = await link.request('answer-permission', sessionId, call.callId, yes).catch((reason: unknown) => ({ error: messageOf(reason) }));
    if ('error' in told) {
      setError(told.error);
      setSent(false);
    }
    look();
  };
  return { sent, error, answer };
}

interface Keys {
  /** It has stood there: it is answered, a yes once it was read. */
  readonly may: boolean;
  readonly whenRead: (run: () => void) => void;
  readonly answer: (yes: boolean) => Promise<void>;
  readonly prepared: Yes;
  /** The message box is being written: its letters answer nothing, also before it has drawn the keyboard. */
  readonly typing: { readonly current: boolean };
}

function answerKeys({ may, whenRead, answer, prepared, typing }: Keys): KeyBinding[] {
  const unlessTyping = (run: () => unknown) => (): void => {
    if (!typing.current) run();
  };
  // While the box is written its letters are text: the key line offers none of them.
  if (!may || typing.current) return [];
  const allow = (): void => whenRead(() => prepared.prepare('Allow it?', () => void answer(true)));
  return [
    { key: 'n', label: 'deny', run: unlessTyping(() => answer(false)) },
    { key: 'y', label: 'allow', run: unlessTyping(allow) },
  ];
}

function hintOf({ read, may, typing }: { read: boolean; may: boolean; typing: boolean }): string {
  if (typing) return 'Leave the message (esc) to answer: then y allows · n denies';
  if (!read) return 'There is more below: ] scrolls to the end, then y allows · n deny';
  return `y allow · n deny · t open terminal${may ? '' : ' (wait a moment)'}`;
}

interface AskProps {
  readonly sessionId: string;
  readonly call: PermissionCall;
  readonly focused: boolean;
  readonly typing: Keys['typing'];
  readonly look: () => void;
}

/** One request. It is a new one for each call (its key), so its wait starts again. */
export function PermissionAsk({ sessionId, call, focused, typing, look }: AskProps): ReactNode {
  const theme = useTheme();
  const screen = useTerminalDimensions();
  const { sent, error, answer } = useAnswer({ sessionId, call, look });
  const settled = useSettled(call.callId, GUARD_MS);
  // The arrows are the conversation's here.
  const reading = useReading(call.callId, '] scrolls down');
  const { read } = reading;
  const may = settled && !sent;
  const page = (to: number) => (): void => reading.box.current?.scrollBy(to, 'viewport');
  const prepared = usePrepared(`${sessionId}\n${call.callId}\n${call.text}`, focused && !typing.current, reading.shown);
  useKeys(focused, [...answerKeys({ may, whenRead: reading.whenRead, answer, prepared, typing }), { key: '[', run: page(-0.9) }, { key: ']', run: page(0.9) }]);
  const hintColor = may ? theme.ok : theme.muted;
  return (
    <box flexDirection="column" flexShrink={0} border borderStyle="rounded" borderColor={theme.warning} title={` ${askTitle(call.tool)} `} titleColor={theme.text} paddingLeft={1} paddingRight={1}>
      {/* The computer gives a call only when all of it can be shown as it is. A third of the screen at most: the
          conversation stays in sight over it. */}
      <ReadText text={call.text} reading={reading} focused={false} rows={Math.max(3, Math.floor(screen.height / 3))} anywhere quiet />
      {error ? <text fg={theme.danger}>{error}</text> : null}
      {prepared.asks === null ? <text fg={hintColor}>{hintOf({ read, may, typing: typing.current })}</text> : <Prepared yes={prepared} />}
    </box>
  );
}
