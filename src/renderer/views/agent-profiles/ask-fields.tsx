// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The fields of the Ask dialog.
import { useState } from 'react';
import type { ReactElement } from 'react';
import type { AgentProfileRow } from '../../../../shared/src/agent-profile';
import { ADD_PROJECT_FOR_SESSION } from '../../../../shared/src/agents-actions-text';
import { maskedNote, QUICK_QUESTIONS } from '../../../../shared/src/agents-ask-model';
import { present } from '../../../common/present';
import { accountLabel, claudeAccounts } from '../../state/claude-accounts';
import { useValue } from '../../state/useStore';
import { experienceNote, type Experience } from '../checks/experience';
import { showContextMenu } from '../../ui/context-menu';
import { startProjects } from './agent-actions';
import { AgentMark, CLI_NAMES, CliIcon } from './agent-look';
import { agentMenuRows } from './agent-menu';
import { Toggle } from './settings-fields';
import type { AskForm } from './ask-form';

function accountWords({ cli, claudeConfigDir }: AgentProfileRow): string {
  if (cli !== 'claude') return `${CLI_NAMES[cli]} login`;
  return claudeConfigDir ? accountLabel(claudeConfigDir) : 'Automatic account';
}

interface HeadProps {
  agents: readonly AgentProfileRow[];
  agent: AgentProfileRow;
  onPick: (id: string) => void;
  experience: Experience;
}

export function AgentHead({ agents, agent, experience, onPick }: Readonly<HeadProps>): ReactElement {
  useValue(claudeAccounts);
  const account = accountWords(agent);
  const worked = experienceNote(experience, agent.id);
  return (
    <div className="agp-ask-head">
      <AgentMark icon={agent.icon} color={agent.color} size={30} />
      <span className="agp-ask-who">
        <b>{agent.name}</b>
        <span>
          <CliIcon cli={agent.cli} size={11} /> {[CLI_NAMES[agent.cli], agent.model || 'default model', account, worked].filter(Boolean).join(' · ')}
        </span>
      </span>
      {agents.length > 1 ? (
        <button
          type="button"
          className="ws-btn ws-btn--sm"
          onClick={(event) =>
            showContextMenu(
              agentMenuRows(agents, (one) => onPick(one.id)).map((row, at) => ({ ...row, hint: experienceNote(experience, present(agents[at], 'agent').id) })),
              { anchor: event.currentTarget },
            )
          }
        >
          Change
        </button>
      ) : null}
    </div>
  );
}

export function QuickQuestions({ form }: Readonly<{ form: AskForm }>): ReactElement {
  const [picked, setPicked] = useState('');
  return (
    <div className="agp-ask-pills">
      {form.actions.map((action) => (
        <button key={action.id} type="button" className={`ws-chip${form.actionId === action.id ? ' on' : ''}`} onClick={() => form.pickAction(action)}>
          {action.name}
        </button>
      ))}
      {QUICK_QUESTIONS.map(({ name, question }) => (
        <button
          key={name}
          type="button"
          className={`ws-chip${!form.actionId && picked === name ? ' on' : ''}`}
          onClick={() => {
            setPicked(name);
            form.setActionId(undefined);
            form.setQuestion(question);
          }}
        >
          {name}
        </button>
      ))}
    </div>
  );
}

export function QuotedField({ form }: Readonly<{ form: AskForm }>): ReactElement {
  const { quoted, editQuoted, remaskQuoted } = form;
  return (
    <>
      <label className="settings-label" htmlFor="agp-ask-quoted">
        Selected text, you can edit it
      </label>
      <textarea id="agp-ask-quoted" className="settings-input agp-ask-text agp-ask-quoted" rows={5} disabled={!quoted.isReady} placeholder={quoted.isReady ? '' : 'Masking the secrets…'} value={quoted.text} onChange={(event) => editQuoted(event.target.value)} onBlur={remaskQuoted} />
      {quoted.isReady ? <div className="agp-dim">{maskedNote(quoted.masked)}</div> : null}
    </>
  );
}

/** What the question is about without a selected text, and the project when no session says it. */
export function AboutField({ form }: Readonly<{ form: AskForm }>): ReactElement | null {
  if (form.request.fromSessionId) {
    const isUnread = !!form.preview && !(form.canRead && form.mayRead);
    return (
      <>
        <span className="settings-label">About</span>
        <div className="agp-ask-about">This session: {form.preview?.fromTitle ?? ''}</div>
        {isUnread ? <div className="agp-dim">The agent will not read it: it gets only your question.</div> : null}
      </>
    );
  }
  return <ProjectField form={form} />;
}

function ProjectField({ form }: Readonly<{ form: AskForm }>): ReactElement {
  const projects = startProjects();
  if (!projects.length) return <div className="agp-warning">{ADD_PROJECT_FOR_SESSION}</div>;
  return (
    <>
      <span className="settings-label">Project</span>
      <select className="settings-select" aria-label="Project" value={String(form.projectId)} onChange={(event) => form.setProjectId(event.target.value)}>
        {projects.map((project) => (
          <option key={project.id} value={project.id}>
            {project.name}
          </option>
        ))}
      </select>
    </>
  );
}

export function Choices({ form }: Readonly<{ form: AskForm }>): ReactElement {
  const { request } = form;
  return (
    <div className="agp-ask-checks">
      {request.selection && !request.fromSessionId ? <ProjectField form={form} /> : null}
      {form.canRead ? (
        <span>
          <Toggle label="It can read this session" isOn={form.mayRead} onSave={form.setMayRead} /> It can read this session
        </span>
      ) : null}
      <span>
        <Toggle label="Start it read-only" isOn={form.readOnly} onSave={form.setReadOnly} /> Start it read-only, with the CLI’s own mode: it helps, it is not a barrier
      </span>
    </div>
  );
}
