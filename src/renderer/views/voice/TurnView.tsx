// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One thing said or typed to the voice: the words, what they were taken for,
// what came of it, and a card with a list. A list to choose from has numbers,
// as its lines are chosen by saying them too.
import type { ReactElement } from 'react';
import type { VoiceCard, VoiceCardRow, VoiceTurn } from '../../../common/ipc/voice-api';
import { openFileInWindow } from '../files/files-view';

function openRow(opens: NonNullable<VoiceCardRow['opens']>): void {
  if ('path' in opens) void openFileInWindow(opens.path);
  else void window.api.openExternal(opens.url);
}

function Line({ row }: Readonly<{ row: VoiceCardRow }>): ReactElement {
  return (
    <>
      <span className="voice-line-text">{row.text}</span>
      {row.detail ? <span className="voice-line-detail">{row.detail}</span> : null}
    </>
  );
}

function Row({ row, onPick }: Readonly<{ row: VoiceCardRow; onPick: (() => void) | null }>): ReactElement {
  const { opens } = row;
  const press = onPick ?? (opens && (() => { openRow(opens); }));
  return <li>{press ? <button type="button" className="voice-line" onClick={press}><Line row={row} /></button> : <div className="voice-line"><Line row={row} /></div>}</li>;
}

function Card({ card, onPick }: Readonly<{ card: VoiceCard; onPick: (place: number) => void }>): ReactElement {
  const rows = card.rows.map((row, at) => <Row key={at} row={row} onPick={card.isChoice ? () => { onPick(at + 1); } : null} />);
  return (
    <div className="voice-card">
      <div className="voice-card-title">{card.title}</div>
      {card.isChoice ? <ol className="voice-lines voice-lines--numbered">{rows}</ol> : <ul className="voice-lines">{rows}</ul>}
    </div>
  );
}

/** The newest one: a screen reader hears what came of it. */
export function TurnView({ turn }: Readonly<{ turn: VoiceTurn }>): ReactElement {
  return (
    <section className={`voice-turn voice-turn--${turn.state}`} aria-label="What you said last">
      <p className="voice-said">{turn.said}</p>
      <div role="status">
        {turn.action ? <p className="voice-action">{turn.action}</p> : null}
        <p className="voice-outcome">{turn.state === 'working' ? 'Working on it…' : turn.outcome}</p>
      </div>
      {turn.card ? <Card card={turn.card} onPick={(place) => { void window.api.pickForVoice(turn.id, place); }} /> : null}
    </section>
  );
}

/** The ones before it, a line each. */
export function EarlierTurns({ turns }: Readonly<{ turns: readonly VoiceTurn[] }>): ReactElement | null {
  if (!turns.length) return null;
  return (
    <ol className="voice-earlier" aria-label="Said before">
      {turns.map(({ id, said, action, outcome }) => (
        <li key={id} title={outcome}><span className="voice-earlier-said">{said}</span><span className="voice-line-detail">{action || outcome}</span></li>
      ))}
    </ol>
  );
}
