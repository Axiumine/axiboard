// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A new merge request, as GitLab's page: the branches, the title, the description (from a template of the repository
// when there are any), the assignees, reviewers, labels and milestone, and the draft, squash and source branch boxes.
import { newMrRefusal, titleFromBranch } from '@axiboard/shared/gitlab-model';
import type { RepoRef } from '@axiboard/shared/issues-model';
import { isRecord } from '@axiboard/shared/is-record';
import type { MergeRequestCandidatesAnswer, MergeRequestEditAnswer, MergeRequestTemplatesAnswer } from '@axiboard/shared/remote/dto-gitlab';
import { useEffect, useState, type ReactNode } from 'react';
import type { Link } from '../../link/link';
import { messageOf, useKeys, useLoaded, useShell } from '../../ui/hooks';
import { List, Message, plainText, type ListRow } from '../../ui/kit';
import { useStillHere } from '../forges/hooks';
import { withRemote } from '../forges/repo';
import { oneLine } from '../forges/text';
import { Under, useWriter } from '../forges/writer';
import { gitlabAnswer, useGitlabContext, type GitlabContext } from './gitlab-data';
import { createParams, draftFrom, dropNewMr, keepNewMr, keptNewMr, type NewFrom, type NewMr } from './mr-new-model';
import { editDraftLabels, editDraftMilestone, editDraftPeople, pickBranch } from './mr-new-picks';

type TemplatesRead = Extract<MergeRequestTemplatesAnswer, { ok: true }>;

const isTemplates = (answer: MergeRequestCandidatesAnswer | MergeRequestTemplatesAnswer): answer is TemplatesRead => !('more' in answer);

/** The templates of the repository and the branch they were read on, or the text of one. */
async function readTemplates(link: Link, ref: RepoRef, extra: { kind: 'templates' } | { kind: 'template'; path: string; ref: string }): Promise<TemplatesRead[]> {
  return [gitlabAnswer(await link.request('get-gitlab-merge-request-candidates', ref.projectId, ref.folder, withRemote(ref, extra)))].filter(isTemplates);
}

export interface Draft {
  readonly draft: NewMr;
  readonly update: (patch: Partial<NewMr>) => void;
}

/** The draft kept for this repository, as one of the branch asked for, and how to change it. */
function useDraftMr(repo: RepoRef, onto: string, from: NewFrom | undefined): Draft {
  const { link } = useShell();
  const [draft, setDraft] = useState(() => {
    const first = draftFrom(keptNewMr(link, repo), from);
    keepNewMr(link, repo, first);
    return first;
  });
  const update = (patch: Partial<NewMr>): void =>
    setDraft((was) => {
      const next = { ...was, ...patch };
      keepNewMr(link, repo, next);
      return next;
    });
  // It goes into the default branch until another is chosen.
  useEffect(() => {
    if (onto) setDraft((was) => (was.target ? was : { ...was, target: onto }));
  }, [onto]);
  return { draft, update };
}

interface FieldRow extends ListRow {
  readonly id: string;
  readonly run: () => unknown;
}

interface Asked extends Draft {
  readonly context: GitlabContext;
  readonly templates: TemplatesRead[];
}

const named = (people: NewMr['assignees']): string => plainText(people.map((person) => person.title).join(', ')) || 'None';

const box = (id: string, title: string, on: boolean, run: () => void): FieldRow => ({ id, title: `${on ? '[x]' : '[ ]'} ${title}`, run });

/** The rows of the branches, the title and the description. */
function useTextRows({ context, templates, draft, update }: Asked): FieldRow[] {
  const { dialogs } = context;
  const source = async (): Promise<void> => {
    const name = await pickBranch(context, 'Source branch');
    if (name !== null) update({ source: name, ...(draft.title.trim() ? {} : { title: titleFromBranch(name) }) });
  };
  const target = async (): Promise<void> => {
    const name = await pickBranch(context, 'Target branch');
    if (name !== null) update({ target: name });
  };
  const title = async (): Promise<void> => {
    const text = await dialogs.prompt({ title: 'Title', label: 'The title of the merge request', verb: 'set', initial: draft.title });
    if (text !== null) update({ title: text.trim() });
  };
  const describe = async (): Promise<void> => {
    const text = await context.dialogs.prompt({ title: 'Describe the merge request', verb: 'set', initial: draft.description, multiline: true });
    if (text !== null) update({ description: text });
  };
  const list = templates.flatMap((one) => one.items ?? []);
  const template = async (): Promise<void> => {
    const path = await dialogs.pick({ title: 'Start from a template', choices: list.map((one) => ({ id: one.path, title: plainText(one.name) })) });
    if (path === null) return;
    try {
      const read = await readTemplates(context.link, context.ref, { kind: 'template', path, ref: templates.map((one) => one.ref ?? '').join('') });
      update({ description: read.map((one) => one.text ?? '').join('') });
    } catch (error) {
      dialogs.notice(messageOf(error), 'error');
    }
  };
  return [
    { id: 'source', title: 'From', detail: plainText(draft.source) || 'Choose the source branch', run: source },
    { id: 'target', title: 'Into', detail: plainText(draft.target) || 'Choose the target branch', run: target },
    { id: 'title', title: 'Title', detail: plainText(draft.title), run: title },
    ...(list.length ? [{ id: 'template', title: 'Use a template', run: template }] : []),
    { id: 'description', title: 'Description', detail: plainText(oneLine(draft.description)), run: describe },
  ];
}

/** The rows of the people, the labels, the milestone and the three boxes. */
function sideRows({ context, draft, update }: Asked): FieldRow[] {
  return [
    { id: 'assignees', title: 'Assignees', detail: named(draft.assignees), run: () => editDraftPeople(context, draft, 'assignees', update) },
    { id: 'reviewers', title: 'Reviewers', detail: named(draft.reviewers), run: () => editDraftPeople(context, draft, 'reviewers', update) },
    { id: 'labels', title: 'Labels', detail: draft.labels.map(plainText).join(', ') || 'None', run: () => editDraftLabels(context, draft, update) },
    { id: 'milestone', title: 'Milestone', detail: plainText(draft.milestone?.title ?? 'No milestone'), run: () => editDraftMilestone(context, draft, update) },
    box('draft', 'Mark as a draft', draft.draft, () => update({ draft: !draft.draft })),
    box('squash', 'Squash commits when merging', draft.squash, () => update({ squash: !draft.squash })),
    box('remove', 'Delete the source branch when merged', draft.removeSourceBranch, () => update({ removeSourceBranch: !draft.removeSourceBranch })),
  ];
}

/** Makes it on GitLab; `onMade` gets its number, 0 when GitLab gave none. */
function useCreate({ context, draft }: Asked, onMade: (iid: number) => void): () => Promise<void> {
  const { link, dialogs } = useShell();
  return async () => {
    const refused = newMrRefusal(draft);
    if (refused) {
      dialogs.notice(refused, 'error');
      return;
    }
    const got = { iid: 0 };
    const send = async (): Promise<MergeRequestEditAnswer> => {
      const answer = await link.request('edit-gitlab-merge-request', context.ref.projectId, context.ref.folder, withRemote(context.ref, createParams(draft)));
      const result: unknown = 'result' in answer ? answer.result : null;
      if (isRecord(result) && typeof result['iid'] === 'number') got.iid = result['iid'];
      return answer;
    };
    if (!(await context.change.send(send, 'Merge request created.', 'GitLab did not create the merge request.'))) return;
    dropNewMr(link, context.ref);
    onMade(got.iid);
  };
}

interface FormProps extends Asked {
  readonly focused: boolean;
  readonly onMade: (iid: number) => void;
}

function NewForm(props: FormProps): ReactNode {
  const create = useCreate(props, props.onMade);
  const rows: FieldRow[] = [...useTextRows(props), ...sideRows(props), { id: 'create', title: 'Create merge request', mark: '▸', tone: 'accent', run: create }];
  const [selected, setSelected] = useState<string>();
  const here = rows.filter((row) => row.id === selected);
  useKeys(props.focused, [
    { key: 'ctrl+s', label: 'create', run: () => void create() },
    {
      key: 'space',
      label: 'change',
      run: () => {
        for (const row of here) row.run();
      },
    },
  ]);
  const open = (row: FieldRow): void => {
    row.run();
  };
  return <List items={rows} keyOf={(row) => row.id} row={(row) => row} focused={props.focused} onSelect={(row) => setSelected(row.id)} onOpen={open} />;
}

interface NewMrPageProps {
  readonly repo: RepoRef;
  /** The branches it was opened for, from a branch's menu. */
  readonly from?: NewFrom | undefined;
  readonly focused: boolean;
  /** `shown` says the page is still there when it is made. */
  readonly onMade: (iid: number, shown: boolean) => void;
}

export function NewMrPage({ repo, from, focused, onMade }: Readonly<NewMrPageProps>): ReactNode {
  const stillHere = useStillHere();
  const templates = useLoaded(`mr-templates ${repo.folder} ${repo.remote ?? ''}`, (link) => readTemplates(link, repo, { kind: 'templates' }));
  const { draft, update } = useDraftMr(repo, (templates.data ?? []).map((one) => one.ref ?? '').join(''), from);
  const context = useGitlabContext(repo, () => undefined);
  const writer = useWriter(context, `${repo.folder}:new`, focused, true);
  const made = (iid: number): void => onMade(iid, stillHere());
  const live = focused && !writer.writing;
  return (
    <>
      <Under hidden={writer.writing}>
        <Message text="New merge request" tone="accent" />
        {templates.error ? <Message text={plainText(`The templates could not be read: ${templates.error}`)} tone="danger" /> : null}
        <NewForm context={writer.context} templates={templates.data ?? []} draft={draft} update={update} focused={live} onMade={made} />
      </Under>
      {writer.box}
    </>
  );
}
