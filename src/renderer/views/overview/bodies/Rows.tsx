// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Rows: a figure, a text, what is good to know of it, and what can be done. The ones that fit, each of them whole.
import { useState } from 'react';
import type { KeyboardEvent, MouseEvent, SubmitEvent, ReactElement } from 'react';
import type { Action, Body, Row } from '../../../../../shared/src/overview/types';
import { fitRows, HEIGHTS, roomForRows, type Fit } from '../fit';
import { Figures } from './Figures';
import { ActionButton, isSecondPress, Mark, More, toneClass, useRunning, type RunAction } from './parts';

type RowsBody = Extract<Body, { kind: 'rows' }>;

const isTall = ({ detail, buttons }: Row): boolean => !!detail && !!buttons?.length;

/** All that a row says: its tooltip, as a narrow card leaves some of it out and a long text is cut. */
const allOf = ({ text, state, detail, meta }: Row): string => [text, state, detail, meta].filter(Boolean).join(' · ');

function RowText({ row, tall }: Readonly<{ row: Row; tall: boolean }>): ReactElement {
  const { text, detail, state, meta, tone } = row;
  return (
    <>
      {tall
        ? (
          <span className="ov-w-words">
            <span className="ov-w-first"><span className="ov-w-text">{text}</span>{meta ? <span className="ov-w-meta">{meta}</span> : null}</span>
            <span className="ov-w-under">{detail}</span>
          </span>
        )
        : <span className="ov-w-words"><span className="ov-w-text">{text}</span></span>}
      {detail && !tall ? <span className="ov-w-detail">{detail}</span> : null}
      {state ? <span className={`ov-w-state${toneClass(tone)}`}>{state}</span> : null}
      {meta && !tall ? <span className={state ? 'ov-w-meta ov-w-extra' : 'ov-w-meta'}>{meta}</span> : null}
    </>
  );
}

/** The box takes its new state at once and keeps it while the change is made, whatever comes meanwhile; it goes back when it was not made. */
function Tick({ row, check, onAction }: Readonly<{ row: Row; check: NonNullable<Row['check']>; onAction: RunAction }>): ReactElement {
  const [isRunning, run] = useRunning();
  const [wanted, setWanted] = useState<boolean | null>(null);
  const press = (anchor: HTMLInputElement): void => run(async () => {
    setWanted(!check.done);
    await onAction(check.action, { anchor, confirm: undefined });
    setWanted(null);
  });
  const onClick = (event: MouseEvent<HTMLInputElement>): void => { if (!isSecondPress(event)) press(event.currentTarget); };
  // Space is a click already; Enter would do nothing.
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => { if (event.key === 'Enter' && !event.repeat) press(event.currentTarget); };
  return (
    <input
      type="checkbox"
      className="ov-w-tick"
      aria-label={row.text}
      aria-busy={isRunning || undefined}
      checked={wanted ?? check.done}
      readOnly
      onClick={onClick}
      onKeyDown={onKeyDown}
    />
  );
}

function RowLine({ row, tall, onAction }: Readonly<{ row: Row; tall: boolean; onAction: RunAction }>): ReactElement {
  const inside = (
    <>
      {row.check ? null : <Mark icon={row.icon} tone={row.tone} />}
      <RowText row={row} tall={tall} />
    </>
  );
  const names = ['ov-w-row', tall ? 'is-tall' : '', row.check?.done ? 'is-done' : ''].filter(Boolean).join(' ');
  return (
    <li className={names} style={row.indent ? { paddingInlineStart: row.indent * 16 } : undefined}>
      {row.check ? <Tick row={row} check={row.check} onAction={onAction} /> : null}
      {row.open
        ? <ActionButton className="ov-w-main ov-w-open" action={row.open} label={allOf(row)} title={allOf(row)} onAction={onAction}>{inside}</ActionButton>
        : <span className="ov-w-main" title={allOf(row)}>{inside}</span>}
      {row.buttons?.map(({ label, action, confirm }) => (
        <ActionButton key={label} className={tall ? 'ov-w-button' : 'ov-w-link'} action={action} {...(confirm && { confirm })} label={`${label}: ${row.text}`} onAction={onAction}>{label}</ActionButton>
      ))}
    </li>
  );
}

/** Enter adds the todo; the text stays when it could not be added. */
function TodoField({ onAction }: Readonly<{ onAction: RunAction }>): ReactElement {
  const [text, setText] = useState('');
  const [isRunning, run] = useRunning();
  const add = (event: SubmitEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const anchor = event.currentTarget;
    const wanted = text.trim();
    if (wanted) run(async () => { if (await onAction({ op: 'add-todo', text: wanted }, { anchor, confirm: undefined })) setText(''); });
  };
  return (
    <form className="ov-w-field" onSubmit={add}>
      <input type="text" className="ws-input" placeholder="Add a todo" aria-label="Add a todo" value={text} readOnly={isRunning} aria-busy={isRunning || undefined} onChange={event => setText(event.currentTarget.value)} />
    </form>
  );
}

type RowsProps = Readonly<{ body: RowsBody; height: number; title: string; total: number; isLeast: boolean; opens: Action | null; onAction: RunAction }>;

/** The rows that fit; in a card too low for the first of two lines, each of them takes one. */
function placeRows(rows: readonly Row[], room: number, total: number): Fit & { allShort: boolean } {
  const firstOpen = rows.findIndex(({ check }) => !check?.done);
  const counts = { total, done: Math.max(0, firstOpen) };
  const fit = fitRows(room, rows.map(row => (isTall(row) ? HEIGHTS.tall : HEIGHTS.row)), counts);
  return fit.count ? { ...fit, allShort: false } : { ...fitRows(room, rows.map(() => HEIGHTS.row), counts), allShort: true };
}

export function Rows({ body, height, title, total, isLeast, opens, onAction }: RowsProps): ReactElement {
  const { rows, heading, figures, addTodo } = body;
  const wanted = [addTodo ? 'field' as const : null, heading ? 'line' as const : null, figures ? 'figures' as const : null].filter(part => part !== null);
  const { room, parts } = roomForRows(height, wanted);
  const { from, count, more, allShort } = placeRows(rows, room, total);
  return (
    <>
      {figures && parts.includes('figures') ? <Figures figures={figures} height={HEIGHTS.figures} title={title} opens={opens} onAction={onAction} /> : null}
      {heading && parts.includes('line') ? <p className="ov-w-heading" title={heading}>{heading}</p> : null}
      {count > 0
        ? <ul className="ov-w-rows">{rows.slice(from, from + count).map(row => <RowLine key={row.key} row={row} tall={!allShort && isTall(row)} onAction={onAction} />)}</ul>
        : null}
      <More more={more} shown={count} isLeast={isLeast} title={title} opens={opens} onAction={onAction} />
      {parts.includes('field') ? <TodoField onAction={onAction} /> : null}
    </>
  );
}
