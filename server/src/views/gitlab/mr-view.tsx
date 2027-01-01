// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// GitLab's merge requests of a project's repository: the list, a new one, a merge request's page and what it leads to.
import { useState, type ReactNode } from 'react';
import type { MrFile } from '@axiboard/shared/remote/dto-gitlab';
import type { Overlaps } from '../../../../src/common/pr-overlap';
import type { ViewProps, ViewTarget } from '../../ui/contract';
import { DiffView } from '../../ui/kit';
import { takeOrder } from '../../ui/orders';
import { AllDiffs, wholeDiff } from '../forges/all-diffs';
import type { Conflicted } from '../forges/conflict-state';
import { ConflictsPage } from '../forges/conflicts';
import { OverlapPage } from '../forges/overlap';
import { usePages, type Pages } from '../forges/hooks';
import { PageStack } from '../forges/pages';
import { Pinned, RepoGate, type Repo } from '../forges/repo';
import { JobPage } from './job-page';
import { MrList } from './mr-list';
import type { NewFrom } from './mr-new-model';
import { NewMrPage } from './mr-new-page';
import { MrPage, type MrPlaces } from './mr-page';
import { diffFiles, FilePage } from './mr-parts';
import { PipelinePage } from './pipeline-page';

type Page =
  | { readonly name: 'list' }
  | { readonly name: 'new'; readonly from?: NewFrom | undefined; readonly remote?: string | undefined }
  | { readonly name: 'mr'; readonly iid: number }
  | { readonly name: 'file'; readonly files: readonly MrFile[]; readonly at: number }
  | { readonly name: 'all'; readonly files: readonly MrFile[] }
  | { readonly name: 'text'; readonly diff: string }
  | { readonly name: 'conflicts'; readonly asked: Conflicted }
  | { readonly name: 'overlap'; readonly found: Overlaps }
  | { readonly name: 'pipeline'; readonly id: number }
  | { readonly name: 'job'; readonly jobId: number };

interface ShownProps {
  readonly page: Page;
  readonly repo: Repo;
  readonly focused: boolean;
  readonly pages: Pages<Page>;
  /** Counts up each time a merge request was made: the list is read again. */
  readonly made: number;
  readonly onMade: () => void;
}

const placesOf = (pages: Pages<Page>): MrPlaces => ({
  file: (file, files) => pages.open({ name: 'file', files, at: files.indexOf(file) }),
  all: (files) => pages.open({ name: 'all', files }),
  pipeline: (id) => pages.open({ name: 'pipeline', id }),
  conflicts: (asked) => pages.open({ name: 'conflicts', asked }),
  overlap: (found) => pages.open({ name: 'overlap', found }),
});

/** The differences of a merge request: one file, every file, and every file as one text. */
function Differences({ page, focused, pages }: Readonly<{ page: Extract<Page, { name: 'file' | 'all' | 'text' }>; focused: boolean; pages: Pages<Page> }>): ReactNode {
  if (page.name === 'file') return <FilePage files={page.files} at={page.at} focused={focused} onFile={(at) => pages.swap({ ...page, at })} />;
  if (page.name === 'text') return <DiffView diff={page.diff} focused={focused} />;
  const files = diffFiles(page.files);
  return <AllDiffs files={files} focused={focused} onText={() => pages.open({ name: 'text', diff: wholeDiff(files) })} />;
}

/** The pages above the list: a new merge request, one of them, and what hangs from it. */
function Above({ page, repo, focused, pages, onMade }: Omit<ShownProps, 'made' | 'page'> & { page: Exclude<Page, { name: 'list' | 'file' | 'all' | 'text' }> }): ReactNode {
  const places = placesOf(pages);
  const open = (iid: number): void => pages.swap({ name: 'mr', iid });
  switch (page.name) {
    case 'new':
      // The form keeps the remote it was opened with: what was chosen in it is of that project.
      return (
        <Pinned of={page.remote ? { ...repo.pinned, remote: page.remote } : repo.pinned}>
          {(at) => (
            <NewMrPage
              repo={at}
              from={page.from}
              focused={focused}
              onMade={(iid, shown) => {
                onMade();
                // Left while it was being made: nothing on screen is replaced.
                if (!shown) return;
                // The new one opens in place of the form; with no number GitLab gave, the list shows it.
                if (iid) open(iid);
                else pages.back();
              }}
            />
          )}
        </Pinned>
      );
    case 'mr':
      return <Pinned of={repo.pinned}>{(at) => <MrPage repo={at} iid={page.iid} focused={focused} places={places} />}</Pinned>;
    case 'conflicts':
      return <ConflictsPage asked={page.asked} focused={focused} />;
    case 'overlap':
      return <OverlapPage found={page.found} forge="gitlab" focused={focused} onOpen={(iid) => pages.open({ name: 'mr', iid })} />;
    case 'pipeline':
      return <PipelinePage repo={repo.ref} id={page.id} focused={focused} onJob={(jobId) => pages.open({ name: 'job', jobId })} onPipeline={places.pipeline} onGone={pages.back} />;
    default:
      return <JobPage repo={repo.ref} jobId={page.jobId} focused={focused} onJob={(jobId) => pages.swap({ name: 'job', jobId })} />;
  }
}

function Shown({ page, repo, focused, pages, made, onMade }: ShownProps): ReactNode {
  if (page.name === 'list') return <MrList repo={repo} focused={focused} changed={made} onOpen={(iid) => pages.open({ name: 'mr', iid })} onNew={() => pages.open({ name: 'new' })} />;
  if (page.name === 'file' || page.name === 'all' || page.name === 'text') return <Differences page={page} focused={focused} pages={pages} />;
  return <Above page={page} repo={repo} focused={focused} pages={pages} onMade={onMade} />;
}

/** The new merge request asked for: of the branch `head`, into `base`, on the remote `remote`, when those are named. */
function newPage(focusOn: ViewTarget['focusOn']): Page {
  const source = focusOn?.['head'];
  return { name: 'new', from: source ? { source, target: focusOn['base'] } : undefined, remote: focusOn?.['remote'] };
}

/** The pages the view opens with: the list, and what was asked for over it. A new one is asked for once. */
function firstPages({ focusOn }: ViewTarget): readonly Page[] {
  const list: Page = { name: 'list' };
  const iid = Number(focusOn?.['iid'] ?? 0);
  if (iid) return [list, { name: 'mr', iid }];
  return takeOrder(focusOn, 'new') ? [list, newPage(focusOn)] : [list];
}

function MergeRequests({ repo, target, focused }: Readonly<{ repo: Repo; target: ViewTarget; focused: boolean }>): ReactNode {
  const pages = usePages<Page>(() => firstPages(target), focused);
  const [made, setMade] = useState(0);
  return (
    <PageStack pages={pages} focused={focused}>
      {(page, live) => <Shown page={page} repo={repo} focused={live} pages={pages} made={made} onMade={() => setMade((was) => was + 1)} />}
    </PageStack>
  );
}

/** A view that is asked to show something else starts over with it. */
export function MergeRequestsView({ target, focused }: ViewProps): ReactNode {
  return (
    <RepoGate key={JSON.stringify(target)} target={target} focused={focused} service="gitlab">
      {(repo) => <MergeRequests repo={repo} target={target} focused={focused} />}
    </RepoGate>
  );
}
