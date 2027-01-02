// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The card of what came of a phrase: a numbered list to choose from, which stays for as long as it is open, or lines
// that open a file or an address. A digit or Enter picks, once the list has stood a moment: a press, as a click on the
// desktop. The engine is told while all of a list to choose from is in sight, as a number typed in the field counts only
// then.
import type { BoxRenderable } from '@opentui/core';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import type { VoiceCard, VoiceCardRow, VoiceTurn } from '../../../../src/common/ipc/voice-api';
import { useCopy } from '../../ui/clipboard';
import type { KeyBinding } from '../../ui/contract';
import { within } from '../../ui/cursor';
import { useSettled } from '../../ui/guards';
import { messageOf, useKeys, useShell } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { useTheme } from '../../ui/theme';
import { useInSight } from './in-sight';
import { named } from './turns';

export interface Listed {
  readonly turn: VoiceTurn;
  readonly card: VoiceCard;
  /** It is of the last thing said, which stands over it. */
  readonly isLast: boolean;
}

/** The list to choose from while one is open, else the card of the last thing said. */
export function listedOf(turns: readonly VoiceTurn[]): Listed | null {
  const last = turns.at(-1);
  const turn = turns.find(({ card }) => card?.isChoice) ?? last;
  return turn?.card?.rows.length ? { turn, card: turn.card, isLast: turn === last } : null;
}

const timeOf = (at: number): string => new Date(at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' });

function lineOf({ text, name, detail, at }: VoiceCardRow): string {
  const more = [detail, at && timeOf(at)].filter(Boolean).join(', ');
  return more ? `${named(text, name)} · ${plainText(more)}` : named(text, name);
}

/** What a line opens: a file in the editor, as Opened files does, and an address to the clipboard. */
function useOpenRow(): (row: VoiceCardRow | undefined) => void {
  const { navigation } = useShell();
  const copy = useCopy();
  return (row) => {
    const opens = row?.opens;
    if (!opens) return;
    if ('path' in opens) navigation.open('files.listed-editor', { focusOn: { filePath: opens.path, panel: '1' } });
    else copy(opens.url);
  };
}

/** Tells the engine of all of a list to choose from, and picks a line of it once it has stood a moment. */
function useChoice(turn: number, isChoice: boolean) {
  const { link, dialogs } = useShell();
  const box = useRef<BoxRenderable>(null);
  const say = useMemo(() => (isChoice ? (isInSight: boolean): void => void link.computer('voice-list-in-sight', turn, isInSight).catch(() => undefined) : null), [link, turn, isChoice]);
  useInSight(box, say, true);
  const settled = useSettled(String(turn));
  const pick = (place: number): void => {
    if (settled) link.computer('pick-for-voice', turn, place).catch((error: unknown) => dialogs.notice(messageOf(error), 'error'));
  };
  return { box, pick };
}

interface LineProps {
  readonly row: VoiceCardRow;
  /** Its number in a list to choose from. */
  readonly number: number | null;
  readonly at: boolean;
  /** The cursor is on it and the list has the keyboard. */
  readonly lit: boolean;
  readonly onPress: () => void;
}

function Line({ row, number, at, lit, onPress }: LineProps): ReactNode {
  const theme = useTheme();
  const mark = number === null ? '•' : `${number}.`;
  return (
    <text fg={lit ? theme.selectedText : theme.text} bg={lit ? theme.selected : 'transparent'} onMouseDown={onPress}>
      {`${at ? '›' : ' '} ${mark} ${lineOf(row)}`}
    </text>
  );
}

interface CardListProps {
  readonly listed: Listed;
  readonly focused: boolean;
  readonly onPress: () => void;
}

export function CardList({ listed, focused, onPress }: CardListProps): ReactNode {
  const { turn, card, isLast } = listed;
  const theme = useTheme();
  const [at, setAt] = useState(0);
  const cursor = within(at, card.rows.length);
  const { box, pick } = useChoice(turn.id, card.isChoice);
  const open = useOpenRow();
  const press = (index: number): void => {
    if (card.isChoice) pick(index + 1);
    else open(card.rows[index]);
  };
  const move = (by: number) => (): void => setAt(within(cursor + by, card.rows.length));
  const digits: KeyBinding[] = card.isChoice ? card.rows.map((_, index): KeyBinding => ({ key: String(index + 1), run: () => pick(index + 1), ...(index === 0 ? { label: 'pick by number' } : {}) })) : [];
  const opens = card.rows[cursor]?.opens;
  useKeys(focused, [{ key: 'up', label: 'move', run: move(-1) }, { key: 'down', label: 'move', run: move(1) }, { key: 'k', run: move(-1) }, { key: 'j', run: move(1) }, ...digits, ...(card.isChoice || opens ? [{ key: 'return', label: card.isChoice ? 'pick' : 'open', run: () => press(cursor) }] : [])]);
  return (
    <box flexDirection="column" flexShrink={0} onMouseDown={onPress}>
      {isLast ? null : <text fg={theme.muted}>{`${plainText(turn.said)} · ${plainText(turn.outcome)}`}</text>}
      {/* As wide as its lines: a card in the other corner is not over them. */}
      <box ref={box} alignSelf="flex-start" flexDirection="column" flexShrink={0} paddingLeft={1}>
        {card.rows.map((row, index) => (
          <Line key={index} row={row} number={card.isChoice ? index + 1 : null} at={index === cursor} lit={focused && index === cursor} onPress={() => press(index)} />
        ))}
      </box>
    </box>
  );
}
