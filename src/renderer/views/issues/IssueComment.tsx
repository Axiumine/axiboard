// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An issue's description or one of its comments, as GitHub's page shows it: who and when, the text as GitHub
// renders it, the reactions, and what the account may do (react, edit, hide, delete, copy the link).
import type { MouseEvent, ReactElement } from 'react';
import { showContextMenu } from '../../ui/context-menu';
import type { MenuEntry } from '../../ui/context-menu';
import { PICONS } from '../../ui/icons';
import { Avatar, When } from '../pull-requests/commits-checks';
import { prLinkClick } from '../pull-requests/markdown';
import { PrEditor } from '../pull-requests/pr-editor';
import { SafeHtml } from '../pull-requests/pr-markdown';
import { previewer } from './api';
import { deleteComment, hideComment, react, saveText, showComment } from './issue-actions';
import type { IssueCtx } from './issue-actions';
import type { Message } from './model';
import { Icon } from './parts';

export const REACTIONS: readonly [content: string, emoji: string, name: string][] = [
  ['THUMBS_UP', '👍', '+1'],
  ['THUMBS_DOWN', '👎', '-1'],
  ['LAUGH', '😄', 'Laugh'],
  ['HOORAY', '🎉', 'Hooray'],
  ['CONFUSED', '😕', 'Confused'],
  ['HEART', '❤️', 'Heart'],
  ['ROCKET', '🚀', 'Rocket'],
  ['EYES', '👀', 'Eyes'],
];

const HIDE_REASONS: readonly [reason: string, label: string][] = [
  ['SPAM', 'Spam'],
  ['ABUSE', 'Abuse'],
  ['OFF_TOPIC', 'Off topic'],
  ['OUTDATED', 'Outdated'],
  ['DUPLICATE', 'Duplicate'],
  ['RESOLVED', 'Resolved'],
];

const ROLES: Record<string, string> = {
  OWNER: 'Owner',
  MEMBER: 'Member',
  COLLABORATOR: 'Collaborator',
  CONTRIBUTOR: 'Contributor',
  FIRST_TIME_CONTRIBUTOR: 'First-time contributor',
  FIRST_TIMER: 'First-timer',
};

/** The reactions asked for a message: a menu of the eight GitHub has, the ones already given ticked. */
function reactionMenu(ctx: IssueCtx, message: Message, anchor: Element): void {
  const mine = new Set(message.reactions.filter((item) => item.mine).map((item) => item.content));
  showContextMenu(
    REACTIONS.map(([content, emoji, name]) => ({
      label: `${emoji} ${name}`,
      ...(mine.has(content) && { hint: 'given' }),
      onClick: () => {
        void react(ctx, message.id, content, mine.has(content));
      },
    })),
    { anchor },
  );
}

/** Hide a comment, saying why, or show again one that is hidden. */
function minimizeEntry(ctx: IssueCtx, message: Message): MenuEntry {
  return message.minimized
    ? {
        label: 'Show comment',
        onClick: () => {
          void showComment(ctx, message);
        },
      }
    : {
        label: 'Hide',
        submenu: HIDE_REASONS.map(([reason, label]) => ({
          label,
          onClick: () => {
            void hideComment(ctx, message, reason);
          },
        })),
      };
}

function moreMenu(ctx: IssueCtx, message: Message, description: boolean, anchor: Element): void {
  const items: MenuEntry[] = [
    {
      label: 'Copy link',
      icon: PICONS.link(13),
      onClick: () => {
        void window.api.writeClipboard(message.url);
      },
    },
  ];
  if (message.can.update)
    items.push({
      label: 'Edit',
      onClick: () => {
        ctx.detail.editing = message.id;
        ctx.ctl.bump();
      },
    });
  if (!description && message.can.minimize) items.push(minimizeEntry(ctx, message));
  if (!description && message.can.delete)
    items.push(
      { sep: true },
      {
        label: 'Delete',
        danger: true,
        onClick: () => {
          void deleteComment(ctx, message);
        },
      },
    );
  showContextMenu(items, { anchor });
}

function Reactions({ ctx, message }: Readonly<{ ctx: IssueCtx; message: Message }>): ReactElement | null {
  if (!message.reactions.length) return null;
  return (
    <div className="pr-reactions">
      {message.reactions.map((item) => (
        <button
          key={item.content}
          type="button"
          className={`pr-reaction${item.mine ? ' mine' : ''}`}
          aria-pressed={item.mine}
          disabled={!message.can.react}
          title={item.mine ? 'Take your reaction back' : 'React too'}
          onClick={() => {
            void react(ctx, message.id, item.content, item.mine);
          }}
        >
          {REACTIONS.find(([content]) => content === item.content)?.[1] ?? item.content}
          <span>{item.count}</span>
        </button>
      ))}
    </div>
  );
}

function Editing({ ctx, message, description }: Readonly<{ ctx: IssueCtx; message: Message; description: boolean }>): ReactElement {
  const data = ctx.ctl.repoData(ctx.path);
  return (
    <PrEditor
      editorKey={`edit:${message.id}`}
      text={message.body}
      placeholder={description ? 'Describe the issue' : 'Leave a comment'}
      cancel
      focus
      buttons={[{ act: 'save', label: description ? 'Update description' : 'Update comment', primary: true }]}
      preview={previewer(ctx.ctl.project.id, ctx.path, data.remote)}
      onCancel={() => {
        ctx.detail.editing = null;
        ctx.ctl.bump();
      }}
      onAction={async (_act, text, ui) => {
        const answer = await saveText(ctx, message, text);
        if (!answer.ok) ui.setError(answer.error || 'GitHub did not take the change.');
      }}
    />
  );
}

function Body({ ctx, message, description }: Readonly<{ ctx: IssueCtx; message: Message; description: boolean }>): ReactElement | null {
  if (ctx.detail.editing === message.id) return <Editing ctx={ctx} message={message} description={description} />;
  if (message.minimized && !ctx.detail.shown.has(message.id)) {
    const show = (): void => {
      ctx.detail.shown.add(message.id);
      ctx.ctl.bump();
    };
    return (
      <div className="pr-msg-hidden">
        {`This comment was hidden as ${message.minimized.replace(/_/g, ' ')}. `}
        <button type="button" className="pr-link-btn" onClick={show}>
          Show it
        </button>
      </div>
    );
  }
  if (!message.body.trim()) return description ? <div className="pr-msg-body pr-muted">No description provided.</div> : null;
  return (
    <div onClick={prLinkClick}>
      <SafeHtml className="pr-msg-body pr-md" html={message.bodyHtml} fallbackText={message.body} />
    </div>
  );
}

export function IssueComment({ ctx, message }: Readonly<{ ctx: IssueCtx; message: Message }>): ReactElement {
  const description = message.id === ctx.head.id;
  const role = ROLES[message.association];
  const tool = (title: string, onClick: (event: MouseEvent<HTMLButtonElement>) => void, text: ReactElement | string): ReactElement => (
    <button type="button" className="pr-msg-tool" title={title} aria-label={title} onClick={onClick}>
      {text}
    </button>
  );
  return (
    <article className="pr-msg" data-msg={message.id}>
      <header className="pr-msg-head">
        <Avatar login={message.author} url={message.avatar} size={22} />
        <span className="pr-msg-author">{message.author}</span>
        <span className="pr-msg-verb">{description ? 'opened this' : 'commented'}</span>
        <When iso={message.createdAt} />
        {message.editedAt ? (
          <span className="pr-edited" title={`Edited ${message.editedAt}`}>
            edited
          </span>
        ) : null}
        {message.author === ctx.head.message.author && !description ? <span className="pr-assoc">Author</span> : null}
        {role ? <span className="pr-assoc">{role}</span> : null}
        <span className="pr-msg-tools">
          {message.can.react ? tool('Add a reaction', (event) => reactionMenu(ctx, message, event.currentTarget), '☺︎') : null}
          {tool('More', (event) => moreMenu(ctx, message, description, event.currentTarget), <Icon name="dots" size={12} />)}
        </span>
      </header>
      <Body ctx={ctx} message={message} description={description} />
      {ctx.detail.editing === message.id ? null : <Reactions ctx={ctx} message={message} />}
    </article>
  );
}
