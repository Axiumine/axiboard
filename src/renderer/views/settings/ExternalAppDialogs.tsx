// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The two dialogs of Settings › CLIs & sessions › Apps outside Axiboard: what one app
// may do, and its address and token, which are shown only once.
import * as React from 'react';
import { CLIENT_LEVELS, NAME_MAX, isClientLevel, type ClientSpec, type ExternalAddress, type NewClient } from '../../../common/external-apps';
import { FormDialog } from '../../ui/FormDialog';

type Projects = readonly { id: string; name: string }[];
type Change = (part: Partial<ClientSpec>) => void;

export const NEW_APP: ClientSpec = { name: '', level: 'read', readsContent: false, everyProject: false, projectIds: [] };

function Tick({ label, isOn, onChange }: Readonly<{ label: string; isOn: boolean; onChange: (isOn: boolean) => void }>): React.ReactElement {
  return (
    <label className="external-app-tick">
      <input
        type="checkbox"
        checked={isOn}
        onChange={(event) => {
          onChange(event.target.checked);
        }}
      />
      {label}
    </label>
  );
}

function ProjectChoice({ spec, projects, change }: Readonly<{ spec: ClientSpec; projects: Projects; change: Change }>): React.ReactElement {
  const pick = (id: string, isOn: boolean): void => {
    change({ projectIds: [...spec.projectIds.filter((other) => other !== id), ...(isOn ? [id] : [])] });
  };
  return (
    <div className="gg-field" role="group" aria-label="Projects">
      <span className="gg-field-label">Projects it sees</span>
      <Tick
        label="Every project, also those you add later"
        isOn={spec.everyProject}
        onChange={(everyProject) => {
          change({ everyProject });
        }}
      />
      {spec.everyProject ? null : (
        <div className="gg-remote-list external-app-projects">
          {projects.map(({ id, name }) => (
            <Tick
              key={id}
              label={name}
              isOn={spec.projectIds.includes(id)}
              onChange={(isOn) => {
                pick(id, isOn);
              }}
            />
          ))}
        </div>
      )}
      <span className="settings-description">The others are not there for it: it is not even told that they exist.</span>
    </div>
  );
}

function LevelChoice({ spec, change }: Readonly<{ spec: ClientSpec; change: Change }>): React.ReactElement {
  return (
    <div className="gg-field">
      <label className="gg-field-label" htmlFor="external-app-level">
        What it may do
      </label>
      <select
        className="gg-field-input"
        id="external-app-level"
        value={spec.level}
        onChange={(event) => {
          if (isClientLevel(event.target.value)) change({ level: event.target.value });
        }}
      >
        {CLIENT_LEVELS.map(({ value, label }) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
      <span className="settings-description">{CLIENT_LEVELS.find(({ value }) => value === spec.level)?.help}</span>
    </div>
  );
}

interface AppDialogProps {
  /** The app as it is, or NEW_APP. */
  spec: ClientSpec;
  projects: Projects;
  isNew: boolean;
  /** Saves it; throws with why it cannot be. */
  save: (spec: ClientSpec) => Promise<void>;
  onCancel: () => void;
}

export function AppDialog({ spec: first, projects, isNew, save, onCancel }: Readonly<AppDialogProps>): React.ReactElement {
  const [spec, setSpec] = React.useState(first);
  const change: Change = (part) => {
    setSpec((before) => ({ ...before, ...part }));
  };
  return (
    <FormDialog title={isNew ? 'Add an app' : 'Edit the app'} primaryLabel={isNew ? 'Add' : 'Save'} onSubmit={() => save(spec)} onCancel={onCancel}>
      <div className="gg-field">
        <label className="gg-field-label" htmlFor="external-app-name">
          Name
        </label>
        <input
          type="text"
          className="gg-field-input"
          id="external-app-name"
          maxLength={NAME_MAX}
          placeholder="Claude on my phone"
          value={spec.name}
          onChange={(event) => {
            change({ name: event.target.value });
          }}
        />
        <span className="settings-description">Its questions to you, and the sessions it starts, carry this name.</span>
      </div>
      <LevelChoice spec={spec} change={change} />
      <div className="gg-field">
        <Tick
          label="Read what was said in sessions"
          isOn={spec.readsContent}
          onChange={(readsContent) => {
            change({ readsContent });
          }}
        />
        <span className="settings-description">The messages, the actions of the agents with their results, the notifications and the logs of the tasks. They may hold code and secrets. Without it, the app sees only names and states.</span>
      </div>
      <ProjectChoice spec={spec} projects={projects} change={change} />
    </FormDialog>
  );
}

function Copied({ label, text, isSecret = false }: Readonly<{ label: string; text: string; isSecret?: boolean }>): React.ReactElement {
  const [isDone, setDone] = React.useState(false);
  const copy = (): void => {
    void Promise.resolve(window.api.writeClipboard(text)).then(() => {
      setDone(true);
    });
  };
  return (
    <div className="gg-field">
      <span className="gg-field-label">{label}</span>
      <div className="external-app-copy">
        <code className={isSecret ? 'external-app-secret' : undefined}>{text}</code>
        <button type="button" className="settings-check-updates-btn" aria-label={`Copy: ${label}`} onClick={copy}>
          {isDone ? 'Copied' : 'Copy'}
        </button>
      </div>
    </div>
  );
}

/** The address and the token of an app, with where they go. */
export function TokenDialog({ made: { client, token }, addresses, onClose }: Readonly<{ made: NewClient; addresses: readonly ExternalAddress[]; onClose: () => void }>): React.ReactElement {
  const address = (addresses.find(({ isUp }) => isUp) ?? addresses.at(0))?.url;
  const value = `Bearer ${token}`;
  return (
    <FormDialog title={`Connect ${client.name}`} primaryLabel="Done" singleButton onSubmit={onClose} onCancel={onClose}>
      <div className="settings-notice">Copy the token now: Axiboard does not keep it and cannot show it again. Whoever has it can do what you allowed this app.</div>
      {address === undefined ? <div className="settings-description">There is no address yet: set up Cloudflare or ngrok in Mobile access, then copy the address from here in Settings.</div> : <Copied label="Address" text={address} />}
      <Copied label="Value of the Authorization header" text={value} isSecret />
      <div className="settings-description external-app-how">
        <p>
          In Claude (web, computer or phone): in the settings, under Connectors, add a custom connector with the address, and a request header named <code>Authorization</code> with the value above. Give it a name other than “axiboard”, which the sessions of Axiboard use for their own tools.
        </p>
        <p>In any other app that uses MCP servers: an HTTP server with the same address and header.</p>
      </div>
      {address === undefined ? null : <Copied label="In Claude Code, on another computer" text={`claude mcp add --transport http my-axiboard ${address} --header "Authorization: ${value}"`} isSecret />}
    </FormDialog>
  );
}
