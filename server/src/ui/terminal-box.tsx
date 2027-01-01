// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A terminal inside the interface, with OpenTUI's embedded terminal: what a program wrote goes in, what the user types
// and what the terminal answers come out.
import { EmbeddedTerminalRenderable, type EmbeddedTerminalDataSource } from '@opentui/core';
import { extend } from '@opentui/react';
import { useEffect, useImperativeHandle, useRef, type ReactNode, type Ref } from 'react';
import { useShell } from './hooks';
import { useTheme } from './theme';

extend({ 'embedded-terminal': EmbeddedTerminalRenderable });

declare module '@opentui/react' {
  interface OpenTUIComponents {
    'embedded-terminal': typeof EmbeddedTerminalRenderable;
  }
}

/** The history a terminal keeps, in bytes, as OpenTUI counts it. */
export const SCROLLBACK_BYTES = 8 * 1024 * 1024;
/** Back to a new terminal, without its history. */
const RESET = '\x1bc\x1b[3J';

export interface TerminalHandle {
  /** What the program writes now: its questions to the terminal are answered. */
  readonly write: (data: string) => void;
  /** Starts over with what it wrote before: nothing in it is answered again. */
  readonly replay: (data: string) => void;
}

export interface TerminalBoxProps {
  readonly focused: boolean;
  /** What goes to the program: keys, pastes and the mouse ('input'), and the terminal's answers ('response'). */
  readonly onInput: (data: string, source: EmbeddedTerminalDataSource) => void;
  /** The size the layout gives the terminal; the first one comes only after it is laid out. */
  readonly onResize: (cols: number, rows: number) => void;
  readonly handle: Ref<TerminalHandle>;
  /** A press of the mouse in it, also when the program takes the mouse and nothing around it hears the press. */
  readonly onPress?: (() => void) | undefined;
}

export function TerminalBox({ focused, onInput, onResize, handle, onPress }: TerminalBoxProps): ReactNode {
  const theme = useTheme();
  const { keysFree } = useShell();
  const terminal = useRef<EmbeddedTerminalRenderable>(null);
  const replaying = useRef(false);
  const decoder = useRef(new TextDecoder());
  useImperativeHandle(
    handle,
    () => ({
      write: (data) => terminal.current?.write(data),
      replay: (data) => {
        replaying.current = true;
        try {
          terminal.current?.write(RESET + data);
        } finally {
          replaying.current = false;
        }
      },
    }),
    [],
  );
  useEffect(() => {
    const { foreground, background, cursor, palette } = theme.terminal;
    terminal.current?.setDefaultColors({ palette: [...palette], defaultForeground: foreground, defaultBackground: background, cursorColor: cursor });
  }, [theme]);
  const data = (bytes: Uint8Array, source: EmbeddedTerminalDataSource): void => {
    if (source === 'response' && replaying.current) return;
    onInput(decoder.current.decode(bytes), source);
  };
  // Not onMouseDown: that one is how the terminal itself takes the mouse.
  const mouse = (event: { readonly type: string }): void => {
    if (event.type === 'down') onPress?.();
  };
  // The reconciler gives the focus to whatever has this property; OpenTUI's types leave it out for an added element.
  const focus = { focused: focused && keysFree };
  return <embedded-terminal ref={terminal} flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1} width="100%" maxScrollback={SCROLLBACK_BYTES} {...focus} onData={data} onTerminalResize={onResize} onMouse={mouse} />;
}
