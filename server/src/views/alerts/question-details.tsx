// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One question of Axiboard's own, with what the computer says of it: what would happen, each command and path in full,
// and until when. A yes waits, as on the desktop, for the question to have stood there and for its end to be seen; then
// it is "y" and Enter (ui/prepared.tsx).
import type { Confirmation } from '@axiboard/shared/remote/dto';
import type { BoxRenderable, ScrollBoxRenderable } from '@opentui/core';
import { useRef, type ReactNode, type RefObject } from 'react';
import { canBeRead, endShows, notRead, useReadToEnd, useSettled } from '../../ui/guards';
import { useShell } from '../../ui/hooks';
import { Scroll, useTheme } from '../../ui/kit';
import { PlainWords } from '../../ui/long-text';
import { Prepared, usePrepared, type Yes } from '../../ui/prepared';
import { attempt, useNow } from '../attempt';

/** A time shorter than this is told in seconds. */
const SHORT_MS = 90_000;

/** "No answer in 40 s counts as a no." */
export function untilText(expiresAt: number, now: number): string {
  const left = Math.max(0, expiresAt - now);
  const until = left < SHORT_MS ? `in ${Math.ceil(left / 1000)} s` : `by ${new Date(expiresAt).toLocaleTimeString()} (${Math.floor(left / 60_000)} min left)`;
  return `No answer ${until} counts as a no.`;
}

export interface Allowing {
  /** For the scrollbox of the details. */
  readonly box: RefObject<ScrollBoxRenderable | null>;
  /** Around what is asked, with its commands. */
  readonly end: RefObject<BoxRenderable | null>;
  /** The end of it was on screen. */
  readonly read: boolean;
  /** It has stood there: a yes is taken, once it was read. */
  readonly may: boolean;
  /** Does what a yes does, or says why not. */
  readonly whenRead: (run: () => void) => void;
  /** The yes that waits for Enter. */
  readonly prepared: Yes;
}

export function useAllowing(id: string, focused: boolean): Allowing {
  const { dialogs } = useShell();
  const box = useRef<ScrollBoxRenderable>(null);
  const end = useRef<BoxRenderable>(null);
  const read = useReadToEnd(box, id, end);
  const may = useSettled(id);
  const prepared = usePrepared(id, focused, () => canBeRead(box.current));
  const whenRead = (run: () => void): void => {
    if (read || endShows(box.current, end.current)) run();
    else dialogs.notice(notRead(box.current), 'error');
  };
  return { box, end, read, may, whenRead, prepared };
}

function hintOf({ read, may }: Allowing): string {
  if (!read) return 'There is more below: scroll to the end to allow. · n do not allow';
  return may ? 'y allow · n do not allow' : 'y allow (wait a moment) · n do not allow';
}

interface DetailsProps {
  readonly question: Confirmation;
  readonly allowing: Allowing;
  readonly focused: boolean;
}

export function QuestionDetails({ question, allowing, focused }: DetailsProps): ReactNode {
  const theme = useTheme();
  const now = useNow(1000);
  const hintColor = allowing.may && allowing.read ? theme.ok : theme.muted;
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Scroll key={question.id} focused={focused} box={allowing.box} wrap>
        <box flexDirection="column" flexShrink={0} paddingLeft={1}>
          <box ref={allowing.end} flexDirection="column" flexShrink={0}>
            <text fg={theme.text} wrapMode="char">
              <b>{question.title}</b>
            </text>
            {question.details.map((detail, at) => (
              // The details of a question never change, and their labels may repeat.
              <box key={at} flexDirection="column" flexShrink={0}>
                <text fg={theme.muted}>{detail.label}</text>
                {/* A command or a path breaks anywhere: cut at the side it would never be seen. */}
                <PlainWords text={detail.value} color={theme.text} wrap="char" />
              </box>
            ))}
          </box>
          <text fg={theme.muted}>{untilText(question.expiresAt, now)}</text>
        </box>
      </Scroll>
      <box flexShrink={0} paddingLeft={1}>
        {allowing.prepared.asks === null ? <text fg={hintColor}>{hintOf(allowing)}</text> : <Prepared yes={allowing.prepared} />}
      </box>
    </box>
  );
}

/** Answers a question, then `after`. */
export function useAnswer(after: () => void): (id: string, yes: boolean) => Promise<void> {
  const { link, dialogs } = useShell();
  return async (id, yes) => {
    await attempt(dialogs, async () => {
      const answer = await link.request('answer-confirmation', id, yes);
      if (!answer.ok) dialogs.notice('This question was answered or closed already.');
    });
    after();
  };
}
