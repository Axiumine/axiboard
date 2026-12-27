// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A widget's card: its title, how many there are, the way to its tab, and what it shows in the state it is in
// (shared/src/overview/types.ts, WidgetView): being read, ready, empty, off, not connected, or failed.
import { useId, useRef } from 'react';
import type { CSSProperties, ReactElement, ReactNode } from 'react';
import { actOf, opensOf, readOf, spaceOf, timeText, underOf, type CardDef } from '../../../../shared/src/overview/card';
import { rowsThatFit } from '../../../../shared/src/overview/fit';
import type { Action, Body, ReadyView, RowButton, Trouble, WidgetView } from '../../../../shared/src/overview/types';
import { Icon } from '../../ui/Icon';
import { Bars } from './bodies/Bars';
import { Figures } from './bodies/Figures';
import { Lines } from './bodies/Lines';
import { ActionButton, type RunAction } from './bodies/parts';
import { Rows } from './bodies/Rows';
import { Strip } from './bodies/Strip';
import { cardFit } from './fit';
import { WIDGET_ATTRIBUTE } from './use-area';
import { useKeptFocus } from './use-kept-focus';
import { TROUBLE_ICON } from './widget-icons';

type CardProps = Readonly<{
  def: CardDef;
  view: WidgetView;
  /** Its height in rows. */
  h: number;
  /** In one column: as high as its content, `h` at most; but figures take all the lines they need. */
  grows?: boolean;
  style?: CSSProperties;
  now: number;
  /** Draws the body of kind `own` in the room there is. */
  own?: (room: number) => ReactNode;
  onAction: RunAction;
}>;

type HeadProps = Readonly<{ id: string; title: string; count: string; time: string; opens: Action | null; children?: ReactNode; onAction: RunAction }>;

/** “4 open · as of 14:05”: the time comes after a moment, as what is read again is mostly there before that. */
function Head({ id, title, count, time, opens, children, onAction }: HeadProps): ReactElement {
  return (
    <header className="ov-w-head">
      <h3 className="ov-w-title" id={id} title={title}>
        {title}
      </h3>
      <span className="ov-w-count" title={[count, time].filter(Boolean).join(' · ') || undefined}>
        {count}
        {time ? (
          <span className="ov-w-time">
            {count ? ' · ' : ''}
            {time}
          </span>
        ) : null}
      </span>
      {children}
      {opens ? (
        <ActionButton className="ov-w-link" action={opens} label={`Open ${title}`} onAction={onAction}>
          Open
        </ActionButton>
      ) : null}
    </header>
  );
}

const Act = ({ act, className, onAction }: Readonly<{ act: RowButton | undefined; className: string; onAction: RunAction }>): ReactElement | null =>
  act ? (
    <ActionButton className={className} action={act.action} {...(act.confirm && { confirm: act.confirm })} onAction={onAction}>
      {act.label}
    </ActionButton>
  ) : null;

/** The lines `why` has room for, under a text of two lines at most. */
const whyLines = (room: number): number => Math.max(1, Math.floor((room - 2 * 20) / cardFit.heights.why));

/** What stands in the place of the content: that there is none, or why. In a low card it is two lines, and the button is in the head. */
function Message({ text, why, act, isTrouble, room, onAction }: Readonly<Omit<Trouble, 'act'> & { act: RowButton | undefined; isTrouble: boolean; room: number; onAction: RunAction }>): ReactElement {
  return (
    <div className="ov-w-message">
      {isTrouble ? (
        <span className="ov-w-mark is-warn" aria-hidden="true">
          <Icon svg={TROUBLE_ICON} />
        </span>
      ) : null}
      <div className="ov-w-words">
        <p className={isTrouble ? 'ov-w-said is-strong' : 'ov-w-said'} title={text}>
          {text}
        </p>
        {why ? (
          <p className="ov-w-why" style={{ WebkitLineClamp: whyLines(room) }} title={why}>
            {why}
          </p>
        ) : null}
      </div>
      <Act act={act} className="ov-w-button" onAction={onAction} />
    </div>
  );
}

/** Under the content that is there: what could not be read, and why in a line of its own or, for a part of it, in the tooltip. */
function TroubleLine({ trouble: { text, why, act }, saysWhy, onAction }: Readonly<{ trouble: Trouble; saysWhy: boolean; onAction: RunAction }>): ReactElement {
  return (
    <div className="ov-w-trouble" title={why}>
      <div className="ov-w-trouble-line">
        <span className="ov-w-mark is-warn" aria-hidden="true">
          <Icon svg={TROUBLE_ICON} />
        </span>
        <span className="ov-w-text">{text}</span>
        <Act act={act} className="ov-w-link" onAction={onAction} />
      </div>
      {why ? <p className={saysWhy ? 'ov-w-why' : 'ov-w-hidden'}>{why}</p> : null}
    </div>
  );
}

const BARS = [72, 54, 64, 40];

/** The shape of the content, in grey: it comes after a moment, as most sources answer before that. */
function Skeleton({ shape, room }: Readonly<{ shape: Body['kind']; room: number }>): ReactElement | null {
  if (shape === 'own') return null;
  const count =
    shape === 'figures'
      ? BARS.length
      : rowsThatFit(
          room,
          BARS.map(() => cardFit.heights.row),
        );
  return (
    <div className={`ov-w-skeleton is-${shape}`} aria-hidden="true">
      {BARS.slice(0, count).map((width, index) => (
        <span key={index} style={shape === 'figures' ? undefined : { width: `${width}%` }} />
      ))}
    </div>
  );
}

type ContentProps = Pick<CardProps, 'def' | 'own' | 'onAction'> & Readonly<{ view: ReadyView; room: number }>;

function Content({ def, view, room, own, onAction }: ContentProps): ReactElement {
  const { body, isLeast = false } = view;
  const common = { height: room, title: def.title, opens: opensOf(def, view), onAction };
  switch (body.kind) {
    case 'rows':
      return <Rows body={body} total={view.total ?? body.rows.length} isLeast={isLeast} {...common} />;
    case 'figures':
      return <Figures figures={body.figures} {...common} />;
    case 'bars':
      return <Bars bars={body.bars} as={body.as} series={body.series} {...common} />;
    case 'strip':
      return <Strip cells={body.cells} rowsPerColumn={body.rowsPerColumn} caption={body.caption} onAction={onAction} />;
    case 'text':
      return <Lines lines={body.lines} height={room} />;
    case 'own':
      return <>{own?.(room)}</>;
  }
}

type InsideProps = Omit<CardProps, 'grows' | 'style' | 'h'> & Readonly<{ titleId: string; room: number; low: boolean; grows: boolean }>;

function CardBody({ def, view, room, low, grows, own, onAction }: Omit<InsideProps, 'now' | 'titleId'>): ReactElement {
  const { ready } = readOf(view);
  if (ready) {
    const { height, note, trouble, saysWhy } = underOf(cardFit, view, { room, grows });
    return (
      <>
        <Content def={def} view={ready} room={room - height} {...(own && { own })} onAction={onAction} />
        {note ? (
          <p className="ov-w-note" title={note}>
            {note}
          </p>
        ) : null}
        {trouble ? <TroubleLine trouble={trouble} saysWhy={saysWhy} onAction={onAction} /> : null}
      </>
    );
  }
  // A ready one has its content above.
  if (view.state === 'loading' || view.state === 'ready')
    return (
      <>
        <Skeleton shape={def.shape} room={room} />
        <span className="ov-w-hidden">Reading…</span>
      </>
    );
  return <Message isTrouble={view.state === 'error'} room={room} onAction={onAction} {...view} act={low ? undefined : view.act} />;
}

/** In the head of a card too low for a line of its own: the sign, which says it all, and reads again. */
function TroubleSign({ view, room, grows, onAction }: Pick<InsideProps, 'view' | 'room' | 'grows' | 'onAction'>): ReactElement | null {
  const { trouble } = readOf(view);
  if (!trouble || underOf(cardFit, view, { room, grows }).trouble) return null;
  const { text, why, act } = trouble;
  const all = [text, why].filter(Boolean).join('\n');
  const icon = (
    <span className="ov-w-mark is-warn" aria-hidden="true">
      <Icon svg={TROUBLE_ICON} />
    </span>
  );
  if (!act)
    return (
      <span className="ov-w-sign" title={all}>
        {icon}
        <span className="ov-w-hidden">{all}</span>
      </span>
    );
  return (
    <ActionButton className="ov-w-link ov-w-sign" action={act.action} label={`${all}\n${act.label}`} title={`${all}\n${act.label}`} onAction={onAction}>
      {icon}
    </ActionButton>
  );
}

/** In one column an empty widget is a line: its title, and that there is nothing. */
function EmptyLine({ def, view, now, titleId, onAction }: Pick<InsideProps, 'def' | 'now' | 'titleId' | 'onAction'> & Readonly<{ view: Extract<WidgetView, { state: 'empty' }> }>): ReactElement {
  return (
    <Head id={titleId} title={def.title} count={view.text} time={timeText(view, now)} opens={opensOf(def, view)} onAction={onAction}>
      <Act act={view.act} className="ov-w-link" onAction={onAction} />
    </Head>
  );
}

function HeadAndBody({ now, titleId, ...body }: InsideProps): ReactElement {
  const { def, view, room, low, grows, onAction } = body;
  return (
    <>
      <Head id={titleId} title={def.title} count={readOf(view).ready?.count ?? ''} time={timeText(view, now)} opens={opensOf(def, view)} onAction={onAction}>
        <TroubleSign view={view} room={room} grows={grows} onAction={onAction} />
        {low ? <Act act={actOf(view)} className="ov-w-link" onAction={onAction} /> : null}
      </Head>
      <div className="ov-w-content">
        <CardBody {...body} />
      </div>
    </>
  );
}

/** The section stays the same element whatever is in it: that is how the grid knows that it is in sight (use-area.ts). */
export function WidgetCard({ h, grows = false, style, ...inside }: CardProps): ReactElement {
  const titleId = useId();
  const card = useRef<HTMLElement>(null);
  const keptFocus = useKeptFocus(card);
  const { def, view, now, onAction } = inside;
  const { room, layout, maxHeight } = spaceOf(cardFit, { view, h, grows });
  return (
    <section ref={card} {...keptFocus} className={layout === 'full' ? 'ov-w-card' : `ov-w-card is-${layout}`} style={maxHeight === undefined ? style : { ...style, maxHeight }} aria-labelledby={titleId} aria-busy={view.state === 'loading' || undefined} {...{ [WIDGET_ATTRIBUTE]: def.id }}>
      {layout === 'line' && view.state === 'empty' ? <EmptyLine def={def} view={view} now={now} titleId={titleId} onAction={onAction} /> : <HeadAndBody {...inside} titleId={titleId} room={room} low={layout === 'low'} grows={grows} />}
    </section>
  );
}
