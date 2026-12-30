// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The annotations of a run's or a job's page, by job.
import type * as React from 'react';
import { present } from '../../../../common/present';
import { ACT_ICONS } from './icons';
import { plural } from './format';
import type { Annotation, AnnotationEntry, JobInfo } from './types';
import type { OnAct } from './on-act';

const LEVEL_WORDS: Record<string, [string, string]> = { failure: ['error', 'errors'], warning: ['warning', 'warnings'], notice: ['notice', 'notices'] };

const LEVEL_ICONS: Record<string, (s?: number) => React.ReactElement> = { failure: ACT_ICONS.failure, warning: ACT_ICONS.action, notice: ACT_ICONS.info };

interface Group {
  job: JobInfo;
  items: Annotation[];
  more: number;
}

/** A job's annotations, and how many more of them GitHub has; null when it has none. */
function annotationGroup(job: JobInfo, entry: AnnotationEntry | undefined): Group | null {
  const items = Array.isArray(entry) ? entry : entry?.items;
  if (!items || !items.length) return null;
  const total = !Array.isArray(entry) ? entry?.total : undefined;
  return { job, items, more: total && total > items.length ? total - items.length : 0 };
}

/** The jobs that have annotations. */
function annotationGroups(byJob: Record<string, AnnotationEntry> | undefined, jobs: JobInfo[] | undefined): Group[] {
  const groups: Group[] = [];
  for (const job of jobs || []) {
    const group = annotationGroup(job, byJob && byJob[job.id]);
    if (group) groups.push(group);
  }
  return groups;
}

/** "2 errors and 1 warning". */
function countWords(groups: Group[]): string {
  const counts: Record<string, number> = { failure: 0, warning: 0, notice: 0 };
  for (const { items } of groups) for (const a of items) counts[a.level] = (counts[a.level] || 0) + 1;
  return Object.entries(counts)
    .filter(([, n]) => n)
    .map(([level, n]) => `${n} ${present(LEVEL_WORDS[level], 'annotation level')[n === 1 ? 0 : 1]}`)
    .join(' and ');
}

function AnnotationRow({ a, job, sha, onAct }: Readonly<{ a: Annotation; job: JobInfo; sha: string; onAct: OnAct }>): React.ReactElement {
  return (
    <div className={`act-ann act-ann--${a.level}`}>
      <span className="act-ann-icon">{present(LEVEL_ICONS[a.level], 'annotation level')(13)}</span>
      <div className="act-ann-body">
        <div className="act-ann-title">
          <button type="button" className="act-link" data-act="open-job" data-id={job.id} onClick={onAct}>
            {job.name}
          </button>
          {a.title ? ` · ${a.title}` : ''}
        </div>
        <div className="act-ann-msg">{a.message}</div>
        {a.path && a.path !== '.github' ? (
          <button type="button" className="act-link act-mono" data-act="open-annotation" data-path={a.path} data-line={a.startLine || ''} data-sha={sha} onClick={onAct}>
            {a.path}
            {a.startLine ? `#L${a.startLine}` : ''}
          </button>
        ) : null}
      </div>
    </div>
  );
}

interface AnnotationsProps {
  byJob: Record<string, AnnotationEntry> | undefined;
  jobs: JobInfo[] | undefined;
  sha?: string | undefined;
  title?: string;
  onAct: OnAct;
}

export function Annotations({ byJob, jobs, sha = '', title = 'Annotations', onAct }: Readonly<AnnotationsProps>): React.ReactElement | null {
  const groups = annotationGroups(byJob, jobs);
  if (!groups.length) return null;
  return (
    <div className="act-section act-annotations">
      <div className="act-section-head">
        <h3>{title}</h3>
        <span className="act-subtle">{countWords(groups)}</span>
      </div>
      {groups.map((g) => (
        <div key={g.job.id} className="act-ann-group">
          {g.items.map((a, i) => (
            <AnnotationRow key={i} a={a} job={g.job} sha={sha} onAct={onAct} />
          ))}
          {g.more ? <div className="act-subtle">{plural(g.more, 'more annotation')} on GitHub</div> : null}
        </div>
      ))}
    </div>
  );
}
