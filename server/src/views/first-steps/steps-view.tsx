// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Set up Axiboard": the steps of the first start, each one to skip, and nothing starts without a key. The agents, the
// phone's access and the settings are followed for as long as the steps are open, whichever is shown.
import { useTerminalDimensions } from '@opentui/react';
import { useMemo, useState, type ReactNode } from 'react';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { Message } from '../../ui/kit';
import { usePhoneAccess } from '../access/use-phone-access';
import { readParts, type InstallationNow } from '../installers/installation';
import { useChecks } from '../installers/use-checks';
import { SETTINGS_EVENTS, readSettings } from '../settings/store';
import { AgentsStep } from './agents-step';
import { AGENTS, AT_START, PROJECT_STATE, STEPS, agentsState, alertsState, phoneState, type Place, type StepId, type StepState } from './model';
import { NotificationsStep, alertRows } from './notifications-step';
import { PermissionsStep, usePermissions } from './permissions-step';
import { PhoneStep } from './phone-step';
import { ProjectStep } from './project-step';
import { Rail } from './rail';

const AGAIN = 'You find these steps again in Settings › Application.';
/** A terminal with fewer rows than these has no room for the whole rail and that line. */
const SHORT_ROWS = 20;
/** The step of the permissions says more: on a screen of 24 rows the rail gives it its rows. */
const ROWS_WANTED: Readonly<Partial<Record<StepId, number>>> = { permissions: 30 };

/** The check of the installation, for the agents alone. */
function useAgents(): { now: InstallationNow; check: () => void } {
  const parts = useLoaded('first-steps:parts', readParts);
  const agents = useMemo(() => (parts.data ?? []).filter(({ id }) => AGENTS.has(id)), [parts.data]);
  const { now, check } = useChecks(agents);
  return { now: { parts: now.parts, problem: parts.error ?? now.problem }, check };
}

function useSteps(isFirstTime: boolean) {
  const agents = useAgents();
  const permissions = usePermissions(agents.now.parts.find(({ part }) => part.id === 'claude')?.row, isFirstTime);
  const phone = usePhoneAccess();
  const settings = useLoaded('first-steps:settings', readSettings, SETTINGS_EVENTS);
  const states: Record<StepId, StepState> = {
    agents: agentsState(agents.now),
    permissions,
    notifications: alertsState(settings.data ? alertRows(settings.data.info) : []),
    phone: phoneState({ status: phone.status.data, devices: phone.devices.data ?? [], pairing: phone.pairing !== null }),
    project: PROJECT_STATE,
  };
  return { agents, permissions, phone, settings, states };
}

function usePlace() {
  const [place, setPlace] = useState<Place>({ now: 'agents', seen: new Set<StepId>(['agents']) });
  const go = (now: StepId): void => setPlace((was) => ({ now, seen: new Set(was.seen).add(now) }));
  return { place, go };
}

interface Foot extends Pick<StepState, 'isSet' | 'onContinue'> {
  readonly at: number;
  readonly go: (id: StepId) => void;
  /** Escape closes the steps, unless it cancels a code first (phone-step.tsx). */
  readonly close: (() => void) | null;
}

/** The desktop's buttons: Back, Continue or Skip, Close setup. */
function keysOf({ at, isSet, onContinue, go, close }: Foot): KeyBinding[] {
  const before = STEPS[at - 1];
  const after = STEPS[at + 1];
  const keys: KeyBinding[] = STEPS.map(({ id }, index) => ({ key: String(index + 1), run: () => go(id) }));
  const onward = (id: StepId): void => {
    onContinue?.();
    go(id);
  };
  if (after) keys.push({ key: 'tab', label: isSet || onContinue ? 'continue' : 'skip', lead: true, run: () => onward(after.id) });
  if (before) keys.push({ key: 'shift+tab', label: 'back', run: () => go(before.id) });
  if (close) keys.push({ key: 'escape', label: 'close setup', run: close });
  return keys;
}

export function FirstStepsView({ target, focused }: ViewProps): ReactNode {
  const { link, navigation } = useShell();
  const { place, go } = usePlace();
  const { agents, permissions, phone, settings, states } = useSteps(target.focusOn?.['first'] === AT_START.first);
  const short = useTerminalDimensions().height < (ROWS_WANTED[place.now] ?? SHORT_ROWS);
  const close = (): void => {
    link.computer('end-first-steps').catch(() => undefined);
    navigation.close();
  };
  // A code to scan takes the whole page.
  const pairing = place.now === 'phone' && phone.pairing !== null;
  const at = STEPS.findIndex(({ id }) => id === place.now);
  useKeys(focused, keysOf({ at, ...states[place.now], go, close: pairing ? null : close }));
  const pages: Readonly<Record<StepId, () => ReactNode>> = {
    agents: () => <AgentsStep now={agents.now} check={agents.check} focused={focused} />,
    permissions: () => <PermissionsStep permissions={permissions} focused={focused} />,
    notifications: () => <NotificationsStep settings={settings} focused={focused} />,
    phone: () => <PhoneStep phone={phone} focused={focused} />,
    project: () => <ProjectStep close={close} focused={focused} />,
  };
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      {pairing ? null : <Rail place={place} states={states} go={go} short={short} />}
      {pages[place.now]()}
      {pairing || short ? null : <Message text={AGAIN} />}
    </box>
  );
}
