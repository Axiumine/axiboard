// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's software factory: turned on with its consent, then the board, a job, the queue, the timeline and the settings.
import { INTRO_TEXT } from '@axiboard/shared/factory-consent-text';
import { goneText, type AskPlace } from '@axiboard/shared/factory-job-actions';
import { isFullState, REDUCED_NOTE, type FullState } from '@axiboard/shared/factory-run-view';
import { useEffect, useState, type ReactNode } from 'react';
import { accepted, attempt } from '../../ui/attempt';
import type { ViewProps } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { Scroll } from '../../ui/scroll';
import { Message, State } from '../../ui/state';
import { StyledLines } from '../../ui/styled-lines';
import { BoardScreen, type Screen } from './board-screen';
import { askConsent } from './consents';
import { JobScreen } from './job-screen';
import { QueueScreen } from './queue-screen';
import { SettingsScreen } from './settings-screen';
import { TimelineScreen } from './timeline-screen';
import { projectOf } from '../../ui/target';

/** The Factory view until the user turns the factory on: what it does, and the consent. */
function Intro({ projectId, focused }: { readonly projectId: string; readonly focused: boolean }): ReactNode {
  const shell = useShell();
  useKeys(focused, [{ key: 'return', label: INTRO_TEXT.enable.toLowerCase(), run: () => void attempt(shell.dialogs, () => askConsent(shell, projectId, 'enable')) }]);
  return (
    <Scroll focused={focused}>
      <StyledLines lines={[{ text: INTRO_TEXT.title, tone: 'accent', strong: true }, ...INTRO_TEXT.paragraphs.flatMap((text) => [{ text }, { text: '' }]), { text: `Press return: ${INTRO_TEXT.enable}`, tone: 'accent' }]} />
    </Scroll>
  );
}

const SCREENS: readonly Screen[] = ['board', 'queue', 'one', 'timeline', 'settings'];

interface Shown {
  readonly projectId: string;
  readonly state: FullState;
  readonly focused: boolean;
}

/** The job on screen, and whether it was opened to be answered. */
interface OnJob {
  readonly id: string;
  readonly toWrite: boolean;
}

/** What the view was asked to show. `at`: what the one who asked said the job waits for, as a widget of the Overview does. */
interface First {
  readonly screen: Screen;
  readonly jobId: string | null;
  readonly at: AskPlace | undefined;
}

const PLACES: readonly AskPlace[] = ['answer', 'spec'];

/** Says why the job asked for cannot be shown as asked, in the desktop's words: it was read a while ago. */
function useGone({ jobId, at }: First, jobs: FullState['jobs']): void {
  const { dialogs } = useShell();
  const [gone] = useState(() => {
    if (jobId === null) return null;
    return goneText(
      jobs.find((one) => one.id === jobId),
      at,
    );
  });
  useEffect(() => {
    if (gone) dialogs.notice(gone, 'error');
  }, [dialogs, gone]);
}

/** Where in the factory the user is: a job over a screen, a screen over the board. */
function Screens({ projectId, state, focused, first }: Shown & { first: First }): ReactNode {
  useGone(first, state.jobs);
  const [screen, setScreen] = useState<Screen>(first.screen);
  // A view asked to show a job shows it ready to be answered, where it waits for that.
  const [on, setOn] = useState<OnJob | null>(() => (first.jobId === null ? null : { id: first.jobId, toWrite: true }));
  const job = state.jobs.find((one) => one.id === on?.id);
  const back = (): void => setScreen('board');
  const openJob = (id: string, toWrite: boolean): void => setOn({ id, toWrite });
  if (on && job) return <JobScreen key={job.id} projectId={projectId} state={state} job={job} focused={focused} toWrite={on.toWrite} onBack={() => setOn(null)} />;
  if (screen === 'queue' || screen === 'one') return <QueueScreen projectId={projectId} state={state} focused={focused} one={screen === 'one'} onBack={back} />;
  if (screen === 'timeline') return <TimelineScreen state={state} focused={focused} onJob={(id) => openJob(id, false)} onBack={back} />;
  if (screen === 'settings') return <SettingsScreen projectId={projectId} state={state} focused={focused} onBack={back} />;
  return <BoardScreen projectId={projectId} state={state} focused={focused} onJob={openJob} onScreen={setScreen} />;
}

function Factory({ target, focused }: ViewProps): ReactNode {
  const projectId = projectOf(target);
  const loaded = useLoaded(`factory:${projectId}`, async (link) => accepted(await link.request('get-factory-state', projectId)), ['factory-changed']);
  const screen = SCREENS.find((one) => one === target.focusOn?.['screen']) ?? 'board';
  const at = PLACES.find((one) => one === target.focusOn?.['at']);
  const first = { screen, jobId: target.focusOn?.['jobId'] ?? null, at };
  return (
    <State of={loaded}>
      {(state) => {
        if (!state.enabled) return <Intro projectId={projectId} focused={focused} />;
        if (!isFullState(state)) return <Message text={REDUCED_NOTE} />;
        return <Screens projectId={projectId} state={state} focused={focused} first={first} />;
      }}
    </State>
  );
}

/** A view that is asked to show something else starts over with it. */
export function FactoryView(props: ViewProps): ReactNode {
  return <Factory key={JSON.stringify(props.target)} {...props} />;
}
