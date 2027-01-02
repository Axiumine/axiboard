// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The CI/CD file at a branch or tag, with GitLab's check of it, and the merged YAML GitLab builds from it.
import { useState, type ReactNode } from 'react';
import type { RepoRef } from '@axiboard/shared/issues-model';
import type { CiFileAnswer } from '@axiboard/shared/remote/dto-gitlab';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { CodeText, Message, plainText, State } from '../../ui/kit';
import { withRemote } from '../forges/repo';
import { joined } from '../forges/text';
import { gitlabAnswer } from './gitlab-data';

type Read = Extract<CiFileAnswer, { ok: true }>;

function Checks({ lint, error }: Readonly<{ lint: Read['lint']; error: string | null }>): ReactNode {
  if (!lint) return error ? <Message text={plainText(`GitLab could not check the file: ${error}`)} tone="danger" /> : null;
  const included = lint.includes.map(({ location, type }) => `${location} (${type})`);
  return (
    <>
      <Message text={lint.valid ? 'GitLab says this CI/CD configuration is valid.' : 'GitLab says this CI/CD configuration is not valid.'} tone={lint.valid ? 'ok' : 'danger'} />
      {lint.errors.map((one) => (
        <Message key={one} text={plainText(one)} tone="danger" />
      ))}
      {lint.warnings.map((one) => (
        <Message key={one} text={plainText(one)} tone="warning" />
      ))}
      {lint.includes.length ? <Message text={plainText(`Includes: ${included.join(', ')}`)} /> : null}
    </>
  );
}

function Yaml({ answer, text, focused }: Readonly<{ answer: Read; text: string | null; focused: boolean }>): ReactNode {
  if (text === null) return <Message text={plainText(answer.note ?? 'There is no file to show.')} />;
  return <CodeText content={text} path={answer.path} focused={focused} />;
}

function Shown({ answer, focused }: Readonly<{ answer: Read; focused: boolean }>): ReactNode {
  const [asked, setAsked] = useState(false);
  const merged = answer.lint?.mergedYaml ?? null;
  const showing = asked && merged !== null;
  const which = showing ? 'Merged YAML (v shows the file)' : 'The file (v shows the merged YAML)';
  useKeys(focused && merged !== null, [{ key: 'v', label: 'the other YAML', run: () => setAsked(!asked) }]);
  return (
    <>
      <Message text={joined(answer.path, `at ${answer.ref}`)} tone="text" />
      <Checks lint={answer.lint} error={answer.lintError} />
      {merged === null ? null : <Message text={which} />}
      <Yaml key={String(showing)} answer={answer} text={showing ? merged : answer.text} focused={focused} />
    </>
  );
}

export function CiFile({ repo, focused }: Readonly<{ repo: RepoRef; focused: boolean }>): ReactNode {
  const { dialogs } = useShell();
  // '' is the default branch, which the computer knows.
  const [ref, setRef] = useState('');
  const file = useLoaded(`ci-file ${ref}`, async (link) => gitlabAnswer(await link.request('get-gitlab-ci-file', repo.projectId, repo.folder, withRemote(repo, ref ? { ref } : {}))));
  const read = file.data && 'path' in file.data ? file.data : null;
  const pickRef = async (): Promise<void> => {
    const typed = await dialogs.prompt({ title: 'Branch or tag', label: 'The one whose CI file is read, such as main', verb: 'open', initial: read?.ref ?? ref });
    if (typed?.trim()) setRef(typed.trim());
  };
  useKeys(focused, [
    { key: 'b', label: 'branch or tag', run: () => void pickRef() },
    { key: 'r', label: 'read again', run: file.reload },
  ]);
  return <State of={file}>{() => (read ? <Shown key={read.ref} answer={read} focused={focused} /> : null)}</State>;
}
