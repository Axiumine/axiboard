// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The *Html builders the legacy Pull Requests list wrote as strings (prRowHtml,
// prListHtml, prFooterHtml, prMultiListHtml, prConfirmHtml, prNoticeHtml...):
// the production components drawn as static markup, for the node tests and
// the golden test that call them by name (testing/pull-requests-vm.js assigns
// them onto the context under the same names). Boolean attributes and void
// elements come out as the legacy markup had them (`hidden`, `checked`, not
// `hidden=""`; `<input ...>`, not `<input .../>`).
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactElement } from 'react';
import { pageGlobal } from './page-global';
import type { Icons } from '../src/renderer/views/pull-requests/commits-checks-helpers';
import { PrBadges, PrFooter, PrLinkTools, PrList, PrMultiErrorLine, PrMultiFooter, PrMultiList, PrRepoTag, PrRow, PrSearchStatus, PrSearchStatusFor, PrTitleEdit, PrError, type ListDeps, type MergedViews, type RowProps, type SearchPart, type ShownView, type TitleEdit } from '../src/renderer/views/pull-requests/list';
import type { MultiEntry } from '../src/renderer/views/pull-requests/list-helpers';
import { prMarkHtml, prSearchWhereText } from '../src/renderer/views/pull-requests/search';
import { PrConfirmBody, PrDialogHead, PrMergeBody, PrNotice, PrRemoteSelect, PrRemotesButton, type MergeRepo, type PrAction } from '../src/renderer/views/pull-requests/tab-parts';
import type { Pr, PrEntry, PrMerged, PrRepoData, PrTabState, PrView } from '../src/renderer/views/pull-requests/tab';
import { must } from './must';
import { unchecked } from './stand-in';

// A void element's tag: its text outside quotes, or a whole quoted value (which may hold `>`).
// eslint-disable-next-line security/detect-unsafe-regex -- the two alternatives start with different characters, so it reads each once: linear, which a count of nested repetitions cannot tell
const VOID_TAG = /<(input|img|br|hr)((?:[^>"]|"[^"]*")*?)\/>/g;

const legacyBooleans = (html: string): string => html.replace(/ (checked|hidden|selected|readonly)=""/g, ' $1').replace(VOID_TAG, '<$1$2>');
const markup = (element: ReactElement | null): string => (element ? legacyBooleans(renderToStaticMarkup(element)) : '');

const icons = (): Icons => unchecked<Icons>(pageGlobal('PICONS') ?? {});

/** What the list's components take from the page: the icons, and the search's marks. */
function listDeps(): ListDeps {
  return {
    icons: icons(),
    markHtml: (text, search) => prMarkHtml(text, search),
    whereText: (where) => prSearchWhereText(where),
  };
}

const asMulti = (entries: PrEntry[]): MultiEntry[] => unchecked<MultiEntry[]>(entries);
const asMerged = (merged: PrMerged): MergedViews => unchecked<MergedViews>(merged);

export const prBadgesHtml = (pr: Pr): string => markup(<PrBadges pr={pr} />);

export const prLinkToolsHtml = (pr: Pr): string => markup(<PrLinkTools pr={pr} icons={icons()} />);

export const prTitleEditHtml = (pr: Pick<Pr, 'number'>, edit: TitleEdit): string => markup(<PrTitleEdit pr={pr} edit={edit} icons={icons()} />);

export const prRepoTagHtml = (tag: PrEntry['tag'] | null | undefined): string => markup(<PrRepoTag tag={tag} />);

export type RowOptions = Omit<RowProps, 'pr' | 'deps' | 'live' | 'itemRef' | 'detailKey'>;

export const prRowHtml = (pr: Pr, opts: RowOptions = {}): string => markup(<PrRow pr={pr} deps={listDeps()} {...opts} />);

export const prFooterHtml = (data: Pick<PrRepoData, 'page'>, filter: readonly string[], { narrowed = false }: { narrowed?: boolean } = {}): string => markup(<PrFooter data={data} filter={filter} narrowed={narrowed} />);

export const prListHtml = (data: PrRepoData, filter: readonly string[], now: Date = new Date(), view: PrView | null = null): string => markup(<PrList data={data} filter={filter} now={now} view={unchecked<ShownView | null>(view)} deps={listDeps()} />);

export const prSearchStatusFor = (view: (Pick<PrView, 'search' | 'read' | 'unread'> & { items: readonly unknown[] }) | null | undefined, parts: SearchPart[]): string => markup(<PrSearchStatusFor view={unchecked<ShownView>(must(view))} parts={parts} />);

export const prSearchStatusHtml = (data: Pick<PrRepoData, 'texts'>, view: PrView | null | undefined): string => markup(<PrSearchStatus data={data} view={unchecked<ShownView | null | undefined>(view)} />);

export const prMultiFooterHtml = (entries: PrEntry[], merged: Pick<PrMerged, 'rows'>, filter: readonly string[], { narrowed = false }: { narrowed?: boolean } = {}): string => markup(<PrMultiFooter entries={asMulti(entries)} merged={unchecked<MergedViews>(merged)} filter={filter} narrowed={narrowed} />);

export const prMultiErrorLineHtml = (entry: PrEntry): string => markup(<PrMultiErrorLine entry={unchecked<MultiEntry>(entry)} />);

export const prMultiListHtml = (entries: PrEntry[], merged: PrMerged, state: PrTabState, now: Date = new Date()): string => markup(<PrMultiList entries={asMulti(entries)} merged={asMerged(merged)} state={state} now={now} deps={listDeps()} />);

/** The Remote choice of several repositories: one button, when one of them has two remotes or more. */
export const prRemotesButtonHtml = (entries: PrEntry[]): string => markup(<PrRemotesButton entries={entries} icons={icons()} />);

export const prRemoteSelectHtml = (data: Pick<PrRepoData, 'remotes' | 'remote'>): string => markup(<PrRemoteSelect data={data} />);

export const prErrorHtml = (data: Pick<PrRepoData, 'error' | 'errorCode'>, entry: PrEntry | null = null): string => markup(<PrError data={data} entry={unchecked<MultiEntry | null>(entry)} />);

export const prNoticeHtml = (notice: { kind: string; text: string } | null | undefined): string => markup(<PrNotice notice={notice} icons={icons()} />);

export const prDialogHeadHtml = (pr: Pr): string => markup(<PrDialogHead pr={pr} />);

export const prConfirmHtml = (pr: Pr, action: PrAction): string => markup(<PrConfirmBody pr={pr} action={action} />);

// The legacy dialog wrote its checkbox's `disabled` bare.
export const prMergeDialogHtml = (pr: Pr, repo: MergeRepo | null | undefined): string => markup(<PrMergeBody pr={pr} repo={repo} />).replace(/(id="pr-merge-delete"[^>]*?) disabled=""/, '$1 disabled');
