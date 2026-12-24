// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Rows: a figure, a text, what is good to know of it, and what can be done. The ones that fit, each of them whole.
import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, MouseEvent, SubmitEvent, ReactElement } from 'react';
import { allOf, isTall, linesOf, partsOf, placeRows, type RowsBody } from '../../../../../shared/src/overview/content';
import type { Action, Row } from '../../../../../shared/src/overview/types';
import { cardFit } from '../fit';
import { Figures } from './Figures';
import { ActionButton, isSecondPress, Mark, More, toneClass, useRunning, type RunAction } from './parts';

/** `lines` is how many its detail may take, when it is tall. */
type RowTextProps = Readonly<{ row: Row; tall: boolean; lines: number }>;

function RowText({ row, tall, lines }: RowTextProps): ReactElement {
  const { text, detail, state, meta, tone } = row;
  return (
    <>
      {tall
        ? (
          <span className="ov-w-words">
            <span className="ov-w-first"><span className="ov-w-text">{text}</span>{meta ? <span className="ov-w-meta">{meta}</span> : null}</span>
            {lines > 1 ? <span className="ov-w-under is-text" style={{ WebkitLineClamp: lines }}>{detail}</span> : <span className="ov-w-under">{detail}</span>}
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

const lineClass = ({ check, isHeading }: Row, tall: boolean, lines: number): string =>
  ['ov-w-row', tall && 'is-tall', tall && lines > 1 && 'has-text', check?.done && 'is-done', isHeading && 'is-heading'].filter(Boolean).join(' ');

function RowLine({ row, tall, lines, onAction }: RowTextProps & Readonly<{ onAction: RunAction }>): ReactElement {
  const inside = (
    <>
      {row.check ? null : <Mark icon={row.icon} tone={row.tone} />}
      <RowText row={row} tall={tall} lines={lines} />
    </>
  );
  return (
    <li className={lineClass(row, tall, lines)} style={row.indent ? { paddingInlineStart: row.indent * 16 } : undefined}>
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

type TodoFieldProps = Readonly<{
  onAction: RunAction;
  /** For a field that comes in place of something else, and takes the focus: it is over, and still has the focus or not. */
  onLeave?: (hadFocus: boolean) => void;
}>;

/** Enter adds the todo; the text stays when it could not be added. */
export function TodoField({ onAction, onLeave }: TodoFieldProps): ReactElement {
  const [text, setText] = useState('');
  const [isRunning, run] = useRunning();
  const input = useRef<HTMLInputElement>(null);
  const isOwn = onLeave !== undefined;
  useEffect(() => { if (isOwn) input.current?.focus(); }, [isOwn]);
  const added = (): void => {
    setText('');
    onLeave?.(true);
  };
  const add = (event: SubmitEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const anchor = event.currentTarget;
    const wanted = text.trim();
    if (wanted) run(async () => { if (await onAction({ op: 'add-todo', text: wanted }, { anchor, confirm: undefined })) added(); });
  };
  return (
    <form className="ov-w-field" onSubmit={add}>
      <input
        ref={input}
        type="text"
        className="ws-input"
        placeholder="Add a todo"
        aria-label="Add a todo"
        value={text}
        readOnly={isRunning}
        aria-busy={isRunning || undefined}
        onChange={event => setText(event.currentTarget.value)}
        onKeyDown={onLeave && ((event) => { if (event.key === 'Escape') onLeave(true); })}
        onBlur={onLeave && (() => { if (!text.trim()) onLeave(false); })}
      />
    </form>
  );
}

type RowsProps = Readonly<{ body: RowsBody; height: number; title: string; total: number; isLeast: boolean; opens: Action | null; onAction: RunAction }>;

const heightOf = (row: Row): number => (isTall(row) ? cardFit.heights.tall : cardFit.heights.row);

export function Rows({ body, height, title, total, isLeast, opens, onAction }: RowsProps): ReactElement {
  const { rows, heading, figures } = body;
  const { room, parts } = cardFit.roomForRows(height, partsOf(body));
  const { from, count, more, allShort, lines } = placeRows(cardFit, rows, { room, total, heightOf });
  return (
    <>
      {figures && parts.includes('figures') ? <Figures figures={figures} height={cardFit.heights.figures} title={title} opens={opens} onAction={onAction} /> : null}
      {heading && parts.includes('line') ? <p className="ov-w-heading" title={heading}>{heading}</p> : null}
      {count > 0
        ? <ul className="ov-w-rows">{rows.slice(from, from + count).map(row => <RowLine key={row.key} row={row} tall={!allShort && isTall(row)} lines={linesOf(row, lines)} onAction={onAction} />)}</ul>
        : null}
      <More more={more} shown={count} isLeast={isLeast} title={title} opens={opens} onAction={onAction} />
      {parts.includes('field') ? <TodoField onAction={onAction} /> : null}
    </>
  );
}
