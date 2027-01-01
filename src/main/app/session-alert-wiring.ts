// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The alerts of the sessions (session-alerts.ts), the computer's notifications
// (desktop-notifications.ts) and the notification centre that keeps them
// (notification-center.ts), put together from what main.ts has: which windows
// there are and what they show, the sessions' names and projects, the settings.
// main.ts's state is read through the functions of `deps` when it is needed.

import { AskedPermissions, registerAskedPermissions } from '../asked-permissions';
import { createDesktopNotifications, createLookingCheck } from '../desktop-notifications';
import { clientName, isClientId } from '../external/client-id';
import type { NotificationCenterLike } from '../notification-center-types';
import { createOpenQuestions, registerOpenQuestions } from '../open-questions';
import { createSessionAlerts } from '../session-alerts';
import { watchSessionQuiet } from '../session-quiet';
import { sessionTitle } from '../session-title';
import { createTurnText } from '../turn-text';
import { VOICE_ID, VOICE_NAME } from '../voice/voice-id';
import { createWorkSigns } from '../work-signs';
import { wireAgentSetup } from './agent-setup-wiring';
import { writePty } from './pty-guard';
import type { AlertWiringDeps } from './session-alert-wiring-types';
import { wireSessionsLater } from './session-later-wiring';
// A paired phone's part of the sessions set aside.
import '../remote-session-extras';

/** How often what is too old leaves the notification centre. */
const SWEEP_MS = 24 * 60 * 60 * 1000;

/** An app outside Axiboard and the voice have a name of their own. */
const nameOfAsker = (id: string): string | null => clientName(id) ?? (id === VOICE_ID ? VOICE_NAME : null);

/** A session's name as the lists show it, on one short line; '' without one. */
function titleIn({ live, row, meta }: AlertWiringDeps['sessions'], sessionId: string): string {
  return sessionTitle({ client: nameOfAsker(sessionId), meta: meta(sessionId), row: row(sessionId), live: live(sessionId) });
}

/** The project a session is filed in, else the one its folder is in. */
function projectIn({ sessions, projects }: AlertWiringDeps, sessionId: string) {
  const filed = sessions.meta(sessionId)?.projectId;
  return filed ? projects.byId(filed) : projects.ofFolder(sessions.live(sessionId)?.projectPath || sessions.row(sessionId)?.projectPath);
}

type OpenerDeps = Pick<AlertWiringDeps, 'app' | 'windows'>;

/** Brings the main window to the front and tells it; without one, makes it, and a second click reaches it. */
function tellMain({ app, windows }: OpenerDeps, channel: string, id: string): void {
  const main = windows.main();
  if (!main || main.isDestroyed()) {
    windows.createMain();
    return;
  }
  windows.showMain(main);
  if (process.platform === 'darwin') app.focus({ steal: true });
  main.webContents.send(channel, id);
}

/** Brings the window that shows a session to the front, and the session in it. */
function sessionOpener(deps: OpenerDeps) {
  return function openSession(sessionId: string): void {
    const own = deps.windows.ofSession(sessionId);
    if (own) deps.windows.bringForward(own);
    else tellMain(deps, 'open-session-alert', sessionId);
  };
}

/** The warning about a project's agent setup. */
function watchAgentSetup(deps: AlertWiringDeps, notifications: NotificationCenterLike): void {
  const { store: db, ipcMain, addSink, log, settings, projects } = deps;
  wireAgentSetup({ db, ipcMain, addSink, log, notifications, byId: projects.byId, isOn: () => settings().warnAgentSetup !== false, projectOf: (sessionId) => projectIn(deps, sessionId)?.id ?? null });
}

/** The notification centre hears every event, and its own window the changes. */
const centreSink =
  (notifications: NotificationCenterLike, windows: AlertWiringDeps['windows']) =>
  (channel: string, args: unknown[]): void => {
    notifications.hear(channel, args);
    const win = channel === 'notifications-changed' ? windows.ofNotifications() : undefined;
    if (win && !win.isDestroyed()) win.webContents.send(channel, ...args);
  };

/** The questions the sessions wait on, listed in the centre; Answer opens only a session that runs. */
function wireOpenQuestions({ ipcMain, sessions, transcripts, settings, store, emit }: AlertWiringDeps, about: (sessionId: string) => { session: string; project: string | null }, bringSession: (sessionId: string) => void): void {
  const questions = createOpenQuestions({ sessions, transcripts, about, settings, store });
  const dismiss = (callId: unknown): void => {
    questions.dismiss(callId);
    emit('open-questions-changed');
  };
  registerOpenQuestions(ipcMain, { ...questions, dismiss }, (sessionId) => {
    if (!sessions.live(sessionId)) return false;
    bringSession(sessionId);
    return true;
  });
}

/** What Claude Code asks a permission for, and the answer given outside its terminal. */
function wirePermissions({ ipcMain, addSink, sessions, transcripts, settings }: AlertWiringDeps): void {
  const permissions = new AskedPermissions({
    sessions,
    transcripts,
    type: (sessionId, key) => {
      const session = sessions.live(sessionId);
      return !!session && !session.exited && writePty(session, key);
    },
    mayQuote: () => settings().agentTextComputer,
  });
  addSink((channel, args) => {
    permissions.hear(channel, args);
  });
  registerAskedPermissions(ipcMain, permissions);
}

/** The sessions at work that have gone quiet: shown, and told of after a while. */
function watchQuiet({ sessions, settings, store, getHarness, emit, addSink, log }: AlertWiringDeps, { quiet, stirred }: ReturnType<typeof createSessionAlerts>): void {
  watchSessionQuiet(addSink, { sessions: sessions.all, row: sessions.row, signsOf: createWorkSigns(store.database, getHarness), emit, log, alert: quiet, takeBack: stirred, settings: () => ({ isOn: settings().quietSessions !== false, alertAfter: settings().notifyQuietMinutes }) });
}

/** The centre that keeps the notifications: it shows them on the desktop, and opens what they are of. */
function createCentre(deps: AlertWiringDeps, { desktop, sessionAlerts, isLooking, about, bringSession }: CentreParts) {
  const { emit, settings, windows, sessions } = deps;
  return deps.createCenter({
    emit,
    settings,
    show: desktop.show,
    close: desktop.close,
    about,
    isSeen: (sessionId) => isLooking(sessionId) || sessions.onPhone(sessionId),
    alerts: { standing: () => sessionAlerts.snapshot().map((alert) => alert.sessionId), read: sessionAlerts.read },
    openSession: (sessionId) => {
      // For an app outside Axiboard there is only the main window, where its question is.
      if (!isClientId(sessionId) && !sessions.live(sessionId) && !sessions.row(sessionId)) return false;
      bringSession(sessionId);
      return true;
    },
    openList: windows.openNotifications,
    openSetup: (projectId) => {
      tellMain(deps, 'open-agent-setup', projectId);
    },
    openAgent: (target) => {
      tellMain(deps, 'open-agent-page', target);
    },
  });
}

/** What the centre takes of the other parts. */
interface CentreParts {
  desktop: ReturnType<typeof createDesktopNotifications>;
  sessionAlerts: ReturnType<typeof createSessionAlerts>;
  isLooking: (sessionId: string) => boolean;
  about: (sessionId: string) => { session: string; project: string | null };
  bringSession: (sessionId: string) => void;
}

function createAlertCentre(deps: AlertWiringDeps) {
  const { app, emit, addSink, log, settings, windows, sessions } = deps;
  const bringSession = sessionOpener(deps);
  const titleOf = (sessionId: string) => titleIn(sessions, sessionId);
  const isLooking = createLookingCheck({ powerMonitor: deps.powerMonitor, focusedWindow: windows.focused, mainWindow: windows.main, frontSessionId: sessions.front, sessionWindow: windows.ofSession });
  const desktop = createDesktopNotifications({
    Notification: deps.Notification,
    enabled: () => settings().desktopNotifications,
    log,
    open: (sessionId) => {
      sessionAlerts.opened(sessionId);
      bringSession(sessionId);
    },
  });
  const sessionAlerts = createSessionAlerts({
    emit,
    titleOf,
    isLooking,
    onPhone: sessions.onPhone,
    show: desktop.show,
    close: desktop.close,
    wanted: (kind) => (kind === 'finished' ? settings().notifyFinished : settings().notifyAttention),
    quotes: (where) => (where === 'computer' ? settings().agentTextComputer : settings().agentTextPhone),
    lastSaid: createTurnText({ row: sessions.row, transcripts: deps.transcripts }),
    cliTitleOf: (sessionId) => sessions.live(sessionId)?._cliTitle,
    reword: (alert) => notifications.reword(alert),
    record: (alert) => notifications.record(alert),
    seen: (sessionId) => notifications.seen(sessionId),
    unreadSessions: () => notifications.unreadSessions(),
  });
  const about = (sessionId: string) => ({ session: titleOf(sessionId), project: projectIn(deps, sessionId)?.name ?? null });
  const notifications = createCentre(deps, { desktop, sessionAlerts, isLooking, about, bringSession });

  addSink(sessionAlerts.eventSink);
  addSink(centreSink(notifications, windows));
  watchAgentSetup(deps, notifications);
  watchQuiet(deps, sessionAlerts);
  wireSessionsLater(deps, sessionAlerts);
  wireOpenQuestions(deps, about, bringSession);
  wirePermissions(deps);
  app.on('browser-window-focus', () => sessionAlerts.refresh());
  notifications.sweep();
  setInterval(() => {
    notifications.sweep();
  }, SWEEP_MS).unref();
  // isLooking too: open_in_axiboard shows something only to who looks at the session that asks.
  return { sessionAlerts, notifications, isLooking };
}

Object.assign(module, { exports: { createAlertCentre, SWEEP_MS } }); // module.exports itself would be untyped (`any`)
