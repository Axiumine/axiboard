// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The details of the entry selected in the Commands palette (CommandPalette.tsx):
// what it is, the notice about the session, the question asked before a pick, and
// what can be done with it.
import * as React from 'react';
import { UsageLine } from './skill-usage';
import * as CatalogModel from '../../../../shared/src/command-catalog-model';
import type { CommandCatalog, CommandDoc, CatalogSessionState } from '../../../../shared/src/command-catalog-model';
import type { Confirm, Palette } from './controller';

const model = (): typeof CatalogModel => CatalogModel;

function Section({ label, children }: Readonly<{ label: string; children: React.ReactNode }>) {
  return (
    <div className="cmdp-section">
      <div className="cmdp-label">{label}</div>
      {children}
    </div>
  );
}

const codes = (values: string[]) =>
  values.map((v, i) => (
    <React.Fragment key={i}>
      {i ? ' ' : null}
      <code>{v}</code>
    </React.Fragment>
  ));

/** The command with its arguments, its badges and what it does. */
function EntryHead({ entry, version }: Readonly<{ entry: CommandDoc; version: string | undefined }>) {
  const badges = model().badgesOf(entry, version);
  return (
    <>
      <div className="cmdp-title">
        <span className="cmdp-cmd">{entry.command}</span>
        {entry.inputArgs ? (
          <>
            {' '}
            <span className="cmdp-args">{entry.inputArgs}</span>
          </>
        ) : null}
      </div>
      {badges.length ? (
        <div className="cmdp-badges">
          {badges.map((b, i) => (
            <span key={i} className={`cmdp-badge cmdp-badge--${b.id}`}>
              {b.label}
            </span>
          ))}
        </div>
      ) : null}
      <p className="cmdp-text">{entry.description}</p>
      {entry.outputBehavior ? <p className="cmdp-text cmdp-text--dim">{entry.outputBehavior}</p> : null}
    </>
  );
}

/** Its other names, the values it takes, an example and its section of the docs. */
function EntryExtras({ entry }: Readonly<{ entry: CommandDoc }>) {
  const prefix = entry.kind === 'slash' ? '/' : '';
  return (
    <>
      {entry.aliases && entry.aliases.length ? <Section label="Also">{codes(entry.aliases.map((a) => prefix + a))}</Section> : null}
      {entry.acceptedValues && entry.acceptedValues.length ? <Section label="Values">{codes(entry.acceptedValues)}</Section> : null}
      {entry.example ? (
        <Section label="Example">
          <code>{entry.example}</code>
        </Section>
      ) : null}
      {entry.group ? <Section label="Section">{entry.group}</Section> : null}
    </>
  );
}

function ConfirmBar({ confirm, act }: Readonly<{ confirm: Confirm; act: (action: string) => void }>) {
  return (
    <div className="cmdp-confirm">
      <span>{confirm.question}</span>
      <button type="button" className="cmdp-btn cmdp-btn--danger" data-act="confirm" onClick={() => act('confirm')}>
        {confirm.action === 'run' ? 'Run' : 'Insert'}
      </button>
      <button type="button" className="cmdp-btn" data-act="cancel" onClick={() => act('cancel')}>
        Cancel
      </button>
    </div>
  );
}

type ActionsProps = Readonly<{ entry: CommandDoc; catalog: CommandCatalog; state: CatalogSessionState; palette: Palette; isMac: boolean; act: (action: string) => void }>;

/** Run, off with its reason while the entry cannot run. */
function RunButton({ entry, catalog, state, isMac, act }: Readonly<Omit<ActionsProps, 'palette'>>) {
  const run = model().canRun(entry, { target: catalog.target, state });
  const keys = isMac ? '⌘↵' : 'Ctrl+Enter';
  return (
    <button type="button" className="cmdp-btn" data-act="run" disabled={!run.ok} title={run.ok ? `Type it and press Enter (${keys})` : run.reason} onClick={() => act('run')}>
      Run
    </button>
  );
}

/** The file of the user's own skill, and the page of the docs about the entry. */
function EntryLinks({ entry, palette, act }: Readonly<Pick<ActionsProps, 'entry' | 'palette' | 'act'>>) {
  return (
    <>
      {palette.usage?.[entry.id]?.file ? (
        <button type="button" className="cmdp-btn" data-act="open-file" onClick={() => act('open-file')}>
          Open file
        </button>
      ) : null}
      {entry.docUrl ? (
        <button type="button" className="cmdp-btn cmdp-btn--link" data-act="docs" onClick={() => act('docs')}>
          Docs
        </button>
      ) : null}
    </>
  );
}

function EntryActions({ entry, catalog, state, palette, isMac, act }: ActionsProps) {
  const insertion = model().insertionFor(entry, { target: catalog.target });
  return (
    <>
      <div className="cmdp-actions">
        {insertion ? (
          <button type="button" className="cmdp-btn cmdp-btn--primary" data-act={insertion.mode} onClick={() => act(insertion.mode)}>
            {insertion.mode === 'insert' ? 'Insert' : 'Copy'}
          </button>
        ) : null}
        {catalog.target === 'agent' && insertion && insertion.mode === 'insert' ? <RunButton entry={entry} catalog={catalog} state={state} isMac={isMac} act={act} /> : null}
        <EntryLinks entry={entry} palette={palette} act={act} />
      </div>
      {!insertion ? <div className="cmdp-hint">A key to press in the terminal: nothing to insert.</div> : null}
    </>
  );
}

export function Details({ entry, catalog, state, palette, isMac, act }: Readonly<Omit<ActionsProps, 'entry'> & { entry: CommandDoc | undefined }>) {
  if (!entry) return <div className="cmdp-empty">Nothing matches.</div>;
  const version = catalog.version.session || catalog.version.installed;
  const notice = model().stateNotice(entry, state);
  const confirm = palette.confirm && palette.confirm.id === entry.id ? palette.confirm : null;
  return (
    <>
      <EntryHead entry={entry} version={version} />
      <EntryExtras entry={entry} />
      <UsageLine usage={palette.usage} id={entry.id} />
      {notice ? <div className="cmdp-notice">{notice}</div> : null}
      {confirm ? <ConfirmBar confirm={confirm} act={act} /> : null}
      <EntryActions entry={entry} catalog={catalog} state={state} palette={palette} isMac={isMac} act={act} />
    </>
  );
}
