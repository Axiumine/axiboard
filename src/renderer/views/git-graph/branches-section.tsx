// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One repository's part of the Git Graph's Branches dropdown: its header while several are shown, and its ticked names.
// With it, the dropdown's element and rows of controls, and what it keeps on the tab's state. A leaf: of the view it
// imports only the root's hooks and its sheets' values, and types.
import type { CSSProperties, ChangeEvent, InputEvent, RefObject } from 'react';
import { usePainter } from '../../theme/react';
import { repoColorStyle } from './view-values';
import { gitGraphNotify, useGgDraw, useGitGraphTopic } from './root';
import type { GgState, GgView } from './types';

/** One repository's part of the dropdown. */
export interface GgBranchesSection {
  path: string;
  view: GgView;
  names: string[];
  selected: Set<string>;
  label: string;
  color: string;
}

/** What the dropdown's controls act on besides the tab: its sections, tab and order, and the button it opened under. */
export interface GgBranchesMenuActions {
  /** A tick of a branch (or tag) of `section`. */
  onTick(section: GgBranchesSection, name: string, checked: boolean): void;
  /** All or None of one repository's section. */
  onSection(section: GgBranchesSection, act: string): void;
}

type SectionProps = Readonly<{
  section: GgBranchesSection;
  tab: string;
  multi: boolean;
  actions?: GgBranchesMenuActions | null;
  /** The dropdown's draw: its boxes are new at each open, as the selection then is. */
  draw?: number;
  /** What the filter holds (lower case): the rows that do not match are hidden. */
  filter?: string;
}>;

export function GitGraphBranchesSection({ section, tab, multi, actions = null, draw = 0, filter = '' }: SectionProps) {
  const painter = usePainter();
  const rows = section.names.length ? (
    section.names.map((name) => (
      <label key={name} className="gg-branches-row" data-name={name} style={filter && !name.toLowerCase().includes(filter) ? { display: 'none' } : undefined}>
        <input key={draw} type="checkbox" data-name={name} data-repo={multi ? section.path : undefined} defaultChecked={section.selected.has(name)} onChange={actions ? (e: ChangeEvent<HTMLInputElement>) => actions.onTick(section, name, e.currentTarget.checked) : undefined} />
        {` ${name}`}
      </label>
    ))
  ) : (
    <div className="gg-empty-row">{`No ${tab}.`}</div>
  );
  if (!multi) return <>{rows}</>;
  const style = section.color ? painter.style(repoColorStyle(section.color)) : undefined;
  const act = (name: string) => (actions ? () => actions.onSection(section, name) : undefined);
  return (
    <div className="gg-branches-section" data-repo={section.path} style={style}>
      <div className="gg-branches-section-head">
        <span className="gg-branches-section-name" title={section.path}>
          {section.label}
        </span>
        <span className="gg-branches-section-actions">
          <button type="button" data-section-act="all" data-repo={section.path} onClick={act('all')}>
            All
          </button>
          <button type="button" data-section-act="none" data-repo={section.path} onClick={act('none')}>
            None
          </button>
        </span>
      </div>
      {rows}
    </div>
  );
}

/** What the dropdown and the network actions keep on the tab's state besides its own fields. */
interface GgMenuState {
  branchesMenuOpen?: boolean;
  branchesMenuTab?: string;
  branchesFilter?: string;
  branchesMenuCleanup?: (() => void) | null;
  /** The dropdown element's display and place, as the last open or close left them, in the tab's draw `draw`. */
  branchesMenuDom?: GgMenuDom | null;
}

/** The dropdown's own style: shown or not, and where (fixed under the Branches button). */
export interface GgMenuDom {
  display: 'block' | 'none';
  top: string;
  left: string;
  maxHeight: string;
  draw: number;
}
export type GgMenuHost = GgState & GgMenuState;

/**
 * The dropdown's element (its content is a root of its own, drawn by
 * gitGraphOpenBranchesMenu): hidden when the tab is drawn, shown under the
 * Branches button while open, hidden again (where it was) when it closes.
 */
export function GitGraphBranchesMenuHost({ state }: Readonly<{ state: GgState }>) {
  const ctx = useGgDraw();
  useGitGraphTopic(state, 'branches');
  const dom = (state as GgMenuHost).branchesMenuDom;
  const style: CSSProperties = ctx && dom && dom.draw === ctx.draw ? { display: dom.display, top: dom.top, left: dom.left, maxHeight: dom.maxHeight } : { display: 'none' };
  return <div className="gg-branches-menu" id="gg-branches-menu" style={style}></div>;
}

/** The dropdown's element shown or hidden (where it was), as the tab's draw `draw` holds it. */
export function gitGraphShowBranchesMenu(state: GgState, dom: GgMenuDom): void {
  (state as GgMenuHost).branchesMenuDom = dom;
  gitGraphNotify(state, 'branches');
}

export function gitGraphHideBranchesMenu(state: GgState): void {
  const dom = (state as GgMenuHost).branchesMenuDom;
  if (dom) gitGraphShowBranchesMenu(state, { ...dom, display: 'none' });
}

export function gitGraphCloseBranchesMenu(state: GgState): void {
  const host = state as GgMenuHost;
  host.branchesMenuOpen = false;
  if (host.branchesMenuCleanup) host.branchesMenuCleanup();
  host.branchesMenuCleanup = null;
}

/** What is typed into the filter: kept for the next open, and the rows follow it. */
export function gitGraphTypeBranchesFilter(state: GgState, value: string): void {
  (state as GgMenuHost).branchesFilter = value;
  gitGraphNotify(state, 'branches-filter');
}

/** What the dropdown's rows over the list do: a tab, Show Remote, the order, and the three picks in every section. */
export interface GgBranchesBarActions extends GgBranchesMenuActions {
  onTab: (next: string) => void;
  onShowRemote: (checked: boolean) => void;
  onSort: () => void;
  onBulk: (act: string) => void;
}

type TabsProps = Readonly<{ tab: 'tags' | 'branches'; sortDir: number; multi: boolean; showRemote: boolean; draw: number; actions: GgBranchesBarActions | null }>;

/** The Branches and Tags tabs, with Show Remote and the sort button in their row. */
export function GitGraphBranchesTabs({ tab, sortDir, multi, showRemote, draw, actions }: TabsProps) {
  return (
    <div className="gg-branches-tabs">
      <button type="button" className={`gg-branches-tab ${tab === 'branches' ? 'active' : ''}`.trim()} data-tab="branches" onClick={actions ? () => actions.onTab('branches') : undefined}>
        Branches
      </button>
      <button type="button" className={`gg-branches-tab ${tab === 'tags' ? 'active' : ''}`.trim()} data-tab="tags" onClick={actions ? () => actions.onTab('tags') : undefined}>
        Tags
      </button>
      <label className="gg-checkbox gg-branches-remote" title={multi ? 'Show remote branches in every repository shown' : 'Show remote branches'}>
        <input key={draw} type="checkbox" id="gg-show-remote" defaultChecked={showRemote} onChange={actions ? (e: ChangeEvent<HTMLInputElement>) => actions.onShowRemote(e.currentTarget.checked) : undefined} />
        {' Show Remote'}
      </label>
      <button type="button" className="gg-branches-sort" id="gg-branches-sort" title={sortDir === 1 ? 'Sorted A to Z — click for Z to A' : 'Sorted Z to A — click for A to Z'} onClick={actions ? actions.onSort : undefined}>
        {sortDir === 1 ? 'A→Z' : 'Z→A'}
      </button>
    </div>
  );
}

type SearchProps = Readonly<{ tab: string; filterRef: RefObject<HTMLInputElement | null>; onInput: ((e: InputEvent<HTMLInputElement>) => void) | undefined }>;

/** The filter of the names listed. */
export function GitGraphBranchesSearch({ tab, filterRef, onInput }: SearchProps) {
  return (
    <div className="gg-branches-search">
      <input ref={filterRef} type="text" id="gg-branches-filter" placeholder={`Filter ${tab}…`} onInput={onInput} />
    </div>
  );
}

/** Select All, Deselect All and Invert Selection. */
export function GitGraphBranchesBulk({ actions }: Readonly<{ actions: GgBranchesBarActions | null }>) {
  return (
    <div className="gg-branches-actions">
      <button type="button" data-act="all" onClick={actions ? () => actions.onBulk('all') : undefined}>
        Select All
      </button>
      <button type="button" data-act="none" onClick={actions ? () => actions.onBulk('none') : undefined}>
        Deselect All
      </button>
      <button type="button" data-act="invert" onClick={actions ? () => actions.onBulk('invert') : undefined}>
        Invert Selection
      </button>
    </div>
  );
}
