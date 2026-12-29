// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The widgets no common shape can draw, as rows: quick actions, tracks, the latest commits and the added files.
import { dropText } from '@axiboard/shared/overview/added-files';
import type { SourceAnswer } from '@axiboard/shared/overview/sources';
import type { Action, IconName, Row } from '@axiboard/shared/overview/types';
import { agoText } from '@axiboard/shared/overview/when';
import type { WidgetInput } from '@axiboard/shared/overview/widget';
import type { RemoteMethod } from '@axiboard/shared/remote/contract';

type Sources = WidgetInput['sources'];

export interface OwnAsked {
  readonly sources: Sources;
  readonly now: number;
  readonly has: (method: RemoteMethod) => boolean;
}

/** The value of a source, the last one read when it could not be read again. */
function valueOf<T>(answer: SourceAnswer<T> | undefined): T | undefined {
  if (answer?.state === 'ready') return answer.value;
  return answer?.state === 'error' ? answer.last?.value : undefined;
}

const row = (key: string, icon: IconName, text: string, more: Partial<Row> = {}): Row => ({ key, icon, text, ...more });

const QUICK: readonly { needs: RemoteMethod; icon: IconName; text: string; action: Action }[] = [
  { needs: 'launch-session', icon: 'session', text: 'New session', action: { op: 'new-session' } },
  { needs: 'apply-plan-ops', icon: 'todo', text: 'Add todo', action: { op: 'add-todo', text: '' } },
  { needs: 'run-git-graph-action', icon: 'commit', text: 'Commit…', action: { op: 'commit' } },
  { needs: 'get-project-forges', icon: 'pull', text: 'Pull request…', action: { op: 'new-pull-request' } },
  { needs: 'start-task', icon: 'play', text: 'Run task…', action: { op: 'pick-task' } },
];

const quickRows = ({ has }: OwnAsked): Row[] => QUICK.filter(({ needs }) => has(needs)).map(({ icon, text, action }) => row(text, icon, text, { open: action }));

/** The latest sessions of the project, each under the name of its track. */
function trackRows({ sources, now }: OwnAsked): Row[] {
  const tree = valueOf(sources.tree);
  if (!tree) return [];
  const tracks = [...new Set(tree.recent.map((item) => item.track ?? 'General'))];
  return tracks.flatMap((track) => [
    row(`track:${track}`, 'folder', track, { isHeading: true }),
    ...tree.recent.filter((item) => (item.track ?? 'General') === track).map((item) => row(item.sessionId, 'session', item.title, { meta: agoText(item.at ?? NaN, now), open: { op: 'open-session', id: item.sessionId, title: item.title } })),
  ]);
}

function graphRows({ sources, now }: OwnAsked): Row[] {
  const parts = (valueOf(sources.graph)?.parts ?? []).filter(({ items }) => items.length > 0);
  return parts.flatMap((part) => [
    ...(parts.length > 1 ? [row(`repo:${part.key}`, 'folder', part.name, { isHeading: true })] : []),
    ...part.items.map((commit) => {
      const refs = commit.refs.map(({ name }) => name).join(' ');
      return row(`${part.key}:${commit.hash}`, 'commit', `${commit.hash.slice(0, 7)} ${commit.subject}`, {
        state: refs,
        meta: [commit.author, agoText(commit.at, now)].filter(Boolean).join(' · '),
        open: { op: 'open-commit', vcs: 'git', repoPath: part.repoPath, hash: commit.hash },
      });
    }),
  ]);
}

function addedRows({ sources, now }: OwnAsked): Row[] {
  const added = valueOf(sources.added);
  if (!added) return [];
  if (!added.files.length) return [row('none', 'file', dropText(added.total))];
  return added.files.map((file) => row(file.path, 'file', file.path.slice(file.path.lastIndexOf('/') + 1), { meta: agoText(file.at, now), open: { op: 'open-file', path: file.path } }));
}

const OWN: Partial<Record<string, (asked: OwnAsked) => Row[]>> = {
  actions: quickRows,
  tracks: trackRows,
  graph: graphRows,
  added: addedRows,
  quicktodo: ({ has }) => (has('apply-plan-ops') ? [row('write', 'todo', 'Add a todo', { open: { op: 'add-todo', text: '' } })] : []),
};

export const ownRows = (id: string, asked: OwnAsked): Row[] => OWN[id]?.(asked) ?? [];
