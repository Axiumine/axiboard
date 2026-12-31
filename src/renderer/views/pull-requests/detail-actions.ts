// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Conversation tab of an open pull request does: its editors, the
// menus of a message, reactions, and more of the timeline. detail.tsx gives them out.
import { blurActive } from '../../ui/event-target';
import { prdEditorKey, type PrMessage } from './conversation';
import { api, prdAfterChange, prdEdit, prdRefresh, said } from './detail-data';
import { prdDeleteDialog } from './detail-flows';
import { PR_HIDE_REASONS, PR_REACTIONS, prdCommentType, type ConversationEntry, type DetailCtx, type Head, type LoadKind, type MenuItem } from './detail-model';
import { prQuoteText } from './markdown';
import type { DetailAnswer } from './pr-api';
import type { PrEditorPreviewResult, PrEditorProps } from './pr-editor';
import { prConfirmDialog } from './tab-dialogs';
import { host } from './tab-host';
import { prItemSelectorFor, prRemoteOpts } from './tab-model';

type PrReaction = NonNullable<PrMessage['reactions']>[number];

/** The preload's calls, which a test's page may lack. */
export const bridge = (): Partial<Window['api']> | undefined => window.api;

type IconSet = Record<string, ((size?: number) => string) | undefined>;

/** PICONS as the page gives it: a test's page may have none. */
const pageIcons = (): IconSet | undefined => host().page.PICONS();

/** The page's icons (PICONS); none on a page without them. */
export function icons(): IconSet {
  return pageIcons() ?? {};
}

const icon = (name: string, size: number): string => icons()[name]?.(size) ?? '';

export function showMenu(items: MenuItem[], opts: { anchor: Element | null }): void {
  host().page.showContextMenu(items, opts);
}

/** Focus an editor once painted (after a repaint opened it). */
export function prdFocusEditor(ctx: DetailCtx, key: string): void {
  const body = host().activeBody(ctx.project);
  const item = body?.querySelector(prItemSelectorFor(ctx.state, ctx.repoPath, ctx.pr.number));
  const input = item ? [...item.querySelectorAll<HTMLElement>('.pr-editor')].find((e) => e.dataset.editor === key)?.querySelector('textarea') : null;
  if (input) {
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }
}

export function prdCloseEditor(ctx: DetailCtx, key: string): void {
  ctx.d.editors.delete(key);
  ctx.data.drafts.delete(key);
}

type Ui = Parameters<NonNullable<PrEditorProps['onAction']>>[2];

/** What a button of one editor works on: the pull request, its head as the conversation reads it, the editor's key. */
type Writing = { ctx: DetailCtx; key: string; head: Partial<Head> };

/** Post the composer's text as a comment. */
async function postComment({ ctx, key, head }: Writing, text: string, ui: Ui): Promise<void> {
  if (!text.trim()) {
    ui.setError('Write a comment first.');
    return;
  }
  const result = await prdEdit(ctx, { kind: 'comment', pullRequestId: head.id, body: text });
  if (!result.ok) {
    ui.setError(result.error || 'GitHub did not take the comment.');
    return;
  }
  ctx.data.drafts.delete(key);
  ui.clear();
  blurActive();
  prdAfterChange(ctx, { tabs: ['conversation'] });
}

/** Close or reopen, with the comment first when there is one. */
async function closeOrReopen({ ctx, key, head }: Writing, action: 'close' | 'reopen', text: string, ui: Ui): Promise<void> {
  const { project, state, repoPath, pr, data } = ctx;
  if (!text.trim() && action === 'close') {
    prConfirmDialog({ project, state, repoPath, pr }, 'close');
    return;
  }
  if (text.trim()) {
    const comment = await prdEdit(ctx, { kind: 'comment', pullRequestId: head.id, body: text });
    if (!comment.ok) {
      ui.setError(comment.error || 'GitHub did not take the comment.');
      return;
    }
    data.drafts.delete(key);
  }
  const result = await api('runPullRequestAction', project.id, repoPath, prRemoteOpts(data, { number: pr.number, action }));
  if (!result.ok) {
    ui.setError(result.error || 'GitHub did not do it.');
    return;
  }
  blurActive();
  prdAfterChange(ctx, { tabs: ['conversation'], notice: said(result) });
}

/** A button of the composer: Comment, or Close or Reopen with the comment. */
function composerButton(writing: Writing, act: string, text: string, ui: Ui): Promise<void> {
  if (act === 'comment') return postComment(writing, text, ui);
  return closeOrReopen(writing, act === 'close' ? 'close' : 'reopen', text, ui);
}

/** Post a reply to a thread of review comments. */
async function postReply({ ctx, key }: Writing, text: string, ui: Ui): Promise<void> {
  if (!text.trim()) {
    ui.setError('Write a reply first.');
    return;
  }
  const result = await prdEdit(ctx, { kind: 'thread-reply', threadId: key.slice('reply:'.length), body: text });
  if (!result.ok) {
    ui.setError(result.error || 'GitHub did not take the reply.');
    return;
  }
  prdCloseEditor(ctx, key);
  blurActive();
  prdAfterChange(ctx, { tabs: ['conversation'] });
}

/** Save the edit of the description, a comment, a review or a review comment. */
async function saveEdit({ ctx, key, head }: Writing, message: PrMessage, text: string, ui: Ui): Promise<void> {
  const params = message.kind === 'description' ? { kind: 'body', pullRequestId: head.id, body: text } : { kind: 'comment-edit', type: prdCommentType(message), id: message.id, body: text };
  const result = await prdEdit(ctx, params);
  if (!result.ok) {
    ui.setError(result.error || 'GitHub did not take the change.');
    return;
  }
  prdCloseEditor(ctx, key);
  blurActive();
  prdAfterChange(ctx, { tabs: ['conversation'], list: false });
}

/**
 * What an editor of the conversation is given besides its markup: the drafts
 * (a repaint puts the text back), the preview through GitHub, what its buttons
 * do. `key` names it: `composer:<number>`, `reply:<thread>`, or the edit of
 * `message` (the description, a comment, a review, a review comment).
 */
export function prdEditorProps(ctx: DetailCtx, key: string, message?: PrMessage): Partial<PrEditorProps> {
  const { d, data } = ctx;
  const writing: Writing = { ctx, key, head: d.conversation?.pr ?? {} };
  const preview = (text: string): Promise<PrEditorPreviewResult> => api('renderPullRequestMarkdown', ctx.project.id, ctx.repoPath, prRemoteOpts(data, { text }));
  const onCancel = (): void => {
    prdCloseEditor(ctx, key);
    blurActive();
    prdRefresh(ctx);
  };
  if (key.startsWith('composer:')) {
    return {
      drafts: data.drafts,
      preview,
      onAction: (act, text, ui) => composerButton(writing, act, text, ui),
    };
  }
  if (key.startsWith('reply:')) return { drafts: data.drafts, preview, onCancel, focus: false, onAction: (_act, text, ui) => postReply(writing, text, ui) };
  if (!message) return {};
  return { drafts: data.drafts, preview, onCancel, onAction: (_act, text, ui) => saveEdit(writing, message, text, ui) };
}

/** Quote a message into the reply of its thread, or else into the composer. */
function quoteReply(ctx: DetailCtx, message: PrMessage): void {
  const { d, data, pr } = ctx;
  const thread = message.kind === 'review-comment' ? (d.conversation?.threads || []).find((t) => t.comments.some((c) => c.id === message.id)) : null;
  const key = thread && thread.can.reply ? `reply:${thread.id}` : `composer:${pr.number}`;
  const before = data.drafts.get(key) || '';
  data.drafts.set(key, `${before}${before && !before.endsWith('\n') ? '\n\n' : ''}${prQuoteText(message.body)}`);
  if (thread) d.editors.add(key);
  prdRefresh(ctx);
  prdFocusEditor(ctx, key);
}

function editItem(ctx: DetailCtx, message: PrMessage): MenuItem {
  return {
    label: message.kind === 'description' ? 'Edit description' : 'Edit',
    icon: icon('pencil', 13),
    onClick: () => {
      const key = prdEditorKey(message);
      ctx.d.editors.add(key);
      if (!ctx.data.drafts.has(key)) ctx.data.drafts.set(key, message.body || '');
      prdRefresh(ctx);
      prdFocusEditor(ctx, key);
    },
  };
}

/** Hide with a reason, or Unhide: comments and review comments alone. */
function hideItems(ctx: DetailCtx, message: PrMessage): MenuItem[] {
  if (!message.can?.minimize || !message.id || message.kind === 'description' || message.kind === 'review') return [];
  if (message.minimized) return [{ label: 'Unhide', icon: icon('messages', 13), onClick: () => prdSimpleChange(ctx, { kind: 'comment-unhide', id: message.id }) }];
  return [
    {
      label: 'Hide',
      icon: icon('messages', 13),
      submenu: PR_HIDE_REASONS.map(([reason, label]) => ({ label, onClick: () => prdSimpleChange(ctx, { kind: 'comment-hide', id: message.id, reason }) })),
    },
  ];
}

function deleteItems(ctx: DetailCtx, message: PrMessage): MenuItem[] {
  if (!message.can?.delete || !message.id || (message.kind !== 'comment' && message.kind !== 'review-comment')) return [];
  return [{ sep: true }, { label: 'Delete…', icon: icon('trash', 13), danger: true, onClick: () => prdDeleteDialog(ctx, message) }];
}

/** The "…" of a message: Copy link, Quote reply, Edit, Hide or Unhide, Delete, Open on GitHub. */
export function prdMessageMenuItems(ctx: DetailCtx, message: PrMessage): MenuItem[] {
  const { d, pr } = ctx;
  const items: MenuItem[] = [];
  const url = message.kind === 'description' ? d.conversation?.pr?.url || pr.url : message.url;
  if (url) items.push({ label: 'Copy link', icon: icon('link', 13), onClick: () => bridge()?.writeClipboard?.(url) });
  items.push({ label: 'Quote reply', icon: icon('messages', 13), onClick: () => quoteReply(ctx, message) });
  if (message.can?.update) items.push(editItem(ctx, message));
  items.push(...hideItems(ctx, message));
  if (url) items.push({ label: 'Open on GitHub', icon: icon('globe', 13), onClick: () => bridge()?.openExternal?.(url) });
  items.push(...deleteItems(ctx, message));
  return items;
}

/** The emoji to react with, the ones already chosen marked. */
export function prdReactionMenuItems(ctx: DetailCtx, message: PrMessage): MenuItem[] {
  return PR_REACTIONS.map(([content, emoji]) => {
    const mine = (message.reactions || []).some((r) => r.content === content && r.mine);
    const name = content.charAt(0) + content.slice(1).toLowerCase().replace(/_/g, ' ');
    return { label: name, icon: `<span class="pr-menu-emoji">${emoji}</span>`, hint: mine ? 'yours' : '', onClick: () => prdToggleReaction(ctx, message, content) };
  });
}

/** A change from a button (resolve, update branch, unhide): an error goes to the notice. True once GitHub did it. */
export async function prdSimpleChange(ctx: DetailCtx, params: Record<string, unknown>, { tabs = ['conversation'], list = false }: { tabs?: LoadKind[]; list?: boolean } = {}): Promise<boolean> {
  const result = await prdEdit(ctx, params);
  if (!result.ok) {
    host().setNotice(ctx.project, ctx.state, { kind: 'error', text: result.error || 'GitHub did not do it.' });
    return false;
  }
  prdAfterChange(ctx, { tabs, list, notice: said(result) });
  return true;
}

/** One's own reaction taken off `reactions`, or put on. */
function flipReaction(reactions: PrReaction[], content: string): void {
  const existing = reactions.find((r) => r.content === content);
  if (!existing) {
    reactions.push({ content, count: 1, mine: true });
    return;
  }
  if (!existing.mine) {
    existing.mine = true;
    existing.count += 1;
    return;
  }
  existing.mine = false;
  existing.count -= 1;
  if (existing.count <= 0) reactions.splice(reactions.indexOf(existing), 1);
}

/** A reaction on or off, shown at once and taken back if GitHub refuses. */
export async function prdToggleReaction(ctx: DetailCtx, message: PrMessage, content: string): Promise<void> {
  const key = `react:${message.id}:${content}`;
  if (ctx.d.busy.has(key) || !message.can?.react) return;
  ctx.d.busy.add(key);
  const reactions = message.reactions || (message.reactions = []);
  const mine = !!reactions.find((r) => r.content === content)?.mine;
  const before = reactions.map((r) => ({ ...r }));
  flipReaction(reactions, content);
  prdRefresh(ctx);
  const result = await prdEdit(ctx, { kind: mine ? 'unreact' : 'react', subjectId: message.id, content });
  ctx.d.busy.delete(key);
  if (!result.ok) {
    message.reactions = before;
    host().setNotice(ctx.project, ctx.state, { kind: 'error', text: result.error || 'GitHub did not take the reaction.' });
    prdRefresh(ctx);
  }
}

/** The next page of the timeline, after what there is. */
function addPage(conv: ConversationEntry, { timeline }: DetailAnswer): void {
  conv.items = [...(conv.items || []), ...(timeline?.items || [])];
  conv.hasNextPage = !!timeline?.hasNextPage;
  conv.endCursor = timeline?.endCursor || null;
}

export async function prdLoadMoreTimeline(ctx: DetailCtx): Promise<void> {
  const conv = ctx.d.conversation;
  if (!conv || conv.loadingMore || !conv.hasNextPage) return;
  conv.loadingMore = true;
  prdRefresh(ctx);
  const result = await api('getPullRequestConversation', ctx.project.id, ctx.repoPath, prRemoteOpts(ctx.data, { number: ctx.pr.number, after: conv.endCursor }));
  if (ctx.d.conversation !== conv) return;
  conv.loadingMore = false;
  if (result.ok) addPage(conv, result);
  else host().setNotice(ctx.project, ctx.state, { kind: 'error', text: result.error || 'GitHub could not be read.' });
  prdRefresh(ctx);
}
