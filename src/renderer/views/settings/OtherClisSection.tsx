// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › CLIs › Other CLIs: a name and a command for a CLI that Axiboard does not know, which it then opens in a
// terminal from the New session menus (src/main/other-clis.ts). Each change is saved at once.
import * as React from 'react';
import { COMMAND_MAX, NAME_MAX, START_ONLY_MEANS, type CliSpec, type SavedCli } from '../../../common/other-clis';
import { otherClis } from '../../state/other-clis';
import { useValue } from '../../state/useStore';
import { FormDialog } from '../../ui/FormDialog';
import { confirmOnTarget } from '../../ui/overlay-target';

interface TextFieldProps {
  id: string;
  label: string;
  value: string;
  maxLength: number;
  onChange: (value: string) => void;
  help?: readonly string[];
}

function TextField({ id, label, value, maxLength, onChange, help = [] }: Readonly<TextFieldProps>): React.ReactElement {
  return (
    <div className="gg-field">
      <label className="gg-field-label" htmlFor={id}>
        {label}
      </label>
      <input
        type="text"
        className="gg-field-input"
        id={id}
        maxLength={maxLength}
        spellCheck={false}
        autoCapitalize="off"
        aria-describedby={help.length ? `${id}-help` : undefined}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
      {help.length ? (
        <div id={`${id}-help`}>
          {help.map((text) => (
            <div key={text} className="settings-description">
              {text}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

const COMMAND_HELP = ['One line, as you would type it in your terminal. No keys or tokens here: put them in local.sh.', 'Axiboard adds no options and sets no permissions. This CLI follows its own settings.'];

/** Adds a CLI (`cli` null), or changes one. */
function CliDialog({ cli, onClose }: Readonly<{ cli: SavedCli | null; onClose: () => void }>): React.ReactElement {
  const [spec, setSpec] = React.useState<CliSpec>({ name: cli?.name ?? '', command: cli?.command ?? '' });
  const save = async (): Promise<void> => {
    const answer = await window.api.saveOtherCli(cli?.id ?? null, spec);
    if ('error' in answer) throw new Error(answer.error);
    onClose();
  };
  return (
    <FormDialog title={cli ? 'Edit the CLI' : 'Add a CLI'} primaryLabel={cli ? 'Save' : 'Add'} onSubmit={save} onCancel={onClose}>
      <TextField
        id="other-cli-name"
        label="Name"
        value={spec.name}
        maxLength={NAME_MAX}
        onChange={(name) => {
          setSpec((before) => ({ ...before, name }));
        }}
      />
      <TextField
        id="other-cli-command"
        label="Command"
        value={spec.command}
        maxLength={COMMAND_MAX}
        help={COMMAND_HELP}
        onChange={(command) => {
          setSpec((before) => ({ ...before, command }));
        }}
      />
    </FormDialog>
  );
}

function CliRow({ cli, edit }: Readonly<{ cli: SavedCli; edit: () => void }>): React.ReactElement {
  const remove = (): void => {
    if (confirmOnTarget(`Remove ${cli.name}? Sessions already open go on.`)) void window.api.removeOtherCli(cli.id);
  };
  return (
    <div className="settings-field">
      <div className="settings-field-info">
        <span className="settings-label">{cli.name}</span>
        <div className="settings-description">
          <code>{cli.command}</code>
        </div>
      </div>
      <div className="settings-field-control">
        <button type="button" className="settings-check-updates-btn" aria-label={`Edit: ${cli.name}`} onClick={edit}>
          Edit
        </button>
        <button type="button" className="settings-check-updates-btn" aria-label={`Remove: ${cli.name}`} onClick={remove}>
          Remove
        </button>
      </div>
    </div>
  );
}

export function OtherClisSection(): React.ReactElement {
  const clis = useValue(otherClis);
  /** The CLI its dialog is open for; null for a new one, undefined with no dialog. */
  const [open, setOpen] = React.useState<SavedCli | null | undefined>();
  return (
    <div className="settings-section" id="sv-other-clis">
      <div className="settings-section-title">Other CLIs</div>
      {clis.map((cli) => (
        <CliRow
          key={cli.id}
          cli={cli}
          edit={() => {
            setOpen(cli);
          }}
        />
      ))}
      <div className="settings-field">
        <div className="settings-field-info">
          <span className="settings-label">Add a CLI</span>
          <div className="settings-description">{START_ONLY_MEANS}</div>
        </div>
        <div className="settings-field-control">
          <button
            type="button"
            className="settings-check-updates-btn"
            onClick={() => {
              setOpen(null);
            }}
          >
            Add a CLI…
          </button>
        </div>
      </div>
      {open === undefined ? null : (
        <CliDialog
          cli={open}
          onClose={() => {
            setOpen(undefined);
          }}
        />
      )}
    </div>
  );
}
