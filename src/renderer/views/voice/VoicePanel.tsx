// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The voice, as the user sees it: a field to type in, what was said last with
// what came of it, the questions that wait for an answer with the time they
// have left, the plan of a task (board/), and what was done, with Undo. It works with no microphone. It is
// shown in a window of its own, above the others (island.tsx).
import { useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import type { VoiceTurn } from '../../../common/ipc/voice-api';
import { useIpcEvent } from '../../state/useIpcEvent';
import { Board } from './board/Board';
import { useBoard } from './board/useBoard';
import { ChangesByVoice } from './ChangesByVoice';
import { keepFocus } from './keep-focus';
import { SayField } from './SayField';
import { EarlierTurns, OpenList, TurnView } from './TurnView';
import { VoiceQuestions } from './VoiceQuestions';

const EXAMPLES = {
  it: ['Apri una nuova sessione', 'Vai al piano', 'Apri le impostazioni'],
  en: ['Open a new session', 'Go to the plan', 'Open Settings'],
};
const examples = (): readonly string[] => EXAMPLES[navigator.language.toLowerCase().startsWith('it') ? 'it' : 'en'];

/** The last things said, as the main process has them; its first answer is old once a change was heard. */
function useTurns(): readonly VoiceTurn[] {
  const [turns, setTurns] = useState<readonly VoiceTurn[]>([]);
  const heard = useRef(false);
  useIpcEvent(window.api.onVoiceTurnsChanged, (next) => {
    heard.current = true;
    setTurns(next);
  });
  useEffect(() => {
    void window.api.getVoiceTurns().then((first) => {
      if (!heard.current) setTurns(first);
    });
  }, []);
  return turns;
}

function Examples({ onSay }: Readonly<{ onSay: (text: string) => void }>): ReactElement {
  return (
    <p className="voice-examples">
      <span>Try:</span>
      {examples().map((example) => (
        <button
          key={example}
          type="button"
          className="voice-example"
          onClick={() => {
            onSay(example);
          }}
        >
          {example}
        </button>
      ))}
    </p>
  );
}

export function VoicePanel(): ReactElement {
  const turns = useTurns();
  const board = useBoard();
  const last = turns.at(-1);
  const listed = turns.find(({ card }) => card?.isChoice);
  const say = (text: string, startedAt = Date.now()): void => {
    void window.api.sayToVoice(text, startedAt);
  };
  return (
    <div className="voice-panel" ref={keepFocus}>
      <SayField onSay={say} />
      <VoiceQuestions />
      <TurnView turn={last} />
      {listed?.card ? <OpenList key={listed.id} of={listed} card={listed.card} isLast={listed === last} /> : null}
      {/* The plan takes all the room there is: what was said before can wait. */}
      {board ? (
        <Board board={board} />
      ) : (
        <>
          {!last || last.state === 'unknown' ? <Examples onSay={say} /> : null}
          <EarlierTurns turns={turns.filter((turn) => turn !== last && turn !== listed).reverse()} />
          <ChangesByVoice />
        </>
      )}
    </div>
  );
}
