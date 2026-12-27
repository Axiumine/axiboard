// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An open pull request's tabs (src/renderer/views/pull-requests/detail.tsx) and
// GitHub's text in them (markdown.ts): the pure parts. The modules read the
// page's globals at call time, so each test gives them a fresh jsdom window
// (its document, window.api, DOMPurify when asked, the page's escapeHtml and
// PICONS) as the globals; nothing is painted, the HTML each part draws is checked.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { message, fakePurify, loadContext, plain, freshD, PR, NOW } = require('./helpers/pull-request-detail-view-world');

// --- GitHub's HTML and the editor ---

test("GitHub's HTML goes through DOMPurify with only http(s) and mailto links, no styles, no frames or forms", () => {
  const purify = fakePurify();
  const ctx = loadContext({ window: { api: {}, DOMPurify: purify } });
  assert.equal(ctx.prSafeHtml('<p>Hi</p>'), '[clean]<p>Hi</p>[/clean]');
  const { options } = purify.calls[0];
  assert.ok(options.ALLOWED_URI_REGEXP.test('https://github.com/x'));
  assert.ok(options.ALLOWED_URI_REGEXP.test('mailto:dev@example.com'));
  // Values that are not addresses pass (an input's type, a relative path): DOMPurify checks every attribute.
  for (const good of ['checkbox', 'auto', '#footnote-1', '/acme/widgets/pull/7']) assert.ok(options.ALLOWED_URI_REGEXP.test(good), good);
  for (const bad of ['javascript:alert(1)', 'JavaScript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'vbscript:x', 'chrome-extension://x']) assert.ok(!options.ALLOWED_URI_REGEXP.test(bad), bad);
  for (const tag of ['style', 'form', 'iframe', 'object', 'embed', 'button', 'textarea', 'link', 'meta', 'base']) assert.ok(options.FORBID_TAGS.includes(tag), tag);
  assert.ok(options.FORBID_ATTR.includes('style'));
  assert.deepEqual(plain(purify.hooks), ['afterSanitizeAttributes']);
});

test("without DOMPurify none of GitHub's HTML is used: the Markdown shows as escaped text", () => {
  const ctx = loadContext();
  assert.equal(ctx.prSafeHtml('<img src=x onerror=alert(1)>', '**hi** <script>'), '<p class="pr-md-plain">**hi** &lt;script&gt;</p>');
});

test('the editor: Write and Preview, the draft as its text, its buttons, Cancel when asked', () => {
  const ctx = loadContext();
  const html = ctx.prEditorHtml({
    key: 'edit:IC_1',
    text: 'a </textarea><b>',
    buttons: [
      { act: 'close', label: 'Close with comment' },
      { act: 'comment', label: 'Comment', primary: true },
    ],
    cancel: true,
  });
  assert.match(html, /<div class="pr-editor" data-editor="edit:IC_1">/);
  assert.match(html, /data-mode="write" role="tab" aria-selected="true">Write<\/button>/);
  assert.match(html, /data-mode="preview" role="tab" aria-selected="false">Preview<\/button>/);
  assert.match(html, /<textarea class="pr-editor-input"[^>]*>a &lt;\/textarea&gt;&lt;b&gt;<\/textarea>/);
  assert.deepEqual(
    [...html.matchAll(/data-editor-act="([a-z]+)"/g)].map((m) => m[1]),
    ['cancel', 'close', 'comment'],
  );
  assert.match(html, /data-editor-act="comment" data-primary="1">Comment/);
  assert.doesNotMatch(ctx.prEditorHtml({ key: 'k', buttons: [] }), /data-editor-act="cancel"/);
});

test('a quote reply puts "> " before every line', () => {
  const ctx = loadContext();
  assert.equal(ctx.prQuoteText('first\n\nsecond\r\n'), '> first\n>\n> second\n\n');
});

// --- Tabs ---

test('the four tabs, with their counts and the last one chosen remembered', () => {
  const ctx = loadContext();
  assert.equal(ctx.prDetailTab(), 'conversation');
  ctx.setPrDetailTab('checks');
  assert.equal(ctx.prDetailTab(), 'checks');
  ctx.setPrDetailTab('nonsense');
  assert.equal(ctx.prDetailTab(), 'conversation');

  const d = freshD(ctx, { tab: 'files' });
  const html = ctx.prdTabsHtml(PR, d);
  assert.deepEqual(
    [...html.matchAll(/data-tab="([a-z]+)">([A-Za-z ]+)/g)].map((m) => [m[1], m[2]]),
    [
      ['conversation', 'Conversation'],
      ['commits', 'Commits'],
      ['checks', 'Checks'],
      ['files', 'Files changed'],
    ],
  );
  assert.match(html, /class="pr-tab on" role="tab" aria-selected="true" data-tab="files"/);
  assert.match(html, /data-tab="conversation">Conversation<span class="pr-tab-count">3<\/span>/);
  assert.match(html, /data-tab="commits">Commits<span class="pr-tab-count">2<\/span>/);
  // The checks are counted once read; the list's roll-up colours their dot meanwhile.
  assert.match(html, /data-tab="checks">Checks<span class="pr-dot pr-dot--fail"/);
  assert.match(html, /data-tab="files">Files changed<span class="pr-tab-count">4<\/span>/);
  assert.match(html, /data-act="review">.*Review changes/);
  d.checks = { list: [{}, {}, {}], rollup: 'SUCCESS' };
  assert.match(ctx.prdTabsHtml(PR, d), /Checks<span class="pr-tab-count">3<\/span><span class="pr-dot pr-dot--ok"/);
  assert.doesNotMatch(ctx.prdTabsHtml({ ...PR, state: 'MERGED' }, d), /data-act="review"/);
});

// --- Conversation ---

test("a message: its author, when, its role, GitHub's HTML made safe, its reactions and its tools", () => {
  const purify = fakePurify();
  const ctx = loadContext({ window: { api: {}, DOMPurify: purify } });
  const html = ctx.prdMessageHtml(message(), { prAuthor: 'dev-two', now: NOW });
  assert.match(html, /<article class="pr-msg" data-msg="IC_1">/);
  assert.match(html, /<img class="pr-avatar" src="https:\/\/avatars\.example\.com\/u\/2\?v=4&amp;s=44"/);
  assert.match(html, /<span class="pr-msg-author">dev-two<\/span>\s*<span class="pr-msg-verb">commented<\/span>/);
  assert.match(html, /<span class="pr-assoc">Author<\/span><span class="pr-assoc">Member<\/span>/);
  assert.match(html, /<div class="pr-msg-body pr-md">\[clean]<p>Looks <strong>good<\/strong><\/p>\[\/clean]<\/div>/);
  assert.match(html, /class="pr-reaction mine" data-react="THUMBS_UP" data-subject="IC_1" aria-pressed="true"[^>]*>👍<span>2<\/span>/);
  assert.match(html, /class="pr-reaction" data-react="EYES"[^>]*>👀<span>1<\/span>/);
  assert.match(html, /data-act="react-add" data-subject="IC_1"/);
  assert.match(html, /data-act="msg-more" data-msg="IC_1"/);

  // An avatar that is not https is not loaded: the initial shows instead.
  assert.match(ctx.prdMessageHtml(message({ avatar: 'javascript:x' }), {}), /<span class="pr-avatar pr-avatar--none"[^>]*>D<\/span>/);
  // No reactions allowed: no "add" tool, chips off.
  const quiet = ctx.prdMessageHtml(message({ can: { update: false, delete: false, minimize: false, react: false } }), {});
  assert.doesNotMatch(quiet, /data-act="react-add"/);
  assert.match(quiet, /data-react="THUMBS_UP"[^>]* disabled/);
  assert.match(ctx.prdMessageHtml(message({ editedAt: '2026-01-09T13:00:00Z' }), {}), /<span class="pr-edited" title="Edited 2026-01-09T13:00:00Z">edited<\/span>/);
});

test('a message being edited shows the editor with its draft; a hidden one shows a line; an empty description says so', () => {
  const ctx = loadContext();
  const editing = ctx.prdMessageHtml(message(), { editing: true, draft: 'Changed my mind' });
  assert.match(editing, /data-editor="edit:IC_1"/);
  assert.match(editing, />Changed my mind<\/textarea>/);
  assert.match(editing, /data-editor-act="save" data-primary="1">Update comment/);
  assert.doesNotMatch(editing, /pr-msg-body|pr-reactions/);

  const hidden = ctx.prdMessageHtml(message({ minimized: 'off_topic' }), {});
  assert.match(hidden, /This comment was hidden as off topic\. <button type="button" class="pr-link-btn" data-act="show-hidden" data-msg="IC_1">Show it<\/button>/);
  assert.doesNotMatch(hidden, /pr-msg-body/);
  assert.match(ctx.prdMessageHtml(message({ minimized: 'off_topic' }), { shownHidden: true }), /pr-msg-body/);

  const description = ctx.prdMessageHtml(message({ kind: 'description', id: 'PR_7', body: '' }), {});
  assert.match(description, /opened this/);
  assert.match(description, /No description provided\./);
  assert.match(ctx.prdMessageHtml(message({ kind: 'description', id: 'PR_7' }), { editing: true }), /data-editor="edit:description".*Update description/s);
});

test('a review says what it decided', () => {
  const ctx = loadContext();
  assert.match(ctx.prdMessageHtml(message({ kind: 'review', id: 'PRR_1', state: 'APPROVED' }), {}), /pr-review-icon--ok.*approved these changes/s);
  assert.match(ctx.prdMessageHtml(message({ kind: 'review', id: 'PRR_1', state: 'CHANGES_REQUESTED' }), {}), /pr-review-icon--fail.*requested changes/s);
});

function thread(extra = {}) {
  return {
    id: 'PRRT_1',
    path: 'src/widget.js',
    line: 12,
    resolved: false,
    outdated: false,
    resolvedBy: null,
    can: { resolve: true, unresolve: false, reply: true },
    reviewId: 'PRR_1',
    diffHunk: '@@ -1,8 +1,9 @@\n a\n b\n c\n d\n e\n f\n+g',
    comments: [message({ kind: 'review-comment', id: 'PRRC_1', replyTo: null })],
    ...extra,
  };
}

test('a review thread: its file and line, the end of its hunk, its comments, Reply and Resolve', () => {
  const ctx = loadContext();
  const d = freshD(ctx);
  const drafts = new Map();
  const open = ctx.prdThreadHtml(thread(), { d, drafts });
  assert.match(open, /<span class="pr-thread-path mono" title="src\/widget\.js">src\/widget\.js<\/span>\s*<span class="pr-thread-line">line 12<\/span>/);
  assert.match(open, /<pre class="git-diff pr-thread-hunk">/);
  // The hunk's header and its last five lines.
  assert.match(open, /@@ -1,8 \+1,9 @@/);
  assert.doesNotMatch(open, /git-diff-line"> a</);
  assert.match(open, /data-msg="PRRC_1"/);
  assert.match(open, /data-act="thread-reply">Reply…/);
  assert.match(open, /data-act="thread-resolve">Resolve conversation/);

  // A resolved one starts closed, and opens on a click.
  const resolved = thread({ resolved: true, resolvedBy: 'dev-one', can: { resolve: false, unresolve: true, reply: true } });
  const closed = ctx.prdThreadHtml(resolved, { d, drafts });
  assert.match(closed, /Resolved by dev-one/);
  assert.match(closed, /data-act="thread-toggle" aria-expanded="false"/);
  assert.doesNotMatch(closed, /pr-thread-hunk|data-msg="PRRC_1"|thread-reply/);
  d.openThreads.add('PRRT_1');
  assert.match(ctx.prdThreadHtml(resolved, { d, drafts }), /data-act="thread-unresolve">Unresolve conversation/);

  // Replying: the editor with its draft, in place of the button.
  d.editors.add('reply:PRRT_1');
  drafts.set('reply:PRRT_1', 'On it');
  const replying = ctx.prdThreadHtml(thread(), { d, drafts });
  assert.match(replying, /data-editor="reply:PRRT_1".*>On it<\/textarea>/s);
  assert.doesNotMatch(replying, /data-act="thread-reply"|thread-resolve/);
});

test('events read as sentences, with every value escaped', () => {
  const ctx = loadContext();
  const text = (event) => ctx.prdEventText({ actor: 'dev-one', ...event });
  assert.equal(text({ type: 'renamed', from: 'WIP <b>', to: 'Add <img src=x>' }), '<b>dev-one</b> changed the title <del>WIP &lt;b&gt;</del> Add &lt;img src=x&gt;');
  assert.match(text({ type: 'base-changed', from: 'develop', to: 'main' }), /changed the base branch from <span class="mono pr-event-ref">develop<\/span> to <span class="mono pr-event-ref">main<\/span>/);
  assert.match(text({ type: 'merged', commit: 'abc1234', to: 'main' }), /merged commit .*abc1234.* into .*main/);
  assert.match(text({ type: 'labeled', label: { name: 'bug', color: 'd73a4a' } }), /added the <span class="pr-label" style="--label-bg:rgba\(215,58,74,0\.18\)/);
  assert.equal(text({ type: 'assigned', subject: 'dev-one' }), '<b>dev-one</b> self-assigned this');
  assert.equal(text({ type: 'assigned', subject: 'dev-two' }), '<b>dev-one</b> assigned <b>dev-two</b>');
  // React escapes the apostrophe of the text (&#x27;): the same text on the page.
  assert.match(text({ type: 'review-dismissed', subject: 'dev-two', message: 'outdated' }), /dismissed <b>dev-two<\/b>(?:'|&#x27;)s review: outdated/);
  assert.equal(text({ type: 'closed' }), '<b>dev-one</b> closed this');
});

test('the timeline: commits in a row grouped, each review with its threads, threads of unread reviews at the end', () => {
  const ctx = loadContext();
  const d = freshD(ctx);
  const commit = (n, author = 'dev-one') => ({ kind: 'commit', oid: String(n).repeat(40), short: String(n).repeat(7), headline: `Step ${n}`, author, createdAt: '2026-01-09T10:00:00Z', checks: null });
  const conv = {
    items: [commit(1), commit(2), message({ kind: 'review', id: 'PRR_1', state: 'CHANGES_REQUESTED', body: 'See inline' }), { kind: 'event', type: 'closed', actor: 'dev-one', createdAt: '2026-01-09T11:00:00Z' }, commit(3, 'dev-two')],
    threads: [thread(), thread({ id: 'PRRT_2', reviewId: 'PRR_9', path: 'src/other.js' })],
    hasNextPage: true,
  };
  let html = ctx.prdTimelineHtml(conv, { pr: { author: 'dev-one' }, now: NOW, d, drafts: new Map() });
  assert.match(html, /<b>dev-one<\/b> added 2 commits/);
  assert.match(html, /<b>dev-two<\/b> added 1 commit</);
  const order = [...html.matchAll(/added 2 commits|<article class="pr-msg[^"]*" data-msg="PRR_1"|data-thread="PRRT_1"|pr-event--closed|added 1 commit|data-thread="PRRT_2"/g)].map((m) => m[0].replace(/^<article.*(data-msg)/, '$1'));
  assert.deepEqual(order, ['added 2 commits', 'data-msg="PRR_1"', 'data-thread="PRRT_1"', 'pr-event--closed', 'added 1 commit']);
  html = ctx.prdTimelineHtml({ ...conv, hasNextPage: false }, { pr: { author: 'dev-one' }, now: NOW, d, drafts: new Map() });
  assert.match(html, /data-thread="PRRT_2"/);
});
