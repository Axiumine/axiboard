// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What Axiboard Remote (desktop/, the app in an Electron window) gives the app
// where a phone has native modules: window.axiboardShell, made by its preload.
// Types only: the app and the Electron side both read them.

/** A file or folder the shell lets the app touch: a root it named, and a path inside it ("" for the root). */
export type FileRef = { root: string; path: string };

export type SocketEvent = { id: number; type: 'open' } | { id: number; type: 'message'; data: string | Uint8Array } | { id: number; type: 'error' } | { id: number; type: 'close'; code: number; reason: string };

export type ShellNotification = { id: string; title: string; body: string; data: Record<string, unknown> };

export type MessageBox = { title: string; message?: string; buttons: string[]; cancel: number | null; warning: boolean };

/** What the shell's menu, tray, notifications and links ask of the app. */
export type ShellCommand =
  | { type: 'open-path'; path: string }
  /** A window of its own opened this: a screen of the main window's. */
  | { type: 'push'; path: string; carried?: string }
  /** This window is asked to close: it saves what it has, then answers (windows.answerClose). The main one is asked only when something unsaved in it held its closing. */
  | { type: 'close' }
  | { type: 'notification'; data: Record<string, unknown> }
  /** The system did not show a notification (turned off for the app, or refused): the app says it itself. */
  | { type: 'notification-failed'; data: Record<string, unknown> }
  /** A window of its own closed, however it did: what it showed. */
  | { type: 'window-closed'; spec: string }
  | { type: 'back' }
  /** The computer woke up: the connection may be dead without knowing. */
  | { type: 'resumed' };

export interface AxiboardShell {
  platform: 'darwin' | 'win32' | 'linux';
  version: string;
  /** This computer's name: how it introduces itself when it pairs. */
  deviceName: string;

  /** Secrets, encrypted with the system's keychain. `secure` is false where the system has none. */
  vault: {
    secure: boolean;
    get(key: string): Promise<string | null>;
    set(key: string, value: string): Promise<void>;
    remove(key: string): Promise<void>;
  };

  /** WebSockets to a paired computer, opened outside the page: they carry headers and no page rule stops them. */
  sockets: {
    open(url: string, headers?: Record<string, string>): number;
    send(id: number, data: string | Uint8Array): void;
    close(id: number, code?: number, reason?: string): void;
    onEvent(listener: (event: SocketEvent) => void): () => void;
  };

  /** Files, only inside the roots the shell names: `document`, `cache`, and the folders the user picks. */
  files: {
    exists(ref: FileRef): boolean;
    size(ref: FileRef): number;
    list(ref: FileRef): { name: string; folder: boolean }[];
    makeFolder(ref: FileRef): void;
    remove(ref: FileRef): void;
    rename(ref: FileRef, name: string): void;
    readText(ref: FileRef): string;
    writeText(ref: FileRef, text: string): void;
    write(ref: FileRef, content: { text: string } | { base64: string }, append: boolean): Promise<void>;
    read(ref: FileRef, offset: number, length: number): Promise<Uint8Array>;
    copy(from: FileRef, to: FileRef): Promise<void>;
    /** The system's folder picker; null when closed without one. */
    pickFolder(): Promise<{ ref: FileRef; name: string } | null>;
    /** The system's save dialog, then a copy of the file there; false when closed. */
    saveAs(from: FileRef, name: string): Promise<boolean>;
  };

  /** A page of the app's own (the terminal, the editor) at an address of its own, for a frame. `makesParts`: it runs the scripts it makes itself (the Lens). `isFile`: it shows an HTML file of a project. */
  servePage(html: string, makesParts?: boolean, isFile?: boolean): Promise<string>;
  /** The page of an HTML file goes somewhere by itself: it was held where it is, and this is where it wanted to go. */
  onPageGoes(listener: (url: string) => void): () => void;

  notifications: {
    show(notification: ShellNotification): void;
    dismiss(id: string): void;
    shown(): Promise<ShellNotification[]>;
  };

  /** Kept running with the window closed (in the tray; on a Mac, in the Dock), `text` saying why; null to let the app quit with it. */
  keepRunning(text: string | null): void;

  /** The system's message box; the button pressed, or null when dismissed. */
  ask(box: MessageBox): Promise<number | null>;
  openExternal(url: string): Promise<void>;
  /** Where the system lets the user allow the microphone; nothing on Linux, which has no such place. */
  openMicrophoneSettings(): Promise<void>;

  /** Windows of their own, each showing one thing beside the main one (src/windows/window-spec.ts). */
  windows: {
    /** Opens a window showing `spec` (JSON), or brings to the front the one that shows it already. */
    open(spec: string, title: string): void;
    /** What this window of its own is called in its title bar. */
    setTitle(title: string): void;
    /** Opens `path` in the main window, and brings it to the front. */
    openInMain(path: string, carried?: string): void;
    /** Closes every window of its own, each after what it has to save; false when the user kept one open. */
    closeAll(): Promise<boolean>;
    /** Keeps this window of its own above the others, or not. */
    setOnTop(onTop: boolean): void;
    /** Whether this window, asked to close, can go. */
    answerClose(goes: boolean): void;
    /** How the app is used now, for the size of what it draws: with a mouse, as a program of a computer; with the fingers, larger. */
    setPointer(pointer: 'mouse' | 'touch'): void;
  };

  /** Whether the app's window has the focus, and each change of it. */
  focused(): boolean;
  onFocus(listener: (focused: boolean) => void): () => void;
  onCommand(listener: (command: ShellCommand) => void): () => void;
}
