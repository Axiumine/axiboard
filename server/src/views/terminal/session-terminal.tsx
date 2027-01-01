// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The live terminal of a session as a box, which a screen may have many of, as a split or a grid:
//
//   <SessionTerminal sessionId={id} front={id === front} focused={focused && id === front}
//     onPress={() => setFront(id)} onResumed={(next) => replace(id, next)} />
//
// It fills its parent. Each box attaches when it is drawn, sizes the program to itself, and detaches when it goes,
// which gives the computer's size back. So draw only the boxes in sight (the page of a grid, the panes of a split): one
// that is not drawn costs nothing. Under 20 columns or 5 rows it says so and leaves the program the size it had; back to
// a size, it asks for the output again. Of two boxes of one session one holds the terminal (holder.ts). Only a focused
// box takes keys.
//
// Many sessions writing at once: the engine gathers each one's output for 5 ms (engine/link.ts), a write goes straight to
// the embedded terminal with no state of React changed, and the renderer draws at most 90 frames a second (ui/run.tsx)
// however often it is written to.
import { useFocus, useRenderer } from '@opentui/react';
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { act } from '../../ui/act';
import { messageOf, useKeys, useShell } from '../../ui/hooks';
import { Message } from '../../ui/state';
import { TerminalBox, type TerminalHandle } from '../../ui/terminal-box';
import { useTheme } from '../../ui/theme';
import { createAttachment, LEAST, passive, tooSmall, type AttachState, type Attachment } from './attachment';
import { useHolds } from './holder';
import { useSeen } from './seen';

export interface SessionTerminalProps {
  readonly sessionId: string;
  /** The one in front of its screen: it is the seen one, and it takes the terminal from another box of its session. */
  readonly front: boolean;
  /** It takes the keys: the one in front, while its screen has the keyboard. */
  readonly focused: boolean;
  /** The mouse was pressed in it. */
  readonly onPress: () => void;
  /** It was resumed, and the computer gave it this new id. */
  readonly onResumed: (sessionId: string) => void;
}

const WAITING: AttachState = { phase: 'waiting', error: null, foreign: false };

interface Live {
  readonly state: AttachState;
  readonly screen: RefObject<TerminalHandle | null>;
  readonly attachment: RefObject<Attachment | null>;
  /** The box is too small for a program. */
  readonly small: boolean;
  /** Attaches anew, as after the session was resumed. */
  readonly again: () => void;
  /** The size the layout gives the terminal, kept for the next attachment: the layout does not give it again. */
  readonly resize: (cols: number, rows: number) => void;
}

/** Attaches the session's terminal for as long as the box shows it. */
function useAttachment(sessionId: string): Live {
  const { link } = useShell();
  const screen = useRef<TerminalHandle>(null);
  const attachment = useRef<Attachment | null>(null);
  const size = useRef<{ cols: number; rows: number } | null>(null);
  const [state, setState] = useState<AttachState>(WAITING);
  const [small, setSmall] = useState(false);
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
    const tiny = tooSmall(cols, rows);
    setSmall(tiny);
    if (tiny) {
      // Not kept: an attachment made meanwhile waits for a size a program can have.
      size.current = null;
      attachment.current?.shrunk();
      return;
    }
    size.current = { cols, rows };
    attachment.current?.resize(cols, rows);
  };
  return { state, screen, attachment, small, again: () => setRound((was) => was + 1), resize };
}

function Notice({ state }: Readonly<{ state: AttachState }>): ReactNode {
  if (state.phase === 'ended') return <Message text="This session is not running. Press r to resume it." tone="warning" />;
  if (state.phase === 'failed') return <Message text={`Error: ${state.error} · press r to resume the session`} tone="danger" />;
  if (state.error) return <Message text={`Not sent: ${state.error}`} tone="danger" />;
  if (state.foreign) return <Message text="Sized for another device: type to take it back." tone="info" />;
  return state.phase === 'waiting' ? <Message text="Attaching…" /> : null;
}

/** The session a launch answers, when it says one. */
export const launchedId = (answer: unknown): string | undefined => (typeof answer === 'object' && answer !== null && 'sessionId' in answer && typeof answer.sessionId === 'string' ? answer.sessionId : undefined);

/** r resumes a session that ended, in the box that has the keyboard. */
function useResume({ sessionId, focused, onResumed }: SessionTerminalProps, over: boolean, again: () => void): void {
  const { link, dialogs } = useShell();
  const resume = async (): Promise<void> => {
    const resumed = launchedId(await act(link, 'launch-session', { mode: 'resume', sessionId }));
    if (resumed && resumed !== sessionId) onResumed(resumed);
    else again();
  };
  useKeys(focused && over, [{ key: 'r', label: 'resume', run: () => void resume().catch((error: unknown) => dialogs.notice(messageOf(error), 'error')) }]);
}

/** Over the whole box: what the program drew for another size tells nothing there. */
function TooSmall(): ReactNode {
  const theme = useTheme();
  return (
    <box position="absolute" top={0} left={0} width="100%" height="100%" zIndex={20} backgroundColor={theme.background}>
      <Message text={`Too small: a terminal needs ${LEAST.cols}×${LEAST.rows}.`} tone="warning" />
    </box>
  );
}

function Held(props: SessionTerminalProps): ReactNode {
  const { sessionId, front, focused, onPress } = props;
  const theme = useTheme();
  const renderer = useRenderer();
  // Each box hears the window's focus: a grid of them is no leak.
  useState(() => renderer.setMaxListeners(Number.POSITIVE_INFINITY));
  const { state, screen, attachment, small, again, resize } = useAttachment(sessionId);
  const over = state.phase === 'ended' || state.phase === 'failed';
  const touch = useSeen(sessionId, front && !small);
  const input = (data: string, typed: boolean): void => {
    if (typed && !passive(data)) touch();
    attachment.current?.input(data, typed);
  };
  useResume(props, over, again);
  return (
    <>
      <TerminalBox handle={screen} focused={focused && !over && !small} onInput={(data, source) => input(data, source === 'input')} onResize={resize} onPress={onPress} />
      {over ? (
        // A line of its own: what the program wrote last may be why it ended.
        <Notice state={state} />
      ) : (
        // Over the terminal: a line of its own would change its size, and take the size back from another device.
        <box position="absolute" top={0} right={0} zIndex={10} backgroundColor={theme.raised}>
          <Notice state={state} />
        </box>
      )}
      {small ? <TooSmall /> : null}
    </>
  );
}

export function SessionTerminal(props: SessionTerminalProps): ReactNode {
  const { link } = useShell();
  const holds = useHolds(link, props.sessionId, props.front);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1} onMouseDown={props.onPress}>
      {holds ? <Held {...props} /> : null}
      {holds === false ? <Message text="This session's terminal is in another pane." /> : null}
    </box>
  );
}
