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
import type { RemoteDevice, RemotePairingAnswer, RemoteStatus } from '../../../common/ipc/p3-answers';
import { present } from '../../../common/present';
import { mountIsland } from '../../app/mount';
import { OverlayPortal, confirmOnTarget } from '../../ui/overlay-target';
import { activeElementInPage, byIdInPage, listenOnBothWindows } from '../sidebar/owner-document';
import { DialogBody, clock } from './RemoteDialogBody';

export type Status = RemoteStatus;
/** A pairing code that is shown. */
export type ShownPairing = Omit<RemotePairingAnswer, 'error'>;
type Pairing = ShownPairing & { knownIds: Set<string> };

const api = () => window.api;

const devicesText = (n: number) => `${n} device${n === 1 ? '' : 's'}`;

type TunnelForm = { provider: string; action: 'setup' | 'remove'; values: Record<string, string> };
export type DialogSnap = { devices: RemoteDevice[]; pairing: Pairing | null; message: string; tunnelForm: TunnelForm | null; tunnelMessage: string; tunnelBusy: boolean; focusKey: string | null; seq: number };

export const isAccessOn = ({ enabled, running }: Status): boolean => enabled && running;
export const hasAccessFailed = ({ enabled, running, error }: Status): boolean => enabled && !running && !!error;
const connectedTo = ({ clients }: Status): number => new Set(clients.map((c) => c.id)).size;

/** What the access is doing, in words. */
export function describeAccess(status: Status): string {
  if (isAccessOn(status)) {
    const n = connectedTo(status);
    const connected = n ? `, ${devicesText(n)} connected` : '';
    return `On, port ${status.port}${connected}`;
  }
  if (hasAccessFailed(status)) {
    return /already in use/.test(String(status.error)) ? `waiting: ${status.error}, trying again every few seconds` : `Could not start: ${status.error}`;
  }
  return 'Off';
}

/** Puts what is typed in the open tunnel form into the dialog's state, before it is drawn anew. */
function keepTunnelValues(d: DialogSnap | null, box: HTMLElement | null): void {
  if (!d || !d.tunnelForm || !box) return;
  for (const input of box.querySelectorAll<HTMLInputElement>('.remote-tunnel-form input')) d.tunnelForm.values[String(input.dataset.key)] = input.value;
}

function tunnelStateOf(status: Status, provider: string): { text: string; cls: string } {
  const t = status.tunnels?.[provider] || {};
  if (!t.configured) return { text: 'Not set up', cls: '' };
  if (t.error) return { text: t.error, cls: 'error' };
  if (t.url) return { text: t.url.replace(/^wss:\/\//, ''), cls: 'on' };
  if (t.running) return { text: 'Connecting…', cls: '' };
  return { text: status.enabled ? 'Not running' : 'Runs while access is on', cls: '' };
}

/** The switch in the header, pressed: the access turned on or off; turned on with no device paired yet, the dialog offers a code. */
async function pressSwitch(c: RemoteAccessController): Promise<void> {
  await c.setEnabled(!c.status.enabled);
  if (c.isOn() && !c.dialog && !(await api().listRemoteDevices()).length) c.open({ pair: true });
}

/** A code that lasts long enough to be sent, put in place of `shown`; null when there is none to copy, or the dialog moved on meanwhile. */
async function longerPairing(c: RemoteAccessController, d: NonNullable<RemoteAccessController['dialog']>, shown: Pairing): Promise<Pairing | null> {
  const result = await api().startRemotePairing(true);
  if (c.dialog !== d || d.pairing !== shown) return null;
  if (result.error || !result.link) {
    d.pairing = null;
    d.message = result.error ?? '';
    c.paint();
    return null;
  }
  d.pairing = { ...result, linkCopied: true, knownIds: shown.knownIds };
  return d.pairing;
}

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
  private readonly onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') this.close();
  };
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

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };
  get = () => this.snap;
  private emit() {
    this.snap = { dialog: this.dialog ? { ...this.dialog } : null, status: this.status };
    for (const l of [...this.listeners]) l();
  }

  isOn = () => isAccessOn(this.status);
  failed = () => hasAccessFailed(this.status);
  connectedCount = () => connectedTo(this.status);

  describe(): string {
    return describeAccess(this.status);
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
    const count = present(devicesBtn.querySelector('.remote-access-count'), 'count of devices');
    count.textContent = this.isOn() && paired ? `${n}/${paired}` : '';
    count.classList.toggle('none-connected', n === 0);
    devicesBtn.title = this.isOn() && paired ? `Mobile app: ${n} of ${paired} devices connected` : `Mobile app access: ${this.describe()}`;
    this.paintDot(this.isOn(), this.isOn() && n > 0);
    if (this.dialog) void this.refresh();
  }

  async setEnabled(enabled: boolean): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      this.status = await api().setRemoteAccessEnabled(enabled);
    } finally {
      this.busy = false;
    }
    this.render();
  }

  start(): void {
    this.els.switchBtn?.addEventListener('click', () => void pressSwitch(this));
    this.els.devicesBtn.addEventListener('click', () => this.open());
    api().onRemoteAccessStatus((next) => {
      this.status = next;
      this.render();
    });
    void api()
      .remoteAccessStatus()
      .then((next) => {
        this.status = next;
        this.render();
      });
  }

  // --- The dialog ---

  private secondsLeft(): number {
    return Math.max(0, Math.ceil((present(this.dialog?.pairing, 'pairing code').expiresAt - Date.now()) / 1000));
  }

  private openDialog(): DialogSnap {
    return present(this.dialog, 'open dialog');
  }

  /** Draws the dialog anew (the legacy innerHTML), keeping what is typed in the open form and its focus. */
  paint(): void {
    const d = this.dialog;
    if (!d) return;
    keepTunnelValues(this.dialog, this.box);
    const active = activeElementInPage();
    d.focusKey = active?.closest('.remote-tunnel-form') ? active.getAttribute('data-key') : null;
    d.seq++;
    this.emit();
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
      if (left === 0) {
        d.pairing = null;
        d.message = 'The pairing code expired.';
        this.paint();
        return;
      }
      const el = this.box?.querySelector('.remote-pair-expiry');
      if (el) el.textContent = clock(left);
    }, 1000);
    this.stopKeys?.();
    this.stopKeys = listenOnBothWindows('document', 'keydown', this.onKey);
    void api()
      .listRemoteDevices()
      .then((list) => {
        if (!this.dialog) return;
        this.dialog.devices = list;
        if (pair && this.isOn()) void this.startPairing();
        else this.paint();
      });
  }

  pair(): Promise<void> | void {
    if (this.isOn()) return this.startPairing();
    this.paint();
  }

  async startPairing(): Promise<void> {
    const d = this.openDialog();
    if (!this.status.enabled) await this.setEnabled(true);
    if (!this.isOn()) {
      d.message = this.describe();
      this.paint();
      return;
    }
    const result = await api().startRemotePairing();
    if (result.error) {
      d.pairing = null;
      d.message = result.error;
    } else {
      d.pairing = { ...result, knownIds: new Set(d.devices.map((x) => x.id)) };
      d.message = '';
    }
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
      const made = await longerPairing(this, d, shown);
      if (!made) return;
      pairing = made;
    }
    await api().writeClipboard(pairing.link);
    this.paint();
  }

  async refresh(): Promise<void> {
    const d = this.openDialog();
    d.devices = await api().listRemoteDevices();
    if (!this.dialog) return;
    const { pairing } = d;
    if (pairing) {
      const added = d.devices.find((x) => !pairing.knownIds.has(x.id));
      if (added) {
        d.pairing = null;
        d.message = `Paired with ${added.name}.`;
      } else if (!this.isOn()) d.pairing = null;
    }
    this.paint();
  }

  close(): void {
    if (this.ticker !== null) clearInterval(this.ticker);
    this.ticker = null;
    this.stopKeys?.();
    this.stopKeys = null;
    void api().cancelRemotePairing();
    this.dialog = null;
    this.box = null;
    this.emit();
  }

  async submitTunnel(): Promise<void> {
    const d = this.openDialog();
    keepTunnelValues(this.dialog, this.box);
    const { provider, action, values } = present(d.tunnelForm, 'tunnel form');
    d.tunnelBusy = true;
    d.tunnelMessage = '';
    this.paint();
    const result = action === 'remove' ? await api().removeRemoteTunnel(provider, values) : await api().setupRemoteTunnel(provider, values);
    d.tunnelBusy = false;
    if (result.error) d.tunnelMessage = result.error;
    else {
      d.tunnelForm = null;
      this.status = { ...this.status, tunnels: result.status };
    }
    this.paint();
  }

  openTunnel(provider: string, action: 'setup' | 'remove'): void {
    const d = this.openDialog();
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

  cancelTunnel(): void {
    const d = this.openDialog();
    d.tunnelForm = null;
    d.tunnelMessage = '';
    this.paint();
  }

  async savePort(): Promise<void> {
    const d = this.openDialog();
    const input = present(this.box?.querySelector<HTMLInputElement>('.remote-port-input'), 'port field');
    const result = await api().setRemoteAccessPort(Number(input.value));
    if (result.error) d.message = result.error;
    else {
      this.status = result;
      d.message = `Port set to ${result.port}.`;
      d.pairing = null;
    }
    this.render();
  }

  async revoke(id: string): Promise<void> {
    const d = this.openDialog();
    const device = d.devices.find((x) => x.id === id);
    if (!device || !confirmOnTarget(`Remove ${device.name}?\n\nIt is disconnected now and must be paired again to connect.`)) return;
    d.devices = await api().revokeRemoteDevice(device.id);
    d.message = '';
    this.paint();
  }

  tunnelState(provider: string): { text: string; cls: string } {
    return tunnelStateOf(this.status, provider);
  }
}

/** The dialog, while it is open, drawn anew at each paint. */
export function RemoteAccessDialog({ controller }: Readonly<{ controller: RemoteAccessController }>): React.ReactElement | null {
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
          <React.Fragment key={d.seq}>
            <DialogBody c={controller} d={present(controller.dialog, 'open dialog')} />
          </React.Fragment>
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
  React.useEffect(() => {
    setController(setupRemoteAccess());
  }, []);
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
