// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/gitlab/system-note.ts and its two users: the notes GitLab 19.7 wrote for a title change (HTML, with the
// changed letters marked), the words it uses for a confidential issue, and the notes older versions wrote.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { markdownOf } = require(srcPaths.file('src/main/gitlab/system-note'));
const issueNotes = require(srcPaths.file('src/main/gitlab/issues-notes'));
const mrNotes = require(srcPaths.file('src/main/gitlab/merge-request-notes'));

// What GitLab 19.7 sent for a renamed issue and a renamed merge request.
const ISSUE_TITLE = '<p>changed title from <code class="idiff"><span class="idiff left right deletion">Docs are stal</span>e</code> to <code class="idiff"><span class="idiff left right addition">Retitled live issu</span>e</code></p>';
const MR_TITLE = '<p>changed title from <code class="idiff"><span class="idiff left right deletion">Add notes</span></code> to <code class="idiff"><span class="idiff left right addition">Change the app text (live)</span></code></p>';

test('a title change sent as HTML is the markdown older versions sent', () => {
  assert.equal(markdownOf(ISSUE_TITLE), 'changed title from **Docs are stale** to **Retitled live issue**');
  assert.equal(markdownOf(MR_TITLE), 'changed title from **Add notes** to **Change the app text (live)**');
});

test('other notes are kept as they are, tags go and entities are read', () => {
  assert.equal(markdownOf('assigned to @root'), 'assigned to @root');
  assert.equal(markdownOf('marked this merge request as **draft**'), 'marked this merge request as **draft**');
  assert.equal(markdownOf('<p>mentioned in <a href="/x">!2</a> &amp; &lt;b&gt; &quot;q&quot; &#39;s&#39; &#x27;t&#x27; &nbsp;</p>'), 'mentioned in !2 & <b> "q" \'s\' \'t\' &nbsp;');
  assert.equal(markdownOf('<p>changed title from <code>a <b>big</b> one</code> to <code>b</code></p>'), 'changed title from **a big one** to **b**');
  assert.equal(markdownOf('<p>&amp;lt; stays</p>'), '&lt; stays');
  assert.equal(markdownOf('<p>1 < 2'), '1 < 2', 'a < with no > after it is text');
  assert.equal(markdownOf('<p>x <code>never closed'), 'x never closed', 'a <code> with no end is only a tag');
  assert.equal(markdownOf('<p>x <code class="a"'), 'x <code class="a"', 'a tag with no end');
});

const ISSUE_NOTE = (body) => ({ id: 9, system: true, body, author: { id: 1, username: 'root', name: 'Administrator' }, created_at: '2026-12-19T11:11:27.891Z' });

test('an issue renamed on GitLab 19 is a renamed event with the old and the new title', () => {
  const [event] = issueNotes.eventsOf('localhost:8929', ISSUE_NOTE(ISSUE_TITLE), new Map());
  assert.deepEqual([event.type, event.from, event.to, event.actor], ['renamed', 'Docs are stale', 'Retitled live issue', 'root']);
});

test('GitLab 19 words "confidential" and "public" as "the item"', () => {
  assert.equal(issueNotes.eventsOf('localhost:8929', ISSUE_NOTE('made the item confidential'), new Map())[0].type, 'confidential');
  assert.equal(issueNotes.eventsOf('localhost:8929', ISSUE_NOTE('made the item visible to everyone'), new Map())[0].type, 'public');
  assert.equal(issueNotes.eventsOf('localhost:8929', ISSUE_NOTE('marked this issue as confidential'), new Map())[0].type, 'confidential');
});

test('a merge request renamed on GitLab 19 is a title event with markdown words', () => {
  const discussion = { id: 'a'.repeat(40), individual_note: true, notes: [{ id: 15, system: true, body: MR_TITLE, author: { id: 1, username: 'root', name: 'Administrator' }, created_at: '2026-12-19T11:12:24.515Z' }] };
  const [item] = mrNotes.timelineOf([discussion], null, 'http://localhost:8929');
  assert.deepEqual([item.kind, item.type, item.body], ['event', 'title', 'changed title from **Add notes** to **Change the app text (live)**']);
});
