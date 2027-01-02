// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The first steps in Axiboard: a window over the app, with the steps on the left. Each can be left out, and nothing starts
// or is downloaded without a click. An install from before them sees the voice alone, as the rest it has already set.
import * as React from 'react';
import type { FirstSteps } from '../../../common/ipc/onboarding-api';
import { FIRST_STEPS } from '../../../../shared/src/first-steps';
import type { SavedSettings } from '../settings/saved-settings';
import { useGlobalEvent } from '../sidebar/owner-document';
import type { NewProjectController } from '../new-project/new-project-controller';
import { AgentsStep, useAgents } from './AgentsStep';
import type { AgentsState } from './AgentsStep';
import { NotificationsStep, alertsState } from './NotificationsStep';
import { PermissionsStep, usePermissions } from './PermissionsStep';
import type { PermissionsState } from './PermissionsStep';
import { PhoneStep, usePhone } from './PhoneStep';
import { phoneState } from './phone-pairing';
import type { PhonePairing } from './phone-pairing';
import { ProjectStep, projectState, useFirstProject } from './ProjectStep';
import { useStepSettings } from './step-settings';
import type { StepSettings } from './step-settings';
import type { StepId, StepState } from './StepPage';
import { VoiceStep, useVoice } from './VoiceStep';
import type { VoiceState } from './VoiceStep';

const TITLE = FIRST_STEPS.title;
const STEPS: readonly { id: StepId; name: string }[] = [
  { id: 'agents', name: 'Agents' },
  { id: 'permissions', name: 'Permissions' },
  { id: 'voice', name: 'Voice' },
  { id: 'notifications', name: 'Notifications' },
  { id: 'phone', name: 'Phone' },
  { id: 'project', name: 'First project' },
];

interface OnboardingProps {
  /** The settings of the app, as they are saved. */
  saved: SavedSettings;
  /** They opened by themselves, in an install that has not closed them yet. */
  isFirstTime: boolean;
  close: () => void;
}

function Frame({ isAlone = false, close, children }: Readonly<{ isAlone?: boolean; close: () => void; children: React.ReactNode }>): React.ReactElement {
  useGlobalEvent('document', 'keydown', (event) => {
    if (event instanceof KeyboardEvent && event.key === 'Escape') close();
  });
  return (
    <div className="add-project-overlay">
      <div className={`add-project-dialog first-steps${isAlone ? ' first-steps--alone' : ''}`} role="dialog" aria-modal="true" aria-label={TITLE}>
        {children}
      </div>
    </div>
  );
}

const MARKS = { done: 'M5 12.5l4.5 4.5L19 7.5', left: 'M7 12h10', open: 'M12 12h.01' } as const;

interface RailProps {
  now: StepId;
  /** The steps the user has been at. */
  seen: ReadonlySet<StepId>;
  states: Readonly<Record<StepId, StepState>>;
  go: (step: StepId) => void;
}

function markOf(id: StepId, { now, seen, states }: RailProps): keyof typeof MARKS {
  if (!seen.has(id)) return 'open';
  if (states[id].isSet) return 'done';
  return id === now ? 'open' : 'left';
}

function Rail(props: Readonly<RailProps>): React.ReactElement {
  const { now, states, go } = props;
  return (
    <nav className="first-rail" aria-label="Steps">
      <h3>{TITLE}</h3>
      <ol>
        {STEPS.map(({ id, name }) => {
          const mark = markOf(id, props);
          return (
            <li key={id}>
              <button
                type="button"
                data-step={id}
                data-mark={mark}
                aria-current={id === now ? 'step' : undefined}
                onClick={() => {
                  go(id);
                }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={mark === 'open' ? 7 : 3} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d={MARKS[mark]} />
                </svg>
                <span className="first-rail-name">{name}</span>
                <span className="first-rail-line">{states[id].line}</span>
              </button>
            </li>
          );
        })}
      </ol>
      <p>You find these steps again in Settings › Application.</p>
    </nav>
  );
}

function Button({ label, act, isMain = false, isDisabled = false }: Readonly<{ label: string; act: () => void; isMain?: boolean; isDisabled?: boolean }>): React.ReactElement {
  return (
    <button type="button" className={`settings-check-updates-btn${isMain ? ' first-main' : ''}`} disabled={isDisabled} onClick={act}>
      {label}
    </button>
  );
}

/** What ends the last step. */
function LastButtons({ project, close }: Readonly<{ project: NewProjectController; close: () => void }>): React.ReactElement {
  return (
    <>
      <Button label="Finish without a project" act={close} />
      <Button
        label={project.createLabel}
        isMain
        isDisabled={!projectState(project).isSet}
        act={() => {
          void project.create();
        }}
      />
    </>
  );
}

interface FootProps extends Pick<RailProps, 'now' | 'states' | 'go'> {
  project: NewProjectController;
  close: () => void;
}

function Foot({ now, states, go, project, close }: Readonly<FootProps>): React.ReactElement {
  const at = STEPS.findIndex(({ id }) => id === now);
  const [before, after] = [STEPS[at - 1], STEPS[at + 1]];
  const { isSet, isGoing = false, onContinue } = states[now];
  return (
    <div className="first-foot">
      {after ? (
        <button type="button" className="first-close" onClick={close}>
          Close setup
        </button>
      ) : null}
      <span className="first-gap" />
      {before ? (
        <Button
          label="Back"
          act={() => {
            go(before.id);
          }}
        />
      ) : null}
      {after ? (
        <Button
          label={isSet || isGoing || onContinue ? 'Continue' : 'Skip'}
          isMain={isSet || onContinue !== undefined}
          act={() => {
            onContinue?.();
            go(after.id);
          }}
        />
      ) : (
        <LastButtons project={project} close={close} />
      )}
    </div>
  );
}

interface Parts {
  settings: StepSettings;
  agents: AgentsState;
  permissions: PermissionsState;
  voice: VoiceState;
  phone: PhonePairing;
  project: NewProjectController;
}

function Step({ now, settings, agents, permissions, voice, phone, project }: Readonly<Parts & { now: StepId }>): React.ReactElement {
  switch (now) {
    case 'agents':
      return <AgentsStep agents={agents} />;
    case 'permissions':
      return <PermissionsStep permissions={permissions} settings={settings} />;
    case 'voice':
      return <VoiceStep voice={voice} settings={settings} />;
    case 'notifications':
      return <NotificationsStep settings={settings} />;
    case 'phone':
      return <PhoneStep phone={phone} />;
    case 'project':
      return <ProjectStep project={project} />;
  }
}

/** Every step, for a new install and for who opens them from the settings. */
function AllSteps({ saved, isFirstTime, close }: Readonly<OnboardingProps>): React.ReactElement {
  const [{ now, seen }, setPlace] = React.useState<Pick<RailProps, 'now' | 'seen'>>({ now: 'agents', seen: new Set(['agents']) });
  const settings = useStepSettings(saved);
  const agents = useAgents();
  const permissions = usePermissions(settings, agents.checked.rows.get('claude'), isFirstTime);
  const voice = useVoice(seen.has('voice'), settings);
  const phone = usePhone();
  const project = useFirstProject(close);
  const states = { agents, permissions, voice, notifications: alertsState(settings), phone: phoneState(phone), project: projectState(project) };
  const go = (step: StepId): void => {
    setPlace((place) => ({ now: step, seen: new Set(place.seen).add(step) }));
  };
  return (
    <Frame close={close}>
      <Rail now={now} seen={seen} states={states} go={go} />
      <div className="first-step">
        <Step now={now} settings={settings} agents={agents} permissions={permissions} voice={voice} phone={phone} project={project} />
        <Foot now={now} states={states} go={go} project={project} close={close} />
      </div>
    </Frame>
  );
}

/** What is new to an install from before. */
function VoiceAlone({ saved, close }: Readonly<Omit<OnboardingProps, 'isFirstTime'>>): React.ReactElement {
  const settings = useStepSettings(saved);
  const voice = useVoice(true, settings);
  const { isSet, isGoing } = voice;
  return (
    <Frame isAlone close={close}>
      <div className="first-step">
        <VoiceStep voice={voice} settings={settings} />
        <div className="first-foot">
          <span className="first-gap" />
          <Button label={isSet || isGoing ? 'Done' : 'Not now'} isMain={isSet} act={close} />
        </div>
      </div>
    </Frame>
  );
}

export function Onboarding({ steps, ...props }: Readonly<OnboardingProps & { steps: FirstSteps }>): React.ReactElement {
  return steps === 'all' ? <AllSteps {...props} /> : <VoiceAlone {...props} />;
}
