// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the phone access dialog shows (RemoteAccess.tsx): the switch, the
// pairing code, the paired devices, access from the Internet and the port.
import * as React from 'react';
import { present } from '../../../common/present';
import { formatDate } from '../../ui/utils';
import type { DialogSnap, RemoteAccessController, ShownPairing, Status } from './RemoteAccess';

type Field = { key: string; label: string; secret?: boolean; hint?: string; placeholder?: string };
type Tunnel = { label: string; setup: Field[]; remove: Field[] };
const TUNNELS: Record<string, Tunnel> = {
  cloudflare: {
    label: 'Cloudflare',
    setup: [
      { key: 'apiToken', label: 'API token', secret: true, hint: 'It needs Cloudflare Tunnel › Edit and DNS › Edit. It is used now and not kept.' },
      { key: 'domain', label: 'Domain', placeholder: 'example.com' },
      { key: 'name', label: 'Name', placeholder: 'axiboard', hint: 'The address becomes name.domain.' },
    ],
    remove: [{ key: 'apiToken', label: 'API token', secret: true, hint: 'To delete the tunnel and its DNS record on Cloudflare too. Leave it empty to only stop using it here.' }],
  },
  ngrok: {
    label: 'ngrok',
    setup: [
      { key: 'authtoken', label: 'Authtoken', secret: true, hint: 'From dashboard.ngrok.com, Your Authtoken. It is kept in the keychain.' },
      { key: 'domain', label: 'Domain (optional)', placeholder: 'empty: your free ngrok domain' },
    ],
    remove: [],
  },
};

/** A countdown as minutes and seconds. */
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

const REVOKE_ICON = (
  <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
    <path d="M3 3l6 6M9 3l-6 6" />
  </svg>
);

type Props = Readonly<{ c: RemoteAccessController; d: DialogSnap }>;

/** The title with the switch, and what access is doing. */
function Head({ c, d }: Props) {
  const on = c.isOn();
  const { enabled } = c.status;
  const toggle = () => {
    d.message = '';
    present(c.dialog, 'open dialog').message = '';
    void c.setEnabled(!enabled);
  };
  return (
    <>
      <div className="remote-dialog-head">
        <h3>Mobile app access</h3>
        <button type="button" role="switch" aria-checked={enabled} aria-label="Mobile app access" className={`remote-dialog-switch ${on ? 'on' : ''} ${c.failed() ? 'error' : ''}`} onClick={toggle}>
          <span className="remote-switch-track">
            <span className="remote-switch-knob"></span>
          </span>
        </button>
      </div>
      <div className={`remote-state ${on ? 'on' : ''}`}>{c.describe()}</div>
      <div className="add-project-hint">While it is on, a paired phone or tablet on the same network (or the same Tailscale network, or from the Internet below) can see and drive Axiboard. Everything it sends is encrypted end to end.</div>
    </>
  );
}

/** The addresses a phone reaches from the Internet; none without a tunnel. */
const routeUrls = (routes: Record<string, string> | undefined): string[] => Object.values(routes || {}).map((url) => url.replace(/^wss:\/\//, ''));

/** The pairing code: its QR, its link and where it reaches this computer. */
export function PairingCode({ copyLink, pairing }: Readonly<{ copyLink: () => Promise<void>; pairing: ShownPairing }>) {
  const routes = routeUrls(pairing.routes);
  return (
    <>
      {/* nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- the app's QR library draws it: fixed tags and numbers, the link is only in the squares */}
      <div className="remote-qr" dangerouslySetInnerHTML={{ __html: pairing.qrSvg }}></div>
      <div className="add-project-hint">
        Scan it with the Axiboard app on your phone or tablet. The code works once and expires in <span className="remote-pair-expiry">{clock(Math.max(0, Math.ceil((pairing.expiresAt - Date.now()) / 1000)))}</span>.
      </div>
      {pairing.link ? (
        <div className="remote-pair-link">
          <div className="add-project-hint">
            {pairing.linkCopied ? 'Link copied. Paste it in Axiboard Remote on the other computer, or open it there. Keep this window open until it is paired: closing it cancels the link.' : 'On another computer, pair with a link instead: it lasts ten minutes, and whoever has it can pair until then.'}
          </div>
          <button
            type="button"
            className="add-project-browse-btn remote-copy-link-btn"
            onClick={() => {
              void copyLink();
            }}
          >
            {pairing.linkCopied ? 'Copy again' : 'Copy link'}
          </button>
        </div>
      ) : null}
      <div className="add-project-hint">{`This computer: ${pairing.addresses.join(', ')}, port ${pairing.port}`}</div>
      {routes.length ? <div className="add-project-hint">{`From the Internet: ${routes.join(', ')}`}</div> : null}
    </>
  );
}

type Device = DialogSnap['devices'][number];

function DeviceRow({ c, device }: Readonly<{ c: RemoteAccessController; device: Device }>) {
  const connected = c.status.clients.some((x) => x.id === device.id);
  const seen = device.lastSeenAt ? `last seen ${formatDate(new Date(device.lastSeenAt))}` : 'never connected';
  return (
    <div className="remote-device" data-id={device.id}>
      <div className="remote-device-text">
        <div className="remote-device-name">
          {device.name}
          {connected ? <span className="remote-device-live">connected</span> : null}
        </div>
        <div className="remote-device-meta">{`paired ${formatDate(new Date(device.pairedAt))}, ${connected ? 'now' : seen}`}</div>
      </div>
      <button
        type="button"
        className="remote-revoke-btn"
        title={`Remove ${device.name}`}
        aria-label={`Remove ${device.name}`}
        onClick={() => {
          void c.revoke(device.id);
        }}
      >
        {REVOKE_ICON}
      </button>
    </div>
  );
}

function Devices({ c, d }: Props) {
  const { pairing } = d;
  return (
    <>
      <div className="remote-section-head">
        <div className="remote-section-title">Paired devices</div>
        {pairing ? null : (
          <button
            type="button"
            className="add-project-browse-btn remote-pair-btn"
            onClick={() => {
              void c.startPairing();
            }}
          >
            Add a device
          </button>
        )}
      </div>
      {pairing ? <PairingCode copyLink={() => c.copyLink()} pairing={pairing} /> : null}
      {d.message ? <div className="remote-message">{d.message}</div> : null}
      {d.devices.length ? d.devices.map((device) => <DeviceRow key={device.id} c={c} device={device} />) : <div className="add-project-hint">No devices paired yet.</div>}
    </>
  );
}

type Form = NonNullable<DialogSnap['tunnelForm']>;

/** What the button that sends the form says. */
function submitLabel(busy: boolean, action: Form['action']): string {
  if (busy) return 'Working…';
  return action === 'remove' ? 'Remove' : 'Set up';
}

function TunnelForm({ c, d, form, tunnel }: Props & Readonly<{ form: Form; tunnel: Tunnel }>) {
  return (
    <div className="remote-tunnel-form">
      {tunnel[form.action].map((f) => (
        <React.Fragment key={f.key}>
          <label className="remote-field">
            <span>{f.label}</span>
            <input
              data-key={f.key}
              type={f.secret ? 'password' : 'text'}
              placeholder={f.placeholder || ''}
              autoComplete="off"
              spellCheck={false}
              defaultValue={form.values[f.key] || ''}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void c.submitTunnel();
              }}
            />
          </label>
          {f.hint ? <div className="add-project-hint">{f.hint}</div> : null}
        </React.Fragment>
      ))}
      {d.tunnelMessage ? <div className="remote-message remote-tunnel-error">{d.tunnelMessage}</div> : null}
      <div className="remote-tunnel-actions">
        <button type="button" className="add-project-browse-btn remote-tunnel-cancel" onClick={() => c.cancelTunnel()}>
          Cancel
        </button>
        <button
          type="button"
          className="add-project-browse-btn remote-tunnel-submit"
          disabled={d.tunnelBusy}
          onClick={() => {
            void c.submitTunnel();
          }}
        >
          {submitLabel(d.tunnelBusy, form.action)}
        </button>
      </div>
    </div>
  );
}

/** Whether a tunnel of this provider is set up. */
const isConfigured = (status: Status, provider: string): boolean => !!status.tunnels?.[provider]?.configured;

function TunnelCard({ c, d, provider, tunnel }: Props & Readonly<{ provider: string; tunnel: Tunnel }>) {
  const configured = isConfigured(c.status, provider);
  const state = c.tunnelState(provider);
  const form = d.tunnelForm?.provider === provider ? d.tunnelForm : null;
  return (
    <>
      <div className="remote-tunnel" data-provider={provider}>
        <div className="remote-device-text">
          <div className="remote-device-name">{tunnel.label}</div>
          <div className={`remote-device-meta remote-tunnel-state ${state.cls}`}>{state.text}</div>
        </div>
        {form ? null : (
          <div className="remote-tunnel-buttons">
            <button type="button" className="add-project-browse-btn remote-tunnel-open" data-action="setup" onClick={() => c.openTunnel(provider, 'setup')}>
              {configured ? 'Change…' : 'Set up…'}
            </button>
            {configured ? (
              <button type="button" className="add-project-browse-btn remote-tunnel-open" data-action="remove" onClick={() => c.openTunnel(provider, 'remove')}>
                Remove…
              </button>
            ) : null}
          </div>
        )}
      </div>
      {form ? <TunnelForm c={c} d={d} form={form} tunnel={tunnel} /> : null}
    </>
  );
}

/** Access from the Internet, the port and Close. */
function Internet({ c, d }: Props) {
  return (
    <>
      <div className="remote-section-title">Access from the Internet</div>
      <div className="add-project-hint">Away from this network, a phone reaches this computer through Cloudflare or ngrok, and can pair through them too. Only paired phones with this computer's access key get in, and what they send stays encrypted end to end.</div>
      {Object.entries(TUNNELS).map(([provider, tunnel]) => (
        <TunnelCard key={provider} c={c} d={d} provider={provider} tunnel={tunnel} />
      ))}
      <div className="remote-section-title">Port</div>
      <div className="folder-input-row">
        <input type="number" className="remote-port-input" min="1024" max="65535" defaultValue={String(c.status.port || '')} />
        <button
          type="button"
          className="add-project-browse-btn remote-port-btn"
          onClick={() => {
            void c.savePort();
          }}
        >
          Save
        </button>
      </div>
      <div className="add-project-actions">
        <button type="button" className="add-project-cancel-btn" onClick={() => c.close()}>
          Close
        </button>
      </div>
    </>
  );
}

export function DialogBody({ c, d }: Props) {
  return (
    <>
      <Head c={c} d={d} />
      <Devices c={c} d={d} />
      <Internet c={c} d={d} />
    </>
  );
}
