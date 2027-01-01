// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The form of "Ask an agent", in the order of the desktop's dialog: the agent, the ready questions and the agent's own
// actions, the question, the text, what the agent may read, where it works and how its session opens.
import type { AgentAction } from '@axiboard/shared/agent-knowledge';
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import { actionQuestion, QUICK_QUESTIONS } from '@axiboard/shared/agents-ask-model';
import { experienceNote, type Experience } from '@axiboard/shared/agents-quality-checks';
import type { ViewTarget } from '../../ui/contract';
import type { Field, FormValues } from '../../ui/kit';
import type { LiveSessions } from '../../ui/live-sessions';
import { firstPlace, OTHER_PLACE, placeChoices, placesOf, type Place } from '../sessions/new-model';
import type { Written } from './ask';
import { cliName } from './model';

export const UNREAD = 'The agent will not read it: it gets only your question.';

export const textOf = (values: FormValues, id: string, otherwise = ''): string => {
  const value = values[id];
  return typeof value === 'string' ? value : otherwise;
};

/** What was picked last among the ready questions; `at` gives the question and the pick fields of their own after each. */
export interface Ready {
  readonly at: number;
  readonly id: string;
  /** The question it put in the field; null for the one of an action, which follows the project and its branch. */
  readonly question: string | null;
}

export interface Asking {
  /** Those that can be asked, the ones with most sessions on these files first. */
  readonly agents: readonly AgentProfileRow[];
  /** With the ones that cannot be asked, to say why. */
  readonly all: readonly AgentProfileRow[];
  readonly store: LiveSessions;
  readonly target: ViewTarget;
  readonly experience: Experience;
}

/** What is read for the agent picked. */
export interface Reads {
  /** Its actions that are asked. */
  readonly actions: readonly AgentAction[];
  /** Whether the session asked from can be read, and its name; undefined from no session. */
  readonly about: { readonly canRead: boolean; readonly fromTitle: string } | undefined;
  /** Which account it runs on, in words. */
  readonly account: string;
  /** The branch of the folder the agent will work in. */
  readonly branch: string;
}

/** The question the view was opened with; one of an action follows the project, its branch and the quoted text. */
export function firstReady({ focusOn }: ViewTarget): Ready {
  const action = focusOn?.['action'];
  return action ? { at: 0, id: `action:${action}`, question: null } : { at: 0, id: '', question: focusOn?.['question'] ?? '' };
}

interface Placed {
  readonly place: Place | undefined;
  readonly fields: Field[];
}

/** The folder of the session asked from, else the place picked in the form. */
export function placeOf({ store, target }: Asking, values: FormValues): Placed {
  const from = target.focusOn?.['from'];
  // An archived session is not in the lists: its folder is picked, as for a question from no session.
  const session = from ? store.folders.flatMap((folder) => folder.sessions).find((one) => one.sessionId === from) : undefined;
  if (session) {
    const { sessionId, projectPath, projectId, trackId } = session;
    return { place: { key: sessionId, label: '', hint: '', projectPath, ...(projectId ? { projectId } : {}), ...(trackId ? { trackId } : {}) }, fields: [] };
  }
  const places = placesOf(store.projects, store.folders, target);
  const key = textOf(values, 'place') || firstPlace(places, target);
  const place = places.find((one) => one.key === key);
  const folder = textOf(values, 'folder').trim();
  const typed: Field[] = key === OTHER_PLACE ? [{ kind: 'text', id: 'folder', label: 'Folder', value: folder, placeholder: '/path/to/folder' }] : [];
  const other = folder ? { key: OTHER_PLACE, label: '', hint: '', projectPath: folder } : undefined;
  return { place: place ?? other, fields: [{ kind: 'choice', id: 'place', label: 'Where', value: key, choices: placeChoices(places) }, ...typed] };
}

export interface Filled {
  readonly agent: AgentProfileRow | undefined;
  /** The id of the agent meant, '' for the first. */
  readonly wanted: string;
  readonly written: Written;
  readonly readOnly: boolean;
  /** The session it opens beside; '' to open it alone. */
  readonly beside: string;
  readonly place: Place | undefined;
}

/** One asked for that cannot be asked is not replaced by another in silence. */
export function agentOf({ agents, target }: Asking, values: FormValues): { agent: AgentProfileRow | undefined; wanted: string } {
  const wanted = textOf(values, 'agent', target.focusOn?.['agent']);
  return { wanted, agent: wanted ? agents.find((one) => one.id === wanted) : agents[0] };
}

interface Question {
  readonly id: string;
  readonly value: string;
  readonly actionId: string | undefined;
}

function questionOf({ store }: Asking, values: FormValues, { ready, reads, place, text }: { ready: Ready; reads: Reads; place: Place | undefined; text: string }): Question {
  const id = `question:${ready.at}`;
  const action = reads.actions.find((one) => `action:${one.id}` === ready.id);
  const project = store.projects.find((one) => one.id === place?.projectId)?.name ?? '';
  const quoted = !!text.trim();
  const given = ready.question ?? (action ? actionQuestion(action.prompt, project, reads.branch, quoted) : '');
  return { id, value: textOf(values, id, given), actionId: action?.id };
}

const running = ({ store }: Asking, sessionId: string): boolean => store.live[sessionId]?.exited === false;

/** What the user wrote, over what the view was opened with. */
export function filledOf(asking: Asking, values: FormValues, { ready, reads }: { ready: Ready; reads: Reads }): Filled & { readonly question: Question; readonly where: Field[] } {
  const opened = asking.target.focusOn ?? {};
  const { agent, wanted } = agentOf(asking, values);
  const { place, fields: where } = placeOf(asking, values);
  const from = opened['from'] ?? null;
  const text = textOf(values, 'text', opened['text']);
  const question = questionOf(asking, values, { ready, reads, place, text });
  // With no selected text the question is about the session itself: the agent reads it unless the user says otherwise.
  const mayRead = values['mayRead'] ?? !opened['text'];
  const written = { profileId: agent?.id ?? '', question: question.value, text, from, actionId: question.actionId, mayRead: mayRead === true };
  const beside = from && running(asking, from) && textOf(values, 'opens', 'split') === 'split' ? from : '';
  return { agent, wanted, written, readOnly: values['readOnly'] !== false, beside, place, question, where };
}

function agentField({ agents, experience }: Asking, { agent, written }: Filled, account: string): Field {
  const choices = agents.map((one) => {
    const note = experienceNote(experience, one.id);
    return { id: one.id, title: note ? `${one.name} (${note})` : one.name };
  });
  const about = agent ? [cliName(agent.cli), agent.model || 'default model', account, agent.role].filter(Boolean).join(' · ') : undefined;
  return { kind: 'choice', id: 'agent', label: 'Agent', value: written.profileId, choices, help: about };
}

/** The field of the ready questions, new after each pick so that it shows what is picked now. */
export const readyId = ({ at }: Ready): string => `ready:${at}`;

function readyField(ready: Ready, actions: readonly AgentAction[]): Field {
  const choices = [{ id: '', title: 'Write your own' }, ...actions.map((one) => ({ id: `action:${one.id}`, title: one.name })), ...QUICK_QUESTIONS.map(({ name }) => ({ id: `quick:${name}`, title: name }))];
  return { kind: 'choice', id: readyId(ready), label: 'Ready question', value: ready.id, choices };
}

/** "It can read this session", where it can. */
function readFields({ about }: Reads, { written }: Filled): Field[] {
  if (!about?.canRead) return [];
  return [{ kind: 'switch', id: 'mayRead', label: 'It can read this session', value: written.mayRead, help: written.mayRead ? undefined : UNREAD }];
}

function opensFields(asking: Asking, { written, beside }: Filled): Field[] {
  if (!written.from || !running(asking, written.from)) return [];
  const choices = [
    { id: 'split', title: 'Open in a split' },
    { id: 'here', title: 'Open here' },
  ];
  return [{ kind: 'choice', id: 'opens', label: 'Where it opens', value: beside ? 'split' : 'here', choices }];
}

export function fieldsOfAsk(asking: Asking, values: FormValues, { ready, reads }: { ready: Ready; reads: Reads }): Field[] {
  const filled = filledOf(asking, values, { ready, reads });
  const quoted = asking.target.focusOn?.['text'] ? 'Selected text, you can edit it' : 'Quoted text (optional)';
  return [
    agentField(asking, filled, reads.account),
    readyField(ready, reads.actions),
    { kind: 'text', id: filled.question.id, label: 'Your question', value: filled.question.value, multiline: true, placeholder: 'What can go wrong with this?' },
    { kind: 'text', id: 'text', label: quoted, value: filled.written.text, multiline: true },
    ...readFields(reads, filled),
    ...filled.where,
    { kind: 'switch', id: 'readOnly', label: 'Start it read-only', value: filled.readOnly, help: 'With the CLI’s own mode: it helps, it is not a barrier.' },
    ...opensFields(asking, filled),
  ];
}

/** The ready question after a pick, of the list or of another agent, whose actions are its own: the question stays. */
export function nextReady(ready: Ready, picked: string, question: string): Ready {
  const at = ready.at + 1;
  const quick = QUICK_QUESTIONS.find(({ name }) => `quick:${name}` === picked);
  if (quick) return { at, id: picked, question: quick.question };
  return { at, id: picked, question: picked ? null : question };
}
