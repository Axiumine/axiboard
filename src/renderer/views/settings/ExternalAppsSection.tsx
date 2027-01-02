// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › CLIs › Apps outside Axiboard: whether an app such as Claude may
// use Axiboard's tools from the Internet, at which address, and which apps may
// do what (src/main/external). Each change is saved at once.
import * as React from 'react';
import { describeClient, EXTERNAL_WORDS as WORDS, NEW_APP, TUNNEL_NAMES, type ClientSpec, type ExternalAddress, type ExternalAppsState, type ExternalClient, type NewClient } from '../../../common/external-apps';
import { optionalApi } from '../../state/optional-api';
import { useIpcEvent } from '../../state/useIpcEvent';
import { confirmOnTarget } from '../../ui/overlay-target';
import { formatDate } from '../../ui/utils';
import { openRemoteAccess } from '../remote-access/island';
import { AppDialog, TokenDialog } from './ExternalAppDialogs';

/** What the main process has, read again each time it says that something changed; null until it is known. */
function useExternalApps(): { state: ExternalAppsState | null; setState: (state: ExternalAppsState) => void } {
  const [state, setState] = React.useState<ExternalAppsState | null>(null);
  const [round, setRound] = React.useState(0);
  const again = (): void => {
    setRound((before) => before + 1);
  };
  React.useEffect(() => {
    let isShown = true;
    void optionalApi()
      ?.getExternalApps?.()
      .then((now: ExternalAppsState | undefined) => {
        if (isShown && now) setState(now);
      });
    return () => {
      isShown = false;
    };
  }, [round]);
  useIpcEvent(optionalApi()?.onExternalAppsChanged, again);
  // The addresses are the tunnels', which come and go with the mobile access.
  useIpcEvent(optionalApi()?.onRemoteAccessStatus, again);
  return { state, setState };
}

const describe = (client: ExternalClient): string => describeClient(client, (at) => formatDate(new Date(at)));

function Address({ address: { tunnel, url, isUp } }: Readonly<{ address: ExternalAddress }>): React.ReactElement {
  return (
    <div className="settings-field">
      <div className="settings-field-info">
        <span className="settings-label">Address through {TUNNEL_NAMES[tunnel]}</span>
        <div className="settings-description">
          <code>{url}</code>
        </div>
        <div className="settings-description">{isUp ? WORDS.isUp : WORDS.isDown}</div>
      </div>
      <div className="settings-field-control">
        <button
          type="button"
          className="settings-check-updates-btn"
          aria-label={`Copy the address through ${TUNNEL_NAMES[tunnel]}`}
          onClick={() => {
            void window.api.writeClipboard(url);
          }}
        >
          Copy
        </button>
      </div>
    </div>
  );
}

/** The addresses, or what is missing before there is one that answers. */
function Addresses({ state: { hasRemoteAccess, addresses } }: Readonly<{ state: ExternalAppsState }>): React.ReactElement {
  const missing = addresses.length === 0 ? 'An app needs an address on the Internet: set up Cloudflare or ngrok in Mobile access.' : 'Mobile access is off, and the tunnels with it: turn it on for the address to answer.';
  return (
    <>
      {addresses.map((address) => (
        <Address key={address.tunnel} address={address} />
      ))}
      {addresses.length > 0 && hasRemoteAccess ? null : (
        <div className="settings-field">
          <div className="settings-field-info">
            <div className="settings-description">{missing}</div>
          </div>
          <div className="settings-field-control">
            <button type="button" className="settings-check-updates-btn" onClick={openRemoteAccess}>
              Mobile access…
            </button>
          </div>
        </div>
      )}
    </>
  );
}

interface AppActions {
  edit: (client: ExternalClient) => void;
  renew: (client: ExternalClient) => void;
  remove: (client: ExternalClient) => void;
}

function AppRow({ client, edit, renew, remove }: Readonly<AppActions & { client: ExternalClient }>): React.ReactElement {
  const button = (label: string, act: (client: ExternalClient) => void): React.ReactElement => (
    <button
      type="button"
      className="settings-check-updates-btn"
      aria-label={`${label}: ${client.name}`}
      onClick={() => {
        act(client);
      }}
    >
      {label}
    </button>
  );
  return (
    <div className="settings-field">
      <div className="settings-field-info">
        <span className="settings-label">{client.name}</span>
        <div className="settings-description">{describe(client)}</div>
      </div>
      <div className="settings-field-control">
        {button('Edit', edit)}
        {button('New token', renew)}
        {button('Remove', remove)}
      </div>
    </div>
  );
}

type Open = { kind: 'app'; client: ExternalClient | null } | { kind: 'token'; made: NewClient } | null;

/** The row under the apps: what their tokens are for, and the button that adds one. */
function AddAppRow({ count, add }: Readonly<{ count: number; add: () => void }>): React.ReactElement {
  return (
    <div className="settings-field">
      <div className="settings-field-info">
        <div className="settings-description">{count ? WORDS.hasApps : WORDS.noApps}</div>
      </div>
      <div className="settings-field-control">
        <button type="button" className="settings-check-updates-btn" onClick={add}>
          Add an app…
        </button>
      </div>
    </div>
  );
}

/** Why the last thing asked was not done; nothing when it was. */
function Refused({ why }: Readonly<{ why: string }>): React.ReactElement | null {
  return why ? (
    <div className="settings-notice" role="alert">
      {why}
    </div>
  ) : null;
}

/** The apps, with the dialogs that add one, change it and show its token. */
function Apps({ state: { addresses, clients, projects } }: Readonly<{ state: ExternalAppsState }>): React.ReactElement {
  const [open, setOpen] = React.useState<Open>(null);
  const [error, setError] = React.useState('');
  const close = (): void => {
    setOpen(null);
  };
  const save = async (client: ExternalClient | null, spec: ClientSpec): Promise<void> => {
    const answer = client ? await window.api.updateExternalApp(client.id, spec) : await window.api.addExternalApp(spec);
    if ('error' in answer) throw new Error(answer.error);
    setOpen('token' in answer ? { kind: 'token', made: answer } : null);
  };
  const renew = async ({ id, name }: ExternalClient): Promise<void> => {
    if (!confirmOnTarget(`Give ${name} a new token?\n\n${WORDS.renewHelp}`)) return;
    const answer = await window.api.renewExternalApp(id);
    setError('error' in answer ? answer.error : '');
    if ('token' in answer) setOpen({ kind: 'token', made: answer });
  };
  const remove = ({ id, name }: ExternalClient): void => {
    if (confirmOnTarget(`Remove ${name}?\n\n${WORDS.removeHelp}`)) void window.api.removeExternalApp(id);
  };
  return (
    <>
      {clients.map((client) => (
        <AppRow
          key={client.id}
          client={client}
          edit={(one) => {
            setOpen({ kind: 'app', client: one });
          }}
          renew={(one) => {
            void renew(one);
          }}
          remove={remove}
        />
      ))}
      <Refused why={error} />
      <AddAppRow
        count={clients.length}
        add={() => {
          setOpen({ kind: 'app', client: null });
        }}
      />
      {open?.kind === 'app' ? <AppDialog spec={open.client ?? NEW_APP} projects={projects} isNew={open.client === null} save={(spec) => save(open.client, spec)} onCancel={close} /> : null}
      {open?.kind === 'token' ? <TokenDialog made={open.made} addresses={addresses} onClose={close} /> : null}
    </>
  );
}

export function ExternalAppsSection(): React.ReactElement {
  const { state, setState } = useExternalApps();
  const turn = async (isOn: boolean): Promise<void> => {
    setState(await window.api.setExternalAppsOn(isOn));
  };
  return (
    <div className="settings-section" id="sv-external-apps">
      <div className="settings-section-title">{WORDS.section}</div>
      <div className="settings-field">
        <div className="settings-field-info">
          <span className="settings-label">{WORDS.allow}</span>
          <div className="settings-description">{WORDS.allowHelp}</div>
        </div>
        <div className="settings-field-control">
          <label className="settings-toggle">
            <input
              type="checkbox"
              role="switch"
              aria-label={WORDS.allow}
              disabled={state === null}
              checked={state?.isOn ?? false}
              onChange={(event) => {
                void turn(event.target.checked);
              }}
            />
            <span className="settings-toggle-slider"></span>
          </label>
        </div>
      </div>
      {state?.isOn ? (
        <>
          <Addresses state={state} />
          <Apps state={state} />
        </>
      ) : null}
    </div>
  );
}
