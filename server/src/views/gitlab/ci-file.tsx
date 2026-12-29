// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The CI file at a ref, with GitLab's check of it.
import type { ReactNode } from 'react';
import type { RepoRef } from '@axiboard/shared/issues-model';
import type { CiFileAnswer } from '@axiboard/shared/remote/dto-gitlab';
import { useLoaded } from '../../ui/hooks';
import { CodeText, Message, State } from '../../ui/kit';
import { withRemote } from '../forges/repo';
import { gitlabAnswer } from './gitlab-data';

type Read = Extract<CiFileAnswer, { ok: true }>;

function Checks({ lint, error }: Readonly<{ lint: Read['lint']; error: string | null }>): ReactNode {
  if (!lint) return error ? <Message text={error} tone="danger" /> : null;
  return (
    <>
      <Message text={lint.valid ? 'GitLab finds it valid.' : 'GitLab finds it not valid.'} tone={lint.valid ? 'ok' : 'danger'} />
      {lint.errors.map((one) => (
        <Message key={one} text={one} tone="danger" />
      ))}
      {lint.warnings.map((one) => (
        <Message key={one} text={one} tone="warning" />
      ))}
    </>
  );
}

export function CiFile({ repo, focused }: Readonly<{ repo: RepoRef; focused: boolean }>): ReactNode {
  const file = useLoaded('ci-file', async (link) => gitlabAnswer(await link.request('get-gitlab-ci-file', repo.projectId, repo.folder, withRemote(repo, {}))));
  return (
    <State of={file}>
      {(answer) =>
        'path' in answer ? (
          <>
            <Message text={`${answer.path} · ${answer.ref}`} tone="text" />
            <Checks lint={answer.lint} error={answer.lintError} />
            {answer.text === null ? <Message text={answer.note ?? 'The file could not be read.'} /> : <CodeText content={answer.text} path={answer.path} focused={focused} />}
          </>
        ) : null
      }
    </State>
  );
}
