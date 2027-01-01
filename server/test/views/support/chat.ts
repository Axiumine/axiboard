// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A chat with a made-up engine, on a session of a folder of its own with two files, for the tests of its parts.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import type { CommandCatalog, CommandDoc } from '@axiboard/shared/command-catalog-model';
import { DEFAULT_SETTINGS, DEFAULT_TEMPLATE } from '@axiboard/shared/prompt-improver-model';
import type { ComputerMethod } from '../../../src/link/computer-methods';
import { VIEWS } from '../../../src/views/sessions/index';
import { createFakeLink, type Answers, type FakeLink, type FakeLinkOptions } from '../../support/fake-link';
import { png } from '../../support/png';
import type { Rendered, RenderOptions } from '../../support/render-view';
import { viewIn, wait } from './pick';
import { renderView } from './screens';

export const said = (role: 'user' | 'assistant', content: unknown, minute = 0) => ({ type: role, timestamp: new Date(Date.now() - 3_600_000 + minute * 60_000).toISOString(), message: { role, content } });

export interface Folder {
  readonly root: string;
  readonly code: string;
  readonly shot: string;
}

/** A folder with a text file and a picture, gone after the test. */
export function folder(t: TestContext): Folder {
  const root = mkdtempSync(join(tmpdir(), 'axiboard-chat-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const code = join(root, 'a.ts');
  const shot = join(root, 'shot.png');
  writeFileSync(code, 'one\n');
  writeFileSync(shot, Buffer.from(png(4, 4), 'base64'));
  return { root, code, shot };
}

const doc = (command: string): CommandDoc => ({ id: command, cli: 'claude', kind: 'slash', name: command, command, description: `Does ${command}.`, source: 'official-docs' });

const catalog: CommandCatalog = { cli: 'claude', target: 'agent', version: {}, docs: { origin: 'bundled' }, entries: [doc('/compact'), doc('/clear')] };

export const improver = { settings: { ...DEFAULT_SETTINGS, confirm: false }, defaultTemplate: DEFAULT_TEMPLATE, placeholders: [], clis: ['claude'] };

export interface Given {
  readonly answers?: Answers;
  readonly state?: Record<string, unknown>;
  readonly entries?: readonly unknown[];
  readonly settings?: Record<string, unknown>;
  readonly computer?: Partial<Record<ComputerMethod, unknown>>;
  readonly options?: FakeLinkOptions;
}

export function chatEngine({ root }: Folder, { answers = {}, state = {}, entries = [], settings = {}, computer = {}, options = {} }: Given = {}): FakeLink {
  const known: Answers = {
    'read-session-tail': { entries, cursor: 1 },
    'read-session-entries': {},
    'get-project-tree': { projects: [{ id: 'p1', name: 'Demo', root, status: 'active', folders: [{ path: join(root, 'more'), mode: 'in-place' }], tracks: [], sessions: [] }] },
    'get-projects': [{ folder: 'f', projectPath: root, sessions: [{ sessionId: 's1', projectPath: root, projectId: 'p1', runtime: 'claude', name: 'Chatty' }] }],
    'get-session-states': [{ sessionId: 's1', ...state }],
    'get-session-notices': {},
    'get-confirmations': [],
    'get-asked-permission': null,
    'get-global-settings': { values: settings },
    'get-command-catalog': catalog,
    'get-session-agents': [{ slug: 'reviewer', name: 'Reviewer', role: 'Reviews the changes' }],
    'get-prompt-improver-settings': improver,
    'terminal-input': null,
    'launch-session': { sessionId: 's1' },
    ...answers,
  };
  const names = [
    { folder: root, files: ['a.ts', 'shot.png'] },
    { folder: join(root, 'more'), files: ['b.ts'] },
  ];
  return createFakeLink(known, { ...options, computer: { 'list-project-file-names': names, ...computer } });
}

export const showChat = (link: FakeLink, options: RenderOptions = {}): Promise<Rendered> => renderView(viewIn(VIEWS, 'sessions.chat'), { sessionId: 's1' }, link, { width: 100, height: 40, ...options });

/** What was typed into the session, write by write. */
export const typed = (link: FakeLink): unknown[] => link.callsOf('terminal-input').map((call) => call[1]);

/** Long enough for a line to be typed and for its Enter. */
export const sent = (screen: Rendered): Promise<void> => screen.run(() => wait(500));

export const draft = (screen: Rendered): string => screen.hosts.stores.drafts.read('chat:s1');
