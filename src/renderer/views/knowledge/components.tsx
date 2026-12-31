// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The small pieces the Node Knowledge tab's pages share (legacy project-knowledge-view.js
// helpers: the notice, the worktree and project tags, the busy dot, the tables and
// bars), as React components.
import type { ReactNode } from 'react';
import * as KnowledgeModel from '../../../../shared/src/knowledge-model';
import { isList } from '../../../common/unknown-values';
import { SvgIcon } from '../worktrees/SvgIcon';
import { KN_ICONS } from './icons';
import { knNumber, knProjectTitle, knWorktreeTitle } from './state';
import type { KnFolderRow } from './state';

export type KnIconName = keyof typeof KN_ICONS;

/** An icon of the page (legacy PICONS.name(size)) as elements. */
export function KnIcon({ name, size }: Readonly<{ name: KnIconName; size?: number }>) {
  return <SvgIcon html={KN_ICONS[name](size)} />;
}

/** An option that carries the `selected` attribute when it is the one chosen, as the legacy markup did. */
export function KnOption({ value, label, selected }: Readonly<{ value: string; label: string; selected: boolean }>) {
  return (
    <option
      value={value}
      ref={(el) => {
        if (el) {
          if (selected) el.setAttribute('selected', '');
          else el.removeAttribute('selected');
        }
      }}
    >
      {label}
    </option>
  );
}

export function KnBusy() {
  return <span className="kn-busy" aria-hidden="true" />;
}

export function KnWorktreeTag({ folder }: { folder: KnFolderRow | null | undefined }) {
  return folder && folder.mode === 'worktree' ? (
    <span className="kn-label kn-label--muted" title={knWorktreeTitle(folder)}>
      worktree
    </span>
  ) : null;
}

export function KnProjectTag({ folder }: { folder: KnFolderRow | null | undefined }) {
  return folder && folder.mode === 'project' ? (
    <span className="kn-label kn-label--muted" title={knProjectTitle(folder)}>
      project folder
    </span>
  ) : null;
}

/** A page's notice: a title, a text and the actions under them (legacy knNoticeHtml). */
export function KnNotice({ title, text, actions }: Readonly<{ title: string; text?: string; actions?: ReactNode }>) {
  return (
    <div className="kn-notice">
      <div className="kn-notice-title">{title}</div>
      {text ? <div className="kn-notice-text">{text}</div> : null}
      {actions ? <div className="kn-notice-actions">{actions}</div> : null}
    </div>
  );
}

const KN_COLUMN_LABELS: Record<string, string> = { qn: 'symbol', fan_in: 'called by', fan_out: 'calls out', top_nodes: 'main symbols' };

export interface KnTableOptions {
  qnColumn?: string | null;
  fileColumn?: string | null;
  max?: number;
  /** A row's click (legacy: wired by the Overview after the markup, by data-kn-row). */
  onRow?: (row: Record<string, unknown>, index: number) => void;
}

/** A cell's text: a list's items one after the other. */
const listedText = (v: unknown): string => KnowledgeModel.cellText(isList(v) ? v.join(', ') : v);

/** A table of rows of objects (legacy knTableHtml). */
export function KnTable({ columns, rows, qnColumn = null, fileColumn = null, max = 50, onRow }: { columns: string[]; rows: Record<string, unknown>[] } & KnTableOptions) {
  if (!rows.length) return <div className="ws-card-text muted">None</div>;
  const linked = !!(qnColumn || fileColumn);
  return (
    <>
      <div className="kn-table-wrap">
        <table className="kn-table">
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c}>{KN_COLUMN_LABELS[c] || c.replace(/_/g, ' ')}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, max).map((row, i) => (
              <tr key={i} className={linked ? 'kn-row-link' : undefined} data-kn-row={linked ? String(i) : undefined} onClick={linked && onRow ? () => onRow(row, i) : undefined}>
                {columns.map((c) => {
                  const v = row[c];
                  const text = c === qnColumn ? KnowledgeModel.shortName(v) : listedText(v);
                  return (
                    <td key={c} title={c === qnColumn ? String(v) : undefined}>
                      {text}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > max ? <div className="ws-card-text muted">{`${knNumber(rows.length - max)} more`}</div> : null}
    </>
  );
}

/** Bars by a value (legacy knBarsHtml). */
export function KnBars({ rows, labelKey, valueKey }: Readonly<{ rows: Record<string, unknown>[]; labelKey: string; valueKey: string }>) {
  const max = Math.max(1, ...rows.map((r) => Number(r[valueKey]) || 0));
  return (
    <div className="kn-bars">
      {rows.slice(0, 12).map((r, i) => {
        const value = Number(r[valueKey]) || 0;
        return (
          <div className="kn-bar-row" key={i}>
            <span className="kn-bar-label">{String(r[labelKey])}</span>
            <span className="kn-bar">
              <span className="kn-bar-fill" style={{ width: `${Math.max(2, Math.round((value / max) * 100))}%` }} />
            </span>
            <span className="kn-bar-value">{knNumber(value)}</span>
          </div>
        );
      })}
    </div>
  );
}
