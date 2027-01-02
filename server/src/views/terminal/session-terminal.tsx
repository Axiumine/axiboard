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
// box takes keys. Find, scrolling, links (terminal-tools.tsx) and the panel of what an agent proposes or opens
// (use-side-panel.tsx) come with it.
//
// Many sessions writing at once: the engine gathers each one's output for 5 ms (engine/link.ts), a write goes straight to
// the embedded terminal with no state of React changed, and the renderer draws at most 90 frames a second (ui/run.tsx)
// however often it is written to.
import type { BoxRenderable } from '@opentui/core';
import { isList } from '@axiboard/shared/is-record';
import { liveFromStates } from '@axiboard/shared/session-rows';
import { useFocus, useRenderer } from '@opentui/react';
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { noteTyped } from '../../ui/agent-shows';
import { useProgramCopy } from '../../ui/clipboard';
import { useEvery } from '../../ui/every';
import { useEngineEvent, useShell } from '../../ui/hooks';
import { PreferencesContext } from '../../ui/preferences';
import { useTyped, yesClock } from '../../ui/prepared';
import { DOOR_LOOK_MS, keyDoor, SHUT_WORDS } from '../../ui/session-input';
import { Message } from '../../ui/state';
import { TerminalBox, terminalIn, type TerminalHandle } from '../../ui/terminal-box';
import { useTheme } from '../../ui/theme';
import { useWidth } from '../../ui/use-width';
import { createAttachment, LEAST, passive, tooSmall, type AttachState, type Attachment } from './attachment';
import { useEnding } from './ending';
import { useHolds } from './holder';
import { useKeptOutput } from './last-output';
import { noteLaunch } from './launch-memory';
import { createOutputMarks, type OutputMarks } from './output-marks';
import { terminalHasKeys } from '../session-overview/holding';
import { useSeen } from './seen';
import { useTerminalTools } from './terminal-tools';
import { useSidePanel } from './use-side-panel';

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
  /** It is a card: the program is as small as it while it shows, and gets its size back after. */
  readonly card?: boolean | undefined;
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

/** What is written to a box goes to the marks of its links too, and says that something is drawn. */
function handleOf(marks: OutputMarks, screen: RefObject<TerminalHandle | null>, drawn: RefObject<boolean>): TerminalHandle {
  return {
    write: (data) => {
      drawn.current = true;
      marks.write(data);
      screen.current?.write(data);
    },
    replay: (data) => {
      drawn.current = true;
      marks.replay(data);
      screen.current?.replay(data);
    },
  };
}

/** Attaches the session's terminal for as long as the box shows it; `marks` reads what is written to it. */
function useAttachment(sessionId: string, marks: OutputMarks, { front, card }: Pick<SessionTerminalProps, 'front' | 'card'>): Live {
  const { link } = useShell();
  const screen = useRef<TerminalHandle>(null);
  const attachment = useRef<Attachment | null>(null);
  const size = useRef<{ cols: number; rows: number } | null>(null);
  const [state, setState] = useState<AttachState>(WAITING);
  const [small, setSmall] = useState(false);
  const [round, setRound] = useState(0);
  const drawn = useRef(false);
  // One that ended while it was on no screen: what it wrote last, as the desktop keeps its terminal.
  useKeptOutput(sessionId, state.phase === 'ended', (output) => {
    if (!drawn.current) handleOf(marks, screen, drawn).replay(output);
  });
  useEffect(() => {
    const made = createAttachment({ link, sessionId, screen: handleOf(marks, screen, drawn), onState: setState, card });
    attachment.current = made;
    setState(WAITING);
    if (size.current) made.resize(size.current.cols, size.current.rows);
    return () => made.detach();
  }, [link, sessionId, round, marks, card]);
  // Back at this window, only the box in front takes its size back: the others would take it from a phone unasked.
  useFocus(() => {
    if (front) attachment.current?.reclaim();
  });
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

function Notice({ state, ended }: Readonly<{ state: AttachState; ended: string }>): ReactNode {
  if (state.phase === 'ended') return <Message text={ended} tone="warning" />;
  if (state.phase === 'failed') return <Message text={`Error: ${state.error} · press r to resume the session`} tone="danger" />;
  if (state.error) return <Message text={`Not sent: ${state.error}`} tone="danger" />;
  if (state.foreign) return <Message text="Sized for another device: type to take it back." tone="info" />;
  return state.phase === 'waiting' ? <Message text="Attaching…" /> : null;
}

/** The session a launch answers, when it says one. */
export const launchedId = (answer: unknown): string | undefined => (typeof answer === 'object' && answer !== null && 'sessionId' in answer && typeof answer.sessionId === 'string' ? answer.sessionId : undefined);

/** A session resumed from elsewhere (its menu, another client) is attached anew: only the states tell of it. */
function useRunsAgain(sessionId: string, ended: boolean, again: () => void): void {
  const { link } = useShell();
  useEngineEvent(({ event }) => {
    if (!ended || event !== 'projects-changed') return;
    link.request('get-session-states').then(
      (states) => {
        const state = isList(states) ? liveFromStates(states)[sessionId] : undefined;
        if (state && !state.exited) again();
      },
      () => undefined,
    );
  });
}

/** A session just started: what it was launched with is read while the computer still holds it (launch-memory.ts). */
function useLaunchNote(sessionId: string): void {
  const { link } = useShell();
  const preferences = useContext(PreferencesContext);
  useEffect(() => void noteLaunch(link, preferences, sessionId), [link, preferences, sessionId]);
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

/** What a box reads of the program's output. What the program copies goes to the clipboard, as on the desktop. */
function useMarks(): OutputMarks {
  const copy = useProgramCopy();
  const [marks] = useState(() => createOutputMarks(copy));
  return marks;
}

/** Reports of the window's focus are not the user typing: closing the find bar sends one. */
const typing = (data: string): boolean => !passive(data) && data !== '\x1b[I';

/** Says that the terminal has the keyboard: what was held for a session just started is typed into it. */
function useTakesKeys(sessionId: string, takes: boolean): boolean {
  const { link, keysFree } = useShell();
  useEffect(() => (takes && keysFree ? terminalHasKeys(link, sessionId) : undefined), [link, sessionId, takes, keysFree]);
  return takes;
}

interface Typing {
  readonly sessionId: string;
  readonly attachment: RefObject<Attachment | null>;
  /** The terminal has the keyboard. */
  readonly has: boolean;
  /** The user typed into the session. */
  readonly typed: () => void;
  /** The session is seen. */
  readonly touch: () => void;
}

interface Typed {
  readonly input: (data: string, byUser: boolean) => void;
  /** The door of the keys is shut: a line says how it opens. */
  readonly shut: boolean;
  /** A click or the wheel in the terminal. */
  readonly acted: () => void;
}

/** What goes to the program: the user's keys through the door (ui/session-input.ts), the rest as it is. */
function useTyping({ sessionId, attachment, has, typed, touch }: Typing): Typed {
  const { link, dialogs } = useShell();
  const heard = useTyped();
  const [shutFor, setShutFor] = useState<string | null>(null);
  const door = useMemo(() => keyDoor({ link, dialogs }, sessionId, heard, { now: () => yesClock.now(), shows: (shut) => setShutFor(shut ? sessionId : null) }), [link, dialogs, sessionId, heard]);
  // Before the next key is read.
  useLayoutEffect(() => {
    if (has) door.came();
  }, [door, has]);
  useEvery(DOOR_LOOK_MS, door.recheck);
  const input = (data: string, byUser: boolean): void => {
    const at = attachment.current;
    const key = byUser && typing(data);
    const send = (): void => {
      if (byUser && !passive(data)) touch();
      if (key) {
        noteTyped(link, sessionId);
        typed();
      }
      at?.input(data, byUser);
    };
    if (key) door.type(send);
    else send();
  };
  return { input, shut: shutFor === sessionId, acted: door.acted };
}

/**
 * Says that what was typed did not reach a session that waits, until it is answered or the door opens. A line of its
 * own, so that it covers nothing of what the program shows: the terminal is that much lower meanwhile.
 */
function ShutLine({ onPress }: Readonly<{ onPress: () => void }>): ReactNode {
  const theme = useTheme();
  return (
    <box flexShrink={0} paddingLeft={1} onMouseDown={onPress}>
      <text fg={theme.warning}>{SHUT_WORDS}</text>
    </box>
  );
}

/** The panel beside the terminal. */
interface Beside {
  /** It has the keyboard, not the terminal. */
  readonly away: boolean;
  /** The terminal takes the keyboard back. */
  readonly takeBack: () => void;
}

interface Saying {
  readonly state: AttachState;
  readonly ended: string;
  /** No program takes keys any more. */
  readonly over: boolean;
  /** The door of the keys is shut. */
  readonly shut: boolean;
  /** A press on the line that says so. */
  readonly onPress: () => void;
}

/** What is said of the terminal under it, or over it. */
function Said({ state, ended, over, shut, onPress }: Saying): ReactNode {
  const theme = useTheme();
  // A line of its own: what the program wrote last may be why it ended.
  if (over) return <Notice state={state} ended={ended} />;
  return (
    <>
      {shut ? <ShutLine onPress={onPress} /> : null}
      {/* Over the terminal: a line of its own would change its size, and take the size back from another device. */}
      <box position="absolute" top={0} right={0} zIndex={16} backgroundColor={theme.raised}>
        <Notice state={state} ended={ended} />
      </box>
    </>
  );
}

function Held(props: SessionTerminalProps & Beside): ReactNode {
  const { sessionId, front, onPress, takeBack } = props;
  const focused = props.focused && !props.away;
  const { keysFree } = useShell();
  const renderer = useRenderer();
  // Each box hears the window's focus: a grid of them is no leak.
  useState(() => renderer.setMaxListeners(Number.POSITIVE_INFINITY));
  const marks = useMarks();
  const frame = useRef<BoxRenderable>(null);
  const { state, screen, attachment, small, again, resize } = useAttachment(sessionId, marks, props);
  const tools = useTerminalTools({ sessionId, front, focused, terminal: () => terminalIn(frame.current), marks, onCommand: takeBack });
  const over = state.phase === 'ended' || state.phase === 'failed';
  const touch = useSeen(sessionId, front && !small);
  useLaunchNote(sessionId);
  const ended = useEnding({ ...props, focused }, state.phase, again);
  useRunsAgain(sessionId, state.phase === 'ended', again);
  const takes = useTakesKeys(sessionId, focused && !over && !small && !tools.holdsKeys);
  const typing = useTyping({ sessionId, attachment, has: takes && keysFree, typed: tools.typed, touch });
  // Heard also when the program takes the mouse, and nothing around the terminal hears the press.
  const pressed = (): void => {
    takeBack();
    tools.taken();
    onPress();
    typing.acted();
  };
  return (
    <>
      <box ref={frame} flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1} onMouseDown={tools.press} onMouseUp={tools.press}>
        <TerminalBox handle={screen} focused={takes} onInput={(data, source) => typing.input(data, source === 'input')} onResize={resize} onPress={pressed} onWheel={typing.acted} />
      </box>
      <Said state={state} ended={ended} over={over} shut={typing.shut} onPress={typing.acted} />
      {small ? <TooSmall /> : tools.bar}
    </>
  );
}

export function SessionTerminal(props: SessionTerminalProps): ReactNode {
  const { link } = useShell();
  const holds = useHolds(link, props.sessionId, props.front);
  const width = useWidth();
  const side = useSidePanel(props, width.width);
  return (
    <box ref={width.ref} onSizeChange={width.measure} flexDirection="row" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1} onMouseDown={props.onPress}>
      <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1} onMouseDown={side.toTerminal}>
        {holds ? <Held {...props} away={side.keys} takeBack={side.toTerminal} /> : null}
        {holds === false ? <Message text="This session's terminal is in another pane." /> : null}
        {side.banner}
      </box>
      {side.panel}
    </box>
  );
}
