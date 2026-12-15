// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Remote access for the mobile companion app (remote-access.js) in React. In
// the sidebar header, the phone button opens the dialog, which has the switch
// that turns access on and off, the paired devices, each with an X to remove
// it, and Add a device for pairing another; then access from the Internet
// (Cloudflare, ngrok) and the port. The button is lit while access is on and
// counts the devices connected; a dot on the expand button shows it is on while
// the sidebar is collapsed. The server runs in main (remote-server.js). Its
// goldens (testing/golden/r6/__goldens__/remote-access-*.json) pin it.
import * as React from 'react';
import { createPortal } from 'react-dom';
import { mountIsland } from '../../app/mount';
import { OverlayPortal, confirmOnTarget } from '../../ui/overlay-target';
import { formatDate } from '../../ui/utils';
import { activeElementInPage, byIdInPage, listenOnBothWindows } from '../sidebar/owner-document';

type Client = { id: string };
type Tunnel = { configured?: boolean; error?: string; url?: string; running?: boolean; hostname?: string };
export type Status = {
  enabled: boolean; running: boolean; port: number | null; error: string | null; clients: Client[]; paired?: number;
  tunnels?: Record<string, Tunnel>;
};
type Device = { id: string; name: string; pairedAt: number; lastSeenAt?: number };
type Pairing = { qrSvg: string; link?: string; linkCopied?: boolean; expiresAt: number; addresses: string[]; port: number; routes?: Record<string, string>; knownIds: Set<string> };

type RemoteApi = {
  setRemoteAccessEnabled(on: boolean): Promise<Status>;
  listRemoteDevices(): Promise<Device[]>;
  onRemoteAccessStatus(cb: (status: Status) => void): unknown;
  remoteAccessStatus(): Promise<Status>;
  startRemotePairing(asLink?: boolean): Promise<Omit<Pairing, 'knownIds'> & { error?: string }>;
  setRemoteAccessPort(port: number): Promise<Status & { error?: string }>;
  setupRemoteTunnel(provider: string, values: Record<string, string>): Promise<{ error?: string; status?: Record<string, Tunnel> }>;
  removeRemoteTunnel(provider: string, values: Record<string, string>): Promise<{ error?: string; status?: Record<string, Tunnel> }>;
  revokeRemoteDevice(id: string): Promise<Device[]>;
  cancelRemotePairing(): unknown;
  writeClipboard(text: string): Promise<unknown>;
};
const api = (): RemoteApi => (window as unknown as { api: RemoteApi }).api;

type Field = { key: string; label: string; secret?: boolean; hint?: string; placeholder?: string };
const TUNNELS: Record<string, { label: string; setup: Field[]; remove: Field[] }> = {
  cloudflare: {
    label: 'Cloudflare',
    setup: [
      { key: 'apiToken', label: 'API token', secret: true, hint: 'It needs Cloudflare Tunnel › Edit and DNS › Edit. It is used now and not kept.' },
      { key: 'domain', label: 'Domain', placeholder: 'example.com' },
      { key: 'name', label: 'Name', placeholder: 'axiboard', hint: 'The address becomes name.domain.' },
    ],
    remove: [
      { key: 'apiToken', label: 'API token', secret: true, hint: 'To delete the tunnel and its DNS record on Cloudflare too. Leave it empty to only stop using it here.' },
    ],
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

const devicesText = (n: number) => `${n} device${n === 1 ? '' : 's'}`;
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

type TunnelForm = { provider: string; action: 'setup' | 'remove'; values: Record<string, string> };
type DialogSnap = { devices: Device[]; pairing: Pairing | null; message: string; tunnelForm: TunnelForm | null; tunnelMessage: string; tunnelBusy: boolean; focusKey: string | null; seq: number };

/** The access state, the header button and dot, and the open dialog, as remote-access.js keeps them. */
export class RemoteAccessController {
  status: Status = { enabled: false, running: false, port: null, error: null, clients: [], paired: 0 };
  private busy = false;
  dialog: DialogSnap | null = null;
  private ticker: ReturnType<typeof setInterval> | null = null;
  // Stops the Escape listener (on this document and the sidebar window's), while open.
  private stopKeys: (() => void) | null = null;
  private readonly listeners = new Set<() => void>();
  private snap: { dialog: DialogSnap | null; status: Status } = { dialog: null, status: this.status };
  /** The dot's React root, an element of its own (never in the page): the dot is portalled to the end of the expand button. */
  private readonly dotRoot = document.createElement('div');
  private readonly onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') this.close(); };
  box: HTMLElement | null = null;

  private readonly els: { switchBtn: HTMLElement | null; devicesBtn: HTMLElement; expandBtn: HTMLElement | null };

  constructor(els: { switchBtn: HTMLElement | null; devicesBtn: HTMLElement; expandBtn: HTMLElement | null }) {
    this.els = els;
    this.paintDot(false, false);
  }

  /** The dot on the expand button: on, and with devices connected. */
  private paintDot(on: boolean, connected: boolean): void {
    const button = this.els.expandBtn;
    if (!button) return;
    const className = `remote-access-dot${on ? ' on' : ''}${connected ? ' connected' : ''}`;
    mountIsland(this.dotRoot, createPortal(<span className={className} />, button), { sync: true });
  }

  subscribe = (l: () => void) => { this.listeners.add(l); return () => { this.listeners.delete(l); }; };
  get = () => this.snap;
  private emit() { this.snap = { dialog: this.dialog ? { ...this.dialog } : null, status: this.status }; for (const l of [...this.listeners]) l(); }

  isOn = () => this.status.enabled && this.status.running;
  failed = () => this.status.enabled && !this.status.running && !!this.status.error;
  connectedCount = () => new Set(this.status.clients.map(c => c.id)).size;

  describe(): string {
    if (this.isOn()) {
      const n = this.connectedCount();
      return `On, port ${this.status.port}${n ? `, ${devicesText(n)} connected` : ''}`;
    }
    if (this.failed()) {
      return /already in use/.test(this.status.error as string)
        ? `waiting: ${this.status.error}, trying again every few seconds`
        : `Could not start: ${this.status.error}`;
    }
    return 'Off';
  }

  /** The header button, its switch and the dot; the dialog refreshes. */
  render(): void {
    const n = this.connectedCount();
    const paired = this.status.paired || 0;
    const { switchBtn, devicesBtn } = this.els;
    if (switchBtn) {
      switchBtn.classList.toggle('on', this.isOn());
      switchBtn.classList.toggle('error', this.failed());
      switchBtn.setAttribute('aria-checked', String(this.status.enabled));
      switchBtn.title = `Mobile app access: ${this.describe()}`;
    }
    devicesBtn.classList.toggle('on', this.isOn());
    devicesBtn.classList.toggle('error', this.failed());
    const count = devicesBtn.querySelector('.remote-access-count')!;
    count.textContent = this.isOn() && paired ? `${n}/${paired}` : '';
    count.classList.toggle('none-connected', n === 0);
    devicesBtn.title = this.isOn() && paired ? `Mobile app: ${n} of ${paired} devices connected` : `Mobile app access: ${this.describe()}`;
    this.paintDot(this.isOn(), this.isOn() && n > 0);
    if (this.dialog) void this.refresh();
  }

  async setEnabled(enabled: boolean): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try { this.status = await api().setRemoteAccessEnabled(enabled); } finally { this.busy = false; }
    this.render();
  }

  start(): void {
    this.els.switchBtn?.addEventListener('click', async () => {
      await this.setEnabled(!this.status.enabled);
      if (this.isOn() && !this.dialog && !(await api().listRemoteDevices()).length) this.open({ pair: true });
    });
    this.els.devicesBtn.addEventListener('click', () => this.open());
    api().onRemoteAccessStatus((next) => { this.status = next; this.render(); });
    void api().remoteAccessStatus().then((next) => { this.status = next; this.render(); });
  }

  // --- The dialog ---

  private secondsLeft(): number { return Math.max(0, Math.ceil((this.dialog!.pairing!.expiresAt - Date.now()) / 1000)); }

  /** Draws the dialog anew (the legacy innerHTML), keeping what is typed in the open form and its focus. */
  paint(): void {
    const d = this.dialog;
    if (!d) return;
    this.keepTunnelValues();
    const active = activeElementInPage() as HTMLElement | null;
    d.focusKey = active?.closest?.('.remote-tunnel-form') ? (active.dataset.key ?? null) : null;
    d.seq++;
    this.emit();
  }

  private keepTunnelValues(): void {
    const d = this.dialog;
    if (!d || !d.tunnelForm || !this.box) return;
    for (const input of this.box.querySelectorAll<HTMLInputElement>('.remote-tunnel-form input')) d.tunnelForm.values[input.dataset.key!] = input.value;
  }

  open({ pair = false } = {}): void {
    if (this.dialog) {
      if (pair) void this.pair();
      return;
    }
    this.dialog = { devices: [], pairing: null, message: '', tunnelForm: null, tunnelMessage: '', tunnelBusy: false, focusKey: null, seq: 0 };
    this.emit();
    this.ticker = setInterval(() => {
      const d = this.dialog;
      if (!d || !d.pairing) return;
      const left = this.secondsLeft();
      if (left === 0) { d.pairing = null; d.message = 'The pairing code expired.'; this.paint(); return; }
      const el = this.box?.querySelector('.remote-pair-expiry');
      if (el) el.textContent = clock(left);
    }, 1000);
    this.stopKeys?.();
    this.stopKeys = listenOnBothWindows('document', 'keydown', this.onKey as (event: Event) => void);
    void api().listRemoteDevices().then((list) => {
      if (!this.dialog) return;
      this.dialog.devices = list;
      if (pair && this.isOn()) void this.startPairing();
      else this.paint();
    });
  }

  pair(): Promise<void> | void { return this.isOn() ? this.startPairing() : this.paint(); }

  async startPairing(): Promise<void> {
    const d = this.dialog!;
    if (!this.status.enabled) await this.setEnabled(true);
    if (!this.isOn()) { d.message = this.describe(); this.paint(); return; }
    const result = await api().startRemotePairing();
    if (result.error) { d.pairing = null; d.message = result.error; }
    else { d.pairing = { ...result, knownIds: new Set(d.devices.map(x => x.id)) }; d.message = ''; }
    this.paint();
  }

  /**
   * The pairing code as a link, for a device with no camera on this screen. It
   * has a way to go, so the first copy is of a new code that lasts longer; the
   * next ones are of the same, or the one already sent would stop working.
   */
  async copyLink(): Promise<void> {
    const d = this.dialog;
    const shown = d?.pairing;
    if (!d || !shown?.link) return;
    let pairing = shown;
    if (!shown.linkCopied) {
      const result = await api().startRemotePairing(true);
      if (this.dialog !== d || d.pairing !== shown) return;
      if (result.error || !result.link) { d.pairing = null; d.message = result.error ?? ''; this.paint(); return; }
      pairing = d.pairing = { ...result, linkCopied: true, knownIds: shown.knownIds };
    }
    await api().writeClipboard(pairing.link!);
    this.paint();
  }

  async refresh(): Promise<void> {
    const d = this.dialog!;
    d.devices = await api().listRemoteDevices();
    if (!this.dialog) return;
    if (d.pairing) {
      const added = d.devices.find(x => !d.pairing!.knownIds.has(x.id));
      if (added) { d.pairing = null; d.message = `Paired with ${added.name}.`; }
      else if (!this.isOn()) d.pairing = null;
    }
    this.paint();
  }

  close(): void {
    if (this.ticker !== null) clearInterval(this.ticker);
    this.ticker = null;
    this.stopKeys?.();
    this.stopKeys = null;
    api().cancelRemotePairing();
    this.dialog = null;
    this.box = null;
    this.emit();
  }

  async submitTunnel(): Promise<void> {
    const d = this.dialog!;
    this.keepTunnelValues();
    const { provider, action, values } = d.tunnelForm!;
    d.tunnelBusy = true;
    d.tunnelMessage = '';
    this.paint();
    const result = action === 'remove' ? await api().removeRemoteTunnel(provider, values) : await api().setupRemoteTunnel(provider, values);
    d.tunnelBusy = false;
    if (result.error) d.tunnelMessage = result.error;
    else { d.tunnelForm = null; this.status = { ...this.status, tunnels: result.status }; }
    this.paint();
  }

  openTunnel(provider: string, action: 'setup' | 'remove'): void {
    const d = this.dialog!;
    const t = this.status.tunnels?.[provider] || {};
    if (provider === 'ngrok' && action === 'remove') {
      if (!confirmOnTarget('Stop using ngrok on this computer?\n\nPhones that connect through it fall back to the other ways.')) return;
      d.tunnelForm = { provider, action, values: {} };
      void this.submitTunnel();
      return;
    }
    const [name, ...domain] = (action === 'setup' && t.hostname ? t.hostname : '').split('.');
    d.tunnelForm = { provider, action, values: provider === 'cloudflare' && name ? { name, domain: domain.join('.') } : {} };
    d.tunnelMessage = '';
    this.paint();
    d.focusKey = '__first__';
  }

  cancelTunnel(): void { const d = this.dialog!; d.tunnelForm = null; d.tunnelMessage = ''; this.paint(); }

  async savePort(): Promise<void> {
    const d = this.dialog!;
    const input = this.box!.querySelector<HTMLInputElement>('.remote-port-input')!;
    const result = await api().setRemoteAccessPort(Number(input.value));
    if (result.error) d.message = result.error;
    else { this.status = result; d.message = `Port set to ${result.port}.`; d.pairing = null; }
    this.render();
  }

  async revoke(id: string): Promise<void> {
    const d = this.dialog!;
    const device = d.devices.find(x => x.id === id);
    if (!device || !confirmOnTarget(`Remove ${device.name}?\n\nIt is disconnected now and must be paired again to connect.`)) return;
    d.devices = await api().revokeRemoteDevice(device.id);
    d.message = '';
    this.paint();
  }

  tunnelState(provider: string): { text: string; cls: string } {
    const t = this.status.tunnels?.[provider] || {};
    if (!t.configured) return { text: 'Not set up', cls: '' };
    if (t.error) return { text: t.error, cls: 'error' };
    if (t.url) return { text: t.url.replace(/^wss:\/\//, ''), cls: 'on' };
    if (t.running) return { text: 'Connecting…', cls: '' };
    return { text: this.status.enabled ? 'Not running' : 'Runs while access is on', cls: '' };
  }
}

const REVOKE_ICON = <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="M3 3l6 6M9 3l-6 6" /></svg>;

function DialogBody({ c, d }: { c: RemoteAccessController; d: DialogSnap }) {
  const on = c.isOn();
  const failed = c.failed();
  const status = c.status;
  const pairing = d.pairing;
  return (
    <>
      <div className="remote-dialog-head">
        <h3>Mobile app access</h3>
        <button type="button" role="switch" aria-checked={status.enabled} aria-label="Mobile app access" className={`remote-dialog-switch ${on ? 'on' : ''} ${failed ? 'error' : ''}`} onClick={() => { d.message = ''; c.dialog!.message = ''; void c.setEnabled(!status.enabled); }}><span className="remote-switch-track"><span className="remote-switch-knob"></span></span></button>
      </div>
      <div className={`remote-state ${on ? 'on' : ''}`}>{c.describe()}</div>
      <div className="add-project-hint">While it is on, a paired phone or tablet on the same network (or the same Tailscale network, or from the Internet below) can see and drive Axiboard. Everything it sends is encrypted end to end.</div>
      <div className="remote-section-head">
        <div className="remote-section-title">Paired devices</div>
        {pairing ? null : <button type="button" className="add-project-browse-btn remote-pair-btn" onClick={() => { void c.startPairing(); }}>Add a device</button>}
      </div>
      {pairing ? (
        <>
          <div className="remote-qr" dangerouslySetInnerHTML={{ __html: pairing.qrSvg }}></div>
          <div className="add-project-hint">Scan it with the Axiboard app on your phone or tablet. The code works once and expires in <span className="remote-pair-expiry">{clock(Math.max(0, Math.ceil((pairing.expiresAt - Date.now()) / 1000)))}</span>.</div>
          {pairing.link ? (
            <div className="remote-pair-link">
              <div className="add-project-hint">{pairing.linkCopied
                ? 'Link copied. Paste it in Axiboard Remote on the other computer, or open it there. Keep this window open until it is paired: closing it cancels the link.'
                : 'On another computer, pair with a link instead: it lasts ten minutes, and whoever has it can pair until then.'}</div>
              <button type="button" className="add-project-browse-btn remote-copy-link-btn" onClick={() => { void c.copyLink(); }}>{pairing.linkCopied ? 'Copy again' : 'Copy link'}</button>
            </div>
          ) : null}
          <div className="add-project-hint">{`This computer: ${pairing.addresses.join(', ')}, port ${pairing.port}`}</div>
          {Object.keys(pairing.routes || {}).length ? <div className="add-project-hint">{`From the Internet: ${Object.values(pairing.routes!).map(url => url.replace(/^wss:\/\//, '')).join(', ')}`}</div> : null}
        </>
      ) : null}
      {d.message ? <div className="remote-message">{d.message}</div> : null}
      {d.devices.length ? d.devices.map(device => {
        const connected = status.clients.some(x => x.id === device.id);
        const seen = device.lastSeenAt ? `last seen ${formatDate(new Date(device.lastSeenAt))}` : 'never connected';
        return (
          <div key={device.id} className="remote-device" data-id={device.id}>
            <div className="remote-device-text">
              <div className="remote-device-name">{device.name}{connected ? <span className="remote-device-live">connected</span> : null}</div>
              <div className="remote-device-meta">{`paired ${formatDate(new Date(device.pairedAt))}, ${connected ? 'now' : seen}`}</div>
            </div>
            <button type="button" className="remote-revoke-btn" title={`Remove ${device.name}`} aria-label={`Remove ${device.name}`} onClick={() => { void c.revoke(device.id); }}>{REVOKE_ICON}</button>
          </div>
        );
      }) : <div className="add-project-hint">No devices paired yet.</div>}
      <div className="remote-section-title">Access from the Internet</div>
      <div className="add-project-hint">Away from this network, a phone reaches this computer through Cloudflare or ngrok, and can pair through them too. Only paired phones with this computer's access key get in, and what they send stays encrypted end to end.</div>
      {Object.keys(TUNNELS).map(provider => {
        const t = status.tunnels?.[provider] || {};
        const state = c.tunnelState(provider);
        const open = d.tunnelForm?.provider === provider;
        return (
          <React.Fragment key={provider}>
            <div className="remote-tunnel" data-provider={provider}>
              <div className="remote-device-text">
                <div className="remote-device-name">{TUNNELS[provider]!.label}</div>
                <div className={`remote-device-meta remote-tunnel-state ${state.cls}`}>{state.text}</div>
              </div>
              {open ? null : (
                <div className="remote-tunnel-buttons">
                  <button type="button" className="add-project-browse-btn remote-tunnel-open" data-action="setup" onClick={() => c.openTunnel(provider, 'setup')}>{t.configured ? 'Change…' : 'Set up…'}</button>
                  {t.configured ? <button type="button" className="add-project-browse-btn remote-tunnel-open" data-action="remove" onClick={() => c.openTunnel(provider, 'remove')}>Remove…</button> : null}
                </div>
              )}
            </div>
            {open ? (
              <div className="remote-tunnel-form">
                {TUNNELS[provider]![d.tunnelForm!.action].map(f => (
                  <React.Fragment key={f.key}>
                    <label className="remote-field"><span>{f.label}</span>
                      <input data-key={f.key} type={f.secret ? 'password' : 'text'} placeholder={f.placeholder || ''} autoComplete="off" spellCheck={false} defaultValue={d.tunnelForm!.values[f.key] || ''} onKeyDown={(e) => { if (e.key === 'Enter') void c.submitTunnel(); }} /></label>
                    {f.hint ? <div className="add-project-hint">{f.hint}</div> : null}
                  </React.Fragment>
                ))}
                {d.tunnelMessage ? <div className="remote-message remote-tunnel-error">{d.tunnelMessage}</div> : null}
                <div className="remote-tunnel-actions">
                  <button type="button" className="add-project-browse-btn remote-tunnel-cancel" onClick={() => c.cancelTunnel()}>Cancel</button>
                  <button type="button" className="add-project-browse-btn remote-tunnel-submit" disabled={d.tunnelBusy} onClick={() => { void c.submitTunnel(); }}>{d.tunnelBusy ? 'Working…' : d.tunnelForm!.action === 'remove' ? 'Remove' : 'Set up'}</button>
                </div>
              </div>
            ) : null}
          </React.Fragment>
        );
      })}
      <div className="remote-section-title">Port</div>
      <div className="folder-input-row">
        <input type="number" className="remote-port-input" min="1024" max="65535" defaultValue={String(status.port || '')} />
        <button type="button" className="add-project-browse-btn remote-port-btn" onClick={() => { void c.savePort(); }}>Save</button>
      </div>
      <div className="add-project-actions">
        <button type="button" className="add-project-cancel-btn" onClick={() => c.close()}>Close</button>
      </div>
    </>
  );
}

/** The dialog, while it is open, drawn anew at each paint. */
export function RemoteAccessDialog({ controller }: { controller: RemoteAccessController }): React.ReactElement | null {
  const snap = React.useSyncExternalStore(controller.subscribe, controller.get);
  const box = React.useRef<HTMLDivElement>(null);
  const d = snap.dialog;
  React.useLayoutEffect(() => {
    controller.box = box.current;
    const live = controller.dialog;
    if (!live || !box.current) return;
    if (live.focusKey === '__first__') box.current.querySelector<HTMLInputElement>('.remote-tunnel-form input')?.focus();
    else if (live.focusKey) box.current.querySelector<HTMLInputElement>(`.remote-tunnel-form input[data-key="${live.focusKey}"]`)?.focus();
  }, [snap, controller, d]);
  if (!d) return null;
  return (
    <OverlayPortal kind="dialog">
      <div className="add-project-overlay" data-react-owned="">
        <div className="add-project-dialog remote-access-dialog" ref={box}>
          <React.Fragment key={d.seq}><DialogBody c={controller} d={controller.dialog!} /></React.Fragment>
        </div>
      </div>
    </OverlayPortal>
  );
}

/** Sets the controller up on the page's header and mounts the dialog's island. */
export function setupRemoteAccess(): RemoteAccessController | null {
  const devicesBtn = byIdInPage('remote-access-devices-btn');
  if (!devicesBtn) return null;
  const controller = new RemoteAccessController({
    switchBtn: byIdInPage('remote-access-switch'),
    devicesBtn,
    expandBtn: byIdInPage('sidebar-expand-btn'),
  });
  controller.start();
  return controller;
}

/** As one component (the golden tests). */
export function RemoteAccess(): React.ReactElement | null {
  const [controller, setController] = React.useState<RemoteAccessController | null>(null);
  React.useEffect(() => { setController(setupRemoteAccess()); }, []);
  return controller ? <RemoteAccessDialog controller={controller} /> : null;
}

type Golden<V> = {
  loadLegacy: (opts: object) => Promise<object>;
  renderReact: (element: React.ReactElement, opts: object) => Promise<V>;
};

export async function renderRemoteAccess<V>(golden: Golden<V>, opts: object): Promise<V> {
  const env = await golden.loadLegacy(opts);
  return golden.renderReact(<RemoteAccess />, { env });
}
