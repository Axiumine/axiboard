// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// project-lsp-settings.ts — the Language servers section of a project's
// Settings tab (projects-view.js renderSettings calls renderProjectLanguageServers).
// Which of the editor's language servers the project uses (lsp/project-servers.js):
// the ones found in its folders first, each with whether it is installed on
// this computer (and how to install it), and a note when it runs the
// project's own code or is heavy. A switch saves at once; "Detect again"
// looks at the folders again and turns on the servers of new languages.
// The legacy Settings tab (projects-view.js) calls renderProjectLanguageServers,
// which the islands bundle publishes.

import type { LanguageServerRow } from '../../../common/ipc/p3-answers';
import type { WindowApi } from '../../../common/ipc/types';
import { mountLspSection } from './LspServers';
import type { LspSectionState } from './LspServers';
import { alertOnTarget } from '../../ui/overlay-target';
import { textIn } from '../../../common/unknown-values';

/** One language server as lsp/project-servers.js reports it for a project. */
export type ServerRow = LanguageServerRow;
type Esc = (s: string) => string;
// A page of a test may have no list of servers and no switch: those two are asked for before they are called.
type Optional = 'lspProjectServers' | 'getLanguageServers';
const api = (): Omit<WindowApi, Optional> & Partial<Pick<WindowApi, Optional>> => window.api;

/** A detection's counts as text: ".ts 120, .tsx 30". */
function lspFoundText(found: ServerRow['found']): string {
  if (!found) return '';
  return Object.entries(found.extensions || {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([ext, n]) => `${ext} ${n}`)
    .join(', ');
}

/** One server's row. */
function lspServerRowHtml(row: ServerRow, esc: Esc): string {
  const notes: string[] = [];
  if (row.runsProjectCode) notes.push('<span class="ws-lsp-note" title="It runs the project\'s own code when it starts (build scripts, project tools)">runs project code</span>');
  if (row.weight === 'heavy') notes.push('<span class="ws-lsp-note" title="It can take a lot of memory and time on a big project">heavy</span>');
  const where = row.installed
    ? `<span class="mono ws-lsp-cmd" title="${esc(row.path || '')}">${esc(row.command)}</span>`
    : `<span class="ws-lsp-missing">Not installed</span><button type="button" class="ws-ghost ws-ghost--sm ws-lsp-copy" data-install="${esc(row.install)}" title="${esc(row.install)}">Copy install command</button>`;
  const help = row.found ? `Found here: ${esc(lspFoundText(row.found))}` : esc(row.languages.join(', '));
  return `<div class="ws-row ws-lsp-row" data-server="${esc(row.id)}">
    <div class="ws-row-k"><b>${esc(row.label)}</b><span>${help}${notes.length ? ` · ${notes.join(' · ')}` : ''}</span></div>
    <div class="ws-row-v">${where}<label class="ws-check ws-check--switch" title="${row.enabled ? 'On' : 'Off'} for this project"><input type="checkbox" class="ws-switch-input ws-lsp-toggle" data-server="${esc(row.id)}" ${row.enabled ? 'checked' : ''}><span class="ws-switch"></span></label></div>
  </div>`;
}

/** The section's body as HTML text: the servers found in the project, then the others folded away (LspSection draws the same markup; the tests read this one). */
function lspServersHtml(rows: ServerRow[], esc: Esc = (s: unknown) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')) {
  const found = rows.filter((r) => r.found || r.enabled);
  const others = rows.filter((r) => !(r.found || r.enabled));
  const head = found.length ? found.map((r) => lspServerRowHtml(r, esc)).join('') : '<div class="ws-item ws-item--empty">No language found in the project\'s folders yet.</div>';
  const rest = others.length ? `<details class="ws-lsp-others"><summary>Other languages (${others.length})</summary>${others.map((r) => lspServerRowHtml(r, esc)).join('')}</details>` : '';
  return head + rest;
}

type DrawLsp = (state: LspSectionState, off?: boolean) => void;
type DrawRows = (rows: ServerRow[] | { error?: string } | null | undefined, off?: boolean) => void;

/** "Detect again": look at the project's folders again, and draw what is found. */
function wireDetect(detectBtn: HTMLButtonElement, project: { id: string }, draw: DrawLsp, drawRows: DrawRows): void {
  detectBtn.onclick = async () => {
    detectBtn.disabled = true;
    draw({ kind: 'loading' });
    drawRows(
      await api()
        .lspDetect(project.id)
        .catch((err: unknown) => ({ error: textIn(err) })),
    );
    detectBtn.disabled = false;
  };
}

/** Fill `el` with the project's servers (a live React root: LspServers.tsx) and wire `detectBtn`. */
async function renderProjectLanguageServers(project: { id: string }, el: HTMLElement | null, detectBtn?: HTMLButtonElement | null): Promise<void> {
  const list = el && api().lspProjectServers;
  if (!el || !list) return;
  const switchOn = async () => {
    await api().setLanguageServers(true);
    await renderProjectLanguageServers(project, el, detectBtn);
  };
  const draw = (state: LspSectionState, off = false) => {
    mountLspSection(
      el,
      {
        state,
        off,
        onSwitchOn: () => {
          void switchOn();
        },
        onToggle: async (serverId, on) => {
          const result = await api().setProjectLspServer(project.id, serverId, on);
          if (result?.error) {
            alertOnTarget(result.error);
            return true;
          }
          return false;
        },
        onCopy: (install) => {
          void api().writeClipboard(install);
        },
        foundText: lspFoundText,
      },
      ++draws,
    );
  };
  const drawRows = (rows: ServerRow[] | { error?: string } | null | undefined, off = false) => {
    if (!Array.isArray(rows)) draw({ kind: 'error', message: rows?.error || 'Could not read the language servers.' }, off);
    else draw({ kind: 'rows', rows }, off);
  };
  draw({ kind: 'loading' });
  const switched = api().getLanguageServers;
  const on = switched ? await switched().catch(() => true) : true;
  // Switched off for the whole app: say so above the list, which still shows the choices.
  drawRows(await list(project.id).catch((err: unknown) => ({ error: textIn(err) })), !on);
  if (detectBtn) wireDetect(detectBtn, project, draw, drawRows);
}

/** Each draw remounts the section (fresh switches, as the legacy innerHTML gave). */
let draws = 0;

export { lspServersHtml, lspFoundText, renderProjectLanguageServers };
