// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a question is about, picked before it is prepared: the session and the agent, the project, or the description
// of the agent the user wants and the answers to its two or three questions.
import { useEffect, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import type { AgentProfileRow } from '../../../../shared/src/agent-profile';
import { present } from '../../../common/present';
import type { AgentLearnRequest } from '../../../common/ipc/agents-learn-api';
import { sessionMap } from '../../app/shell/state';
import { startProjects } from './agent-actions';
import type { LearnRequest } from './learn-dialog';

interface SetupProps<Mode extends LearnRequest['mode']> {
  request: Extract<LearnRequest, { mode: Mode }>;
  agents: readonly AgentProfileRow[];
  onAsk: (request: AgentLearnRequest) => void;
}

function Field({ label, children }: Readonly<{ label: string; children: ReactNode }>): ReactElement {
  return (
    <label className="agp-learn-field">
      <span>{label}</span>
      {children}
    </label>
  );
}

interface Option {
  id: string;
  name: string;
}

function Select({ label, value, options, onPick }: Readonly<{ label: string; value: string; options: readonly Option[]; onPick: (id: string) => void }>): ReactElement {
  return (
    <Field label={label}>
      <select className="settings-select" value={value} onChange={(event) => onPick(event.target.value)}>
        {options.map((one) => (
          <option key={one.id} value={one.id}>
            {one.name}
          </option>
        ))}
      </select>
    </Field>
  );
}

function Continue({ isReady, onClick }: Readonly<{ isReady: boolean; onClick: () => void }>): ReactElement {
  return (
    <div className="agp-form-row">
      <span className="agp-dim">You see the text before it is sent.</span>
      <span className="ws-flex" />
      <button type="button" className="ws-btn ws-btn--sm ws-btn--primary agp-learn-continue" disabled={!isReady} onClick={onClick}>
        Continue
      </button>
    </div>
  );
}

/** The sessions of the agent that is picked, then the others the window knows. */
function useSessionChoices(profileId: string): Option[] {
  const [read, setRead] = useState<{ of: string; rows: Option[] }>({ of: '', rows: [] });
  useEffect(() => {
    let isCurrent = true;
    if (profileId) {
      void window.api.getAgentSessions(profileId, 0).then((page) => {
        if (isCurrent && !('error' in page)) setRead({ of: profileId, rows: page.rows.map((row) => ({ id: row.sessionId, name: row.title || 'New session' })) });
      });
    }
    return () => {
      isCurrent = false;
    };
  }, [profileId]);
  // Those read for another agent are not this one's.
  const own = read.of === profileId ? read.rows : [];
  const taken = new Set(own.map((one) => one.id));
  const others = [...sessionMap().values()].filter((session) => session.type !== 'terminal' && !taken.has(session.sessionId)).map((session) => ({ id: session.sessionId, name: session.name || session.summary || session.sessionId }));
  return [...own, ...others.slice(0, 100)];
}

const WHATS: readonly Option[] = [
  { id: 'session', name: 'Memories and skills (at most 5)' },
  { id: 'skill', name: 'A skill out of this session' },
];

/** The agent, the draft and the session, from the request and then as the user picks them. */
function useSessionPick({ sessionId, profileId, what }: SetupProps<'session'>['request'], agents: readonly AgentProfileRow[]) {
  // The agent of the session may be archived: then the first of those offered.
  const [agent, setAgent] = useState(() => agents.find((one) => one.id === profileId)?.id ?? present(agents[0], 'agent').id);
  const [draft, setDraft] = useState<string>(what ?? 'session');
  const [picked, setPicked] = useState(sessionId ?? '');
  const choices = useSessionChoices(sessionId ? '' : agent);
  // A session picked from another agent's list, and not in this one, is let go; the one the request names stays.
  const isKept = !!sessionId || choices.some((one) => one.id === picked);
  return { agent, setAgent, draft, setDraft, choices, session: isKept ? picked : (choices[0]?.id ?? ''), setPicked };
}

export function SessionSetup({ request, agents, onAsk }: Readonly<SetupProps<'session'>>): ReactElement {
  const { agent, setAgent, draft, setDraft, choices, session, setPicked } = useSessionPick(request, agents);
  const ask = (): void => onAsk({ kind: draft === 'skill' ? 'skill' : 'session', sessionId: session, profileId: agent });
  return (
    <>
      {request.sessionId ? null : <Select label="Session" value={session} options={choices} onPick={setPicked} />}
      <Select label="For the agent" value={agent} options={agents} onPick={setAgent} />
      <Select label="Draft" value={draft} options={WHATS} onPick={setDraft} />
      <p className="agp-dim">The words of the session are sent, without what its tools answered.</p>
      <Continue isReady={!!session} onClick={ask} />
    </>
  );
}

export function LessonsSetup({ request, agents, onAsk }: Readonly<SetupProps<'lessons'>>): ReactElement {
  const [profileId, setProfile] = useState(() => present(agents[0], 'agent').id);
  const { projectId, phaseId, phaseTitle } = request;
  return (
    <>
      <p>The phase “{phaseTitle}”, its items and what was said in its latest sessions.</p>
      <Select label="For the agent" value={profileId} options={agents} onPick={setProfile} />
      <Continue isReady onClick={() => onAsk({ kind: 'lessons', projectId, phaseId, profileId })} />
    </>
  );
}

export function ProjectSetup({ request, onAsk }: Readonly<SetupProps<'project'>>): ReactElement {
  const projects = startProjects();
  const [projectId, setProject] = useState(request.projectId ?? projects[0]?.id ?? '');
  return (
    <>
      <Select label="Project" value={projectId} options={projects} onPick={setProject} />
      <p className="agp-dim">Its instruction files and manifests, the latest commit messages and the code graph are read. No file of variables.</p>
      <Continue isReady={!!projectId} onClick={() => onAsk({ kind: 'project', projectId })} />
    </>
  );
}

export function DescribeSetup({ description, onDescription, onAsk }: Readonly<{ description: string; onDescription: (text: string) => void; onAsk: () => void }>): ReactElement {
  return (
    <>
      <Field label="What should the agent do?">
        <textarea className="settings-input agp-area" rows={5} maxLength={4000} autoFocus value={description} onChange={(event) => onDescription(event.target.value)} />
      </Field>
      <Continue isReady={!!description.trim()} onClick={onAsk} />
    </>
  );
}

export function AnswersSetup({ questions, description, onAsk }: Readonly<{ questions: readonly string[]; description: string; onAsk: (request: AgentLearnRequest) => void }>): ReactElement {
  const [answers, setAnswers] = useState<string[]>([]);
  const ask = (): void => onAsk({ kind: 'draft', description, answers: questions.map((question, place) => ({ question, answer: answers[place] ?? '' })) });
  return (
    <>
      {questions.map((question, place) => (
        <Field key={question} label={question}>
          <textarea className="settings-input agp-area" rows={2} maxLength={1000} value={answers[place] ?? ''} onChange={(event) => setAnswers((now) => questions.map((_, at) => (at === place ? event.target.value : (now[at] ?? ''))))} />
        </Field>
      ))}
      <Continue isReady onClick={ask} />
    </>
  );
}
