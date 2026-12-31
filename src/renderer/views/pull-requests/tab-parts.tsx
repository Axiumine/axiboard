// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The small pieces of the Pull Requests tab as React: an icon, the notice line,
// the Remote choice, the bodies of the merge and confirm dialogs, and the
// contents of the filter and People menus. The same markup as the legacy
// builders of tab.ts (prNoticeHtml, prRemoteSelectHtml, prRemotesButtonHtml,
// prDialogHeadHtml, prConfirmHtml, prMergeDialogHtml, the menus' innerHTML);
// the tab gives them what to do on a click, so rendered alone they are markup.
import { present } from '../../../common/present';
import { createElement, useState, type ReactElement, type ReactNode, type Ref } from 'react';
import { FormDialog } from '../../ui/FormDialog';
import { PrdAvatar } from './conversation';
import { Html } from './list';
import { PR_DEFAULT_FILTER, PR_FILTERS, PR_ICONS, prIsDefaultFilter, prMergeLists, prStatus, prToggleFilter, type PrRepo, type PullRequest } from './list-helpers';
import type { Icons } from './commits-checks-helpers';
import { prPeopleChoices, prTogglePerson, type PersonChoice } from './search';
import { activeElementInPage, useGlobalEvent } from '../sidebar/owner-document';

// --- An icon in a flow of other children ---

type Node = { tag: string; attrs: Record<string, string>; children: (Node | string)[] };

const propName = (name: string): string => {
  if (name === 'class') return 'className';
  if (/^(data|aria)-/.test(name)) return name;
  return name.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
};

const parsed = new Map<string, ReactNode[]>();

function toElement(node: Node, key: number): ReactElement {
  const props: Record<string, string> = { key: String(key) };
  for (const [name, value] of Object.entries(node.attrs)) props[propName(name)] = value;
  return createElement(node.tag, props, ...node.children.map(toNode));
}

const toNode = (node: Node | string, key: number): ReactNode => (typeof node === 'string' ? node : toElement(node, key));

// A tag, read piece by piece where it starts: its name, its attributes, then ">" or "/>".
const TAG_OPEN = /<(\/?)([\w-]+)/y;
const ATTRIBUTE = /\s+([\w:-]+)(="[^"]*"|)/y;
const BLANKS = /\s*/y;

/** What the sticky `pattern` reads of `text` at `at`, or null. */
function readAt(pattern: RegExp, text: string, at: number): RegExpExecArray | null {
  pattern.lastIndex = at;
  return pattern.exec(text);
}

/** A tag that ends before `end`: `closing` as </name>, `empty` as <name/>. */
type Tag = { end: number; closing: boolean; empty: boolean; name: string; attrs: Record<string, string> };

/** The tag at `at`; null where what is there is none. */
function tagAt(html: string, at: number): Tag | null {
  const open = readAt(TAG_OPEN, html, at);
  if (!open) return null;
  const attrs: Record<string, string> = {};
  let end = TAG_OPEN.lastIndex;
  for (let attr = readAt(ATTRIBUTE, html, end); attr; attr = readAt(ATTRIBUTE, html, end)) {
    // The value without its `="` and `"`; '' for an attribute that has none.
    attrs[present(attr[1], 'attribute name')] = present(attr[2], 'attribute value').slice(2, -1);
    end = ATTRIBUTE.lastIndex;
  }
  readAt(BLANKS, html, end);
  end = BLANKS.lastIndex;
  const empty = html.charAt(end) === '/';
  if (empty) end++;
  if (html.charAt(end) !== '>') return null;
  return { end: end + 1, closing: !!open[1], empty, name: present(open[2], 'tag name'), attrs };
}

/** What a tag does to the elements open: it closes the innermost, or adds one inside it. */
function placeTag(stack: Node[], { closing, empty, name, attrs }: Tag): void {
  if (closing) {
    if (stack.length > 1) stack.pop();
    return;
  }
  const node: Node = { tag: name, attrs, children: [] };
  present(stack.at(-1), 'open tag').children.push(node);
  if (!empty) stack.push(node);
}

/** The tags and texts of an SVG string, without the page's DOM (the tests render these with none). */
function parseMarkup(html: string): (Node | string)[] {
  const root: Node = { tag: '', attrs: {}, children: [] };
  const stack: Node[] = [root];
  let at = 0;
  while (at < html.length) {
    if (html.charAt(at) !== '<') {
      const next = html.indexOf('<', at);
      const end = next < 0 ? html.length : next;
      present(stack.at(-1), 'open tag').children.push(html.slice(at, end));
      at = end;
      continue;
    }
    // A "<" that opens no tag is left out.
    const tag = tagAt(html, at);
    if (tag) placeTag(stack, tag);
    at = tag ? tag.end : at + 1;
  }
  return root.children;
}

/** An icon given as an SVG string (PICONS, PR_ICONS), as React elements in place: the DOM innerHTML made. */
export function IconSvg({ svg }: Readonly<{ svg: string }>): ReactElement | null {
  if (!svg) return null;
  let nodes = parsed.get(svg);
  if (!nodes) {
    nodes = parseMarkup(svg).map(toNode);
    parsed.set(svg, nodes);
  }
  return <>{nodes}</>;
}

// --- The notice line ---

export type PrNoticeData = { kind: string; text: string | undefined } | null | undefined;

export function PrNotice({ notice, icons, onClose }: Readonly<{ notice: PrNoticeData; icons: Icons; onClose?: () => void }>): ReactElement | null {
  if (!notice) return null;
  return (
    <div className={`wt-notice wt-notice--${notice.kind}`} role="status">
      {notice.kind === 'busy' ? <span className="git-loading-dot"></span> : null}
      <span className="wt-notice-text">{notice.text}</span>
      {notice.kind === 'busy' ? null : (
        <button type="button" className="wt-notice-close" title="Dismiss" aria-label="Dismiss" onClick={onClose}>
          <IconSvg svg={icons.x?.(10) ?? ''} />
        </button>
      )}
    </div>
  );
}

// --- The Remote choice ---

export type RemoteData = { remotes?: { name: string; slug: string }[]; remote?: string | null };

/** The Remote choice of one repository: a combo, when it has two remotes or more (prRemoteSelectHtml). */
export function PrRemoteSelect({ data, onPick }: Readonly<{ data: RemoteData; onPick?: (remote: string) => void }>): ReactElement | null {
  const remotes = data.remotes || [];
  if (remotes.length < 2) return null;
  const current = data.remote || present(remotes[0], 'remote').name;
  return (
    <select className="ws-select pr-remote" id="pr-remote" title="Whose pull requests are listed" aria-label="Remote" defaultValue={current} onChange={onPick ? (event) => onPick(event.currentTarget.value) : undefined}>
      {remotes.map((r) => (
        <option key={r.name} value={r.name}>{`${r.name} · ${r.slug}`}</option>
      ))}
    </select>
  );
}

/** The Remote choice of several repositories: one button, when one of them has 2 remotes or more (prRemotesButtonHtml). */
export function PrRemotesButton({ entries, icons, onClick }: Readonly<{ entries: readonly { data: RemoteData }[]; icons: Icons; onClick?: (button: HTMLElement) => void }>): ReactElement | null {
  if (!entries.some((entry) => (entry.data.remotes || []).length >= 2)) return null;
  return (
    <button type="button" className="ws-btn ws-btn--sm pr-filter-btn" id="pr-remotes" aria-haspopup="menu" title="Whose pull requests are listed, for each repository that has several remotes" onClick={onClick ? (event) => onClick(event.currentTarget) : undefined}>
      <span>Remotes</span>
      <IconSvg svg={icons.chevronDown?.(10) ?? ''} />
    </button>
  );
}

// --- The dialogs ---

export const PR_METHOD_LABELS: Readonly<Record<string, string>> = { merge: 'Create a merge commit', squash: 'Squash and merge', rebase: 'Rebase and merge' };

export type PrAction = 'draft' | 'ready' | 'reopen' | 'close';
export const PR_ACTION_COPY: Readonly<Record<PrAction, { title: string; primary: string; danger?: boolean; text: string }>> = {
  draft: {
    title: 'Convert to draft',
    primary: 'Convert to draft',
    text: 'A draft cannot be merged, and reviewers are not asked to review it. You can mark it ready for review again at any time.',
  },
  ready: {
    title: 'Ready for review',
    primary: 'Mark as ready',
    text: "Reviewers are asked to review it, and it can be merged when the repository's rules allow it.",
  },
  reopen: {
    title: 'Reopen pull request',
    primary: 'Reopen pull request',
    text: 'It is open again, with its branch, its commits and its conversation as they were.',
  },
  close: {
    title: 'Close pull request',
    primary: 'Close pull request',
    danger: true,
    text: 'It is closed without merging. Its branch stays, and the pull request can be reopened on GitHub.',
  },
};

type DialogPr = Pick<PullRequest, 'number' | 'title' | 'head' | 'base' | 'state' | 'isDraft'>;

/** What the pull request is, at the top of its dialogs (prDialogHeadHtml). */
export function PrDialogHead({ pr }: Readonly<{ pr: DialogPr }>): ReactElement {
  const status = prStatus(pr);
  return (
    <>
      <div className="pr-dialog-pr">
        <Html tag="span" className={`pr-state pr-state--${status}`} html={PR_ICONS[status](15)} />
        <span className="pr-dialog-title">{pr.title}</span>
        <span className="pr-number">{`#${pr.number}`}</span>
      </div>
      <div className="pr-dialog-branches mono">{`${pr.head} → ${pr.base}`}</div>
    </>
  );
}

/** The body of the confirmations: Convert to draft, Ready for review, Close, Reopen (prConfirmHtml). */
export function PrConfirmBody({ pr, action }: Readonly<{ pr: DialogPr; action: PrAction }>): ReactElement {
  return (
    <>
      <PrDialogHead pr={pr} />
      <p className="gg-dialog-hint">{PR_ACTION_COPY[action].text}</p>
    </>
  );
}

export type MergeRepo = PrRepo & { defaultMethod?: string; deleteBranchOnMerge?: boolean };

type MergePr = DialogPr & Pick<PullRequest, 'checks' | 'reviewDecision' | 'mergeable' | 'crossRepository'>;

/** What could go wrong with a merge of this pull request. */
function mergeWarnings(pr: MergePr): string[] {
  const warnings: string[] = [];
  if (pr.checks === 'FAILURE' || pr.checks === 'ERROR') warnings.push('Its checks failed.');
  else if (pr.checks === 'PENDING' || pr.checks === 'EXPECTED') warnings.push('Its checks are still running.');
  if (pr.reviewDecision === 'CHANGES_REQUESTED') warnings.push('A reviewer asked for changes.');
  else if (pr.reviewDecision === 'REVIEW_REQUIRED') warnings.push('It has not been approved yet.');
  if (pr.mergeable === 'UNKNOWN') warnings.push('GitHub has not worked out yet whether it can be merged.');
  return warnings;
}

/** The repository's merge methods, and the one the dialog starts on. */
function mergeMethodsOf(repo: MergeRepo | null | undefined): { methods: readonly string[]; chosen: string | undefined } {
  const methods = (repo && repo.mergeMethods) || [];
  const chosen = repo?.defaultMethod && methods.includes(repo.defaultMethod) ? repo.defaultMethod : methods[0];
  return { methods, chosen };
}

/** The body of the merge dialog: what could go wrong, the method, deleting the branch (prMergeDialogHtml). */
export function PrMergeBody({ pr, repo, methodRef, deleteRef }: Readonly<{ pr: MergePr; repo: MergeRepo | null | undefined; methodRef?: Ref<HTMLSelectElement>; deleteRef?: Ref<HTMLInputElement> }>): ReactElement {
  const { methods, chosen } = mergeMethodsOf(repo);
  const warnings = mergeWarnings(pr);
  const fork = !!pr.crossRepository;
  const deleteHint = fork ? 'Its branch is in another repository (a fork), so it stays.' : 'On GitHub only: the branch on this computer, and any worktree on it, stay.';
  return (
    <>
      <PrDialogHead pr={pr} />
      {warnings.map((w) => (
        <p key={w} className="gg-dialog-warning">
          {w}
        </p>
      ))}
      <div className="gg-field">
        <label className="gg-field-label" htmlFor="pr-merge-method">
          Merge method
        </label>
        <select id="pr-merge-method" className="gg-field-input" defaultValue={chosen} ref={methodRef}>
          {methods.map((m) => (
            <option key={m} value={m}>
              {PR_METHOD_LABELS[m] || m}
            </option>
          ))}
        </select>
      </div>
      <div className="gg-field gg-field-checkbox">
        <label>
          <input type="checkbox" id="pr-merge-delete" defaultChecked={!fork && !!repo?.deleteBranchOnMerge} disabled={fork} ref={deleteRef} />
          {' Delete the branch '}
          <span className="mono">{pr.head}</span>
          {' after merging'}
        </label>
        <div className="gg-field-hint">{deleteHint}</div>
      </div>
      <p className="gg-dialog-hint">The merge happens on GitHub. Your local checkout is not changed.</p>
    </>
  );
}

// --- The filter and People menus ---

/** The states filter: a checkbox per state (the last one stays chosen), and a way back to the default. */
export function PrFilterMenuContent({ filter, onToggle, onReset }: Readonly<{ filter: readonly string[]; onToggle: (key: string) => void; onReset: () => void }>): ReactElement {
  return (
    <>
      {PR_FILTERS.map(([key, label]) => {
        const on = filter.includes(key);
        const last = on && filter.length === 1;
        return (
          <label key={`${key}:${on}:${last}`} className={`pr-filter-option${last ? ' is-last' : ''}`} title={last ? 'At least one stays chosen' : ''}>
            <input type="checkbox" data-key={key} defaultChecked={on} disabled={last} onChange={() => onToggle(key)} />
            <Html tag="span" className={`pr-state pr-state--${key}`} html={PR_ICONS[key](13)} />
            <span>{label}</span>
          </label>
        );
      })}
      {prIsDefaultFilter(filter) ? null : (
        <>
          <div className="ctx-sep"></div>
          <button type="button" className="pr-filter-reset" data-act="reset" onClick={onReset}>
            Open and draft only
          </button>
        </>
      )}
    </>
  );
}

/** The People filter: the authors, the account's own first, each with how many it wrote; Everyone takes the choice away. */
export function PrPeopleMenuContent({ choices, people, onToggle, onEveryone }: Readonly<{ choices: readonly PersonChoice[]; people: readonly string[]; onToggle: (login: string) => void; onEveryone: () => void }>): ReactElement {
  return (
    <>
      {choices.length ? (
        choices.map((c) => (
          <label key={`${c.login}:${people.includes(c.login)}`} className="pr-filter-option pr-person">
            <input type="checkbox" data-login={c.login} defaultChecked={people.includes(c.login)} onChange={() => onToggle(c.login)} />
            <PrdAvatar login={c.login} url={c.avatar} size={16} />
            <span className="pr-person-name">
              {c.login}
              {c.you ? (
                <>
                  {' '}
                  <span className="pr-person-you">you</span>
                </>
              ) : null}
            </span>
            <span className="pr-person-count">{c.count}</span>
          </label>
        ))
      ) : (
        <div className="pr-filter-empty">No pull requests listed yet.</div>
      )}
      {people.length ? (
        <>
          <div className="ctx-sep"></div>
          <button type="button" className="pr-filter-reset" data-act="everyone" onClick={onEveryone}>
            Everyone
          </button>
        </>
      ) : null}
    </>
  );
}

/** The states filter, open: each change is made at once and the menu starts over from what the filter is now. */
export function PrFilterMenu({ state, onSet }: Readonly<{ state: { filter: string[] }; onSet: (filter: string[]) => void }>): ReactElement {
  // The menu starts over from the filter: a box whose state changed is a new one (the others keep theirs, which is the filter's).
  const [, setAgain] = useState(0);
  const set = (filter: string[]): void => {
    onSet(filter);
    setAgain((n) => n + 1);
  };
  return <PrFilterMenuContent filter={state.filter} onToggle={(key) => set([...prToggleFilter(state.filter, key)])} onReset={() => set([...PR_DEFAULT_FILTER])} />;
}

type PeopleData = { open?: { items?: PullRequest[] } | null; page?: { items?: PullRequest[] } | null };

/** People, open: the authors of what the states filter shows in `datas` (one per repository shown). */
export function PrPeopleMenu({ state, datas, onSet }: Readonly<{ state: { filter: string[]; people?: string[] }; datas: readonly PeopleData[]; onSet: (people: string[]) => void }>): ReactElement {
  const [, setAgain] = useState(0);
  const set = (people: string[]): void => {
    onSet(people);
    setAgain((n) => n + 1);
  };
  const items = datas.flatMap((data) => prMergeLists(data.open?.items, data.page?.items, state.filter));
  const choices = prPeopleChoices(items, state.people);
  return <PrPeopleMenuContent choices={choices} people={state.people || []} onToggle={(login) => set(prTogglePerson(state.people, login))} onEveryone={() => set([])} />;
}

/**
 * A confirmation of an action over a pull request. The focus starts on Cancel,
 * so Enter on a button presses that button instead of submitting the form:
 * this listener is on the document before the dialog's own.
 */
export function PrActionDialog({ title, primaryLabel, primaryDanger, focusSelector, onCancel, onSubmit, children }: Readonly<{ title: string; primaryLabel: string; primaryDanger?: boolean; focusSelector?: string; onCancel: () => void; onSubmit: () => Promise<void>; children: ReactNode }>): ReactElement {
  useGlobalEvent(
    'document',
    'keydown',
    (e) => {
      if (!('key' in e) || e.key !== 'Enter') return;
      const focused = activeElementInPage();
      if (focused && focused.tagName === 'BUTTON' && focused.closest('.pr-dialog')) e.stopImmediatePropagation();
    },
    { capture: true },
  );
  return (
    <FormDialog className="pr-dialog" title={title} primaryLabel={primaryLabel} primaryDanger={primaryDanger} focusSelector={focusSelector} onCancel={onCancel} onSubmit={onSubmit}>
      {children}
    </FormDialog>
  );
}
