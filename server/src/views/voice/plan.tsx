// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The board of the voice: a task that is thought through before anything is done, and its plan. The yes is "y" or "m"
// and then Enter, taken only once the end of the text was on screen; the engine is told while all of it can be seen, as
// it takes no yes for a plan nobody sees.
import type { ScrollBoxRenderable } from '@opentui/core';
import { useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { VoiceBoard, VoicePlan, VoicePlanAct, VoicePlanMode } from '../../../../src/common/ipc/voice-plan-api';
import type { KeyBinding } from '../../ui/contract';
import { within } from '../../ui/cursor';
import { notRead, useReadToEnd } from '../../ui/guards';
import { messageOf, useKeys, useShell } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { Prepared, usePrepared, type Yes } from '../../ui/prepared';
import { Scroll } from '../../ui/scroll';
import { useTheme } from '../../ui/theme';
import { useNow } from '../attempt';
import { useInSight } from './in-sight';
import { isRewriting, stepKeys, taskKeys, wholeKeys, type BoardAsks } from './plan-keys';
import { PlanText, stepBoxId } from './plan-text';

/** One act at a time, with why it was not done. `about`: what the refusal is of; another one takes it away. */
function useDoing(about: string) {
  const { link } = useShell();
  const [refused, setRefused] = useState({ about, why: '' });
  const run = (ask: () => Promise<string>): void => {
    setRefused({ about, why: '' });
    ask().then(
      (why) => setRefused({ about, why }),
      (error: unknown) => setRefused({ about, why: messageOf(error) }),
    );
  };
  const act = (what: VoicePlanAct): void => run(() => link.computer('act-on-voice-plan', what));
  return { refusal: refused.about === about ? refused.why : '', run, act };
}

/** The step under the cursor, which the arrows move; past the first and the last one they scroll the text. */
function useStepCursor(box: RefObject<ScrollBoxRenderable | null>, plan: VoicePlan | null) {
  const [at, setAt] = useState(0);
  const steps = plan?.steps ?? [];
  const index = within(at, steps.length);
  const move = (by: number): void => {
    const next = steps[index + by];
    if (!next) {
      box.current?.scrollBy(by);
      return;
    }
    setAt(index + by);
    box.current?.scrollChildIntoView(stepBoxId(next.id));
  };
  return { index, step: steps[index], move };
}

type Cursor = ReturnType<typeof useStepCursor>;

/** The text is moved over and scrolled; Enter opens a session of the step under the cursor. */
function useReadingKeys(box: RefObject<ScrollBoxRenderable | null>, cursor: Cursor, act: (act: VoicePlanAct) => void): KeyBinding[] {
  const { dialogs } = useShell();
  const started = cursor.step?.sessions.flatMap(({ sessionId, details }) => (sessionId ? [{ id: sessionId, title: plainText(details.map(({ value }) => value).join(' · ')) }] : [])) ?? [];
  const open = async (): Promise<void> => {
    const [first] = started;
    const picked = first && started.length === 1 ? first.id : await dialogs.pick({ title: 'Open a session of the step', choices: started });
    if (picked !== null) act({ act: 'open-session', sessionId: picked });
  };
  const by = (amount: number, unit?: 'viewport'): void => box.current?.scrollBy(amount, unit);
  const to = (place: number): void => box.current?.scrollTo(place);
  return [
    { key: 'up', label: 'steps', run: () => cursor.move(-1) },
    { key: 'down', label: 'steps', run: () => cursor.move(1) },
    { key: 'k', run: () => cursor.move(-1) },
    { key: 'j', run: () => cursor.move(1) },
    { key: 'pageup', run: () => by(-0.9, 'viewport') },
    { key: 'pagedown', label: 'scroll', run: () => by(0.9, 'viewport') },
    { key: 'home', run: () => to(0) },
    { key: 'g', run: () => to(0) },
    { key: 'end', run: () => to(Number.POSITIVE_INFINITY) },
    { key: 'shift+g', run: () => to(Number.POSITIVE_INFINITY) },
    ...(started.length ? [{ key: 'return', label: 'open session', run: () => void open() }] : []),
  ];
}

const APPROVALS = {
  'do-it': 'Do it: the plan as it is written here.',
  guide: 'Guide me through the plan as it is written here.',
} as const;

/** "y" and "m", while the plan waits for a yes and no other text of it is being written. */
function useYesKeys(box: RefObject<ScrollBoxRenderable | null>, { board, isRead, yes, run }: { board: VoiceBoard; isRead: boolean; yes: Yes; run: (ask: () => Promise<string>) => void }): KeyBinding[] {
  const { link, dialogs } = useShell();
  const { plan } = board;
  if (plan?.state !== 'proposed' || isRewriting(board)) return [];
  const { id, revision, hash } = plan;
  const approve = (mode: VoicePlanMode) => (): void => {
    if (!isRead) dialogs.notice(notRead(box.current), 'hint');
    else yes.prepare(APPROVALS[mode], () => run(() => link.computer('approve-voice-plan', { id, revision, hash }, mode)));
  };
  return [
    { key: 'y', label: 'do it', run: approve('do-it') },
    { key: 'm', label: 'guide me', run: approve('guide') },
  ];
}

const NOTES: Readonly<Record<Exclude<VoicePlan['state'], 'proposed'>, string>> = {
  withdrawn: 'The plan was withdrawn.',
  approved: 'Stop ends the plan. The sessions it started stay at work.',
  paused: 'It waits. The sessions that have started go on to their end, and nothing else begins.',
  done: 'The plan is done.',
  stopped: 'The plan was stopped. The sessions it started are as they were.',
  expired: 'Nobody answered for half an hour, so this plan can no longer be approved.',
};

/** What the plan waits for, and until when, or why no yes is taken. */
function footNote(board: VoiceBoard, plan: VoicePlan, { isRead, now }: { isRead: boolean; now: number }): string {
  if (plan.state !== 'proposed') return NOTES[plan.state];
  if (isRewriting(board)) return 'Another text is being written: no yes is taken for this one.';
  if (!isRead) return 'There is more below: scroll to the end to approve.';
  const marked = plan.answers === 'click' ? 'A step may not come back: read what each one marks. ' : '';
  const screen = plan.whyNoScreen && plan.steps.some(({ apps }) => apps.length) ? ` The steps that use the screen are yours. ${plan.whyNoScreen}` : '';
  const left = Math.ceil(Math.max(0, plan.expiresAt - now) / 60_000);
  return `${marked}y then Enter: do it. m then Enter: guide me. n: no.${screen} It waits ${left} min more.`;
}

function Footer({ board, isRead, refusal }: Readonly<{ board: VoiceBoard; isRead: boolean; refusal: string }>): ReactNode {
  const theme = useTheme();
  const now = useNow(1000);
  const note = board.plan ? footNote(board, board.plan, { isRead, now }) : '';
  return (
    <box flexDirection="column" flexShrink={0} paddingLeft={1}>
      {note ? <text fg={theme.muted}>{plainText(note)}</text> : null}
      {refusal ? <text fg={theme.danger}>{plainText(refusal)}</text> : null}
    </box>
  );
}

/** What the engine is told of the plan that waits: nothing is said of another. */
function useSay(plan: VoicePlan | null): ((isInSight: boolean) => void) | null {
  const { link } = useShell();
  const { id, revision, hash, state } = plan ?? { id: '', revision: 0, hash: '', state: 'done' };
  return useMemo(() => (state === 'proposed' ? (isInSight: boolean): void => void link.computer('voice-plan-in-sight', { id, revision, hash }, isInSight).catch(() => undefined) : null), [link, id, revision, hash, state]);
}

interface PlanPartProps {
  readonly board: VoiceBoard;
  readonly focused: boolean;
  readonly onPress: () => void;
}

export function PlanPart({ board, focused, onPress }: PlanPartProps): ReactNode {
  const { dialogs } = useShell();
  const { plan, thinking } = board;
  const box = useRef<ScrollBoxRenderable>(null);
  // Another text, another state of it or another thought: what an answer was a yes or a refusal of.
  const shownAs = [plan?.hash, plan?.state].join(':');
  const doing = useDoing([shownAs, thinking?.since].join(' '));
  const cursor = useStepCursor(box, plan);
  const isRead = useReadToEnd(box, plan?.hash ?? '');
  const shown = useInSight(box, useSay(plan), isRead);
  const yes = usePrepared(shownAs, focused, shown);
  const asks: BoardAsks = { board, act: doing.act, prepare: yes.prepare, dialogs };
  const reading = useReadingKeys(box, cursor, doing.act);
  const approving = useYesKeys(box, { board, isRead, yes, run: doing.run });
  useKeys(focused, [...reading, ...approving, ...(plan ? [...stepKeys(asks, plan, cursor.index), ...wholeKeys(asks, plan)] : []), ...taskKeys(asks)]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={3} onMouseDown={onPress}>
      <Scroll focused={false} wrap box={box}>
        <PlanText board={board} at={cursor.index} />
      </Scroll>
      <Footer board={board} isRead={isRead} refusal={doing.refusal} />
      <Prepared yes={yes} />
    </box>
  );
}
