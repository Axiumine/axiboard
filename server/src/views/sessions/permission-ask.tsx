// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What Claude Code asks a permission for, under the chat, as the desktop has it above the composer: the tool, all of what
// it is for, Deny, Allow and a way to the terminal. The computer tells it only when it is certain which call is asked
// for, and checks it again before a key is typed.
import { askTitle } from '@axiboard/shared/overview/need-words';
import type { PermissionCall } from '@axiboard/shared/permission-call';
import type { ScrollBoxRenderable } from '@opentui/core';
import { useTerminalDimensions } from '@opentui/react';
import { useRef, useState, type ReactNode, type RefObject } from 'react';
import type { KeyBinding } from '../../ui/contract';
import { useReadToEnd, useSettled } from '../../ui/guards';
import { messageOf, useKeys, useLoaded, useShell } from '../../ui/hooks';
import { Scroll, useTheme } from '../../ui/kit';

import { useWidth } from '../../ui/use-width';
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

/** The rows the text takes, cut where a line is full. */
const rowsOf = (text: string, width: number): number => text.split('\n').reduce((rows, line) => rows + Math.max(1, Math.ceil(line.length / width)), 0);

function Call({ text, box }: Readonly<{ text: string; box: RefObject<ScrollBoxRenderable | null> }>): ReactNode {
  const theme = useTheme();
  const screen = useTerminalDimensions();
  const { ref, width, measure } = useWidth(40);
  // A third of the screen at most: the conversation stays in sight over it.
  const height = Math.min(rowsOf(text, Math.max(1, width)), Math.max(3, Math.floor(screen.height / 3)));
  return (
    <box ref={ref} height={height} flexShrink={0} flexDirection="column" onSizeChange={measure}>
      <Scroll focused={false} box={box} wrap>
        <text flexShrink={0} wrapMode="char" fg={theme.text}>
          {text}
        </text>
      </Scroll>
    </box>
  );
}

function answerKeys(may: { readonly no: boolean; readonly yes: boolean }, answer: (yes: boolean) => Promise<void>): KeyBinding[] {
  const keys: KeyBinding[] = [];
  if (may.no) keys.push({ key: 'n', label: 'deny', run: () => void answer(false) });
  if (may.yes) keys.push({ key: 'y', label: 'allow', run: () => void answer(true) });
  return keys;
}

function hintOf(read: boolean, may: boolean): string {
  if (!read) return 'There is more below: ] scrolls to the end, then y allows · n deny';
  return `y allow · n deny · t open terminal${may ? '' : ' (wait a moment)'}`;
}

interface AskProps {
  readonly sessionId: string;
  readonly call: PermissionCall;
  readonly focused: boolean;
  readonly look: () => void;
}

/** One request. It is a new one for each call (its key), so its wait starts again. */
export function PermissionAsk({ sessionId, call, focused, look }: AskProps): ReactNode {
  const theme = useTheme();
  const box = useRef<ScrollBoxRenderable>(null);
  const { sent, error, answer } = useAnswer({ sessionId, call, look });
  const settled = useSettled(call.callId, GUARD_MS);
  const read = useReadToEnd(box, call.callId);
  const may = settled && !sent;
  const page = (to: number) => (): void => box.current?.scrollBy(to, 'viewport');
  useKeys(focused, [...answerKeys({ no: may, yes: may && read }, answer), { key: '[', run: page(-0.9) }, { key: ']', run: page(0.9) }]);
  return (
    <box flexDirection="column" flexShrink={0} border borderStyle="rounded" borderColor={theme.warning} title={` ${askTitle(call.tool)} `} titleColor={theme.text} paddingLeft={1} paddingRight={1}>
      {/* The computer gives a call only when all of it can be shown as it is. */}
      <Call text={call.text} box={box} />
      {error ? <text fg={theme.danger}>{error}</text> : null}
      <text fg={may ? theme.ok : theme.muted}>{hintOf(read, may)}</text>
    </box>
  );
}
