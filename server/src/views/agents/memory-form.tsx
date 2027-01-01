// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The fields of an entry of the memory, to add one and to change one: its words, what it cites, its kind, where it
// holds, and whether it is pinned.
import { AGENT_EVIDENCE_MAX, AGENT_MEMORY_TEXT_MAX } from '@axiboard/shared/agent-knowledge';
import { citedOf, MEMORY_KINDS, MEMORY_WORDS, REPOSITORY, repositoryLabel, scopeLabel, type MemoryFields } from '@axiboard/shared/agents-knowledge-memory';
import type { Project } from '@axiboard/shared/remote/dto';
import { useState, type ReactNode } from 'react';
import type { Choice } from '../../ui/contract';
import { useLoaded, useMayLeave, useShell, useUnsaved } from '../../ui/hooks';
import { Form, Message, plainText, type Field, type FormValues } from '../../ui/kit';
import { editableText } from '../../ui/plain-text';
import { useLiveSessions } from '../../ui/live-sessions';
import { useBusy } from '../attempt';
import { request } from './data';

const scopeId = ({ projectId, repository }: MemoryFields): string => (repository === null ? (projectId ?? '') : `${REPOSITORY}${repository}`);

/** Everywhere, a project that takes sessions, or a repository; with the entry's own even when it is neither. */
function scopes(start: MemoryFields, projects: readonly Project[], repositories: readonly string[]): Choice[] {
  const open = projects.filter((project) => project.status !== 'done' || project.id === start.projectId);
  const known = open.some((project) => project.id === start.projectId);
  const gone = start.projectId === null || known ? [] : [{ id: start.projectId, title: scopeLabel(start.projectId, '') }];
  const keys = start.repository === null || repositories.includes(start.repository) ? repositories : [...repositories, start.repository];
  const own = keys.map((key) => ({ id: `${REPOSITORY}${key}`, title: plainText(repositoryLabel(key, keys)) }));
  return [{ id: '', title: 'Everywhere' }, ...open.map((project) => ({ id: project.id, title: project.name })), ...gone, ...own];
}

function fieldsOfForm(start: MemoryFields, choices: readonly Choice[]): Field[] {
  return [
    { kind: 'text', id: 'text', label: 'Memory', value: editableText(start.text), multiline: true, help: `One thing to remember, up to ${AGENT_MEMORY_TEXT_MAX} characters` },
    { kind: 'text', id: 'cites', label: 'Files and symbols it cites', value: start.evidence.join(', '), placeholder: MEMORY_WORDS.cites },
    { kind: 'choice', id: 'kind', label: 'Kind', value: start.kind, choices: MEMORY_KINDS.map((id) => ({ id, title: id })) },
    { kind: 'choice', id: 'scope', label: 'Scope', value: scopeId(start), choices },
    { kind: 'switch', id: 'pinned', label: 'Pinned', value: start.pinned },
  ];
}

/** What the form holds as the fields the computer takes. */
export function writtenIn(values: FormValues): MemoryFields {
  const text = (id: string): string => String(values[id]).trim();
  const scope = text('scope');
  const repository = scope.startsWith(REPOSITORY) ? scope.slice(REPOSITORY.length) : null;
  return {
    text: text('text'),
    kind: MEMORY_KINDS.find((kind) => kind === values['kind']) ?? 'fact',
    projectId: repository === null ? scope || null : null,
    repository,
    pinned: values['pinned'] === true,
    evidence: citedOf(text('cites')),
  };
}

/** Why it cannot be sent, or ''. */
function problemOf({ text, evidence }: MemoryFields): string {
  if (!text) return 'Write what to remember.';
  return evidence.length > AGENT_EVIDENCE_MAX ? `It cites at most ${AGENT_EVIDENCE_MAX} files and symbols.` : '';
}

export interface MemoryFormProps {
  readonly title: string;
  readonly start: MemoryFields;
  readonly focused: boolean;
  /** False when the computer refused it: the fields stay. */
  readonly save: (fields: MemoryFields) => Promise<boolean>;
  readonly close: () => void;
}

export function MemoryForm({ title, start, focused, save, close }: MemoryFormProps): ReactNode {
  const { dialogs } = useShell();
  const { projects } = useLiveSessions();
  const repositories = useLoaded('agent-repositories', (link) => request(link, 'get-agent-repositories'));
  const [typed, setTyped] = useState(false);
  const saved = useUnsaved(typed ? 'the memory you are writing' : null);
  const mayLeave = useMayLeave();
  const { run } = useBusy();
  const submit = async (values: FormValues): Promise<void> => {
    const fields = writtenIn(values);
    const problem = problemOf(fields);
    if (problem) {
      dialogs.notice(problem, 'error');
      return;
    }
    if (!(await save(fields))) return;
    saved();
    close();
  };
  const keys = repositories.data?.map(({ key }) => key) ?? [];
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={title} tone="accent" />
      <Form fields={fieldsOfForm(start, scopes(start, projects, keys))} focused={focused} onChange={() => setTyped(true)} onSubmit={(values) => void run(() => submit(values))} onCancel={() => mayLeave(close)} />
    </box>
  );
}
