// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The list of pipelines: filtered, read again every 30 seconds, more of it a page at a time, each with its menu.
import { useRef, useState, type ReactNode } from 'react';
import { bucketOf, durationText, isActive, pipelineTitle, sourceWords, statusWords } from '@axiboard/shared/gitlab-ci-model';
import type { RepoRef } from '@axiboard/shared/issues-model';
import type { PipelineRow, PipelinesAnswer } from '@axiboard/shared/remote/dto-gitlab';
import type { Link } from '../../link/link';
import { useCopy } from '../../ui/clipboard';
import { useKeys, useLoaded, useShell, type Loaded } from '../../ui/hooks';
import { List, Message, plainText, State, type ListRow } from '../../ui/kit';
import { menu } from '../forges/dialogs';
import { useEvery } from '../forges/hooks';
import { useListed, useMore, type More } from '../forges/more';
import { useReread } from '../forges/pages';
import { withRemote } from '../forges/repo';
import { joined, when } from '../forges/text';
import { gitlabAnswer } from './gitlab-data';
import { filterParams, filterText, NO_FILTERS, pickPipelineFilter, type PipelineFilters } from './pipeline-filters';
import { pipelineLinks, ranOf, useOpenMr } from './pipeline-links';
import { LOOKS } from './pipeline-page';

/** As often as the desktop reads its list. */
const LIST_EVERY_MS = 30_000;

type Listing = Extract<PipelinesAnswer, { ok: true }>;

/** The time a pipeline took: what GitLab says once it is over, the time since it started while it goes. */
function tookText({ status, duration, startedAt, finishedAt }: PipelineRow): string {
  if (duration !== null && !isActive(status)) return durationText(duration);
  if (!startedAt) return 'not started';
  const end = finishedAt ? Date.parse(finishedAt) : Date.now();
  return durationText((end - Date.parse(startedAt)) / 1000);
}

function rowOf(pipeline: PipelineRow): ListRow {
  const { status, source, user, sha, updatedAt, createdAt } = pipeline;
  const by = user && `started by ${user.name}`;
  return { ...LOOKS[bucketOf(status)], title: plainText(pipelineTitle(pipeline)), detail: joined(statusWords(status), ranOf(pipeline), sourceWords(source), by, sha.slice(0, 8), when(updatedAt ?? createdAt), tookText(pipeline)) };
}

async function readPage(link: Link, ref: RepoRef, params: Partial<PipelineFilters> & { page: number }): Promise<Listing> {
  const answer = gitlabAnswer(await link.request('get-gitlab-pipelines', ref.projectId, ref.folder, withRemote(ref, params)));
  return 'items' in answer ? answer : { ok: true, items: [], page: 1, nextPage: null };
}

interface Listed {
  readonly first: Loaded<Listing>;
  readonly more: More<Listing>;
  readonly filters: PipelineFilters;
  readonly setFilters: (filters: PipelineFilters) => void;
}

/** The first page, kept fresh while the list has the keyboard, and the ones asked for after it. */
function usePipelines(repo: RepoRef, focused: boolean): Listed {
  const [filters, setFilters] = useState(NO_FILTERS);
  const named = `${repo.folder} ${repo.remote ?? ''} ${JSON.stringify(filters)}`;
  const first = useLoaded(`pipelines ${named}`, (link) => readPage(link, repo, { page: 1, ...filterParams(filters) }), ['chosen-remote-changed']);
  const more = useMore<Listing>(named);
  useEvery(focused ? LIST_EVERY_MS : false, first.reload, first.loading);
  // Coming back to the list, what was started meanwhile is in it.
  useReread(focused, first.reload);
  return { first, more, filters, setFilters };
}

function useListMenu(repo: RepoRef, onOpen: (id: number) => void): (pipeline: PipelineRow) => void {
  const { dialogs } = useShell();
  const copy = useCopy();
  const openMr = useOpenMr(repo);
  return (pipeline) => void menu(dialogs, pipelineTitle(pipeline), [{ title: 'Open', run: () => onOpen(pipeline.id) }, ...pipelineLinks({ copy, openMr }, pipeline)]);
}

interface PipelinesListProps {
  readonly repo: RepoRef;
  readonly focused: boolean;
  readonly onOpen: (id: number) => void;
  readonly onRun: () => void;
  readonly onManage: () => void;
}

function useListKeys({ repo, focused, onRun, onManage }: PipelinesListProps, listed: Listed, chosen: () => void): void {
  const { dialogs, link } = useShell();
  const { first, more, filters, setFilters } = listed;
  const last = more.pages.at(-1) ?? first.data;
  const again = (): void => {
    more.drop();
    first.reload();
  };
  const next = last?.nextPage;
  const load = next ? [{ key: 'm', label: 'load more', run: () => more.load(() => readPage(link, repo, { page: next, ...filterParams(filters) })) }] : [];
  useKeys(focused, [
    { key: 'n', label: 'run pipeline', run: onRun },
    { key: 'f', label: 'filter', run: () => void pickPipelineFilter({ dialogs, filters, change: setFilters }) },
    { key: 'shift+m', label: 'manage', run: onManage },
    { key: '.', label: 'actions', run: chosen },
    { key: 'r', label: 'read again', run: again },
    ...load,
  ]);
}

export function PipelinesList(props: PipelinesListProps): ReactNode {
  const { repo, focused, onOpen } = props;
  const listed = usePipelines(repo, focused);
  const openMenu = useListMenu(repo, onOpen);
  const items = useListed(
    listed.first.data?.items ?? [],
    listed.more.pages.map((page) => page.items),
  );
  // By its id: the menu is of a pipeline as last read, never of one that left the list.
  const chosen = useRef(0);
  useListKeys(props, listed, () => {
    const row = items.find((one) => one.id === chosen.current);
    if (row) openMenu(row);
  });
  const filtered = filterText(listed.filters);
  return (
    <>
      <Message text={joined('Pipelines', filtered)} tone="text" />
      <State of={listed.first}>
        {() => (
          <List
            items={items}
            keyOf={(one) => String(one.id)}
            row={rowOf}
            focused={focused}
            onSelect={(one) => {
              chosen.current = one.id;
            }}
            onOpen={(one) => onOpen(one.id)}
            onMenu={openMenu}
            filterable
            empty={filtered ? 'No pipeline matches these filters.' : 'No pipelines.'}
          />
        )}
      </State>
    </>
  );
}
