// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Ask dialog holds: the choices of the user, what main says of them (the masked text, the provider, whether the
// session can be read), the agent's actions, and the start.
import { useEffect, useRef, useState } from 'react';
import type { AgentAction } from '../../../../shared/src/agent-knowledge';
import type { AgentProfileRow } from '../../../../shared/src/agent-profile';
import type { AgentAskPreview } from '../../../common/ipc/agents-api';
import { present } from '../../../common/present';
import { isList, textIn } from '../../../common/unknown-values';
import { startProjects } from './agent-actions';
import type { AskDialogRequest } from './ask-dialog';
import { askPlace, canAskInSplit, startAsk, type AskPlace } from './ask-launch';
import { actionQuestion } from './ask-model';

interface Quoted {
  text: string;
  masked: number;
  /** false until main has masked it: the text is not shown, and not sent, before that. */
  isReady: boolean;
}

/** What main says of the agent picked, and the selection masked once. */
function usePreview(profileId: string, request: AskDialogRequest, onError: (error: string) => void) {
  const [preview, setPreview] = useState<AgentAskPreview | null>(null);
  const [quoted, setQuoted] = useState<Quoted>({ text: '', masked: 0, isReady: !request.selection });
  const isMasked = useRef(!request.selection);
  useEffect(() => {
    let isCurrent = true;
    const selection = isMasked.current ? '' : (request.selection ?? '');
    onError('');
    const read = async (): Promise<void> => {
      const answer = await window.api.previewAgentAsk({ profileId, selection, fromSessionId: request.fromSessionId ?? null });
      if (!isCurrent) return;
      if ('error' in answer) {
        onError(answer.error);
        return;
      }
      setPreview(answer);
      if (isMasked.current) return;
      isMasked.current = true;
      setQuoted({ text: answer.selection, masked: answer.masked, isReady: true });
    };
    read().catch((error: unknown) => onError(textIn(error)));
    return () => {
      isCurrent = false;
    };
  }, [profileId, request, onError]);
  const edit = (text: string): void => setQuoted((now) => ({ ...now, text }));
  return { preview, quoted, edit };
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
  const [branch, setBranch] = useState('');
  const path = place?.projectPath ?? '';
  useEffect(() => {
    if (!path) return;
    void window.api.getFolderGitStatus(path).then(
      (status) => setBranch(status?.branch ?? ''),
      () => {},
    );
  }, [path]);
  return branch;
}

/** The action the dialog was opened with fills the question, once. */
function useFirstAction(actions: readonly AgentAction[], actionId: string | undefined, pick: (action: AgentAction) => void): void {
  const isFilled = useRef(false);
  useEffect(() => {
    const action = actions.find((one) => one.id === actionId);
    if (!action || isFilled.current) return;
    isFilled.current = true;
    pick(action);
  }, [actions, actionId, pick]);
}

function useChoices(agents: readonly AgentProfileRow[], request: AskDialogRequest) {
  const [profileId, pickAgent] = useState(() => present(agents.find((one) => one.id === request.profileId) ?? agents[0], 'agent').id);
  const [question, setQuestion] = useState(request.question ?? '');
  const [actionId, setActionId] = useState<string | undefined>(request.actionId);
  const [projectId, setProjectId] = useState(() => request.projectId ?? (request.fromSessionId ? null : (startProjects()[0]?.id ?? null)));
  const [mayRead, setMayRead] = useState(false);
  const [readOnly, setReadOnly] = useState(true);
  const [isSplit, setSplit] = useState(true);
  const agent = present(agents.find((one) => one.id === profileId) ?? agents[0], 'agent');
  return { agent, pickAgent, question, setQuestion, actionId, setActionId, projectId, setProjectId, mayRead, setMayRead, readOnly, setReadOnly, isSplit, setSplit };
}

type Choices = ReturnType<typeof useChoices>;

interface Sending {
  choices: Choices;
  request: AskDialogRequest;
  selection: string;
  canRead: boolean;
}

/** Main composes the first message, then the session starts; false when the user went back from the checks. */
async function send({ choices, request, selection, canRead }: Sending): Promise<boolean> {
  const { agent, question, actionId, mayRead, readOnly, isSplit } = choices;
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

export function useAskForm(agents: readonly AgentProfileRow[], request: AskDialogRequest, onClose: () => void) {
  const choices = useChoices(agents, request);
  const [error, setError] = useState('');
  const { preview, quoted, edit } = usePreview(choices.agent.id, request, setError);
  const actions = useAskActions(choices.agent.id);
  const place = askPlace(request.fromSessionId ?? null, choices.projectId);
  const branch = useBranch(place);
  const projectName = startProjects().find((one) => one.id === place?.projectId)?.name ?? '';
  const pickAction = (action: AgentAction): void => {
    choices.setActionId(action.id);
    choices.setQuestion(actionQuestion(action.prompt, projectName, branch));
  };
  useFirstAction(actions, request.actionId, pickAction);
  const canRead = !!preview?.canRead;
  const { isBusy, submit } = useSubmit({ choices, request, selection: quoted.text, canRead }, onClose, setError);
  const canSplit = canAskInSplit(request.fromSessionId ?? null);
  const canAsk = !isBusy && !!preview && quoted.isReady && !!choices.question.trim() && !!place;
  return { ...choices, request, error, preview, quoted, editQuoted: edit, actions, pickAction, canRead, canSplit, canAsk, isBusy, submit };
}

export type AskForm = ReturnType<typeof useAskForm>;
