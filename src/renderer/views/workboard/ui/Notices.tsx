// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Notices.tsx — what the board says over itself: a short notice, what an agent added out of sight, the choice after a
// conflict, a question before something that cannot be undone, and the empty board.
import { useRef, type ReactElement } from 'react';
import type { Rich } from '../../../../../shared/src/workboard/types';
import { insertables } from '../board/commands/insert';
import { useKit, useUi, type Kit } from '../board/kit';
import { showAway } from '../board/session/arrivals';
import { settle } from '../board/session/writing';
import type { Conflict } from '../board/session/state';
import { RichText } from '../board/views/RichText';
import { Button } from './Button';
import { Icon } from './icons';

function Away(): ReactElement | null {
  const kit = useKit();
  const away = useUi((state) => state.away);
  if (!away) return null;
  return (
    <div className="wb-float wb-away" role="status">
      <Icon name="bot" size={13} />
      <span>
        {away.who} {away.did} {away.ids.length === 1 ? '1 element' : `${away.ids.length} elements`} out of view
      </span>
      <button type="button" className="wb-text-button is-primary" onClick={() => showAway(kit)}>
        Show
      </button>
      <Button icon="close" label="Dismiss" size={12} onClick={() => kit.ui.setState({ away: null })} />
    </div>
  );
}

function Theirs({ conflict }: Readonly<{ conflict: Conflict }>): ReactElement {
  const theirs = useKit().store.doc.get(conflict.id);
  const props = (theirs?.props ?? {}) as { text?: Rich; title?: string; label?: { text: string } };
  if (!theirs) return <p className="wb-theirs">It was deleted. Your words are kept.</p>;
  return <div className="wb-theirs">{props.text ? <RichText rich={props.text} /> : (props.title ?? props.label?.text ?? '')}</div>;
}

const CARD = { width: 340, height: 190 };

/** Under the element it is about, kept inside the board. */
function under(kit: Kit, { id, was }: Conflict): { left: number; top: number } {
  const [x, y, w, h] = kit.engine.onScreen(kit.store.doc.boxOf(id) ?? was.box);
  const { width, height } = kit.engine.size;
  return { left: Math.max(8, Math.min(width - CARD.width - 8, x + w / 2 - CARD.width / 2)), top: Math.max(56, Math.min(height - CARD.height - 70, y + h + 12)) };
}

function ConflictCard(): ReactElement | null {
  const kit = useKit();
  const conflict = useUi((state) => state.conflict);
  if (!conflict) return null;
  const who = kit.store.doc.get(conflict.id)?.by.name;
  return (
    <div className="wb-card-over wb-conflict" style={under(kit, conflict)} role="alertdialog" aria-label="Changed while you were writing">
      <p>
        <b>{who || 'Someone else'} changed this while you were writing</b>
      </p>
      <Theirs conflict={conflict} />
      <div className="wb-buttons">
        <button type="button" className="wb-text-button is-primary" onClick={() => settle(kit, 'mine')}>
          Keep mine
        </button>
        <button type="button" className="wb-text-button" onClick={() => settle(kit, 'theirs')}>
          Use theirs
        </button>
        <button type="button" className="wb-text-button" onClick={() => settle(kit, 'both')}>
          Keep both
        </button>
      </div>
      <p className="wb-faint">Nothing is saved until you choose.</p>
    </div>
  );
}

function Question(): ReactElement | null {
  const kit = useKit();
  const ask = useUi((state) => state.ask);
  if (!ask) return null;
  const close = (): void => kit.ui.setState({ ask: null });
  return (
    <div className="wb-card-over wb-ask" role="alertdialog" aria-label={ask.yes}>
      <p>{ask.text}</p>
      <div className="wb-buttons">
        <button type="button" className="wb-text-button" autoFocus onClick={close}>
          Cancel
        </button>
        <button
          type="button"
          className="wb-text-button is-primary"
          onClick={() => {
            close();
            ask.run();
          }}
        >
          {ask.yes}
        </button>
      </div>
    </div>
  );
}

function Empty(): ReactElement | null {
  const kit = useKit();
  const isWriting = useUi((state) => state.editing !== null);
  const isEmpty = useRef(false);
  isEmpty.current = kit.store.doc.size === 0;
  if (!isEmpty.current || isWriting) return null;
  const offered = insertables('/').filter(({ label }) => label === 'Sticky note' || label === 'Markdown document');
  return (
    <div className="wb-empty">
      <h2>This board is empty</h2>
      <p>
        Double-click anywhere to write a note, or press <kbd>/</kbd> to insert anything.
      </p>
      <div className="wb-buttons">
        {offered.map(({ label, icon, run }) => (
          <button key={label} type="button" className="wb-text-button" onClick={() => run?.(kit)}>
            <Icon name={icon} size={14} />
            {label}
          </button>
        ))}
        <button type="button" className="wb-text-button" onClick={() => kit.ui.setState({ popup: { kind: 'insert', mark: '/' } })}>
          <Icon name="plus" size={14} />
          Insert…
        </button>
      </div>
      <p className="wb-faint">Or ask a session to put something on the board.</p>
    </div>
  );
}

export function Notices({ isLoaded }: Readonly<{ isLoaded: boolean }>): ReactElement {
  const toast = useUi((state) => state.toast);
  const said = useUi((state) => state.said);
  return (
    <>
      {isLoaded ? <Empty /> : null}
      <Away />
      {toast ? <div className="wb-float wb-toast">{toast.text}</div> : null}
      <ConflictCard />
      <Question />
      <div className="wb-said" role="status" aria-live="polite">
        {said}
      </div>
    </>
  );
}
