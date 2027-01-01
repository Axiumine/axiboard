// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An issue's page: its head, labels and sidebar lines, the description and the timeline, and what the account may do with
// the issue and with each message.
import { quoteText } from '@axiboard/shared/pulls-detail-model';
import type { IssueEntry, RepoRef } from '@axiboard/shared/issues-model';
import { useRef, useState, type ReactNode } from 'react';
import { LabelChips } from '../../ui/chips';
import { useCopy } from '../../ui/clipboard';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { Message, plainText, State } from '../../ui/kit';
import { editableText } from '../../ui/plain-text';
import { VIEW_IDS } from '../links';
import { Conversation, type Entry } from './conversation';
import { menu, type MenuEntry } from './dialogs';
import { useChange, useStillHere } from './hooks';
import { changeIssueState, changeSide, commentAnd, commentOn, editText, retitle, runAction, send, type IssueContext } from './issue-edits';
import { messageMenu, type MessageDeeds } from './issue-message';
import type { IssueMessage, IssueRead, IssueService, RelatedRequest } from './issue-service';
import { useLinked, type LinkedSessions } from './linked';
import { Overlaid, useOver, type Over } from './over';
import type { PictureRef } from './pictures';
import { usePictures } from './picture-view';
import { ofRepo, useRepoDialogs, useRepoName } from './repo-name';
import { startOn } from './start-session';
import { joined, oneLine, plural, when } from './text';
import { Under, useWriter } from './writer';

const NOTHING = '*No description provided.*';

const pictureCount = (message: IssueMessage | undefined): string => (message?.pictures.length ? plural(message.pictures.length, 'picture') : '');

/** An entry of the timeline; `shown` says that the text of a hidden comment was asked for. */
function entryOf(issue: IssueRead, entry: IssueEntry, shown: boolean): Entry {
  if (entry.kind === 'event') return { key: entry.key, row: { title: plainText(entry.text), detail: when(entry.at), tone: 'muted' }, body: plainText(entry.text) };
  const message = issue.messages.get(entry.key);
  const text = shown && message ? message.body : entry.body;
  const facts = `${when(entry.at)}${entry.marks}`;
  const body = [`**${entry.byline}** ${facts}`, text || NOTHING, entry.reactions].filter(Boolean).join('\n\n');
  return { key: entry.key, row: { title: plainText(entry.byline), detail: plainText(joined(facts, pictureCount(message), oneLine(text))) }, body: plainText(body) };
}

/** The description first, as the timeline does not carry it. */
function entriesOf(issue: IssueRead, revealed: ReadonlySet<string>): Entry[] {
  const { page, entries } = issue;
  const row = { title: 'Description', detail: plainText(joined(pictureCount(issue.messages.get('description')), oneLine(page.body))) };
  const description = { key: 'description', row, body: plainText(page.body || NOTHING) };
  return [description, ...entries.map((entry) => entryOf(issue, entry, revealed.has(entry.key)))];
}

/** What is not shown is not read: a hidden comment has no pictures until its text was asked for. */
function shownOnly(issue: IssueRead, revealed: ReadonlySet<string>): IssueRead {
  const messages = [...issue.messages].map(([key, message]): [string, IssueMessage] => [key, message.hidden && !revealed.has(key) ? { ...message, pictures: [] } : message]);
  return { ...issue, messages: new Map(messages) };
}

interface Doing {
  readonly context: IssueContext;
  readonly issue: IssueRead;
  readonly over: Over;
  readonly linked: LinkedSessions;
  readonly onBack: () => void;
  readonly reveal: (key: string) => void;
}

/** The merge requests that mention the issue: this project's open here, another's has its address copied. */
function useRelated({ context, issue }: Doing) {
  const { navigation } = useShell();
  const copy = useCopy();
  return async (): Promise<void> => {
    const choices = issue.related.map((one) => ({ id: one.url, title: plainText(`!${one.number} ${one.title}`), detail: one.state }));
    const url = await context.dialogs.pick({ title: 'Merge requests', choices });
    const found: RelatedRequest | undefined = issue.related.find((one) => one.url === url);
    if (!found) return;
    const { projectId, folder } = context.ref;
    if (found.here) navigation.open(VIEW_IDS.mergeRequests, { projectId, folder, focusOn: { iid: String(found.number) } });
    else copy(found.url);
  };
}

function useDeeds(doing: Doing) {
  const { context, issue, over, linked, reveal } = doing;
  const { link, navigation } = useShell();
  const { dialogs } = context;
  const copy = useCopy();
  const show = usePictures(over);
  const related = useRelated(doing);
  const comment = (): void => void commentOn(context, issue);
  const quote = ({ body, quoteNote }: IssueMessage): void => void commentOn(context, issue, quoteText(editableText(body)), quoteNote);
  const edit = (change: (body: string) => Record<string, unknown>, what: string, body: string): void => void editText(context, what, body, change);
  const { start } = issue;
  const begin = (): void => {
    if (start) void startOn({ link, dialogs, navigation, projectId: context.ref.projectId }, start);
    else dialogs.notice('The forge did not say which repository this is.', 'error');
  };
  const pictures: PictureRef[] = [...issue.messages.values()].flatMap((message) => message.pictures);
  const message = (key: string, one: IssueMessage): void => {
    const what = key === 'description' ? 'description' : 'comment';
    const deeds: MessageDeeds = {
      dialogs,
      copy,
      send: (params, done) => send(context, params, done),
      quote,
      edit: (edited, change) => edit(change, what, edited.body),
      pictures: show,
      reveal: () => reveal(key),
    };
    void messageMenu(deeds, one, key === 'description' ? 'Description' : `${one.author}'s comment`);
  };
  return { copy, begin, message, related, comment, edit, pictures, allPictures: () => show(pictures), sessions: (): void => void linked.open(start) };
}

type Deeds = ReturnType<typeof useDeeds>;

/** Closing or reopening it, alone or with a comment first: what is then asked names its number. */
function stateEntries({ context, issue }: Doing): MenuEntry[] {
  const { states, comment, page } = issue;
  const numbered = (change: (typeof states)[number]) => ({ ...change, title: `${change.title} #${page.number}` });
  const alone = states.map((change) => ({ title: `${change.title}: ${change.confirm}`, run: () => changeIssueState(context, numbered(change)) }));
  if (!comment) return alone;
  return [...alone, ...states.map((change) => ({ title: `Comment, then ${change.title.toLowerCase()}: ${change.confirm}`, run: () => commentAnd(context, comment, numbered(change)) }))];
}

/** The title and the description, where the account may change them. */
function writingEntries({ context, issue }: Doing, deeds: Deeds): MenuEntry[] {
  const edit = issue.messages.get('description')?.edit;
  const title = issue.title ? [{ title: 'Edit title', run: () => retitle(context, issue) }] : [];
  return edit ? [...title, { title: 'Edit description', run: () => deeds.edit(edit, 'description', issue.page.body) }] : title;
}

/** Everything the "." of the page offers. */
function issueMenu(doing: Doing, deeds: Deeds): Promise<void> {
  const { context, issue, linked, onBack } = doing;
  const { page, sides, actions, related, start, comment } = issue;
  const badge = linked.badge(start);
  return menu(context.dialogs, `Issue #${page.number}`, [
    !!comment && { title: 'Comment', run: deeds.comment },
    !!start && { title: 'Start a session on this…', run: deeds.begin },
    !!badge && { title: 'Sessions that worked on this', detail: badge, run: deeds.sessions },
    ...writingEntries(doing, deeds),
    ...sides.map((side) => ({ title: `${side.name}…`, run: () => changeSide(context, side) })),
    ...stateEntries(doing),
    ...actions.map((action) => ({ title: action.title, run: () => runAction(context, action, onBack) })),
    related.length > 0 && { title: 'Merge requests that mention it…', run: deeds.related },
    deeds.pictures.length > 0 && { title: 'Pictures…', run: deeds.allPictures },
    { title: 'Copy the address', run: () => deeds.copy(page.url) },
  ]);
}

function Head({ issue, sessions, folder }: Readonly<{ issue: IssueRead; sessions: string; folder: string }>): ReactNode {
  const { page } = issue;
  const name = useRepoName()(folder);
  const lines = [...page.facts, ...issue.facts, sessions ? `${sessions} worked on this: v` : ''].filter(Boolean);
  return (
    <>
      <Message text={ofRepo(name, plainText(`#${page.number} ${page.title}`))} tone="text" />
      <Message text={plainText(joined(page.open ? 'Open' : 'Closed', page.confidential && 'confidential', `${page.byline} opened ${when(page.createdAt)}${page.marks}`))} />
      {page.labels.length ? (
        <box flexShrink={0}>
          <LabelChips labels={page.labels} all />
        </box>
      ) : null}
      {lines.map((line) => (
        <Message key={line} text={plainText(line)} />
      ))}
    </>
  );
}

interface ShownProps extends Omit<Doing, 'reveal'> {
  readonly focused: boolean;
  readonly more: () => void;
}

function Shown({ focused, more, ...given }: ShownProps): ReactNode {
  const [revealed, setRevealed] = useState<ReadonlySet<string>>(new Set());
  const doing: Doing = { ...given, issue: shownOnly(given.issue, revealed), reveal: (key) => setRevealed((was) => new Set([...was, key])) };
  const { issue, linked } = doing;
  const deeds = useDeeds(doing);
  const open = (): void => void issueMenu(doing, deeds);
  const entry = ({ key }: Entry): void => {
    const message = issue.messages.get(key);
    if (message) deeds.message(key, message);
    else open();
  };
  useKeys(focused, [
    { key: '.', label: 'actions', run: open },
    { key: 'c', label: 'comment', run: deeds.comment },
    { key: 's', label: 'start', run: deeds.begin },
    { key: 'v', label: 'sessions', run: deeds.sessions },
    ...(deeds.pictures.length ? [{ key: 'i', label: 'pictures', run: deeds.allPictures }] : []),
    ...(issue.hasMore ? [{ key: 'm', label: 'load more', run: more }] : []),
  ]);
  return (
    <>
      <Head issue={issue} sessions={linked.badge(issue.start)} folder={doing.context.ref.folder} />
      <Conversation entries={entriesOf(issue, revealed)} focused={focused} onOpen={entry} />
    </>
  );
}

export interface IssuePageProps {
  readonly service: IssueService;
  readonly repo: RepoRef;
  readonly number: number;
  readonly focused: boolean;
  /** Back to the list, as after the issue was deleted. */
  readonly onBack: () => void;
}

export function IssuePageView({ service, repo, number, focused, onBack }: IssuePageProps): ReactNode {
  const { link } = useShell();
  const dialogs = useRepoDialogs()(repo.folder);
  const pages = useRef(1);
  const issue = useLoaded(`issue ${service.name} ${repo.folder} ${number}`, (from) => service.read(from, repo, number, pages.current));
  const change = useChange(issue.reload);
  const writer = useWriter<IssueContext>({ link, dialogs, change, ref: repo, service }, `issue:${service.name}:${repo.folder}#${number}`, focused);
  const linked = useLinked(repo.projectId);
  const over = useOver();
  const here = useStillHere();
  // A delete that is answered after the page was left takes no other page away.
  const back = (): void => {
    if (here()) onBack();
  };
  const more = (): void => {
    pages.current += 1;
    issue.reload();
  };
  const live = focused && !writer.writing;
  useKeys(live && !over.drawn, [{ key: 'r', label: 'read again', run: issue.reload }]);
  return (
    <>
      {writer.box}
      <Under hidden={writer.writing}>
        <Overlaid over={over} focused={live}>
          {(shown) => <State of={issue}>{(data) => <Shown issue={data} context={writer.context} over={over} linked={linked} onBack={back} focused={shown} more={more} />}</State>}
        </Overlaid>
      </Under>
    </>
  );
}
