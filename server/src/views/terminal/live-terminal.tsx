// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The live terminal of a session: what a phone's Terminal tab shows, and every key goes to the program.
import { useFocus } from '@opentui/react';
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { act } from '../../ui/act';
import type { ViewProps } from '../../ui/contract';
import { messageOf, useKeys, useShell } from '../../ui/hooks';
import { Message } from '../../ui/state';
import { TerminalBox, type TerminalHandle } from '../../ui/terminal-box';
import { useTheme } from '../../ui/theme';
import { createAttachment, passive, type AttachState, type Attachment } from './attachment';
import { useSeen } from './seen';

const WAITING: AttachState = { phase: 'waiting', error: null, foreign: false };

interface Live {
  readonly state: AttachState;
  readonly screen: RefObject<TerminalHandle | null>;
  readonly attachment: RefObject<Attachment | null>;
  /** Attaches anew, as after the session was resumed. */
  readonly again: () => void;
  /** The size the layout gives the terminal, kept for the next attachment: the layout does not give it again. */
  readonly resize: (cols: number, rows: number) => void;
}

/** Attaches the session's terminal for as long as the view shows it. */
function useAttachment(sessionId: string): Live {
  const { link } = useShell();
  const screen = useRef<TerminalHandle>(null);
  const attachment = useRef<Attachment | null>(null);
  const size = useRef<{ cols: number; rows: number } | null>(null);
  const [state, setState] = useState<AttachState>(WAITING);
  const [round, setRound] = useState(0);
  useEffect(() => {
    const onScreen: TerminalHandle = { write: (data) => screen.current?.write(data), replay: (data) => screen.current?.replay(data) };
    const made = createAttachment({ link, sessionId, screen: onScreen, onState: setState });
    attachment.current = made;
    setState(WAITING);
    if (size.current) made.resize(size.current.cols, size.current.rows);
    return () => made.detach();
  }, [link, sessionId, round]);
  useFocus(() => attachment.current?.reclaim());
  const resize = (cols: number, rows: number): void => {
    size.current = { cols, rows };
    attachment.current?.resize(cols, rows);
  };
  return { state, screen, attachment, again: () => setRound((was) => was + 1), resize };
}

function Notice({ state }: Readonly<{ state: AttachState }>): ReactNode {
  if (state.phase === 'ended') return <Message text="This session is not running. Press r to resume it." tone="warning" />;
  if (state.phase === 'failed') return <Message text={`Error: ${state.error} · press r to resume the session`} tone="danger" />;
  if (state.error) return <Message text={`Not sent: ${state.error}`} tone="danger" />;
  if (state.foreign) return <Message text="Sized for another device: type to take it back." tone="info" />;
  return state.phase === 'waiting' ? <Message text="Attaching…" /> : null;
}

/** The session a launch answers, when it says one. */
const sessionOf = (answer: unknown): string | undefined => (typeof answer === 'object' && answer !== null && 'sessionId' in answer && typeof answer.sessionId === 'string' ? answer.sessionId : undefined);

export function LiveTerminal({ target, focused }: ViewProps): ReactNode {
  // A view of a session has its id.
  const sessionId = String(target.sessionId);
  const theme = useTheme();
  const { link, dialogs, navigation } = useShell();
  const { state, screen, attachment, again, resize } = useAttachment(sessionId);
  const over = state.phase === 'ended' || state.phase === 'failed';
  const touch = useSeen(sessionId);
  const input = (data: string, typed: boolean): void => {
    if (typed && !passive(data)) touch();
    attachment.current?.input(data, typed);
  };
  const resume = async (): Promise<void> => {
    const resumed = sessionOf(await act(link, 'launch-session', { mode: 'resume', sessionId }));
    if (resumed && resumed !== sessionId) navigation.open('terminal.live', { ...target, sessionId: resumed });
    else again();
  };
  useKeys(focused && over, [{ key: 'r', label: 'resume', run: () => void resume().catch((error: unknown) => dialogs.notice(messageOf(error), 'error')) }]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <TerminalBox handle={screen} focused={focused && !over} onInput={(data, source) => input(data, source === 'input')} onResize={resize} />
      {over ? (
        // A line of its own: what the program wrote last may be why it ended.
        <Notice state={state} />
      ) : (
        // Over the terminal: a line of its own would change its size, and take the size back from another device.
        <box position="absolute" top={0} right={0} zIndex={10} backgroundColor={theme.raised}>
          <Notice state={state} />
        </box>
      )}
    </box>
  );
}
