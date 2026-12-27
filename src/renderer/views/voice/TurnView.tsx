// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One thing said or typed to the voice: the words, what they were taken for,
// what came of it, and a card with a list. A list to choose from has numbers,
// as its lines are chosen by saying them too: the main process is told while
// all of it is in sight. A name is set apart from the app's words, as a session
// may have written it.
import { useCallback, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import type { VoiceCard, VoiceCardRow, VoiceTurn } from '../../../common/ipc/voice-api';
import { useInSight } from '../confirmations/answer-guards';

/** Whether it opened: a file may have gone since it was listed. */
async function openRow(opens: NonNullable<VoiceCardRow['opens']>): Promise<boolean> {
  if ('path' in opens) return !!(await window.api.openFileWindow(opens.path));
  await window.api.openExternal(opens.url);
  return true;
}

/** The app's words, then the name of something. */
function Named({ words, name }: Readonly<{ words: string; name: string | undefined }>): ReactElement {
  return (
    <>
      {words}
      {name ? (
        <>
          {' '}
          <bdi className="voice-name">{name}</bdi>
        </>
      ) : null}
    </>
  );
}

const timeOf = (at: number): string => new Date(at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' });

function Line({ row }: Readonly<{ row: VoiceCardRow }>): ReactElement {
  const detail = [row.detail, row.at && timeOf(row.at)].filter(Boolean).join(', ');
  return (
    <>
      <span className="voice-line-text">
        <Named words={row.text} name={row.name} />
      </span>
      {detail ? <span className="voice-line-detail">{detail}</span> : null}
    </>
  );
}

function Row({ row, onPick }: Readonly<{ row: VoiceCardRow; onPick: (() => void) | null }>): ReactElement {
  const [isGone, setIsGone] = useState(false);
  const { opens } = row;
  const press =
    onPick ??
    (opens &&
      (() => {
        void openRow(opens).then((isOpen) => {
          setIsGone(!isOpen);
        });
      }));
  return (
    <li>
      {press ? (
        <button type="button" className="voice-line" onClick={press}>
          <Line row={row} />
        </button>
      ) : (
        <div className="voice-line">
          <Line row={row} />
        </div>
      )}
      {isGone ? (
        <p className="voice-refusal" role="alert">
          It could not be opened: it is no longer there.
        </p>
      ) : null}
    </li>
  );
}

/** Nothing of a list is out of its box. */
const ALL_READ = { current: true };

/**
 * The list that is open. It stays under the last thing said for as long as it
 * is, as an answer that does not count leaves it there to be answered. It is
 * the same one all along: drawn anew, it would have to be looked at again.
 */
export function OpenList({ of, card, isLast }: Readonly<{ of: VoiceTurn; card: VoiceCard; isLast: boolean }>): ReactElement {
  const { id: turn } = of;
  const list = useRef<HTMLOListElement>(null);
  const say = useCallback(
    (isInSight: boolean) => {
      void window.api.voiceListInSight(turn, isInSight);
    },
    [turn],
  );
  useInSight(list, { read: ALL_READ, say });
  return (
    <div className={`voice-open${isLast ? '' : ' voice-open--under'}`}>
      {isLast ? null : (
        <>
          <p className="voice-said">{of.said}</p>
          <Outcome turn={of} />
        </>
      )}
      <ol ref={list} className="voice-lines voice-lines--numbered" aria-label={card.title}>
        {card.rows.map((row, at) => (
          <Row
            key={at}
            row={row}
            onPick={() => {
              void window.api.pickForVoice(turn, at + 1);
            }}
          />
        ))}
      </ol>
    </div>
  );
}

/** One that is only read: a list to choose from is an OpenList. */
function Card({ card }: Readonly<{ card: VoiceCard }>): ReactElement | null {
  if (card.isChoice) return null;
  return (
    <ul className="voice-lines" aria-label={card.title}>
      {card.rows.map((row, at) => (
        <Row key={at} row={row} onPick={null} />
      ))}
    </ul>
  );
}

/** What came of it: a screen reader reads it as it changes. */
function Outcome({ turn }: Readonly<{ turn: VoiceTurn }>): ReactElement {
  return (
    <>
      {turn.action ? (
        <p className="voice-action">
          <Named words={turn.action} name={turn.name} />
        </p>
      ) : null}
      <p className="voice-outcome">{turn.outcome || (turn.state === 'working' ? 'Working on it…' : '')}</p>
      {turn.card ? <p className="voice-card-title">{turn.card.title}</p> : null}
    </>
  );
}

/** The newest one, or the place where it will be: a reader reads only what comes into a region that was there before. */
export function TurnView({ turn }: Readonly<{ turn: VoiceTurn | undefined }>): ReactElement {
  return (
    <section className={`voice-turn voice-turn--${turn?.state ?? 'none'}`} aria-label={turn && 'What you said last'}>
      {turn ? <p className="voice-said">{turn.said}</p> : null}
      <div role="status">{turn ? <Outcome turn={turn} /> : null}</div>
      {turn?.isThinking ? (
        <button
          type="button"
          className="voice-example"
          onClick={() => {
            void window.api.stopVoiceThinking();
          }}
        >
          Stop
        </button>
      ) : null}
      {turn?.card ? <Card card={turn.card} /> : null}
    </section>
  );
}

/** The ones before it, a line each. */
export function EarlierTurns({ turns }: Readonly<{ turns: readonly VoiceTurn[] }>): ReactElement | null {
  if (!turns.length) return null;
  return (
    <ol className="voice-earlier" aria-label="Said before">
      {turns.map(({ id, said, action, name, outcome }) => (
        <li key={id} title={outcome}>
          <span className="voice-earlier-said">{said}</span>
          <span className="voice-line-detail">{action ? <Named words={action} name={name} /> : outcome}</span>
        </li>
      ))}
    </ol>
  );
}
