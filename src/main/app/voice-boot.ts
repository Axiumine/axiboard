// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The voice's services (app/voice-wiring.ts), dictation for the phones, what sessions see of the
// screen (app/screen-wiring.ts) and Axiboard's own mouse and keyboard
// (app/screen-control-wiring.ts). Moved from main.ts unchanged.

import { execFile } from 'child_process';
import { promisify } from 'util';
import { app, BrowserWindow, desktopCapturer, globalShortcut, nativeImage, net, powerMonitor, screen, session as electronSession, systemPreferences, utilityProcess } from 'electron';
import * as appPaths from '../app-paths';
import { offerDictation } from '../remote-dictation';
import { offerLookAtPrompt } from '../remote-look-at-prompt';
import { runThroughShell } from '../shell-run';
import { createScreenControl } from './screen-control-wiring';
import type { ScreenControlDeps } from './screen-control-wiring';
import { createScreen } from './screen-wiring';
import { serveScreenYes } from './screen-yes-wiring';
import type { ScreenDeps } from './screen-wiring';
import { createVoice } from './voice-wiring';
import type { ElectronMain } from '../main-types';
import type { VoiceDeps } from './voice-wiring';

type Reasoning = VoiceDeps['reasoning'];
type Listening = VoiceDeps['listening'];

export interface VoiceBootDeps {
  ipcMain: ElectronMain['ipcMain'];
  addSink: Listening['addSink'];
  mainWindow: VoiceDeps['mainWindow'];
  isPlace: VoiceDeps['isPlace'];
  bringForward: VoiceDeps['bringForward'];
  windows: VoiceDeps['windows'];
  contextOf: Reasoning['contextOf'];
  newOpencodeId: Reasoning['newOpencodeId'];
  hideSession: Reasoning['hideSession'];
  isCliEnabled: Reasoning['isCliEnabled'];
  getSetting: Reasoning['getSetting'] & ((key: 'global') => ReturnType<Listening['getSettings']>);
  setSetting: Reasoning['setSetting'];
  sessionTools: VoiceDeps['sessionTools'] & ScreenDeps['sessionTools'] & { host: { app: { confirmations: ScreenControlDeps['confirmations'] } } };
  launcher: VoiceDeps['launcher'];
  log: VoiceDeps['log'] & ScreenDeps['log'] & ScreenControlDeps['log'];
  db: VoiceDeps['db'] & ScreenDeps['db'];
  saveSettings: Listening['saveSettings'];
  sessionOf: Listening['sessionOf'];
  inChat: Listening['inChat'];
  inTerminal: Listening['inTerminal'];
  notifications: Listening['notifications'];
}

function createVoiceServices(deps: VoiceBootDeps) {
  const { addSink, mainWindow, isPlace, bringForward, windows, contextOf, newOpencodeId, hideSession, isCliEnabled, getSetting, setSetting, sessionTools, launcher, log, db } = deps;
  const { ipcMain, saveSettings, sessionOf, inChat, inTerminal, notifications } = deps;
  return createVoice({
    ipcMain,
    mainWindow,
    focusedWindow: () => BrowserWindow.getFocusedWindow(),
    isPlace,
    bringForward,
    windows,
    reasoning: { contextOf, run: runThroughShell, newOpencodeId, hideSession, tmpDir: app.getPath('temp'), isCliEnabled, getSetting, setSetting },
    sessionTools,
    launcher,
    log,
    db,
    net,
    utilityProcess,
    systemLanguages: () => app.getPreferredSystemLanguages(),
    listening: {
      app,
      BrowserWindow,
      screen,
      globalShortcut,
      powerMonitor,
      systemPreferences,
      session: electronSession,
      appPaths,
      platform: process.platform,
      env: process.env,
      addSink,
      getSettings: () => getSetting('global'),
      saveSettings,
      sessionOf,
      inChat,
      inTerminal,
      notifications,
    },
  });
}

export function createVoiceAndScreen(deps: VoiceBootDeps) {
  const { ipcMain, addSink, sessionTools, log, db, getSetting } = deps;
  const voice = createVoiceServices(deps);
  const phoneDictations = offerDictation(voice.speech);
  offerLookAtPrompt(deps);
  const screenOfApp = createScreen({
    platform: process.platform,
    arch: process.arch,
    env: process.env,
    electron: { BrowserWindow, desktopCapturer, globalShortcut, nativeImage, powerMonitor, screen, utilityProcess },
    sessionTools,
    db,
    addSink,
    run: promisify(execFile),
    log,
    isBoardAsking: () => voice.plans.current()?.state === 'proposed',
  });
  serveScreenYes({ ipcMain, addSink, confirmations: sessionTools.host.app.confirmations, signedYes: screenOfApp.signedYes });
  createScreenControl({
    app,
    BrowserWindow,
    display: screen,
    ipcMain,
    appPaths,
    platform: process.platform,
    screen: screenOfApp,
    voice,
    confirmations: sessionTools.host.app.confirmations,
    getSettings: () => getSetting('global'),
    log,
  });
  return { voice, phoneDictations };
}
