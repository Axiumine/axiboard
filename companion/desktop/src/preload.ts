// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { contextBridge, ipcRenderer } from 'electron';

import type { AxiboardShell, FileRef, ShellCommand, SocketEvent } from '../../src/shell/contract';
import { CHANNEL, type ShellInfo, type SyncAnswer } from './channels';

// window.axiboardShell, what the app uses in place of a phone's native modules
// (src/shell/contract.ts). Each member is one message to the main process,
// which checks who asks and what for.

const info: ShellInfo = ipcRenderer.sendSync(CHANNEL.info);

function filesSync<T>(operation: string, ...args: unknown[]): T {
  const answer: SyncAnswer = ipcRenderer.sendSync(CHANNEL.filesSync, operation, ...args);
  if ('error' in answer) throw new Error(answer.error);
  return answer.value as T;
}
const files = (operation: string, ...args: unknown[]) => ipcRenderer.invoke(CHANNEL.files, operation, ...args);

/** Hears a message of the main process; what comes before the first listener waits for it. */
function heard<T>(channel: string) {
  const listeners = new Set<(value: T) => void>();
  const waiting: T[] = [];
  ipcRenderer.on(channel, (_event, value: T) => {
    if (!listeners.size) {
      waiting.push(value);
      return;
    }
    for (const listener of listeners) listener(value);
  });
  return (listener: (value: T) => void) => {
    listeners.add(listener);
    for (const value of waiting.splice(0)) listener(value);
    return () => {
      listeners.delete(listener);
    };
  };
}

const onSocket = heard<SocketEvent>(CHANNEL.socketEvent);
const heardCommand = heard<ShellCommand>(CHANNEL.command);
/** The first listener is the app being up: the main process then sends what was waiting. */
const onCommand = (listener: (command: ShellCommand) => void) => {
  const stop = heardCommand(listener);
  ipcRenderer.send(CHANNEL.ready);
  return stop;
};
let focused = info.focused;
const focusListeners = new Set<(focused: boolean) => void>();
ipcRenderer.on(CHANNEL.focus, (_event, value: boolean) => {
  focused = value;
  for (const listener of focusListeners) listener(value);
});

let nextSocket = 1;

const shell: AxiboardShell = {
  platform: info.platform,
  version: info.version,
  deviceName: info.deviceName,
  vault: {
    secure: info.secure,
    get: (key) => ipcRenderer.invoke(CHANNEL.vault, 'get', key),
    set: (key, value) => ipcRenderer.invoke(CHANNEL.vault, 'set', key, value),
    remove: (key) => ipcRenderer.invoke(CHANNEL.vault, 'remove', key),
  },
  sockets: {
    open(url, headers) {
      const id = nextSocket++;
      ipcRenderer.send(CHANNEL.socketOpen, id, url, headers);
      return id;
    },
    send: (id, data) => ipcRenderer.send(CHANNEL.socketSend, id, data),
    close: (id, code, reason) => ipcRenderer.send(CHANNEL.socketClose, id, code, reason),
    onEvent: onSocket,
  },
  files: {
    exists: (ref) => filesSync('exists', ref),
    size: (ref) => filesSync('size', ref),
    list: (ref) => filesSync('list', ref),
    makeFolder: (ref) => filesSync('makeFolder', ref),
    remove: (ref) => filesSync('remove', ref),
    rename: (ref, name) => filesSync('rename', ref, name),
    readText: (ref) => filesSync('readText', ref),
    writeText: (ref, text) => filesSync('writeText', ref, text),
    write: (ref, content, append) => files('write', ref, content, append),
    read: (ref, offset, length) => files('read', ref, offset, length),
    copy: (from: FileRef, to: FileRef) => files('copy', from, to),
    pickFolder: () => files('pickFolder'),
    saveAs: (from, name) => files('saveAs', from, name),
  },
  servePage: (html, makesParts, isFile) => ipcRenderer.invoke(CHANNEL.servePage, html, makesParts, isFile),
  notifications: {
    show: (notification) => ipcRenderer.send(CHANNEL.notify, notification),
    dismiss: (id) => ipcRenderer.send(CHANNEL.dismiss, id),
    shown: () => ipcRenderer.invoke(CHANNEL.shown),
  },
  keepRunning: (text) => ipcRenderer.send(CHANNEL.keepRunning, text),
  ask: (box) => ipcRenderer.invoke(CHANNEL.ask, box),
  openExternal: (url) => ipcRenderer.invoke(CHANNEL.openExternal, url),
  openMicrophoneSettings: () => ipcRenderer.invoke(CHANNEL.microphoneSettings),
  windows: {
    open: (spec, title) => ipcRenderer.send(CHANNEL.windowOpen, spec, title),
    setTitle: (title) => ipcRenderer.send(CHANNEL.windowTitle, title),
    openInMain: (path, carried) => ipcRenderer.send(CHANNEL.windowInMain, path, carried),
    setOnTop: (onTop) => ipcRenderer.send(CHANNEL.windowOnTop, onTop),
    closeAll: () => ipcRenderer.invoke(CHANNEL.windowsClose),
    answerClose: (goes) => ipcRenderer.send(CHANNEL.windowAnswer, goes),
    setPointer: (pointer) => ipcRenderer.send(CHANNEL.pointer, pointer),
  },
  focused: () => focused,
  onPageGoes(listener) {
    const hear = (_event: unknown, url: string) => listener(url);
    ipcRenderer.on(CHANNEL.pageGoes, hear);
    return () => {
      ipcRenderer.removeListener(CHANNEL.pageGoes, hear);
    };
  },
  onFocus(listener) {
    focusListeners.add(listener);
    return () => {
      focusListeners.delete(listener);
    };
  },
  onCommand,
};

contextBridge.exposeInMainWorld('axiboardShell', shell);
