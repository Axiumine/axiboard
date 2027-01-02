// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files a paired device shows, kept open at their language servers as an editor of the computer keeps them: the device
// sends what is typed, and is told what the server finds, suggests and knows of a call. A file is named by an id of its own,
// given for a file the device may read and save; nothing else of the server's is within its reach.

import crypto from 'crypto';
import type { CodeCompletions, CodeEdit, CodeEdited, CodeFileAnswer, CodeSignature } from '../../../shared/src/remote/dto-code';
import { isList, isRecord } from '../../common/unknown-values';
import { noServerNote, targetOf } from './device-code';
import { completionsOf, problemsOf, signatureOf } from './device-help';
import type { DeviceSessions } from './device-sessions';
import type { OpenFile } from './headless';

/** More than a device shows at once. */
const MOST_OPEN = 12;
const MAX_TEXT = 2_000_000;

interface Device {
  send(message: unknown): void;
}

interface Live {
  /** Who has it open, and hears what the servers find in it. */
  device: Device;
  id: string;
  path: string;
  text: string;
  /** The last question of each kind: an older one that still waits is for a text that is gone. */
  asked: { completion: number; signature: number };
}

export interface LiveDeps {
  sessions: Pick<DeviceSessions, 'of' | 'onProblems'>;
  roots: () => string[];
}

interface Spot {
  line: number;
  character: number;
  trigger?: string;
}

const NOT_OPEN = { ok: false, error: 'The file is not open' } as const;

const charactersOf = (provider: unknown, name: string): string[] => {
  const found = isRecord(provider) ? provider[name] : null;
  return isList(found) ? found.filter((each): each is string => typeof each === 'string') : [];
};

/** What the device may ask of the server, and the characters that ask by themselves. */
function abilitiesOf(capabilities: Record<string, unknown>): NonNullable<CodeFileAnswer['can']> {
  const { completionProvider, signatureHelpProvider } = capabilities;
  return {
    ...(completionProvider ? { completion: charactersOf(completionProvider, 'triggerCharacters') } : {}),
    ...(signatureHelpProvider ? { signature: charactersOf(signatureHelpProvider, 'triggerCharacters') } : {}),
  };
}

/** The text after an edit; null when the device's was another one. */
function edited(text: string, edit: CodeEdit): string | null {
  if ('text' in edit) return edit.text;
  const { from, to, insert, length } = edit;
  const next = text.slice(0, from) + insert + text.slice(to);
  return from <= to && to <= text.length && next.length === length && length <= MAX_TEXT ? next : null;
}

const askedAt = (open: OpenFile, { line, character }: Spot, context: object) => ({ textDocument: { uri: open.uri }, position: { line, character }, context });

export class DeviceLiveFiles {
  private readonly deps: LiveDeps;
  private readonly files = new Map<object, Map<string, Live>>();

  constructor(deps: LiveDeps) {
    this.deps = deps;
    deps.sessions.onProblems((device, filePath, diagnostics) => {
      const file = [...this.openBy(device).values()].find(({ path }) => path === filePath);
      if (file) file.device.send({ event: 'code-problems', args: [file.id, problemsOf(diagnostics, deps.roots())] });
    });
  }

  private openBy(device: object): Map<string, Live> {
    return this.files.get(device) ?? new Map<string, Live>();
  }

  async open(device: Device, root: string, relativePath: string): Promise<CodeFileAnswer> {
    const target = targetOf(this.deps, root, relativePath);
    if ('error' in target) return { ok: false, error: target.error };
    const files = this.openBy(device);
    // The same file shown twice: one text of it is the server's, that of the editor that came last.
    for (const other of files.values()) if (other.path === target.file) this.close(device, other.id);
    if (files.size >= MOST_OPEN) return { ok: false, error: 'Too many files are open' };
    const file: Live = { device, id: crypto.randomUUID(), path: target.file, text: target.disk, asked: { completion: 0, signature: 0 } };
    files.set(file.id, file);
    this.files.set(device, files);
    try {
      const got = await this.deps.sessions.of(device).follow(file.path, file.text);
      if ('answer' in got) return { ok: true, id: file.id, can: abilitiesOf(got.answer) };
      files.delete(file.id);
      return { ok: true, note: noServerNote(got.unavailable) };
    } catch {
      files.delete(file.id);
      return { ok: true, note: 'The language server did not start.' };
    }
  }

  private live(device: object, id: string): Live | undefined {
    return this.files.get(device)?.get(id);
  }

  /** What was typed. With a text that is not the one it was typed in, the device is asked for the whole of it. */
  change(device: object, id: string, edit: CodeEdit): CodeEdited {
    const file = this.live(device, id);
    if (!file) return NOT_OPEN;
    const text = edited(file.text, edit);
    if (text === null) return { ok: false, needsText: true };
    file.text = text;
    void this.deps.sessions.of(device).change(file.path, text);
    return { ok: true };
  }

  close(device: object, id: string): boolean {
    const file = this.live(device, id);
    if (!file) return false;
    this.files.get(device)?.delete(id);
    this.deps.sessions.of(device).leave(file.path);
    return true;
  }

  gone(device: object): void {
    this.files.delete(device);
  }

  /** One question of a kind at a time: null for one that a later one made useless, and when the server does not say. */
  private async ask(device: object, file: Live, { kind, method, params }: { kind: keyof Live['asked']; method: string; params: (open: OpenFile) => Record<string, unknown> }): Promise<unknown> {
    const turn = ++file.asked[kind];
    const got = await this.deps.sessions
      .of(device)
      .askLive(file.path, (open) => (turn === file.asked[kind] ? open.request(method, params(open)) : Promise.resolve(null)))
      .catch(() => null);
    return got && 'answer' in got && turn === file.asked[kind] ? got.answer : null;
  }

  async completions(device: object, id: string, at: Spot): Promise<CodeCompletions | null> {
    const file = this.live(device, id);
    if (!file) return null;
    const before = (file.text.split('\n')[at.line] ?? '').slice(0, at.character);
    const context = at.trigger ? { triggerKind: 2, triggerCharacter: at.trigger } : { triggerKind: 1 };
    const answer = await this.ask(device, file, { kind: 'completion', method: 'textDocument/completion', params: (open) => askedAt(open, at, context) });
    return answer === null ? null : completionsOf(answer, before, this.deps.roots());
  }

  async signature(device: object, id: string, at: Spot): Promise<CodeSignature | null> {
    const file = this.live(device, id);
    if (!file) return null;
    const context = at.trigger ? { triggerKind: 2, triggerCharacter: at.trigger, isRetrigger: false } : { triggerKind: 1, isRetrigger: false };
    return signatureOf(await this.ask(device, file, { kind: 'signature', method: 'textDocument/signatureHelp', params: (open) => askedAt(open, at, context) }), this.deps.roots());
  }
}
