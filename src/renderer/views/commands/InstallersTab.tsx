// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Installers tab of the Commands palette: what can be installed on the left,
// the entry selected on the right with the ways to install it (in this session,
// or in the background) and how its last run ended; and, in the row of the tabs,
// the categories and the button that adds an entry. installers-controller.ts has
// what it does.
import * as React from 'react';
import { nameOf } from '../../../common/installers/model';
import type { Installer, InstallerOrigin } from '../../../common/installers/model';
import { cliName } from '../../../common/installers/prompt';
import type { InstallerRun } from '../../../common/installers/state';
import * as CatalogModel from '../../../../shared/src/command-catalog-model';
import { Icon } from '../../ui/Icon';
import { PICONS } from '../../ui/icons';
import { CategoryFilter } from './CategoryFilter';
import { InstallDialog } from './InstallDialog';
import { InstallerForm } from './InstallerForm';
import { AS_COMMAND, isUnderWay } from './installers-controller';
import type { InstallersController } from './installers-controller';
import type { CommandPaletteController, Confirm, Palette } from './controller';

const ORIGINS: Record<InstallerOrigin, string> = { default: 'Default', changed: 'Changed', own: 'Yours' };
const CONFIRM: Partial<Record<Confirm['action'], string>> = { insert: 'Insert', delete: 'Delete' };

/** How a run stands: what its row says, with its colour, and what its details say. */
const RUNS: Record<InstallerRun['status'], { badge?: string; tone?: string; words: string }> = {
  waiting: { badge: 'Waiting', tone: 'menu', words: 'Waiting for another install to end.' },
  running: { badge: 'Installing…', tone: 'menu', words: 'Installing' },
  installed: { badge: 'Installed', tone: 'done', words: 'Installed' },
  already: { badge: 'Installed', tone: 'done', words: 'Already installed' },
  failed: { badge: 'Failed', tone: 'danger', words: 'Not installed' },
  cancelled: { words: 'Cancelled' },
  interrupted: { words: 'Interrupted: Axiboard was closed' },
};

const dayOf = (at: number): string => new Date(at).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const timeOf = (at: number): string => new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

/** In the row of the tabs, on the right. */
export function InstallersTools({ installers }: Readonly<{ installers: InstallersController }>): React.ReactElement {
  return (
    <div className="cmdp-installers-tools">
      <CategoryFilter
        categories={installers.categories()}
        chosen={installers.narrowedTo()}
        onToggle={(category) => {
          installers.toggleCategory(category);
        }}
      />
      <button
        type="button"
        className="cmdp-tool"
        title="Add an installer"
        aria-label="Add an installer"
        onClick={() => {
          installers.write(null);
        }}
      >
        <Icon svg={PICONS.plus(14)} />
      </button>
    </div>
  );
}

function Row({ entry, run, index, selected, onClick }: Readonly<{ entry: Installer; run: InstallerRun | undefined; index: number; selected: boolean; onClick: () => void }>): React.ReactElement {
  const { name, owner } = nameOf(entry.url);
  const { badge, tone = '' } = run ? RUNS[run.status] : {};
  return (
    <button type="button" className={`cmdp-row${selected ? ' selected' : ''}`} role="option" aria-selected={selected} data-index={index} onClick={onClick}>
      <span className="cmdp-row-top">
        <span className="cmdp-cmd">{name}</span>
        <span className="cmdp-args">{owner}</span>
        {badge ? <span className={`cmdp-badge cmdp-badge--${tone}`}>{badge}</span> : null}
      </span>
      <span className="cmdp-desc">{entry.description.split('\n', 1)}</span>
    </button>
  );
}

/** The last run in the background: how it stands, or how it ended in the words of its agent. */
function LastRun({ run, onStop }: Readonly<{ run: InstallerRun; onStop: () => void }>): React.ReactElement {
  const { words } = RUNS[run.status];
  const since = run.status === 'running' ? ` with ${cliName(run.cli)} since ${timeOf(run.startedAt)}…` : '';
  return (
    <div className={`cmdp-run cmdp-run--${run.status}`} role="status">
      <div className="cmdp-run-head">
        <strong>
          {words}
          {since}
        </strong>
        {run.endedAt === null ? null : (
          <span className="cmdp-run-when">
            {dayOf(run.endedAt)} · {cliName(run.cli)} · {run.folder}
          </span>
        )}
        {isUnderWay(run) ? (
          <button type="button" className="cmdp-btn" onClick={onStop}>
            Cancel
          </button>
        ) : null}
      </div>
      {run.summary ? <div className="cmdp-run-summary">{run.summary}</div> : null}
    </div>
  );
}

/** In place of the buttons, or in a dialog when it says what to expect. */
function Question({ name, confirm, act }: Readonly<{ name: string; confirm: Confirm; act: (action: string) => void }>): React.ReactElement {
  if (confirm.expect) return <InstallDialog name={name} confirm={confirm} act={act} />;
  return (
    <div className="cmdp-confirm">
      <span>{confirm.question}</span>
      <button
        type="button"
        className="cmdp-btn cmdp-btn--danger"
        data-act="confirm"
        onClick={() => {
          act('confirm');
        }}
      >
        {CONFIRM[confirm.action]}
      </button>
      <button
        type="button"
        className="cmdp-btn"
        data-act="cancel"
        onClick={() => {
          act('cancel');
        }}
      >
        Cancel
      </button>
    </div>
  );
}

/** Copies the prompt, and says so for a moment. */
function CopyPrompt({ onCopy }: Readonly<{ onCopy: () => void }>): React.ReactElement {
  const [copied, setCopied] = React.useState(false);
  React.useEffect(() => {
    if (!copied) return undefined;
    const timer = window.setTimeout(() => {
      setCopied(false);
    }, 1500);
    return () => {
      window.clearTimeout(timer);
    };
  }, [copied]);
  return (
    <button
      type="button"
      className="cmdp-btn cmdp-btn--primary"
      data-act="copy"
      onClick={() => {
        onCopy();
        setCopied(true);
      }}
    >
      {copied ? 'Copied' : 'Copy prompt'}
    </button>
  );
}

/** In an agent's session: Insert and Run. */
function SessionButtons({ allowed, act }: Readonly<{ allowed: ReturnType<typeof CatalogModel.canRun>; act: (action: string) => void }>): React.ReactElement {
  return (
    <>
      <button
        type="button"
        className="cmdp-btn cmdp-btn--primary"
        data-act="insert"
        title="Type the prompt in this session: you can change it before you send it"
        onClick={() => {
          act('insert');
        }}
      >
        Insert
      </button>
      <button
        type="button"
        className="cmdp-btn"
        data-act="run"
        disabled={!allowed.ok}
        title={allowed.reason ?? 'Type the prompt in this session and send it'}
        onClick={() => {
          act('run');
        }}
      >
        Run
      </button>
    </>
  );
}

function Actions({ run, palette, controller, act }: Readonly<{ run: InstallerRun | undefined; palette: Palette; controller: CommandPaletteController; act: (action: string) => void }>): React.ReactElement {
  const isAgent = palette.catalog?.target === 'agent';
  const allowed = CatalogModel.canRun(AS_COMMAND, { state: controller.state(palette.sessionId) });
  return (
    <div className="cmdp-actions">
      {isAgent ? (
        <SessionButtons allowed={allowed} act={act} />
      ) : (
        <CopyPrompt
          onCopy={() => {
            act('copy');
          }}
        />
      )}
      <button
        type="button"
        className="cmdp-btn"
        data-act="background"
        disabled={isUnderWay(run)}
        title="Install it out of sight, with no session"
        onClick={() => {
          act('background');
        }}
      >
        Run in background
      </button>
      <button
        type="button"
        className="cmdp-btn cmdp-btn--link"
        data-act="docs"
        onClick={() => {
          act('docs');
        }}
      >
        Open link
      </button>
    </div>
  );
}

/** The name and the owner of the entry, with the buttons that change and delete it. */
function EntryTitle({ entry, installers, act }: Readonly<{ entry: Installer; installers: InstallersController; act: (action: string) => void }>): React.ReactElement {
  const { name, owner } = nameOf(entry.url);
  return (
    <div className="cmdp-title">
      <span className="cmdp-cmd">{name}</span>
      <span className="cmdp-args">{owner}</span>
      <span className="cmdp-title-tools">
        <button
          type="button"
          className="cmdp-tool"
          title="Edit"
          aria-label={`Edit ${name}`}
          onClick={() => {
            installers.write(entry);
          }}
        >
          <Icon svg={PICONS.pencil(13)} />
        </button>
        <button
          type="button"
          className="cmdp-tool"
          title="Delete"
          aria-label={`Delete ${name}`}
          onClick={() => {
            act('delete');
          }}
        >
          <Icon svg={PICONS.trash(13)} />
        </button>
      </span>
    </div>
  );
}

function Details({ entry, palette, controller }: Readonly<{ entry: Installer; palette: Palette; controller: CommandPaletteController }>): React.ReactElement {
  const { installers } = controller;
  const { name } = nameOf(entry.url);
  const run = installers.list?.runs[entry.id];
  const notice = palette.catalog?.target === 'agent' ? CatalogModel.stateNotice(AS_COMMAND, controller.state(palette.sessionId)) : null;
  const act = (action: string): void => {
    void controller.act(action);
  };
  return (
    <>
      <EntryTitle entry={entry} installers={installers} act={act} />
      <div className="cmdp-badges">
        <span className="cmdp-badge cmdp-badge--source">{entry.category}</span>
        <span className="cmdp-badge cmdp-badge--menu">{ORIGINS[entry.origin]}</span>
      </div>
      <p className="cmdp-text cmdp-text--lines">{entry.description}</p>
      <div className="cmdp-section">
        <div className="cmdp-label">Link</div>
        <code>{entry.url}</code>
      </div>
      {run ? (
        <LastRun
          run={run}
          onStop={() => {
            act('stop');
          }}
        />
      ) : null}
      {notice ? <div className="cmdp-notice">{notice}</div> : null}
      {installers.error ? (
        <div className="cmdp-notice" role="alert">
          {installers.error}
        </div>
      ) : null}
      <div className="cmdp-dock">{palette.confirm?.id === entry.id ? <Question name={name} confirm={palette.confirm} act={act} /> : <Actions run={run} palette={palette} controller={controller} act={act} />}</div>
    </>
  );
}

function RightSide({ palette, controller }: Readonly<{ palette: Palette; controller: CommandPaletteController }>): React.ReactElement | null {
  const { installers } = controller;
  if (installers.draft) return <InstallerForm draft={installers.draft} installers={installers} />;
  const entry = installers.selected();
  if (entry) return <Details key={entry.id} entry={entry} palette={palette} controller={controller} />;
  return installers.list?.installers.length ? <div className="cmdp-empty">Nothing matches.</div> : null;
}

/** The list and the details, as the other tabs have them. */
export function InstallersBody({ palette, controller }: Readonly<{ palette: Palette; controller: CommandPaletteController }>): React.ReactElement {
  const { installers } = controller;
  const { list } = installers;
  if (!list)
    return (
      <div className="cmdp-body">
        <div className="cmdp-empty" role={installers.error ? 'alert' : undefined}>
          {installers.error ?? 'Loading installers…'}
        </div>
      </div>
    );
  const shown = installers.shown();
  const empty = list.installers.length ? 'Nothing matches.' : 'No installers. Add one with +, or restore the defaults in Settings → Installers.';
  return (
    <div className="cmdp-body">
      <div className="cmdp-list" role="listbox" aria-label="Installers">
        {shown.length ? (
          shown.map((entry, index) => (
            <Row
              key={entry.id}
              entry={entry}
              run={list.runs[entry.id]}
              index={index}
              selected={index === palette.selected}
              onClick={() => {
                controller.clickRow(index);
              }}
            />
          ))
        ) : (
          <div className="cmdp-empty">{empty}</div>
        )}
      </div>
      <div className="cmdp-details">
        <RightSide palette={palette} controller={controller} />
      </div>
    </div>
  );
}
