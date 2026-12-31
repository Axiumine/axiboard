// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Pull Requests tab as one React tree (what project-pull-requests-view.js
// drew into the Git tab's body): the repository tabs, the heading with the
// search box, the Remote choice, the filter, People, Prompt and Refresh
// buttons, the notice line, and the list (list.tsx) with its rows.
//
// Each region draws from what the controller (tab-ctl.ts) holds and repaints
// when the legacy view did: a region keyed by its paint counter makes new
// nodes (typed text, focus and open <details> start over, as when the HTML was
// replaced), and a "touch" draws the same nodes again. Nothing here calls the
// reading or the API: a click calls the controller's `actions`.
import { maybe } from '../../../common/maybe';
import { present } from '../../../common/present';
import { Fragment, useCallback, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactElement } from 'react';
import { pageDeps } from './page-deps';
import { WorkspaceRepoTabs } from '../git-workspace/WorkspaceRepoTabs';
import type { Icons } from './commits-checks-helpers';
import type { Pr } from './tab';
import { PrDetail } from './detail';
import { FactoryPrBanner } from './FactoryPrBanner';
import { PaintStamp } from './paint-stamp';
import { ListLiveProvider, PrError, PrList, PrMultiList, PrRow, PrSearchStatusLine } from './list';
import type { ListLive, RowProps, SearchPart, StatusView } from './list';
import { PR_ICONS, prFilterLabel, prIsDefaultFilter } from './list-helpers';
import { prPeopleLabel } from './search';
import { itemKey, type ListSnap, type PickerSnap, type PrTabCtl } from './tab-ctl';
import { prPeopleOf } from './tab-model';
import { IconSvg, PrNotice, PrRemoteSelect, PrRemotesButton } from './tab-parts';

const icons = (): Icons => maybe(pageDeps.PICONS()) ?? {};
const iconOf = (name: string, size: number): string => icons()[name]?.(size) ?? '';

/** A region's counters: `paint:` makes new nodes, `touch:` draws the same ones again. */
function useChannel(ctl: PrTabCtl, channel: string): number {
  const subscribe = useCallback((listener: () => void) => ctl.subscribe(channel, listener), [ctl, channel]);
  return useSyncExternalStore(subscribe, () => ctl.version(channel));
}

// --- The tab ---

export function PullRequestsTab({ ctl }: Readonly<{ ctl: PrTabCtl }>): ReactElement {
  return (
    <>
      <TabRegion ctl={ctl} />
      <DialogSlot ctl={ctl} />
    </>
  );
}

/** The dialog on screen, if one is: a portal over the window, apart from the regions, so a repaint of the tab leaves it be. */
function DialogSlot({ ctl }: Readonly<{ ctl: PrTabCtl }>): ReactElement | null {
  useChannel(ctl, 'touch:dialog');
  return ctl.dialog ? <Fragment key={ctl.dialog.key}>{ctl.dialog.node}</Fragment> : null;
}

/**
 * The whole tab. A paint of it draws the same nodes again (the picker, the
 * heading, the buttons are markup); what keeps a state of its own that the
 * legacy repaint reset (the search box's text, the filter buttons' menu state,
 * the Remote choice) starts over, keyed by the tab's paint.
 */
function TabRegion({ ctl }: Readonly<{ ctl: PrTabCtl }>): ReactElement {
  const paint = useChannel(ctl, 'paint:tab');
  if (ctl.phase === 'loading') return <Reading />;
  return ctl.phase === 'shell' ? <Shell ctl={ctl} paint={paint} /> : <></>;
}

function Reading(): ReactElement {
  return (
    <div className="git-loading">
      <span className="git-loading-dot"></span>Reading repositories…
    </div>
  );
}

function Picker({ ctl, picker }: Readonly<{ ctl: PrTabCtl; picker: PickerSnap }>): ReactElement | null {
  if (!picker) return null;
  return <WorkspaceRepoTabs projectId={ctl.project.id} view="pulls" repos={picker.repos} selection={picker.selection} multi colors={picker.colors} onOnly={(repo) => ctl.actions.pickOnly(repo)} onToggle={(repo) => ctl.actions.toggleRepo(repo)} />;
}

/** The search box, the Remote choice and the buttons beside the heading. */
function TopActions({ ctl, paint, search }: Readonly<{ ctl: PrTabCtl; paint: number; search: string }>): ReactElement {
  return (
    <div className="pr-top-actions">
      <SearchBox key={`search${paint}`} ctl={ctl} value={search} />
      <span id="pr-remote-slot">
        <RemoteRegion ctl={ctl} tab={paint} />
      </span>
      <div className="pr-filter-wrap">
        <FilterButton key={`filter${paint}`} ctl={ctl} />
      </div>
      <PeopleButton key={`people${paint}`} ctl={ctl} />
      <button type="button" className="ws-btn ws-btn--sm pr-filter-btn" id="pr-prompt" aria-haspopup="menu" title="Copy a prompt about the pull requests shown" onClick={(event) => ctl.actions.openPrompt(event.currentTarget)}>
        <IconSvg svg={PR_ICONS.prompt(12)} />
        <span>Prompt</span>
        <IconSvg svg={iconOf('chevronDown', 10)} />
      </button>
      <button type="button" className="ws-btn ws-btn--sm ws-btn--icon" id="pr-refresh" title="Refresh" onClick={() => ctl.actions.refresh()}>
        <IconSvg svg={iconOf('refresh', 13)} />
      </button>
      <button type="button" className="ws-btn ws-btn--sm ws-btn--primary" id="pr-new" title="Open a pull request from one branch into another" onClick={() => ctl.actions.openNew()}>
        New pull request
      </button>
    </div>
  );
}

function Shell({ ctl, paint }: Readonly<{ ctl: PrTabCtl; paint: number }>): ReactElement | null {
  const shell = ctl.shell;
  if (!shell) return null;
  if (shell.kind === 'empty') {
    return (
      <div className="git-empty-state">
        <div className="git-empty-title">No folders attached</div>
        <div>Attach a repository to this project to see its pull requests here.</div>
      </div>
    );
  }
  if (shell.kind === 'norepo') {
    return (
      <div className="git-tab-shell pr-shell">
        <Picker ctl={ctl} picker={shell.picker} />
        <div className="git-empty-state">
          <div className="git-empty-title">Not a Git repository</div>
          <div>{shell.repo.path}</div>
        </div>
      </div>
    );
  }
  return (
    <div className="git-tab-shell pr-shell">
      <Picker ctl={ctl} picker={shell.picker} />
      <div className="git-tab-top">
        <div className="pr-heading">
          <div className="git-tab-title">Pull Requests</div>
          <Summary ctl={ctl} title={shell.summaryTitle} />
        </div>
        <TopActions ctl={ctl} paint={paint} search={shell.search} />
      </div>
      <div id="pr-notice">
        <NoticeRegion ctl={ctl} />
      </div>
      <div className="pr-list" id="pr-list">
        <ListRegion ctl={ctl} />
      </div>
    </div>
  );
}

// --- The heading and its buttons (changed in place) ---

function Summary({ ctl, title }: Readonly<{ ctl: PrTabCtl; title: string }>): ReactElement {
  useChannel(ctl, 'touch:live');
  return (
    <div className="git-tab-path" id="pr-summary" title={title}>
      {ctl.summary}
    </div>
  );
}

function FilterButton({ ctl }: Readonly<{ ctl: PrTabCtl }>): ReactElement {
  useChannel(ctl, 'touch:live');
  const { filter } = ctl.state;
  return (
    <button type="button" className={`ws-btn ws-btn--sm pr-filter-btn${prIsDefaultFilter(filter) ? '' : ' is-on'}`} id="pr-filter" aria-haspopup="true" aria-expanded="false" title="Which pull requests to show" onClick={(event) => ctl.actions.openFilter(event.currentTarget)}>
      <IconSvg svg={PR_ICONS.filter(12)} />
      <span id="pr-filter-label">{prFilterLabel(filter)}</span>
      <IconSvg svg={iconOf('chevronDown', 10)} />
    </button>
  );
}

function PeopleButton({ ctl }: Readonly<{ ctl: PrTabCtl }>): ReactElement {
  useChannel(ctl, 'touch:live');
  const people = prPeopleOf(ctl.state);
  return (
    <button type="button" className={`ws-btn ws-btn--sm pr-filter-btn${people.length ? ' is-on' : ''}`} id="pr-people" aria-haspopup="true" aria-expanded="false" title="Whose pull requests to show, by their author" onClick={(event) => ctl.actions.openPeople(event.currentTarget)}>
      <IconSvg svg={PR_ICONS.people(12)} />
      <span id="pr-people-label">{prPeopleLabel(people)}</span>
      <IconSvg svg={iconOf('chevronDown', 10)} />
    </button>
  );
}

/** The search box: the list follows the text a moment after typing stops, at once on Enter; Escape empties it. */
function SearchBox({ ctl, value }: Readonly<{ ctl: PrTabCtl; value: string }>): ReactElement {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const field = useRef<HTMLInputElement | null>(null);
  const apply = (input: HTMLInputElement): void => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    ctl.actions.search(input.value);
  };
  // The field's own clear button says so with an event React has no prop for.
  useLayoutEffect(() => {
    // React sets a ref before it runs the layout effects.
    const input = present(field.current, 'search field');
    const onSearch = (): void => apply(input);
    input.addEventListener('search', onSearch);
    return () => input.removeEventListener('search', onSearch);
  });
  return (
    <label className="pr-search" title="Words in a title, a description or a comment, or in a changed file's path, never in the code. A word with * or ? is a pattern for the files: *.sql finds the pull requests that change a .sql file.">
      <IconSvg svg={iconOf('search', 12)} />
      <input
        type="search"
        id="pr-search"
        placeholder="Search titles, comments, files"
        autoComplete="off"
        spellCheck={false}
        aria-label="Search pull requests"
        defaultValue={value}
        ref={field}
        onInput={(event) => {
          const input = event.currentTarget;
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => apply(input), 200);
        }}
        onKeyDown={(event) => {
          const input = event.currentTarget;
          if (event.key === 'Enter') {
            event.preventDefault();
            apply(input);
          } else if (event.key === 'Escape' && input.value) {
            event.preventDefault();
            event.stopPropagation();
            input.value = '';
            apply(input);
          }
        }}
      />
    </label>
  );
}

/** The Remote choice of one repository (a combo), or of several (a menu): painted again with the list. */
function RemoteRegion({ ctl, tab }: Readonly<{ ctl: PrTabCtl; tab: number }>): ReactElement {
  const paint = useChannel(ctl, 'paint:remote');
  // The combo's chosen value is its own until the choice is painted again.
  return (
    <Fragment key={`${tab}.${paint}`}>
      <RemoteChoice ctl={ctl} />
    </Fragment>
  );
}

function RemoteChoice({ ctl }: Readonly<{ ctl: PrTabCtl }>): ReactElement | null {
  const choice = ctl.actions.remoteChoice();
  if (!choice) return null;
  if (choice.kind === 'multi') return <PrRemotesButton entries={choice.entries} icons={icons()} onClick={(button) => ctl.actions.openRemotes(button)} />;
  return <PrRemoteSelect data={choice.data} onPick={(remote) => ctl.actions.pickRemote(choice.path, remote)} />;
}

function NoticeRegion({ ctl }: Readonly<{ ctl: PrTabCtl }>): ReactElement {
  useChannel(ctl, 'paint:notice');
  return <PrNotice notice={ctl.state.notice} icons={icons()} onClose={() => ctl.actions.closeNotice()} />;
}

// --- The list ---

function ListRegion({ ctl }: Readonly<{ ctl: PrTabCtl }>): ReactElement {
  // A paint of the list draws the rows again over the same nodes (each row says what starts over in it: LiveRow).
  useChannel(ctl, 'paint:list');
  return ctl.list ? <ListBody ctl={ctl} snap={ctl.list} /> : <></>;
}

function ListBody({ ctl, snap }: Readonly<{ ctl: PrTabCtl; snap: ListSnap }>): ReactElement {
  const [live] = useState<ListLive>(() => ({
    renderRow: (spec, repoPath) => <LiveRow key={itemKey(repoPath, spec.pr.number)} ctl={ctl} spec={spec} repoPath={repoPath} />,
    pageMore: () => ctl.actions.pageMore(),
    pageRetry: (index) => ctl.actions.pageRetry(index),
    retry: (index) => ctl.actions.retry(index),
    textsRetry: () => ctl.actions.textsRetry(),
    renderStatus: (view, parts) => <StatusRegion ctl={ctl} view={view} parts={parts} />,
  }));
  let body: ReactElement;
  if (snap.kind === 'loading')
    body = (
      <div className="git-loading">
        <span className="git-loading-dot"></span>Reading pull requests…
      </div>
    );
  else if (snap.kind === 'error') body = <PrError data={snap.data} />;
  else if (snap.kind === 'single') {
    body = <PrList data={snap.data} filter={ctl.state.filter} now={snap.now} view={snap.view} deps={snap.deps} repoPath={snap.repoPath} />;
  } else body = <PrMultiList entries={snap.entries} merged={snap.merged} state={ctl.state} now={snap.now} deps={snap.deps} />;
  return <ListLiveProvider live={live}>{body}</ListLiveProvider>;
}

/** The search's line, a region of its own: when texts come only it is painted again. */
function StatusRegion({ ctl, view, parts }: Readonly<{ ctl: PrTabCtl; view: StatusView; parts: readonly SearchPart[] }>): ReactElement {
  const paint = useChannel(ctl, 'paint:status');
  const snap = paint > 0 && ctl.statusSnap ? ctl.statusSnap : { view, parts };
  return <PrSearchStatusLine view={snap.view} parts={snap.parts} />;
}

/**
 * A row, a region of its own: painted again alone (its title edited), with the
 * list, or drawn again in place (it opens and closes). Its nodes are the same
 * ones through all of those; a paint (the stamp: the list's and the row's
 * counters) gives what it is made of and starts over what has a state of its own
 * (the address's check, the title field, what is under it).
 */
function LiveRow({ ctl, spec, repoPath }: Readonly<{ ctl: PrTabCtl; spec: RowProps; repoPath: string }>): ReactElement {
  const key = itemKey(repoPath, spec.pr.number);
  const paint = useChannel(ctl, `paint:item:${key}`);
  const listed = useChannel(ctl, 'paint:list');
  useChannel(ctl, `touch:item:${key}`);
  const stamp = `${listed}.${paint}`;
  // What the row is made of is what it was when it was painted; only its opening is read now.
  /* eslint-disable react-hooks/exhaustive-deps -- the stamp says when the row is painted again, and nothing else may change it */
  const frozen = useMemo<RowProps>(() => ctl.rowOverrides.get(key) ?? spec, [stamp]);
  const pr: Pr = frozen.pr;
  const live = useMemo(() => ctl.actions.rowLive(repoPath, pr), [frozen]);
  /* eslint-enable react-hooks/exhaustive-deps */
  const open = ctl.actions.dataOf(repoPath).expanded.has(frozen.pr.number);
  // What is under an open row is the detail's tree, drawn again each time the row is painted.
  const detail = open ? (
    <>
      <FactoryPrBanner projectId={ctl.project.id} repoPath={repoPath} pr={pr} />
      <PrDetail project={ctl.project} state={ctl.state} repoPath={repoPath} pr={pr} stamp={stamp} />
    </>
  ) : null;
  return (
    <PaintStamp stamp={stamp}>
      <PrRow {...frozen} expanded={open} live={live} detail={detail} />
    </PaintStamp>
  );
}
