// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which view of the terminal a branch's new request and an issue's address open (forge-links.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ActionDialog } from '../../src/views/git/action-dialog';
import { issuePlace, requestPlace, viewIssue, type ForgePlace } from '../../src/views/git/forge-links';

const ORIGIN = { name: 'origin', url: 'git@github.com:me/app.git' };
const FORK = { name: 'fork', url: 'https://github.com/other/app.git' };
const LAB = { name: 'lab', url: 'ssh://git@gitlab.example.com/group/sub/project.git' };

test('the form is of the forge the setting names, with the branch, its remote and where it goes', () => {
  assert.deepEqual(requestPlace({ kind: 'github' }, [ORIGIN], { name: 'topic' }), { service: 'github', viewId: 'github.pulls', focusOn: { new: '1', head: 'topic', remote: 'origin' } });
  assert.deepEqual(requestPlace({ kind: 'gitlab', destBranch: 'dev' }, [LAB], { name: 'topic' }), { service: 'gitlab', viewId: 'gitlab.mrs', focusOn: { new: '1', head: 'topic', remote: 'lab', base: 'dev' } });
  // A branch of a remote goes to that remote, and one the setting names comes first.
  assert.equal(requestPlace({ kind: 'github' }, [ORIGIN, FORK], { name: 'topic', remote: 'fork' })?.focusOn['remote'], 'fork');
  assert.equal(requestPlace({ kind: 'github', sourceRemote: 'fork' }, [ORIGIN, FORK], { name: 'topic' })?.focusOn['remote'], 'fork');
});

test('no form for no forge of the terminal, no remote, or a request from a fork', () => {
  assert.equal(requestPlace(null, [ORIGIN], { name: 'topic' }), null);
  assert.equal(requestPlace({ kind: 'bitbucket' }, [ORIGIN], { name: 'topic' }), null);
  assert.equal(requestPlace({ kind: 'github' }, [], { name: 'topic' }), null);
  assert.equal(requestPlace({ kind: 'github', sourceRemote: 'fork', destRemote: 'origin' }, [ORIGIN, FORK], { name: 'topic' }), null);
});

test('an issue of a remote of the repository has its page, on GitHub or GitLab', () => {
  assert.deepEqual(issuePlace('https://github.com/Me/app/issues/12', [ORIGIN]), { service: 'github', viewId: 'github.issues', focusOn: { number: '12', remote: 'origin' } });
  assert.deepEqual(issuePlace('https://gitlab.example.com/group/sub/project/-/issues/7#note_1', [ORIGIN, LAB]), { service: 'gitlab', viewId: 'gitlab.issues', focusOn: { number: '7', remote: 'lab' } });
  assert.equal(issuePlace('https://gitlab.example.com/group/sub/project/issues/7', [LAB])?.service, 'gitlab');
  assert.equal(issuePlace('https://corp.ghe.com/me/app/issues/3/', [{ name: 'origin', url: 'https://corp.ghe.com/me/app' }])?.service, 'github');
});

test('another address has none: another project, another page, or a remote with no address', () => {
  for (const url of ['https://example.com/browse/ABC-1', 'https://github.com/me/other/issues/1', 'https://github.com/me/app/pull/1', 'https://github.com/me/app/issues/new']) assert.equal(issuePlace(url, [ORIGIN]), null, url);
  assert.equal(issuePlace('https://github.com/me/app/issues/1', [{ name: 'bare' }]), null);
});

test('View Issue opens the page, or shows the address where there is none or for Mercurial', async () => {
  const shown: ActionDialog[] = [];
  const forged: ForgePlace[] = [];
  const does = {
    open: (dialog: ActionDialog) => {
      shown.push(dialog);
    },
    forge: (place: ForgePlace, otherwise: () => void) => {
      forged.push(place);
      otherwise();
      return Promise.resolve();
    },
  };
  const url = 'https://github.com/me/app/issues/1';
  await viewIssue({ facts: { hg: false, remoteList: [ORIGIN] }, does }, url);
  assert.equal(forged.length, 1);
  viewIssue({ facts: { hg: true, remoteList: [ORIGIN] }, does }, url);
  viewIssue({ facts: { hg: false, remoteList: [] }, does }, url);
  assert.equal(forged.length, 1);
  assert.deepEqual(
    shown.map((dialog) => dialog.link),
    [url, url, url],
  );
});
