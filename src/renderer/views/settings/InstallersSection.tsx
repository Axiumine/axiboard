// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Installers: how the Installers tab of the Commands palette
// (views/commands/InstallersTab.tsx) installs, the prompt it uses, the files of
// the user's own entries, and the way back to the ones the app brings. The main
// process keeps it all (installers/ipc.ts): each setting is saved as it changes,
// and what another window changes shows here.
import * as React from 'react';
import { DEFAULT_SETTINGS, DEFAULT_TEMPLATE, ENGINES, MAX_TEMPLATE, MAX_TIMEOUT, MIN_TIMEOUT, PLACEHOLDERS, SCOPES } from '../../../common/installers/prompt';
import type { InstallerSettings } from '../../../common/installers/prompt';
import type { InstallersState } from '../../../common/installers/state';
import { confirmOnTarget } from '../../ui/overlay-target';
import { TemplateEditor } from './TemplateEditor';
import { present } from '../../../common/present';
import { messageOf } from '../../../common/unknown-values';

type Save = (changes: Partial<InstallerSettings>) => Promise<string | null>;

function Field({ label, help, children }: Readonly<{ label: string; help: React.ReactNode; children: React.ReactNode }>): React.ReactElement {
  return (
    <div className="settings-field">
      <div className="settings-field-info">
        <span className="settings-label">{label}</span>
        <div className="settings-description">{help}</div>
      </div>
      <div className="settings-field-control">{children}</div>
    </div>
  );
}

/** The minutes, saved when the field is left: a number being written is not one yet. */
function TimeLimit({ minutes, disabled, save }: Readonly<{ minutes: number; disabled: boolean; save: Save }>): React.ReactElement {
  const [written, setWritten] = React.useState<string | null>(null);
  const leave = (): void => {
    setWritten(null);
    if (written !== null && written !== String(minutes)) void save({ timeoutMin: Number(written) });
  };
  return (
    <input
      type="number"
      className="settings-input settings-input-compact"
      aria-label="Time limit"
      min={MIN_TIMEOUT}
      max={MAX_TIMEOUT}
      disabled={disabled}
      value={written ?? String(minutes)}
      onChange={(event) => {
        setWritten(event.target.value);
      }}
      onBlur={leave}
    />
  );
}

/** For one project or for all of them. */
function ScopeField({ scope, disabled, save }: Readonly<{ scope: InstallerSettings['scope']; disabled: boolean; save: Save }>): React.ReactElement {
  return (
    <Field label="Where to install" help="What the prompt asks the agent: some tools can be installed for one project or for all of them.">
      <select
        className="settings-select"
        aria-label="Where to install"
        disabled={disabled}
        value={scope}
        onChange={(event) => {
          void save({
            scope: present(
              SCOPES.find(({ value }) => value === event.target.value),
              'place to install',
            ).value,
          });
        }}
      >
        {SCOPES.map(({ value, label }) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    </Field>
  );
}

/** Which CLI installs in the background, of those there are. */
function EngineField({ engine, engines, disabled, save }: Readonly<{ engine: InstallerSettings['engine']; engines: typeof ENGINES; disabled: boolean; save: Save }>): React.ReactElement {
  return (
    <Field label="CLI for installs in the background" help="Who installs, and for which CLI. It uses your own sign-in, and leaves no session behind.">
      <select
        className="settings-select"
        aria-label="CLI for installs in the background"
        disabled={disabled}
        value={engine}
        onChange={(event) => {
          void save({
            engine: present(
              engines.find(({ value }) => value === event.target.value),
              'CLI for installs',
            ).value,
          });
        }}
      >
        {engines.map(({ value, label }) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    </Field>
  );
}

/** How an install runs: whether it asks, where to, by which CLI and for how long. */
function HowFields({ settings, clis, disabled, save }: Readonly<{ settings: InstallerSettings; clis: readonly string[]; disabled: boolean; save: Save }>): React.ReactElement {
  const engines = ENGINES.filter(({ value }) => value === 'session' || clis.includes(value) || value === settings.engine);
  return (
    <>
      <Field label="Ask before running" help="Run and Run in background ask first. A run in the background gives the CLI every permission, as nobody is there to answer it.">
        <label className="settings-toggle">
          <input
            type="checkbox"
            role="switch"
            aria-label="Ask before running"
            disabled={disabled}
            checked={settings.confirm}
            onChange={(event) => {
              void save({ confirm: event.target.checked });
            }}
          />
          <span className="settings-toggle-slider"></span>
        </label>
      </Field>
      <ScopeField scope={settings.scope} disabled={disabled} save={save} />
      <EngineField engine={settings.engine} engines={engines} disabled={disabled} save={save} />
      <Field label="Time limit" help={`Minutes before an install in the background is stopped (${MIN_TIMEOUT} to ${MAX_TIMEOUT}).`}>
        <TimeLimit minutes={settings.timeoutMin} disabled={disabled} save={save} />
      </Field>
    </>
  );
}

function PromptField({ template, disabled, save }: Readonly<{ template: string | null; disabled: boolean; save: Save }>): React.ReactElement {
  const [isOpen, setOpen] = React.useState(false);
  return (
    <Field label="Install prompt" help={`What the agent is asked, the same for every entry. ${template === null ? 'The default one.' : 'Yours.'}`}>
      <div className="pi-template-actions">
        <button
          type="button"
          className="settings-check-updates-btn"
          disabled={disabled}
          onClick={() => {
            setOpen(true);
          }}
        >
          Edit install prompt…
        </button>
        {template === null ? null : (
          <button
            type="button"
            className="settings-check-updates-btn"
            onClick={() => {
              void save({ template: null });
            }}
          >
            Reset to default
          </button>
        )}
      </div>
      {isOpen ? (
        <TemplateEditor
          title="Install prompt"
          text={template ?? DEFAULT_TEMPLATE}
          usual={DEFAULT_TEMPLATE}
          max={MAX_TEMPLATE}
          save={(text) => save({ template: text })}
          onClose={() => {
            setOpen(false);
          }}
        >
          {PLACEHOLDERS.map(({ name, description }) => (
            <div key={name}>
              <code>{name}</code>
              {` ${description}`}
            </div>
          ))}
          <div>A run in the background adds, out of sight, that nobody can answer and how to say how it went.</div>
        </TemplateEditor>
      ) : null}
    </Field>
  );
}

/** "2 added, 1 already in the list." */
function importedText({ added, duplicates, invalid }: { added: number; duplicates: number; invalid: number }): string {
  return [`${added} added`, duplicates ? `${duplicates} already in the list` : '', invalid ? `${invalid} not valid` : ''].filter(Boolean).join(', ') + '.';
}

/** Importing and exporting the user's installers, and what came of the last one. */
function useListFiles(fail: (error: string | null) => void) {
  const [said, setSaid] = React.useState('');
  const importFile = async (): Promise<void> => {
    const result = await window.api.importInstallers();
    fail('error' in result ? result.error : null);
    setSaid('added' in result ? importedText(result) : '');
  };
  const exportFile = async (): Promise<void> => {
    const result = await window.api.exportInstallers();
    fail('error' in result ? result.error : null);
    setSaid('count' in result ? `${result.count} exported.` : '');
  };
  return { said, importFile, exportFile };
}

function ListFields({ list, fail }: Readonly<{ list: InstallersState | null; fail: (error: string | null) => void }>): React.ReactElement {
  const { said, importFile, exportFile } = useListFiles(fail);
  const own = list?.installers.filter(({ origin }) => origin === 'own').length ?? 0;
  const changed = list?.changedDefaults ?? 0;
  const restore = (): void => {
    if (confirmOnTarget("Restore the app's installers?\n\nWhat you changed in them is lost. Your own installers stay.")) void window.api.restoreDefaultInstallers();
  };
  return (
    <>
      <Field label="Your installers" help={`Add them with + in Commands › Installers. You have ${own} of your own. The file has the format of the app's list, so an entry can go into a pull request as it is.`}>
        <div className="pi-template-actions">
          <button
            type="button"
            className="settings-check-updates-btn"
            disabled={!list}
            onClick={() => {
              void importFile();
            }}
          >
            Import…
          </button>
          <button
            type="button"
            className="settings-check-updates-btn"
            disabled={own === 0}
            onClick={() => {
              void exportFile();
            }}
          >
            Export…
          </button>
        </div>
        <div className="settings-description" role="status">
          {said}
        </div>
      </Field>
      <Field label="The app's installers" help={changed ? `You changed or deleted ${changed} of them.` : 'They are all there as the app brings them.'}>
        <button type="button" className="settings-check-updates-btn" disabled={changed === 0} onClick={restore}>
          Restore defaults
        </button>
      </Field>
    </>
  );
}

/** What the main process has, kept up to date; `fail` is told when it cannot be read. */
function useInstallers(fail: (error: string) => void): InstallersState | null {
  const [list, setList] = React.useState<InstallersState | null>(null);
  React.useEffect(() => {
    let isLive = true;
    const off = window.api.onInstallersChanged(setList);
    window.api.getInstallers().then(
      (now) => {
        if (isLive) setList(now);
      },
      (err: unknown) => {
        fail(messageOf(err));
      },
    );
    return () => {
      isLive = false;
      off();
    };
  }, [fail]);
  return list;
}

export function InstallersSection(): React.ReactElement {
  const [error, setError] = React.useState<string | null>(null);
  const list = useInstallers(setError);
  const settings = list?.settings ?? DEFAULT_SETTINGS;
  const save: Save = async (changes) => {
    const result = await window.api.setInstallerSettings(changes);
    const wrong = result.ok ? null : result.error;
    setError(wrong);
    return wrong;
  };
  return (
    <>
      <div className="settings-section" id="sv-installers">
        <div className="settings-section-title">Installers</div>
        <HowFields settings={settings} clis={list?.clis ?? []} disabled={!list} save={save} />
        <PromptField template={settings.template} disabled={!list} save={save} />
        {error ? (
          <div className="settings-notice" role="alert">
            {error}
          </div>
        ) : null}
      </div>
      <div className="settings-section" id="sv-installers-list">
        <div className="settings-section-title">List</div>
        <ListFields list={list} fail={setError} />
      </div>
    </>
  );
}
