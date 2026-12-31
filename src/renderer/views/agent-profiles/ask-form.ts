// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Ask dialog holds: the choices of the user, what main says of them (the masked text, the provider, whether the
// session can be read), the agent's actions, and the start.
import { useEffect, useRef, useState } from 'react';
import type { AgentAction } from '../../../../shared/src/agent-knowledge';
import type { AgentProfileRow } from '../../../../shared/src/agent-profile';
import { actionQuestion } from '../../../../shared/src/agents-ask-model';
import type { AgentAskPreview } from '../../../common/ipc/agents-api';
import { present } from '../../../common/present';
import { isList, textIn } from '../../../common/unknown-values';
import { actionBranch } from './action-branch';
import { startProjects } from './agent-actions';
import type { AskDialogRequest } from './ask-dialog';
import { askPlace, canAskInSplit, startAsk, type AskPlace } from './ask-launch';

interface Quoted {
  text: string;
  masked: number;
  /** false until main has masked it: the text is not shown, and not sent, before that. */
  isReady: boolean;
}

/** What main says of the agent picked, and the selection masked once. */
function usePreview(profileId: string, request: AskDialogRequest, onError: (error: string) => void) {
  const [read, setRead] = useState<{ profileId: string; answer: AgentAskPreview } | null>(null);
  const [quoted, setQuoted] = useState<Quoted>({ text: '', masked: 0, isReady: !request.selection });
  // The selection as the dialog was opened with it, until main has masked it.
  const unmasked = useRef(request.selection ?? '');
  useEffect(() => {
    let isCurrent = true;
    const selection = unmasked.current;
    onError('');
    const read = async (): Promise<void> => {
      const answer = await window.api.previewAgentAsk({ profileId, selection, fromSessionId: request.fromSessionId ?? null });
      if (!isCurrent) return;
      if ('error' in answer) {
        onError(answer.error);
        return;
      }
      setRead({ profileId, answer });
      if (!unmasked.current) return;
      unmasked.current = '';
      setQuoted({ text: answer.selection, masked: answer.masked, isReady: true });
    };
    // The failure of an agent left behind is not said under the one picked since.
    read().catch((error: unknown) => {
      if (isCurrent) onError(textIn(error));
    });
    return () => {
      isCurrent = false;
    };
  }, [profileId, request, onError]);
  const edit = (text: string): void => setQuoted((now) => ({ ...now, text }));
  // 88: what was typed in the box is masked there too, so that what the user reads is what leaves.
  const remask = async (): Promise<void> => {
    const { text } = quoted;
    const answer = await window.api.previewAgentAsk({ profileId, selection: text, fromSessionId: request.fromSessionId ?? null });
    if ('error' in answer || answer.selection === text) return;
    setQuoted((now) => (now.text === text ? { ...now, text: answer.selection, masked: now.masked + answer.masked } : now));
  };
  // The destination of another agent is not this one's: nothing is said, and nothing sent, until its own is read.
  const preview = read?.profileId === profileId ? read.answer : null;
  return { preview, quoted, edit, remask: () => void remask().catch((error: unknown) => onError(textIn(error))) };
}

/** The actions of the agent that are asked, not started as a session. */
function useAskActions(profileId: string): readonly AgentAction[] {
  const [read, setRead] = useState<{ profileId: string; actions: readonly AgentAction[] }>({ profileId, actions: [] });
  useEffect(() => {
    let isCurrent = true;
    void window.api.getAgentActions(profileId).then(
      (actions) => {
        if (isCurrent && isList(actions)) setRead({ profileId, actions: actions.filter((action) => action.opens === 'ask') });
      },
      () => {},
    );
    return () => {
      isCurrent = false;
    };
  }, [profileId]);
  return read.profileId === profileId ? read.actions : [];
}

/** The branch of the folder the agent will work in, for an action's {{branch}}. */
function useBranch(place: AskPlace | null): string {
  const [read, setRead] = useState({ path: '', branch: '' });
  const path = place?.projectPath ?? '';
  const projectId = place?.projectId;
  useEffect(() => {
    if (!path) return undefined;
    let isCurrent = true;
    void actionBranch(path, projectId).then((branch) => {
      if (isCurrent) setRead({ path, branch });
    });
    return () => {
      isCurrent = false;
    };
  }, [path, projectId]);
  return read.path === path ? read.branch : '';
}

function useChoices(agents: readonly AgentProfileRow[], request: AskDialogRequest) {
  const [profileId, pickAgent] = useState(() => present(agents.find((one) => one.id === request.profileId) ?? agents[0], 'agent').id);
  // null while the question is the one of the action picked, which follows the project and its branch.
  const [typed, setQuestion] = useState<string | null>(request.question ?? (request.actionId ? null : ''));
  const [actionId, setActionId] = useState<string | undefined>(request.actionId);
  // Without one picked, the first project, as the list shows it: one may be added while the dialog is open.
  const [pickedProject, setProjectId] = useState(request.projectId);
  const projectId = pickedProject ?? (request.fromSessionId ? null : (startProjects()[0]?.id ?? null));
  // With no selected text the question is about the session itself: the agent reads it unless the user says otherwise.
  const [mayRead, setMayRead] = useState(!request.selection);
  const [readOnly, setReadOnly] = useState(true);
  const [isSplit, setSplit] = useState(true);
  const agent = present(
    agents.find((one) => one.id === profileId),
    'agent',
  );
  return { agent, pickAgent, typed, setQuestion, actionId, setActionId, projectId, setProjectId, mayRead, setMayRead, readOnly, setReadOnly, isSplit, setSplit };
}

type Choices = ReturnType<typeof useChoices>;

interface Sending {
  choices: Choices;
  question: string;
  request: AskDialogRequest;
  selection: string;
  canRead: boolean;
}

/** Main composes the first message, then the session starts; false when the user went back from the checks. */
async function send({ choices, question, request, selection, canRead }: Sending): Promise<boolean> {
  const { agent, actionId, mayRead, readOnly, isSplit } = choices;
  const fromSessionId = request.fromSessionId ?? null;
  const place = askPlace(fromSessionId, choices.projectId);
  if (!place) throw new Error('Choose the project the agent works in.');
  const ready = await window.api.prepareAgentAsk({ profileId: agent.id, question, selection, fromSessionId, projectId: place.projectId, mayRead: mayRead && canRead, readOnly, ...(actionId ? { actionId } : {}) });
  if ('error' in ready) throw new Error(ready.error);
  const beside = isSplit && canAskInSplit(fromSessionId) ? fromSessionId : null;
  return startAsk({ profileId: agent.id, ready, place, beside });
}

function useSubmit(sending: Sending, onClose: () => void, onError: (error: string) => void) {
  const [isBusy, setBusy] = useState(false);
  const running = useRef(false);
  const submit = async (): Promise<void> => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    onError('');
    try {
      if (await send(sending)) onClose();
    } catch (error) {
      onError(textIn(error));
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  return { isBusy, submit };
}

/** Whether a text is quoted. Only a selected one waits to be masked, so until then there is one. */
const hasSelection = (quoted: Quoted): boolean => !quoted.isReady || !!quoted.text.trim();

interface Asked {
  choices: Choices;
  request: AskDialogRequest;
  quoted: Quoted;
  actions: readonly AgentAction[];
  branch: string;
  projectId: string | null | undefined;
}

/** The question as it is now, and the picks that change it. */
function questionOf({ choices, quoted, actions, branch, projectId }: Asked) {
  const projectName = startProjects().find((one) => one.id === projectId)?.name ?? '';
  const picked = actions.find((one) => one.id === choices.actionId);
  const question = choices.typed ?? (picked ? actionQuestion(picked.prompt, projectName, branch, hasSelection(quoted)) : '');
  const pickAction = (action: AgentAction): void => {
    choices.setActionId(action.id);
    choices.setQuestion(null);
  };
  // Another agent has actions of its own: what the question says stays, as typed.
  const pickAgent = (id: string): void => {
    choices.setQuestion(question);
    choices.setActionId(undefined);
    choices.pickAgent(id);
  };
  return { question, pickAction, pickAgent };
}

export function useAskForm(agents: readonly AgentProfileRow[], request: AskDialogRequest, onClose: () => void) {
  const choices = useChoices(agents, request);
  const [error, setError] = useState('');
  const { preview, quoted, edit, remask } = usePreview(choices.agent.id, request, setError);
  const actions = useAskActions(choices.agent.id);
  const place = askPlace(request.fromSessionId ?? null, choices.projectId);
  const branch = useBranch(place);
  const { question, pickAction, pickAgent } = questionOf({ choices, request, quoted, actions, branch, projectId: place?.projectId });
  const canRead = !!preview?.canRead;
  const { isBusy, submit } = useSubmit({ choices, question, request, selection: quoted.text, canRead }, onClose, setError);
  const canSplit = canAskInSplit(request.fromSessionId ?? null);
  const canAsk = !isBusy && !!preview && quoted.isReady && !!question.trim() && !!place;
  return { ...choices, question, pickAgent, request, error, preview, quoted, editQuoted: edit, remaskQuoted: remask, actions, pickAction, canRead, canSplit, canAsk, isBusy, submit };
}

export type AskForm = ReturnType<typeof useAskForm>;
