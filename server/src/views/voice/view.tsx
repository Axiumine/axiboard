// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The voice in a terminal, as the desktop's panel (renderer/views/voice): a field to type in, what was said last with
// what came of it, the list to choose from, the plan of a task, and what was done, with Undo. A server opens no
// microphone: what is dictated comes from a paired phone. What is typed is a command and never a yes; the questions of
// the voice are the cards of the other questions (views/alerts).
import { useEffect, useState, type ReactNode } from 'react';
import type { VoiceTurn } from '../../../../src/common/ipc/voice-api';
import type { VoiceBoard } from '../../../../src/common/ipc/voice-plan-api';
import { present } from '../../../../src/common/present';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { messageOf, useKeys, useShell } from '../../ui/hooks';
import { Message } from '../../ui/state';
import { CardList, listedOf, type Listed } from './card-list';
import { Changes, shownChanges, useVoiceChanges } from './changes';
import { hasVoice, useBoard, useTurns } from './data';
import { PlanPart } from './plan';
import { SayField } from './say-field';
import { EarlierTurns, Examples, LastTurn } from './turns';

/** What of the view has the keyboard; 'rest': the field was left and there is nothing else to go to. */
type Part = 'field' | 'list' | 'plan' | 'changes' | 'rest';

const partsOf = ({ list, board, changes }: { list: boolean; board: boolean; changes: boolean }): Part[] => {
  const there: [Part, boolean][] = [
    ['field', true],
    ['list', list],
    ['plan', board],
    ['changes', changes && !board],
  ];
  return there.filter(([, is]) => is).map(([part]) => part);
};

/** The parts that are there, and the one that has the keyboard. One that goes gives it back to the field for good. */
function useParts(there: readonly Part[]) {
  const [wanted, setPart] = useState<Part>('field');
  const part: Part = wanted === 'rest' || there.includes(wanted) ? wanted : 'field';
  // Written down: a part that comes back does not take the keyboard by itself, in the middle of what is typed.
  if (part !== wanted) setPart(part);
  const round: readonly Part[] = there.length > 1 ? there : ['field', 'rest'];
  const next = (): void => setPart(present(round[(round.indexOf(part) + 1) % round.length], 'a part'));
  return { part, setPart, next };
}

/** The engine reads the local model while the view is there, and drops a list once it is gone. */
function useShownView(): void {
  const { link } = useShell();
  useEffect(() => {
    link.voiceShown?.(true);
    return () => link.voiceShown?.(false);
  }, [link]);
}

/** Sends what was typed, and stops what thinks: neither waits for the engine, which may answer much later. */
function useAsks(turns: readonly VoiceTurn[], board: VoiceBoard | null) {
  const { link, dialogs } = useShell();
  const told = (asked: Promise<unknown>): void => {
    asked.catch((error: unknown) => dialogs.notice(messageOf(error), 'error'));
  };
  const say = (text: string, startedAt = Date.now()): void => told(link.computer('say-to-voice', text, startedAt));
  const stop = (): void => {
    told(link.computer('stop-voice-thinking'));
    if (board?.thinking) told(link.computer('act-on-voice-plan', { act: 'cancel-thinking' }));
  };
  const isThinking = board?.thinking != null || turns.some((turn) => turn.isThinking);
  return { say, stop, isThinking };
}

interface ViewKeys {
  readonly part: Part;
  readonly next: () => void;
  readonly type: () => void;
  readonly stop: () => void;
  readonly isThinking: boolean;
}

function useViewKeys(focused: boolean, { part, next, type, stop, isThinking }: ViewKeys): void {
  const outside: KeyBinding[] = [
    { key: 'i', label: 'type', run: type },
    { key: 'z', run: stop, ...(isThinking ? { label: 'stop thinking' } : {}) },
  ];
  const inField: KeyBinding[] = [{ key: 'escape', label: 'leave the field', run: next }];
  useKeys(focused, [{ key: 'tab', label: 'next part', run: next }, ...(part === 'field' ? inField : outside)]);
}

/** What was said before, and what was done: with a plan on screen it can wait. */
function Done({ turns, listed, onSay, children }: Readonly<{ turns: readonly VoiceTurn[]; listed: Listed | null; onSay: (text: string) => void; children: ReactNode }>): ReactNode {
  const last = turns.at(-1);
  const earlier = turns.filter((turn) => turn !== last && turn !== listed?.turn).toReversed();
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={0} overflow="hidden">
      {!last || last.state === 'unknown' ? <Examples onSay={onSay} /> : null}
      {children}
      <EarlierTurns turns={earlier} />
    </box>
  );
}

function Voice({ focused }: Readonly<{ focused: boolean }>): ReactNode {
  const turns = useTurns().data ?? [];
  const board = useBoard().data ?? null;
  const changes = useVoiceChanges();
  const listed = listedOf(turns);
  const done = shownChanges(changes.data);
  const { part, setPart, next } = useParts(partsOf({ list: listed !== null, board: board !== null, changes: done.length > 0 }));
  const { say, stop, isThinking } = useAsks(turns, board);
  const has = (one: Part): boolean => focused && part === one;
  useShownView();
  useViewKeys(focused, { part, next, type: () => setPart('field'), stop, isThinking });
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <SayField focused={has('field')} onSay={say} onPress={() => setPart('field')} />
      <LastTurn turn={turns.at(-1)} />
      {listed ? <CardList key={listed.turn.id} listed={listed} focused={has('list')} onPress={() => setPart('list')} /> : null}
      {board ? (
        // Another text of the plan is read from its beginning, as on the desktop: nothing seen of the one before counts.
        <PlanPart key={board.plan?.hash ?? ''} board={board} focused={has('plan')} onPress={() => setPart('plan')} />
      ) : (
        <Done turns={turns} listed={listed} onSay={say}>
          <Changes changes={done} reload={changes.reload} focused={has('changes')} undoes={focused && part !== 'field'} onPress={() => setPart('changes')} />
        </Done>
      )}
    </box>
  );
}

export function VoiceView({ focused }: ViewProps): ReactNode {
  const { link } = useShell();
  return hasVoice(link) ? <Voice focused={focused} /> : <Message text="The voice is in the first window of Axiboard Server." />;
}
