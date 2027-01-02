// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An interface an agent showed, drawn and used: the arrows go over its controls, Enter acts on one, and "s" shows the
// source the desktop draws it from.
import type { ScrollBoxRenderable } from '@opentui/core';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useKeys, useShell } from '../../ui/hooks';
import { isLong, LongWords, PlainWords } from '../../ui/long-text';
import { MarkdownText } from '../../ui/markdown-text';
import { Scroll } from '../../ui/scroll';
import { Prose } from '../../ui/sideways';
import { Message } from '../../ui/state';
import { useTheme } from '../../ui/theme';
import { colorOf } from '../../ui/tone';
import { bytesOfAddress, Thumbnail } from './chat-attachments';
import { useUiState } from './ui-acts';
import { drawUi, parseUi, type Parsed, type Shown } from './ui-model';
import type { Control, UiLine } from './ui-types';

const idOf = (key: string): string => `ui-${key}`;

/** The lines and the problems of an interface drawn at most: each is a box of its own, on screen or not. */
const MOST_LINES = 1000;
const MOST_PROBLEMS = 50;
const NOT_WHOLE = 'Not all of this interface can be shown here: answer it in the desktop app.';

/** A picture of the source, read once: new bytes at each key would load it again. */
function Shot({ address }: Readonly<{ address: string }>): ReactNode {
  const bytes = useMemo(() => bytesOfAddress(address), [address]);
  return <Thumbnail bytes={bytes} />;
}

function Content({ line, selected }: Readonly<{ line: UiLine; selected: boolean }>): ReactNode {
  const theme = useTheme();
  if (line.picture) return <Shot address={line.picture} />;
  if (line.markdown) return <MarkdownText content={line.text} focused={false} inline />;
  const color = selected ? theme.selectedText : colorOf(theme, line.tone);
  const words = `${selected ? '› ' : ''}${line.text}`;
  // One of very many lines: only its rows on screen are drawn.
  return isLong(words) ? <LongWords text={words} color={color} /> : <Prose fg={color}>{words}</Prose>;
}

interface LineProps {
  readonly line: UiLine;
  readonly selected: boolean;
  readonly press?: ((control: Control) => void) | undefined;
}

export function Line({ line, selected, press }: LineProps): ReactNode {
  const theme = useTheme();
  const { control } = line;
  const clicked = (): void => {
    if (control) press?.(control);
  };
  return (
    <box id={idOf(line.key)} flexDirection="column" flexShrink={0} paddingLeft={line.indent * 2} backgroundColor={selected ? theme.selected : 'transparent'} onMouseDown={clicked}>
      <Content line={line} selected={selected} />
    </box>
  );
}

/** What is wrong with the source, and the source itself when asked. */
function Problems({ parsed, source, shown }: Readonly<{ parsed: Parsed; source: string; shown: boolean }>): ReactNode {
  const theme = useTheme();
  const head = parsed.result ? 'This interface has problems (s shows the source)' : 'This interface could not be shown (s shows the source)';
  return (
    <box flexDirection="column" flexShrink={0}>
      {parsed.problems.length ? <Message text={head} tone="danger" /> : null}
      {parsed.problems.slice(0, MOST_PROBLEMS).map((problem) => (
        <Message key={problem} text={problem.slice(0, 240)} tone="warning" />
      ))}
      {parsed.problems.length > MOST_PROBLEMS ? <Message text={`… ${parsed.problems.length - MOST_PROBLEMS} more problems`} tone="warning" /> : null}
      {shown ? <PlainWords text={source} color={theme.muted} /> : null}
    </box>
  );
}

/** A press of a button sends what the interface holds: none is taken where not all of it was shown. */
function usePress(notShown: number, act: (control: Control) => void): (control: Control) => void {
  const { dialogs } = useShell();
  return (control) => {
    if (notShown > 0 && control.kind === 'button') dialogs.notice(NOT_WHOLE, 'error');
    else act(control);
  };
}

export interface UiViewProps {
  readonly source: string;
  /** The session what it says goes to; '' when there is none. */
  readonly sessionId: string;
  readonly focused: boolean;
  /** Escape closes it, where it stands over something. */
  readonly close?: (() => void) | undefined;
}

export function UiView({ source, sessionId, focused, close }: UiViewProps): ReactNode {
  const parsed = useMemo(() => parseUi(source), [source]);
  const declarations = parsed.result ? parsed.result.stateDeclarations : {};
  const { state, act } = useUiState({ sessionId, declarations });
  const drawn = parsed.result ? drawUi(parsed.result, state) : { lines: [], fields: [] };
  const shown: Shown = { ...drawn, state, declarations };
  const lines = drawn.lines.slice(0, MOST_LINES);
  const left = drawn.lines.length - lines.length;
  const controls = lines.filter((line) => line.control);
  const [cursor, setCursor] = useState(0);
  const [sourceShown, setSourceShown] = useState(false);
  const at = Math.max(0, Math.min(cursor, controls.length - 1));
  const selected = controls[at];
  const box = useRef<ScrollBoxRenderable>(null);
  const marked = selected ? selected.key : '';
  useEffect(() => {
    if (marked) box.current?.scrollChildIntoView(idOf(marked), { align: 'nearest' });
  }, [marked]);
  const move = (by: number): void => setCursor((at + by + controls.length) % Math.max(1, controls.length));
  const press = usePress(left, (control) => void act(control, shown));
  const page = (by: number) => (): void => box.current?.scrollBy(by, 'viewport');
  useKeys(focused, [
    { key: 'up', label: 'move', run: () => move(-1) },
    { key: 'down', label: 'move', run: () => move(1) },
    { key: 'k', run: () => move(-1) },
    { key: 'j', run: () => move(1) },
    { key: 'pageup', run: page(-0.9) },
    { key: 'pagedown', run: page(0.9) },
    {
      key: 'return',
      label: 'press',
      run: () => {
        if (selected?.control) press(selected.control);
      },
    },
    { key: 's', label: 'source', run: () => setSourceShown(!sourceShown) },
    ...(close ? [{ key: 'escape', label: 'back', run: close }] : []),
  ]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1} paddingLeft={1}>
      <Scroll focused={false} box={box}>
        <Problems parsed={parsed} source={source} shown={sourceShown} />
        {lines.map((line) => (
          <Line key={line.key} line={line} selected={line.key === selected?.key} press={press} />
        ))}
        {left ? <Message text={`${left} more lines are not shown here: answer it in the desktop app.`} tone="warning" /> : null}
      </Scroll>
    </box>
  );
}
