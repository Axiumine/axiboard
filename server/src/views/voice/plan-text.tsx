// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The whole text of a plan, as the board of the desktop draws it (renderer/views/voice/board): who thinks, what went
// wrong, who wrote it and what left the computer for it, the goal, the steps with all they start, and what the plan says
// besides. The words of whoever thought of it are only text, and a free explanation of theirs acts on nothing. Nothing
// is cut: a yes waits until its end was on screen. No "show me where": a server has no screen.
import { useMemo, type ReactNode } from 'react';
import type { VoiceBoard, VoicePlan, VoicePlanSession, VoicePlanStep, VoiceThinker } from '../../../../src/common/ipc/voice-plan-api';
import { plainText } from '../../ui/plain-text';
import { useTheme } from '../../ui/theme';
import { useNow } from '../attempt';
import { Line } from '../sessions/ui-view';
import { drawUi, parseUi } from '../sessions/ui-model';

/** The app's own words for what may not come back (src/main/manage/step-risk.ts). */
const MARKS: Readonly<Record<string, string>> = { deletes: 'Deletes', moves: 'Moves', overwrites: 'Overwrites', publishes: 'Sends or publishes', unsure: 'May change things' };
const STATES = { waiting: '', running: 'At work', done: 'Done', failed: 'Not done', stopped: 'Stopped' } as const;
const SESSION_STATES: Readonly<Record<string, string>> = { starting: 'Starting', working: 'At work', waiting: 'Waits for you', awaiting: 'Awaiting', idle: 'Finished', exited: 'Ended', closed: 'Closed' };
const AT = { plan: 'is thinking the task through', change: 'is writing the plan again', explanation: 'is explaining' } as const;
const LISTS = [
  ['risks', 'What may go wrong'],
  ['touches', 'What it changes'],
  ['alternatives', 'Other ways'],
  ['questions', 'What only you can say'],
] as const;

export const stepBoxId = (step: string): string => `voice-step-${step}`;

function Thinking({ thinking: { by, at, since, asks } }: Readonly<{ thinking: NonNullable<VoiceBoard['thinking']> }>): ReactNode {
  const theme = useTheme();
  const now = useNow(1000);
  const seconds = Math.max(0, Math.round((now - since) / 1000));
  return <text fg={theme.warning}>{plainText(asks ? `Nothing has left this computer: ${by.label} waits for your yes.` : `${by.label} ${AT[at]}… ${seconds} s (z cancels)`)}</text>;
}

const isLocal = ({ provider }: VoiceThinker): boolean => provider === 'local';

function whoWrote(by: VoiceThinker | null): string {
  if (!by) return 'Made while you talked, by the local model. Good for simple tasks: read each step.';
  const how = (isLocal(by) ? [by.model] : [by.model, by.effort]).filter(Boolean).join(', ');
  const withModel = how && ` (${how})`;
  return isLocal(by) ? `Thought through by the local model${withModel}. Good for simple tasks: read each step.` : `Thought through by ${by.label}${withModel}.`;
}

/** Who wrote the plan, and each text that left for it, to the letter. */
function ThoughtBy({ board: { by, sent, isInOtherLanguage } }: Readonly<{ board: VoiceBoard }>): ReactNode {
  const theme = useTheme();
  const left = sent.length === 1 ? 'One text left this computer:' : `${sent.length} texts left this computer:`;
  return (
    <box flexDirection="column" flexShrink={0}>
      <text fg={theme.muted}>{plainText(whoWrote(by))}</text>
      <text fg={theme.muted}>{sent.length ? left : 'Nothing left this computer.'}</text>
      {sent.map((text, index) => (
        <box key={index} flexShrink={0} paddingLeft={2} border={['left']} borderColor={theme.border}>
          <text fg={theme.muted}>{plainText(text)}</text>
        </box>
      ))}
      {isInOtherLanguage ? <text fg={theme.warning}>It came in another language than yours, twice.</text> : null}
    </box>
  );
}

function Session({ session: { details, sessionId, state } }: Readonly<{ session: VoicePlanSession }>): ReactNode {
  const theme = useTheme();
  return (
    <box flexDirection="column" flexShrink={0} paddingLeft={5}>
      {sessionId ? <text fg={theme.accent}>{plainText(`${SESSION_STATES[String(state)] ?? String(state)} · enter opens it`)}</text> : null}
      {details.map(({ label, value }, index) => (
        <text key={index} fg={theme.text}>
          {plainText(`${label}: ${value}`)}
        </text>
      ))}
    </box>
  );
}

function tagsOf({ state, isNew, isYours, marks, apps }: VoicePlanStep): string {
  return [STATES[state], isYours && 'Yours to do', isNew && 'New', ...marks.map((mark) => MARKS[mark] ?? mark), ...apps.map((app) => `Uses the screen of ${app}`)].filter(Boolean).join(' · ');
}

function Sessions({ sessions }: Readonly<{ sessions: readonly VoicePlanSession[] }>): ReactNode {
  const theme = useTheme();
  if (!sessions.length) return null;
  return (
    <>
      <text fg={theme.muted}>{sessions.length === 1 ? '     It starts a session' : `     It starts ${sessions.length} sessions, together`}</text>
      {sessions.map((session, index) => (
        <Session key={index} session={session} />
      ))}
    </>
  );
}

function Step({ step, place, selected }: Readonly<{ step: VoicePlanStep; place: number; selected: boolean }>): ReactNode {
  const theme = useTheme();
  const tags = tagsOf(step);
  return (
    <box id={stepBoxId(step.id)} flexDirection="column" flexShrink={0}>
      <text fg={selected ? theme.selectedText : theme.text} bg={selected ? theme.selected : 'transparent'}>
        {plainText(`${selected ? '›' : ' '} ${place}. ${step.text}`)}
      </text>
      {tags ? <text fg={theme.warning}>{plainText(`     ${tags}`)}</text> : null}
      {step.never.map(({ app, why }) => (
        <text key={app} fg={theme.warning}>
          {plainText(`     Axiboard never uses ${app}: this step is yours. ${why}`)}
        </text>
      ))}
      {step.note ? <text fg={theme.muted}>{plainText(`     ${step.note}`)}</text> : null}
      <Sessions sessions={step.sessions} />
    </box>
  );
}

/** What the plan says besides its steps; what the text before did not say is marked. */
function Lists({ plan }: Readonly<{ plan: VoicePlan }>): ReactNode {
  const theme = useTheme();
  const gone = plan.gone.map((text) => `- ${text}`);
  const lists = LISTS.map(([name, title]) => ({ title, lines: plan[name].map((sentence) => `• ${sentence}${plan.added.includes(sentence) ? ' [New]' : ''}`) }));
  return [{ title: 'No longer in the plan', lines: gone }, ...lists]
    .filter(({ lines }) => lines.length)
    .map(({ title, lines }) => (
      <box key={title} flexDirection="column" flexShrink={0}>
        <text fg={theme.accent}>{title}</text>
        {lines.map((line, index) => (
          <text key={index} fg={theme.text}>
            {plainText(line)}
          </text>
        ))}
      </box>
    ));
}

const NO_STATE = { vars: {}, values: {}, picked: {} };

/** More words of whoever thought it through, drawn when they can be: with no control, as nothing of them acts. */
function Explained({ explanation: { step, source, isUi } }: Readonly<{ explanation: NonNullable<VoiceBoard['explanation']> }>): ReactNode {
  const theme = useTheme();
  const lines = useMemo(() => {
    const result = isUi ? parseUi(source).result : null;
    return result ? drawUi(result, NO_STATE).lines : null;
  }, [source, isUi]);
  const what = step === null ? 'The plan explained' : `Step ${step} explained`;
  return (
    <box flexDirection="column" flexShrink={0} border={['left']} borderColor={theme.border} paddingLeft={1}>
      <text fg={theme.accent}>{`${what} · the model's words, nothing here can be pressed`}</text>
      {lines ? lines.map((line) => <Line key={line.key} line={{ ...line, text: plainText(line.text) }} selected={false} />) : <text fg={theme.text}>{plainText(source)}</text>}
    </box>
  );
}

function Plan({ board, plan, at }: Readonly<{ board: VoiceBoard; plan: VoicePlan; at: number }>): ReactNode {
  const theme = useTheme();
  return (
    <>
      <text fg={theme.accent}>{plainText(`${plan.goal}${plan.added.includes(plan.goal) ? ' [New]' : ''}`)}</text>
      <ThoughtBy board={board} />
      {plan.steps.map((step, index) => (
        <Step key={step.id} step={step} place={index + 1} selected={index === at} />
      ))}
      <Lists plan={plan} />
      {board.explanation ? <Explained explanation={board.explanation} /> : null}
    </>
  );
}

/** `at`: the step under the cursor. */
export function PlanText({ board, at }: Readonly<{ board: VoiceBoard; at: number }>): ReactNode {
  const theme = useTheme();
  const { thinking, problem, plan } = board;
  return (
    <box flexDirection="column" flexShrink={0} paddingLeft={1} paddingRight={1}>
      {thinking ? <Thinking thinking={thinking} /> : null}
      {problem ? <text fg={theme.danger}>{plainText(problem)}</text> : null}
      {plan ? <Plan board={board} plan={plan} at={at} /> : null}
    </box>
  );
}
