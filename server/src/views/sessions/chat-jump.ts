// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The chat opened at a call of a tool (focusOn.call and focusOn.at), as the Activity's "Show" does on the desktop: the
// messages before are read while the call is older than what was read, its group of steps is opened, and it is the
// selected one.
import type { ChatRow } from '@axiboard/shared/chat/chat-groups';
import type { ChatItem } from '@axiboard/shared/chat/transcript';
import { earlierChoices } from '@axiboard/shared/earlier-messages';
import { calledAt, type WantedCall } from '@axiboard/shared/wanted-call';
import { CliRenderEvents } from '@opentui/core';
import { useRenderer } from '@opentui/react';
import { useEffect, useRef, useState } from 'react';
import { attempt } from '../../ui/attempt';
import type { ViewTarget } from '../../ui/contract';
import { useShell } from '../../ui/hooks';
import type { Earlier, Selection } from './chat-select';

export function wantedCall({ focusOn }: ViewTarget): WantedCall | null {
  const id = focusOn?.call;
  return id ? { id, at: focusOn.at ?? '' } : null;
}

export interface Jumping {
  readonly reading: Earlier & { readonly items: readonly ChatItem[]; readonly loading: boolean };
  readonly rows: readonly ChatRow[];
  readonly choices: { readonly opened: ReadonlySet<string>; readonly unfold: (key: string) => void };
  readonly selection: Pick<Selection, 'go'>;
}

const callsOf = (items: readonly ChatItem[]): WantedCall[] => items.flatMap((item) => (item.kind === 'tool' ? [{ id: item.id, at: item.time ?? '' }] : []));

/** What was just read or opened has no place until it is drawn: the call is scrolled to again after the next frame. */
function useShownAgain(found: string, go: Selection['go']): void {
  const renderer = useRenderer();
  const latest = useRef(go);
  latest.current = go;
  useEffect(() => {
    if (!found) return undefined;
    const again = (): void => latest.current(found);
    renderer.once(CliRenderEvents.FRAME, again);
    renderer.requestRender();
    return () => {
      renderer.off(CliRenderEvents.FRAME, again);
    };
  }, [renderer, found]);
}

/** Once for each call asked for. */
export function useJump(wanted: WantedCall | null, { reading, rows, choices, selection }: Jumping): void {
  const { dialogs } = useShell();
  const done = useRef<WantedCall['id']>('');
  /** Where what was read ended when more was asked, so that one read is asked once. */
  const asked = useRef<number | undefined>(undefined);
  const [found, setFound] = useState('');
  useShownAgain(found, selection.go);
  const older = (id: string): void => {
    const count = earlierChoices(reading.earlier).at(-1);
    const { before } = reading;
    if (count === undefined || before === undefined) done.current = id;
    else if (asked.current !== before) {
      asked.current = before;
      void attempt(dialogs, () => reading.loadEarlier(count, before));
    }
  };
  const step = (): void => {
    if (!wanted || done.current === wanted.id || reading.loading) return;
    const id = calledAt(callsOf(reading.items), wanted);
    if (id === undefined) {
      older(wanted.id);
      return;
    }
    const group = rows.find((row) => row.kind === 'tools' && row.items.some((item) => item.id === id));
    if (group && !choices.opened.has(group.id)) {
      choices.unfold(group.id);
      return;
    }
    done.current = wanted.id;
    selection.go(id);
    setFound(id);
  };
  const latest = useRef(step);
  latest.current = step;
  // Taken again when what it reads changes: the call asked for, the messages, and the groups that are open.
  useEffect(() => latest.current(), [wanted?.id, wanted?.at, reading.items, reading.loading, reading.before, choices.opened]);
}
