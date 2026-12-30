// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Language servers section of a project's Settings tab as React: what
// renderProjectLanguageServers (project-lsp-settings.ts) mounts into the
// section's element. The same markup lspServersHtml writes as text (the tests
// compare both): the servers found first, the others folded under "Other
// languages", the note when language servers are off for the whole app.
import { useState } from 'react';
import type { ChangeEvent, ReactElement } from 'react';
import { mountIsland } from '../../app/mount';
import type { ServerRow } from './project-lsp-settings';

export type LspSectionState = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'rows'; rows: ServerRow[] };

export interface LspSectionProps {
  state: LspSectionState;
  /** The "switched off for the whole app" note above the list. */
  off: boolean;
  onSwitchOn: () => void;
  /** Save a switch; true when it failed (the switch goes back). */
  onToggle: (serverId: string, on: boolean) => Promise<boolean>;
  onCopy: (install: string) => void;
  /** Counts as text (lspFoundText). */
  foundText: (found: ServerRow['found']) => string;
}

function Empty({ text }: Readonly<{ text: string }>) {
  return <div className="ws-item ws-item--empty">{text}</div>;
}

function CopyButton({ install, onCopy }: Readonly<{ install: string; onCopy: (install: string) => void }>) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="ws-ghost ws-ghost--sm ws-lsp-copy"
      data-install={install}
      title={install}
      onClick={() => {
        onCopy(install);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? 'Copied' : 'Copy install command'}
    </button>
  );
}

function ServerRowView({ row, props }: Readonly<{ row: ServerRow; props: LspSectionProps }>) {
  const notes: ReactElement[] = [];
  if (row.runsProjectCode)
    notes.push(
      <span key="code" className="ws-lsp-note" title="It runs the project's own code when it starts (build scripts, project tools)">
        runs project code
      </span>,
    );
  if (row.weight === 'heavy')
    notes.push(
      <span key="heavy" className="ws-lsp-note" title="It can take a lot of memory and time on a big project">
        heavy
      </span>,
    );
  const help = row.found ? `Found here: ${props.foundText(row.found)}` : row.languages.join(', ');
  // The switch goes back when saving it failed.
  const save = async (input: HTMLInputElement) => {
    if (await props.onToggle(row.id, input.checked)) input.checked = !input.checked;
  };
  const onChange = (event: ChangeEvent<HTMLInputElement>) => {
    void save(event.currentTarget);
  };
  return (
    <div className="ws-row ws-lsp-row" data-server={row.id}>
      <div className="ws-row-k">
        <b>{row.label}</b>
        <span>
          {`${help}${notes.length ? ' · ' : ''}`}
          {notes.flatMap((note, i) => (i ? [' · ', note] : [note]))}
        </span>
      </div>
      <div className="ws-row-v">
        {row.installed ? (
          <span className="mono ws-lsp-cmd" title={row.path || ''}>
            {row.command}
          </span>
        ) : (
          <>
            <span className="ws-lsp-missing">Not installed</span>
            <CopyButton install={row.install} onCopy={props.onCopy} />
          </>
        )}
        <label className="ws-check ws-check--switch" title={`${row.enabled ? 'On' : 'Off'} for this project`}>
          <input type="checkbox" className="ws-switch-input ws-lsp-toggle" data-server={row.id} defaultChecked={row.enabled} onChange={onChange} />
          <span className="ws-switch" />
        </label>
      </div>
    </div>
  );
}

export function LspSection(props: Readonly<LspSectionProps>) {
  const { state } = props;
  const note = props.off ? (
    <div className="ws-item ws-lsp-off">
      <span>Language servers are switched off for the whole app: none starts in any project.</span>
      <button type="button" className="ws-ghost ws-ghost--sm ws-ghost--accent" onClick={props.onSwitchOn}>
        Switch On
      </button>
    </div>
  ) : null;
  if (state.kind === 'loading') return <Empty text="Looking at the project's folders…" />;
  if (state.kind === 'error')
    return (
      <>
        {note}
        <Empty text={state.message} />
      </>
    );
  const found = state.rows.filter((r) => r.found || r.enabled);
  const others = state.rows.filter((r) => !(r.found || r.enabled));
  return (
    <>
      {note}
      {found.length ? found.map((r) => <ServerRowView key={r.id} row={r} props={props} />) : <Empty text="No language found in the project's folders yet." />}
      {others.length ? (
        <details className="ws-lsp-others">
          <summary>Other languages ({others.length})</summary>
          {others.map((r) => (
            <ServerRowView key={r.id} row={r} props={props} />
          ))}
        </details>
      ) : null}
    </>
  );
}

/** Draw the section into `el` now (a live root, one per element). */
export function mountLspSection(el: Element, props: LspSectionProps, key: number): void {
  mountIsland(el, <LspSection key={key} {...props} />, { sync: true });
}
