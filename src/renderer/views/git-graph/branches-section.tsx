// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One repository's part of the Git Graph's Branches dropdown: its header while several are shown, and its ticked names.
// With it, what the dropdown keeps on the tab's state. A leaf: it imports no module of the view but for types.
import type { ChangeEvent } from 'react';
import { usePainter } from '../../theme/react';
import { repoColorStyle } from './view-values';
import type { GgView } from './state';
import type { GgState } from './types';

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
  section: GgBranchesSection; tab: string; multi: boolean;
  actions?: GgBranchesMenuActions | null;
  /** The dropdown's draw: its boxes are new at each open, as the selection then is. */
  draw?: number;
  /** What the filter holds (lower case): the rows that do not match are hidden. */
  filter?: string;
}>;

export function GitGraphBranchesSection({ section, tab, multi, actions = null, draw = 0, filter = '' }: SectionProps) {
  const painter = usePainter();
  const rows = section.names.length
    ? section.names.map(name => (
      <label key={name} className="gg-branches-row" data-name={name} style={filter && !name.toLowerCase().includes(filter) ? { display: 'none' } : undefined}>
        <input key={draw} type="checkbox" data-name={name} data-repo={multi ? section.path : undefined} defaultChecked={section.selected.has(name)}
          onChange={actions ? (e: ChangeEvent<HTMLInputElement>) => actions.onTick(section, name, e.currentTarget.checked) : undefined} />{` ${name}`}
      </label>
    ))
    : <div className="gg-empty-row">{`No ${tab}.`}</div>;
  if (!multi) return <>{rows}</>;
  const style = section.color ? painter.style(repoColorStyle(section.color)) : undefined;
  const act = (name: string) => (actions ? () => actions.onSection(section, name) : undefined);
  return (
    <div className="gg-branches-section" data-repo={section.path} style={style}>
      <div className="gg-branches-section-head">
        <span className="gg-branches-section-name" title={section.path}>{section.label}</span>
        <span className="gg-branches-section-actions">
          <button type="button" data-section-act="all" data-repo={section.path} onClick={act('all')}>All</button>
          <button type="button" data-section-act="none" data-repo={section.path} onClick={act('none')}>None</button>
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
