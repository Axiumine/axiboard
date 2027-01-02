// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { create } from 'zustand';

import { agentStaleKeys } from '@/agents/events';
import { clearHandoffs } from '@/agents/handoff';
import { DemoClient } from '@/demo/client';
import { DEMO_DESKTOP, isDemo } from '@/demo/demo';
import { ConnectionError, pairWithDesktop, RemoteClient, type ConnectionStatus, type RequestOptions, type RouteName } from '@/remote/client';
import type { Params, RemoteMethod, Result } from '@axiboard/shared/remote/contract';
import type { DesktopEvent } from '@axiboard/shared/remote/events';
import { countsFor } from '@axiboard/shared/notifications-model';
import { overviewLayoutKey } from '@/overview/keys';
import { refreshSchedules } from '@/projects/refresh-schedules';
import { queryClient } from '@/remote/query';
import type { PairingPayload } from '@/remote/pairing';
import { notificationsChanged } from '@/notifications/cache';
import { applyDiffEvent, diffsFrom, type PendingDiffs } from '@/diffs/model';
import { OWN_WINDOW } from '@/shell/own-window';
import { tellWindows } from '@/shell/windows';
import { applyLiveEvent, liveFromStates, noticesFrom, type LiveState, type Notices } from '@/sessions/model';
import { listRefresh } from '@/sessions/refresh';
import { desktopFromPairing, keyPairOf, linkOf, loadPaired, removeAllDesktops, removeDesktop, removeOlder, saveDesktop, setActiveDesktop, withHello, type SavedDesktop } from './desktops';

// The paired computers, the one in use, the connection to it, and the live
// state of its sessions. Screens read this store; desktop events update it and refresh
// the query cache.

type ConnectionStore = {
  loaded: boolean;
  /** Why the keychain did not give the paired computers, until it does; nothing is loaded then. */
  unreadable: string | null;
  /** Every paired computer; one is connected at a time. */
  desktops: SavedDesktop[];
  /** The computer in use. */
  desktop: SavedDesktop | null;
  status: ConnectionStatus;
  /** When the computer in use stopped answering, after it had; null while it answers, or when it never did. */
  offlineSince: number | null;
  live: Record<string, LiveState>;
  /** Unread and needs-you marks, shared with the desktop. */
  notices: Notices;
  /** IDE diffs waiting for an answer, by diff id. */
  diffs: PendingDiffs;
  /** The session open on screen: not announced as needing you, and read on the desktop too. */
  viewing: string | null;
  setViewing(sessionId: string | null): void;
  /** The app came to the foreground or left it: in the background nothing is on screen. */
  setForeground(active: boolean): void;
  /** Read every live session's state again. */
  refreshLive(): Promise<void>;
  /** Load the saved computer and connect to it. */
  init(): Promise<void>;
  /** Forget every computer, when they cannot be read. */
  startOver(): Promise<void>;
  /** Use the demo (demo/demo.ts): sample data, no computer. It is never saved. */
  startDemo(): void;
  /** Leave the demo: back to no computer. */
  leaveDemo(): void;
  /** Pair with the computer in a scanned QR code, through `route`, then connect to it. */
  pair(payload: PairingPayload, deviceName: string, route?: RouteName): Promise<void>;
  /** Reach the computer another way (local network, Cloudflare, ngrok), from now on. */
  setRoute(route: RouteName): Promise<void>;
  /** Use another paired computer. Ask through switchComputer (store/switch-computer.ts), which sees that nothing is lost. */
  switchTo(deviceId: string): Promise<void>;
  /** Call a paired computer `name` on this phone. */
  rename(deviceId: string, name: string): Promise<void>;
  /** Forget a computer on this phone, the one in use when not said; the next one, if any, takes its place. */
  forget(deviceId?: string): Promise<void>;
  /** Reconnect now instead of waiting for the next retry. */
  reconnect(): void;
  /** Ask the computer something small, and connect again when nothing answers. */
  checkConnection(): void;
};

/** The connection in use: to a computer, or the demo's stand-in for one. */
type Client = Pick<RemoteClient, 'start' | 'stop' | 'restart' | 'request'>;

/** How long the computer has to answer a check. */
const CHECK_TIMEOUT_MS = 15_000;

let client: Client | null = null;
let foreground = true;
/** When the computer stopped answering, as `status` comes after `before`. */
function offlineSince(before: { status: ConnectionStatus; offlineSince: number | null }, status: ConnectionStatus): number | null {
  if (status.state === 'online') return null;
  return before.status.state === 'online' ? Date.now() : before.offlineSince;
}

const noNotices = (): Notices => ({ ready: new Set(), attention: new Set() });

type DesktopEventListener = (event: DesktopEvent, args: any[]) => void;
const eventListeners = new Set<DesktopEventListener>();

/** Hear every event from the computer (terminal output, state changes). Returns the unsubscribe. */
export function onDesktopEvent(listener: DesktopEventListener): () => void {
  eventListeners.add(listener);
  return () => {
    eventListeners.delete(listener);
  };
}

const computerListeners = new Set<() => void>();

/** Hear that another computer is in use (or none): what was kept of the last one goes. Returns the unsubscribe. */
export function onComputerChange(listener: () => void): () => void {
  computerListeners.add(listener);
  return () => {
    computerListeners.delete(listener);
  };
}

/**
 * Forget every answer of the last computer. Not queryClient.clear(), which the
 * screens on show do not hear: they would keep the last computer's data.
 */
function forgetAnswers() {
  queryClient.removeQueries({ type: 'inactive' });
  queryClient.resetQueries().catch(() => {});
}

/** Call the computer. Rejects when not connected. */
export function request<M extends RemoteMethod>(method: M, params?: Params<M>, options?: RequestOptions): Promise<Result<M>>;
/** A method whose answer the contract does not describe yet: the caller says what it expects. */
export function request<T>(method: RemoteMethod, params?: readonly unknown[], options?: RequestOptions): Promise<T>;
export function request(method: RemoteMethod, params: readonly unknown[] = [], options?: RequestOptions): Promise<unknown> {
  if (!client) return Promise.reject(new Error('No computer is paired'));
  return client.request<unknown>(method, params, options);
}

/**
 * The queries a knowledge-changed event reads again (remote-knowledge.js): an
 * index job moved, or a project's settings or ADR changed, for its project;
 * without a project, CBM's program or its own settings changed (a phone, the
 * computer's Settings, the defaults the app applies, a download): every
 * project's, and Settings › Node Knowledge's (settings/knowledge.ts, its keys
 * here because it imports this module). Only the queries on screen are read again.
 */
export function knowledgeChangedKeys(payload: unknown): string[][] {
  const projectId = payload && typeof payload === 'object' ? (payload as { projectId?: string | null }).projectId : null;
  if (projectId)
    return [
      ['knowledge', projectId],
      ['knowledge-data', projectId],
    ];
  return [['knowledge'], ['knowledge-data'], ['knowledge-config'], ['knowledge-binary']];
}

/** The computer's speech engines, and whether one is there to dictate with. */
const SPEECH_KEYS = [['speech'], ['dictation']];

/** What to read again when the computer's settings changed: which engine and which model are in use are two of them. */
export function settingsChangedKeys(change: unknown): string[][] {
  const changed = (change as { changed?: unknown } | undefined)?.changed;
  const isOfVoice = Array.isArray(changed) && changed.some((key) => String(key).startsWith('voice'));
  return [['global-settings'], ...(isOfVoice ? [...SPEECH_KEYS, ['local-model']] : [])];
}

/** The query a factory-changed event reads again (remote-factory.ts): the project's, or every project's without an id. */
export function factoryChangedKey(payload: unknown): string[] {
  return typeof payload === 'string' && payload ? ['factory', payload] : ['factory'];
}

/** The query a merge-queue-changed event reads again (remote-merge-queue.ts): the project's, or every project's without an id. */
export function mergeQueueChangedKey(payload: unknown): string[] {
  return typeof payload === 'string' && payload ? ['merge-queue', payload] : ['merge-queue'];
}

/** The queries an activity-changed event reads again (remote-activity.ts): the project's, or every project's when the event names none (or a project the phone has no use for). */
export function activityChangedKey(payload: unknown): string[] {
  return typeof payload === 'string' && payload ? ['activity', payload] : ['activity'];
}

/** Whether the computer is connected and offers `method` (older desktops lack newer ones). */
export function hasCapability(status: ConnectionStatus, method: string): boolean {
  return status.state === 'online' && status.hello.methods.includes(method);
}

/** `hasCapability` for the connection now. */
export function useCapability(method: RemoteMethod): boolean {
  return useConnection((s) => hasCapability(s.status, method));
}

export const useConnection = create<ConnectionStore>((set, get) => {
  /** The states of the computer in use were read once: a session they did not hold has started since. */
  let liveRead = false;

  /** The live states as they are now. A session that started, here or on the computer, is in the lists at once: they may be resting. */
  function setLive(live: Record<string, LiveState>) {
    const before = get().live;
    if (live === before) return;
    set({ live });
    if (liveRead && Object.keys(live).some((id) => !(id in before))) listRefresh.now();
  }

  async function refreshLive() {
    try {
      const states = await request<any[]>('get-session-states');
      setLive(liveFromStates(states, get().live));
      liveRead = true;
    } catch {}
  }

  async function refreshDiffs() {
    try {
      set({ diffs: diffsFrom(await request('list-pending-diffs')) });
    } catch {}
  }

  async function refreshNotices() {
    try {
      set({ notices: noticesFrom(await request('get-session-notices')) });
    } catch {}
  }

  // The desktop counts the session on this screen as seen, so it stays read there.
  function tellViewing() {
    if (get().status.state !== 'online') return;
    request('set-viewing', [foreground ? get().viewing : null]).catch(() => {});
  }

  /** `desktop` as it is now, in the list and, when it is the one in use, there too. */
  function put(desktop: SavedDesktop) {
    const { desktops, desktop: current } = get();
    set({
      desktops: desktops.some((d) => d.deviceId === desktop.deviceId) ? desktops.map((d) => (d.deviceId === desktop.deviceId ? desktop : d)) : [...desktops, desktop],
      ...(current?.deviceId === desktop.deviceId ? { desktop } : {}),
    });
  }

  /** Put `desktop` (or none) in use, with nothing left of the last one, and connect to it. */
  function startUsing(desktop: SavedDesktop | null) {
    client?.stop();
    client = null;
    liveRead = false;
    listRefresh.cancel();
    clearHandoffs();
    set({ desktop, status: { state: desktop ? 'connecting' : 'closed' }, offlineSince: null, live: {}, notices: noNotices(), diffs: {}, viewing: null });
    // First: the screens on show ask again at once, and the new computer is the one they ask.
    if (desktop) connect(desktop);
    forgetAnswers();
    for (const listener of computerListeners) {
      try {
        listener();
      } catch {}
    }
  }

  function connect(desktop: SavedDesktop) {
    client?.stop();
    const listen: Pick<ConstructorParameters<typeof RemoteClient>[0], 'onStatus' | 'onEvent'> = {
      onStatus: (status) => {
        // A connection that was left behind has nothing to say about this one.
        if (client !== own) return;
        set({ status, offlineSince: offlineSince(get(), status) });
        if (status.state === 'online') {
          // Everything may have changed while offline.
          refreshLive();
          refreshNotices();
          refreshDiffs();
          tellViewing();
          queryClient.invalidateQueries();
          // The address that worked, and the access key and Internet routes the hello brings.
          if (isDemo(desktop)) return;
          const current = get().desktop ?? desktop;
          const learned = withHello(current, status.hello) ?? current;
          const lastAddress = (desktop.route ?? 'lan') === 'lan' ? status.address : current.lastAddress;
          if (learned !== current || lastAddress !== current.lastAddress) {
            const updated = { ...learned, lastAddress };
            put(updated);
            // A window of its own hears the same as the main one, which may know more by now (a name given): that one saves.
            if (OWN_WINDOW === null) saveDesktop(updated).catch(() => {});
          }
        }
      },
      onEvent: (event, args) => {
        if (client !== own) return;
        for (const listener of eventListeners) {
          try {
            listener(event, args);
          } catch {}
        }
        // What the event makes old of the agents (agents/events); some events also mean something else, below.
        for (const queryKey of agentStaleKeys(event)) void queryClient.invalidateQueries({ queryKey: [...queryKey] });
        if (event === 'agent-profiles-changed' || event === 'agent-squads-changed' || event === 'unattended-changed') return;
        if (event === 'session-notices-changed') {
          set({ notices: noticesFrom(args[0]) });
          return;
        }
        if (event === 'projects-changed') {
          // 'sessions': one wrote, was renamed or archived. Anything else changes the projects themselves.
          if (args[0] === 'sessions') listRefresh.ask();
          else listRefresh.now();
          // A session just started sends nothing else until it works.
          refreshLive();
          if (args[0] === 'project') queryClient.invalidateQueries({ queryKey: ['project-plan'] });
          // A task made, changed or run is said this way too; an older computer gives no reason.
          if (args[0] !== 'sessions') void refreshSchedules(queryClient);
          return;
        }
        if (event === 'prompt-improver-settings-changed') {
          // Changed on the computer or by another phone (remote-prompt-improver.js).
          // Inline, not through prompt-improver/queries, which imports this module.
          if (args[0] && typeof args[0] === 'object') {
            queryClient.setQueryData<any>(['prompt-improver-settings'], (old: any) => (old ? { ...old, settings: args[0] } : old));
          }
          return;
        }
        if (event === 'global-settings-changed') {
          // Changed on the computer, by another phone or by this one (remote-settings.js).
          // The event carries the stored settings, not the values in force: read those again.
          for (const queryKey of settingsChangedKeys(args[0])) void queryClient.invalidateQueries({ queryKey });
          return;
        }
        if (event === 'voice-changed') {
          // It hears, thinks or does something else, or its plan is at another step.
          void queryClient.invalidateQueries({ queryKey: ['voice'] });
          return;
        }
        if (event === 'computer-shortcuts-changed') {
          // The keys of a command changed, on the computer or from another device.
          void queryClient.invalidateQueries({ queryKey: ['computer-shortcuts'] });
          return;
        }
        if (event === 'external-apps-changed') {
          // The apps outside Axiboard, their switch or the last use of one, on the computer or from another device.
          void queryClient.invalidateQueries({ queryKey: ['external-apps'] });
          return;
        }
        if (event === 'local-models-changed') {
          // A download of a local model started or ended, on the computer or from another device.
          void queryClient.invalidateQueries({ queryKey: ['local-model'] });
          return;
        }
        if (event === 'speech-changed') {
          // A speech engine is on its way, came, was chosen or deleted, on the computer or from another device.
          for (const queryKey of SPEECH_KEYS) void queryClient.invalidateQueries({ queryKey });
          return;
        }
        if (event === 'notifications-changed') {
          // Read, archived, deleted or come, on the computer or on any phone.
          notificationsChanged(countsFor(args[0], args[1], get().desktop?.deviceId));
          return;
        }
        if (event === 'command-catalog-updated') {
          // The computer read newer CLI docs for the command catalog (command-docs-refresh.js).
          queryClient.invalidateQueries({ queryKey: ['command-catalog'] });
          return;
        }
        if (event === 'project-plan-changed') {
          queryClient.invalidateQueries({ queryKey: ['project-plan', args[0]] });
          return;
        }
        if (event === 'factory-changed') {
          // A job moved, a question came, or the factory was paused, on the computer or from another phone.
          queryClient.invalidateQueries({ queryKey: factoryChangedKey(args[0]) });
          return;
        }
        if (event === 'merge-queue-changed') {
          // A commit was sent, checked or landed, or the queue was paused, on the computer or from another phone.
          queryClient.invalidateQueries({ queryKey: mergeQueueChangedKey(args[0]) });
          return;
        }
        if (event === 'overview-layout-changed') {
          // A project's Overview was composed again, or the common one, on the computer or from another device. Its sources: overview/queries.
          queryClient.invalidateQueries({ queryKey: overviewLayoutKey(args[0]) });
          return;
        }
        if (event === 'installers-changed') {
          // An install moved, or the list or its settings changed, on the computer or from another device.
          queryClient.invalidateQueries({ queryKey: ['installers'] });
          return;
        }
        if (event === 'activity-changed') {
          // More of the past was read, a switch changed, or a review started, on the computer or from another phone.
          queryClient.invalidateQueries({ queryKey: activityChangedKey(args[0]) });
          return;
        }
        if (event === 'sessions-later-changed') {
          // Set aside or brought back, on the computer, by another phone or by its date.
          queryClient.invalidateQueries({ queryKey: ['sessions-later'] });
          return;
        }
        if (event === 'session-pull-requests-changed') {
          queryClient.invalidateQueries({ queryKey: ['session-pull-requests'] });
          return;
        }
        if (event === 'handoffs-changed') {
          queryClient.invalidateQueries({ queryKey: ['handoffs'] });
          return;
        }
        if (event === 'session-changes-changed') {
          queryClient.invalidateQueries({ queryKey: ['session-changes'] });
          return;
        }
        if (event === 'confirmations-changed') {
          // A session asked for a yes or no, or a question was answered or closed.
          queryClient.invalidateQueries({ queryKey: ['confirmations'] });
          return;
        }
        if (event === 'database-changed') {
          // It was compacted, or a project's old data was deleted, on the computer or from another phone.
          queryClient.invalidateQueries({ queryKey: ['database'] });
          return;
        }
        if (event === 'knowledge-changed') {
          // A finished job, or CBM's settings changed elsewhere, changes their answers.
          for (const queryKey of knowledgeChangedKeys(args[0])) queryClient.invalidateQueries({ queryKey });
          return;
        }
        if (event === 'process-exited' || event === 'session-detected' || event === 'session-forked') {
          queryClient.invalidateQueries({ queryKey: ['projects'] });
        }
        setLive(applyLiveEvent(get().live, event, args));
        const diffs = applyDiffEvent(get().diffs, event, args);
        if (diffs !== get().diffs) set({ diffs });
      },
    };
    const own: Client = isDemo(desktop) ? new DemoClient(listen) : new RemoteClient({ link: linkOf(desktop), device: keyPairOf(desktop), ...listen });
    client = own;
    own.start();
  }

  return {
    loaded: false,
    unreadable: null,
    desktops: [],
    desktop: null,
    status: { state: 'closed' },
    offlineSince: null,
    live: {},
    notices: noNotices(),
    diffs: {},
    viewing: null,
    setViewing: (sessionId) => {
      set({ viewing: sessionId });
      tellViewing();
    },
    setForeground: (active) => {
      foreground = active;
      tellViewing();
    },
    refreshLive,

    startDemo() {
      startUsing(DEMO_DESKTOP);
    },

    leaveDemo() {
      if (isDemo(get().desktop)) startUsing(null);
    },

    async init() {
      set({ unreadable: null });
      try {
        const { desktops, active } = await loadPaired();
        set({ desktops, desktop: active, loaded: true });
        if (active) connect(active);
      } catch (err) {
        set({ unreadable: (err as Error).message || 'The keychain gave no reason' });
      }
    },

    async startOver() {
      await removeAllDesktops();
      await get().init();
    },

    async pair(payload, deviceName, route = 'lan') {
      const link = {
        addresses: payload.addresses,
        port: payload.port,
        desktopKey: payload.desktopKey,
        accessKey: payload.accessKey,
        internet: payload.routes,
        route,
      };
      const { device, hello, address } = await pairWithDesktop(link, payload.code, deviceName);
      const paired = desktopFromPairing(payload, device, hello, route === 'lan' ? address : payload.addresses[0], route);
      // Paired before: this pairing takes the place of the old one, and keeps the name given here.
      const before = get().desktops.filter((d) => d.desktopKey === paired.desktopKey && d.deviceId !== paired.deviceId);
      const named = before.find((d) => d.renamed);
      const desktop = named ? { ...paired, name: named.name, renamed: true } : paired;
      await saveDesktop(desktop, { makeActive: true });
      set({ desktops: [...get().desktops.filter((d) => d.deviceId !== desktop.deviceId && !before.includes(d)), desktop] });
      startUsing(desktop);
      await removeOlder(desktop).catch(() => {});
    },

    async switchTo(deviceId) {
      const desktop = get().desktops.find((d) => d.deviceId === deviceId);
      if (!desktop || get().desktop?.deviceId === deviceId) return;
      startUsing(desktop);
      await setActiveDesktop(deviceId);
    },

    async rename(deviceId, name) {
      const desktop = get().desktops.find((d) => d.deviceId === deviceId);
      const given = name.trim();
      if (!desktop || !given || given === desktop.name) return;
      const updated = { ...desktop, name: given, renamed: true };
      put(updated);
      await saveDesktop(updated);
    },

    async forget(deviceId = get().desktop?.deviceId) {
      const gone = get().desktops.find((d) => d.deviceId === deviceId);
      if (!gone) return;
      const desktops = get().desktops.filter((d) => d !== gone);
      const inUse = get().desktop?.deviceId === deviceId;
      set({ desktops });
      if (inUse) startUsing(desktops[0] ?? null);
      await removeDesktop(gone);
      if (inUse && desktops[0]) await setActiveDesktop(desktops[0].deviceId);
    },

    reconnect() {
      if (client && get().status.state === 'offline') client.start();
    },

    checkConnection() {
      const checked = client;
      if (!checked) return;
      if (get().status.state !== 'online') {
        get().reconnect();
        return;
      }
      checked.request('get-app-version', [], { timeoutMs: CHECK_TIMEOUT_MS }).catch((err) => {
        // An error the computer sends back is an answer too.
        if (err instanceof ConnectionError && client === checked) checked.restart();
      });
    },

    async setRoute(route) {
      const desktop = get().desktop;
      if (!desktop || (desktop.route ?? 'lan') === route) return;
      // In the list before it is saved: a name given, or the computer forgotten, meanwhile comes after it.
      const updated = { ...desktop, route };
      put(updated);
      set({ status: { state: 'connecting' } });
      connect(updated);
      await saveDesktop(updated);
      tellWindows('computer');
    },
  };
});
