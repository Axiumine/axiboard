// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A made-up language server behind a fake link, and a bare editor that has what the code pieces give: a textarea, their
// frame and their status line.
import { fileLanguage, type LanguageName } from '@axiboard/shared/code-languages';
import { isRecord } from '@axiboard/shared/is-record';
import assert from 'node:assert/strict';
import type { TextareaRenderable } from '@opentui/core';
import { useRef, type ReactNode } from 'react';
import type { TestContext } from 'node:test';
import type { ViewTarget } from '../../../src/ui/contract';
import { useShell } from '../../../src/ui/hooks';
import { CodeFrame, CodeStatus } from '../../../src/views/files/code-frame';
import { useCodeIntel, type CodeIntel } from '../../../src/views/files/use-code-intel';
import { refPath, type FileRef } from '../../../src/views/files/document';
import { createFakeLink, type Answers, type FakeLink, type FakeLinkOptions } from '../../support/fake-link';
import { createHosts, renderInShell, type Rendered } from '../../support/render-view';
import { pause } from '../screen';

export const SESSION = { sessionId: 'lsp-1', serverId: 'typescript', label: 'TypeScript and JavaScript', languageId: 'typescript', rootUri: 'file:///w', projectId: 'p1', state: 'ready', message: '', timeout: 40 };

/** A question the server never answers. */
export const NEVER = Symbol('never');

interface Sent {
  readonly method: string;
  readonly params: Record<string, unknown>;
  readonly id: unknown;
}

export interface ServerOptions {
  readonly capabilities?: Record<string, unknown>;
  /** By method: the result, a function of the parameters that gives it, an Error to answer with, or NEVER. */
  readonly replies?: Record<string, unknown>;
  /** What lsp-open answers. */
  readonly open?: unknown;
  readonly computer?: FakeLinkOptions['computer'];
  readonly requests?: Answers;
}

interface FakeServer {
  readonly link: FakeLink;
  /** What the client sent, oldest first. */
  readonly sent: Sent[];
  readonly of: (method: string) => Sent[];
  readonly say: (message: Record<string, unknown>) => void;
  readonly publish: (diagnostics: readonly unknown[], uri?: string) => void;
  readonly state: (state: string, message?: string) => void;
}

const isReply = (value: unknown): value is (params: Record<string, unknown>) => unknown => typeof value === 'function';

const ALL_CAPABILITIES = {
  completionProvider: { triggerCharacters: ['.'] },
  signatureHelpProvider: { triggerCharacters: ['('], retriggerCharacters: [','] },
  hoverProvider: true,
  definitionProvider: true,
  referencesProvider: true,
  implementationProvider: true,
  typeDefinitionProvider: true,
  renameProvider: true,
  documentFormattingProvider: true,
  documentRangeFormattingProvider: true,
};

const SETTINGS = { values: { editorPrefs: { usageHints: true } }, options: {} };

export function fakeServer({ capabilities = ALL_CAPABILITIES, replies = {}, open = SESSION, computer = {}, requests = {} }: ServerOptions = {}): FakeServer {
  const sent: Sent[] = [];
  const say = (message: Record<string, unknown>): void => link.emit('lsp-message', SESSION.sessionId, JSON.stringify({ jsonrpc: '2.0', ...message }));
  const answer = (method: string, params: Record<string, unknown>, id: unknown): void => {
    const known = method === 'initialize' && !('initialize' in replies) ? { capabilities } : (replies[method] ?? null);
    const result = isReply(known) ? known(params) : known;
    if (result === NEVER) return;
    queueMicrotask(() => say(result instanceof Error ? { id, error: { message: result.message } } : { id, result }));
  };
  const hear = (_session: unknown, text: unknown): void => {
    const message: unknown = JSON.parse(String(text));
    if (!isRecord(message)) return;
    // An answer of the client, as its refusal of a request, is kept under no method.
    if (typeof message.method !== 'string') {
      sent.push({ method: '', params: message, id: message.id });
      return;
    }
    const params = isRecord(message.params) ? message.params : {};
    sent.push({ method: message.method, params, id: message.id });
    if (message.id !== undefined) answer(message.method, params, message.id);
  };
  const link: FakeLink = createFakeLink({ 'get-global-settings': SETTINGS, ...requests }, { computer: { 'lsp-open': open, 'lsp-send': hear, 'lsp-restart': { ok: true }, 'editor-usage-counts': { symbols: [] }, 'watch-file': {}, 'unwatch-file': {}, ...computer } });
  return {
    link,
    sent,
    of: (method) => sent.filter((one) => one.method === method),
    say,
    publish: (diagnostics, uri = 'file:///w/a.ts') => say({ method: 'textDocument/publishDiagnostics', params: { uri, diagnostics } }),
    state: (state, message = '') => link.emit('lsp-state', SESSION.sessionId, { state, message }),
  };
}

export interface Probe {
  code: CodeIntel | null;
  area: TextareaRenderable | null;
  jumped: number;
  saved: number;
}

interface EditorOptions {
  readonly file?: FileRef;
  readonly content?: string;
  readonly about?: ViewTarget;
  readonly live?: boolean;
  readonly wrap?: boolean;
  readonly width?: number;
  readonly height?: number;
  readonly eol?: string;
  /** The language mode chosen by hand; else the file's own. */
  readonly language?: LanguageName;
  /** Something stands over the text. */
  readonly busy?: boolean;
  readonly save?: () => Promise<unknown>;
}

const ABOUT: ViewTarget = { projectId: 'p1', folder: '/w' };

export function Bare({ probe, options }: Readonly<{ probe: Probe; options: EditorOptions }>): ReactNode {
  const { file = { root: '/w', path: 'a.ts' }, content = 'const alpha = 1;\n', about = ABOUT, live = true, wrap = false, eol = '\n' } = options;
  const { language = fileLanguage(refPath(file)), busy = false } = options;
  const area = useRef<TextareaRenderable>(null);
  const { keysFree } = useShell();
  const save = async (): Promise<unknown> => {
    probe.saved += 1;
    return options.save?.();
  };
  const jumping = (): void => {
    probe.jumped += 1;
  };
  const code = useCodeIntel({ file, opened: { content }, area, live: live && keysFree, busy, about, eol, indentation: { insertSpaces: true, size: 2 }, language, save, jumping });
  probe.code = code;
  const keep = (box: TextareaRenderable | null): void => {
    area.current = box;
    probe.area = box;
  };
  return (
    <box flexDirection="column" flexGrow={1}>
      <CodeFrame code={code}>
        <line-number paddingRight={1} lineSigns={code.signs(new Map())} flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
          <textarea ref={keep} initialValue={content} focused={live && keysFree} wrapMode={wrap ? 'word' : 'none'} flexGrow={1} />
        </line-number>
      </CodeFrame>
      <CodeStatus code={code} />
    </box>
  );
}

export interface Editing extends Rendered {
  readonly probe: Probe;
  readonly server: FakeServer;
  readonly text: () => string;
  /** Where the cursor is, from 0. */
  readonly cursor: () => { row: number; col: number };
  /** Puts the cursor before the first place of `at`, or after it. */
  readonly put: (at: string, after?: boolean) => Promise<void>;
  /** Runs a command of the code, by its id. */
  readonly command: (id: string) => Promise<void>;
  readonly titles: () => string[];
}

export async function editing(t: TestContext, server: FakeServer, options: EditorOptions = {}): Promise<Editing> {
  const probe: Probe = { code: null, area: null, jumped: 0, saved: 0 };
  const hosts = createHosts(server.link, 'files.editor', options.about ?? ABOUT);
  // The text is what is tried here: Markdown and JSON would else open as their preview.
  hosts.stores.preferences.kept.set((was) => ({ ...was, 'files.previewMarkdown': false, 'files.previewJson': false }));
  const screen = await renderInShell(<Bare probe={probe} options={options} />, hosts, { width: options.width ?? 100, height: options.height ?? 30 });
  t.after(() => screen.destroy());
  await pause(screen, 20);
  const text = (): string => String(probe.area?.plainText);
  return {
    ...screen,
    probe,
    server,
    text,
    cursor: () => {
      assert.ok(probe.area);
      const { row, col } = probe.area.logicalCursor;
      return { row, col };
    },
    put: async (at, after = false) => {
      await screen.run(() => {
        const index = text().indexOf(at) + (after ? at.length : 0);
        const box = probe.area;
        if (box) box.cursorOffset = box.editBuffer.stringIndexToCellOffset(index);
      });
    },
    command: (id) =>
      screen.run(() => {
        const found = probe.code?.commands.find((one) => one.id === id);
        if (!found) throw new Error(`No command ${id}`);
        found.run();
      }),
    titles: () => probe.code?.commands.map((one) => one.title) ?? [],
  };
}
