// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The settings a repository has in a file of its own, on a phone: asked about once, and applied only after a yes.
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';

import { alerts } from '@/agents/testing/knowledge-actions';
import { asked, desktop, hook, newDesktop, settle, unmountAll } from '@/agents/testing/desktop';
import { useTrust } from '../useTrust';

jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);

const FILE = JSON.stringify({ customDisplayName: 'Shop', issueLinking: { regex: '#(\\d+)', url: 'https://example.com/$1' } });
let questions: ReturnType<typeof alerts>;
let files: Record<string, string | undefined>;

beforeEach(() => {
  newDesktop();
  desktop.methods.add('trust-git-graph-repo-config');
  questions = alerts();
  files = {};
  desktop.answers['read-project-file'] = ([folder]) => {
    if (!(folder in files)) throw new Error('No such file');
    return { ok: true, content: files[folder] };
  };
  desktop.answers['trust-git-graph-repo-config'] = () => ({ ok: true });
});
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

const trusted = () => asked('trust-git-graph-repo-config');

it('asks about each repository with a file of its own, one after the other, and once', async () => {
  const folders = ['/a/none', '/a/shop', '/a/blog', '/a/broken', '/a/empty', '/a/trusted'];
  files = { '/a/shop': FILE, '/a/blog': JSON.stringify({ pullRequestProvider: null }), '/a/broken': '{', '/a/empty': undefined, '/a/trusted': FILE };
  const configs = [{}, {}, {}, {}, {}, { trustedExternalConfig: true }];
  const use = () => useTrust('p', folders, configs, true);
  await hook(use);
  expect(questions.asked).toHaveLength(1);
  expect(questions.last()).toMatchObject({ title: 'Repository-Defined Settings', message: '/a/shop\n\nThis repository defines custom Git Graph settings, committed at its root. Apply them?\n\nDisplay name: Shop\nIssue Linking: #(\\d+) → https://example.com/$1' });
  await questions.answer('Trust and Apply');
  expect(questions.asked).toHaveLength(2);
  expect(questions.last()!.message).toBe('/a/blog\n\nThis repository defines custom Git Graph settings, committed at its root. Apply them?');
  await questions.answer('Not Now');
  await settle();
  expect(trusted()).toEqual([
    ['p', '/a/shop', true],
    ['p', '/a/blog', false],
  ]);
  expect(asked('read-project-file').map(([folder]) => folder)).toEqual(['/a/none', '/a/shop', '/a/blog', '/a/broken', '/a/empty']);
  await hook(use);
  expect(questions.asked).toHaveLength(2);
});

it('asks nothing of a repository not read yet, out of sight, or of an older computer; another computer is asked about its own', async () => {
  files = { '/b/shop': FILE };
  await hook(() => useTrust('p', ['/b/shop'], [undefined], true));
  await hook(() => useTrust('p', ['/b/shop'], [{}], false));
  desktop.methods.delete('trust-git-graph-repo-config');
  await hook(() => useTrust('p', ['/b/shop'], [{}], true));
  expect(asked('read-project-file')).toEqual([]);
  desktop.methods.add('trust-git-graph-repo-config');
  await hook(() => useTrust('p', ['/b/shop'], [{}], true));
  desktop.state.desktop = { deviceId: 'other' };
  await hook(() => useTrust('p', ['/b/shop'], [{}], true));
  desktop.state.desktop = null;
  await hook(() => useTrust('p', ['/b/shop'], [{}], true));
  expect(questions.asked).toHaveLength(3);
});
