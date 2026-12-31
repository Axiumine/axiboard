// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Running an action, from its list, the palette and its shortcut: the Ask page, or a new session of its agent with the
// prompt filled. What it has to ask (which project) is drawn by components/agents/actions/RunHost.

import { router } from 'expo-router';
import { Alert } from 'react-native';
import { create } from 'zustand';

import { askAgents } from '@/agents/api';
import { openAsk } from '@/agents/routes';
import { ON_COMPUTER } from '@/shell/words';
import { request, useConnection } from '@/store/connection';
import { fillAgentPrompt, type AgentAction } from '@axiboard/shared/agent-knowledge';
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import { whyNotStartable } from '@axiboard/shared/agents-actions-model';
import { ADD_PROJECT_FOR_SESSION, branchWords, selectTextFirst } from '@axiboard/shared/agents-actions-text';
import type { Project } from '@axiboard/shared/remote/dto';
import { actionBranch, startProjects, targetOf } from './data';
import { confirmStart } from './start-check';

/** Where the user is: what the screen in front is of. */
export type Place = { projectId?: string; sessionId?: string };

/** An action that works on a selection, where none can be read: its text is typed or pasted. */
type Asking = { action: AgentAction; agent: AgentProfileRow };

type Pick = { head: string; projects: readonly Project[]; pick: (project: Project) => void };

/** The place the host last saw, and the menu of projects to draw. */
export const useActionRun = create<{ place: Place; choosing: Pick | null; asking: Asking | null; starting: ReadonlySet<string> }>(() => ({ place: {}, choosing: null, asking: null, starting: new Set() }));

const told = (error: unknown): void => Alert.alert('Could not start', error instanceof Error ? error.message : String(error));

async function check(action: AgentAction, agent: AgentProfileRow, projectPath: string, projectId: string): Promise<boolean> {
  const folder = (await request('get-effective-settings', [projectPath])) as Record<string, unknown> | null;
  const account = folder?.claudeConfigDir;
  const answer = await askAgents('check-agent-start', [{ profileId: action.profileId, projectId, projectPath, cli: agent.cli, ...(typeof account === 'string' && account ? { claudeConfigDir: account } : {}) }]);
  return confirmStart(answer, action.profileId);
}

/** Only the agent is named: the computer puts the folder's settings under it and the agent's over those. */
async function launch(action: AgentAction, project: Project, selection: string): Promise<void> {
  const target = targetOf(project);
  const branch = action.prompt.includes('{{branch}}') ? await actionBranch(target.projectPath, project) : '';
  const initialPrompt = fillAgentPrompt(action.prompt, { selection, project: project.name, branch: branchWords(branch) });
  const result = await request<{ sessionId?: string; error?: string }>('launch-session', [{ mode: 'new', ...target, options: { agentProfileId: action.profileId }, initialPrompt }]);
  if (result.error || !result.sessionId) throw new Error(result.error || 'Could not start the session');
  await useConnection.getState().refreshLive();
  router.push({ pathname: '/session/[id]', params: { id: result.sessionId, tab: 'terminal' } });
}

/** A second tap while the same start is checked or made does nothing. */
async function startIn(action: AgentAction, agent: AgentProfileRow, project: Project, selection: string): Promise<void> {
  const key = `${action.id}\n${project.id}`;
  if (useActionRun.getState().starting.has(key)) return;
  useActionRun.setState((state) => ({ starting: new Set([...state.starting, key]) }));
  try {
    if (await check(action, agent, targetOf(project).projectPath, project.id)) await launch(action, project, selection);
  } catch (error) {
    told(error);
  } finally {
    useActionRun.setState((state) => ({ starting: new Set([...state.starting].filter((one) => one !== key)) }));
  }
}

async function projectOfSession(sessionId: string): Promise<string | undefined> {
  const folders = await request('get-projects', [false]);
  return folders.flatMap((folder) => folder.sessions).find((session) => session.sessionId === sessionId)?.projectId ?? undefined;
}

async function herePlace(): Promise<Place> {
  const { place } = useActionRun.getState();
  if (place.projectId || !place.sessionId) return place;
  return { ...place, projectId: await projectOfSession(place.sessionId) };
}

/** In the project the user is in; from elsewhere the only one, or the one picked from a menu. */
async function inProject(action: AgentAction, agent: AgentProfileRow, selection: string): Promise<void> {
  const { projectId } = await herePlace();
  const all = (await request('get-project-tree', [false])).projects;
  const here = all.find((project) => project.id === projectId);
  const projects = here ? [here] : startProjects(all);
  const [only] = projects;
  if (!only) Alert.alert(ADD_PROJECT_FOR_SESSION);
  else if (projects.length === 1) await startIn(action, agent, only, selection);
  else useActionRun.setState({ choosing: { head: `${action.name}: in`, projects, pick: (project) => void startIn(action, agent, project, selection) } });
}

async function run(action: AgentAction, selection: string): Promise<void> {
  const agent = (await askAgents('get-agent-profiles', [])).find((row) => row.id === action.profileId);
  if (!agent) return;
  const reason = whyNotStartable(agent);
  if (reason) Alert.alert(reason);
  else if (action.opens === 'ask') {
    const place = await herePlace();
    openAsk({ profileId: action.profileId, actionId: action.id, ...place, ...(selection ? { text: { selection } } : {}) });
  } else if (!action.prompt.includes('{{selection}}') || selection.trim()) await inProject(action, agent, selection);
  else if (ON_COMPUTER) Alert.alert(selectTextFirst(action.name));
  else useActionRun.setState({ asking: { action, agent } });
}

/** The run of an action whose text was typed. */
export function runWithText({ action, agent }: Asking, text: string): void {
  inProject(action, agent, text).catch(told);
}

const asked = new Set<string>();

/** `selection` is what was selected when the action was asked for. A second tap while it is read does nothing. */
export function runAgentAction(action: AgentAction, selection = ''): void {
  if (asked.has(action.id)) return;
  asked.add(action.id);
  run(action, selection)
    .catch(told)
    .finally(() => asked.delete(action.id));
}
