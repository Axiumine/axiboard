// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A new issue, as the desktop's page: the repository's templates to start from, or a blank issue, then the title, the
// description (Write and Preview), the assignees, the labels, the milestone and, on GitLab, whether it is confidential.
// The title and the description are kept as drafts until the issue is made.
import type { RepoRef } from '@axiboard/shared/issues-model';
import { titleProblem } from '@axiboard/shared/pulls-detail-model';
import { useState, type ReactNode } from 'react';
import { attempt } from '../../ui/attempt';
import { useDraft } from '../../ui/drafts';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { List, Message, plainText, State, type ListRow } from '../../ui/kit';
import { editableText } from '../../ui/plain-text';
import { useChange, useStillHere, type Changed } from './hooks';
import { chooseOptions, type IssueContext } from './issue-edits';
import type { ChoiceKind, IssueService, IssueTemplates, Option } from './issue-service';
import { useRepoDialogs } from './repo-name';
import { oneLine } from './text';
import { Under, useWriter } from './writer';

interface Props {
  readonly service: IssueService;
  readonly repo: RepoRef;
  readonly focused: boolean;
  /** The issue was made: its number, 0 when the forge did not say it. */
  readonly onMade: (number: number) => void;
}

type Template = IssueTemplates['templates'][number];

/** The templates, and the blank issue. */
const BLANK: Template = { name: 'Open a blank issue', about: 'Create an issue that is not from a template.', title: '', body: '' };

interface Picks {
  readonly users: readonly Option[];
  readonly labels: readonly Option[];
  readonly milestones: readonly Option[];
}

/** What is chosen beside the title and the description. */
function usePicks(context: IssueContext) {
  const [picks, setPicks] = useState<Picks>({ users: [], labels: [], milestones: [] });
  const [confidential, setConfidential] = useState(false);
  const choose = async (kind: ChoiceKind, name: string): Promise<void> => {
    await attempt(context.dialogs, async () => {
      const chosen = await chooseOptions(context, { kind, name, chosen: picks[kind].map((one) => one.id), held: picks[kind], single: kind === 'milestones' });
      if (chosen) setPicks((was) => ({ ...was, [kind]: chosen }));
    });
  };
  return { picks, choose, confidential, flip: () => setConfidential((was) => !was) };
}

type Draft = ReturnType<typeof useNewDraft>;

function useNewDraft(context: IssueContext) {
  const where = `${context.service.name}:${context.ref.folder}`;
  const [title, setTitle, clearTitle] = useDraft(`new-issue-title:${where}`);
  const [body, setBody, clearBody] = useDraft(`new-issue-body:${where}`);
  const clear = (): void => {
    clearTitle();
    clearBody();
  };
  return { title, body, setTitle, setBody, clear, ...usePicks(context) };
}

type Row = ListRow & { readonly id: string; readonly run: () => void };

const names = (options: readonly Option[], none: string): string => plainText(options.map((one) => one.title).join(', ')) || none;

interface Doing {
  readonly context: IssueContext;
  readonly draft: Draft;
  readonly describe: () => void;
  readonly submit: () => void;
}

function rowsOf({ context, draft, describe, submit }: Doing): Row[] {
  const { dialogs, service } = context;
  const { picks } = draft;
  const retitle = async (): Promise<void> => {
    const title = await dialogs.prompt({ title: 'New issue', label: 'Title', verb: 'set', initial: draft.title });
    if (title !== null) draft.setTitle(title);
  };
  const confidential: Row = { id: 'confidential', title: 'Confidential', detail: draft.confidential ? 'This issue is confidential' : 'No', run: draft.flip };
  return [
    { id: 'title', title: 'Title', detail: plainText(draft.title) || 'Required', run: () => void retitle() },
    { id: 'description', title: 'Description', detail: plainText(oneLine(draft.body)) || 'Describe the issue', run: describe },
    { id: 'users', title: 'Assignees', detail: names(picks.users, 'No one'), run: () => void draft.choose('users', 'Assignees') },
    { id: 'labels', title: 'Labels', detail: names(picks.labels, 'None yet'), run: () => void draft.choose('labels', 'Labels') },
    { id: 'milestones', title: 'Milestone', detail: names(picks.milestones, 'No milestone'), run: () => void draft.choose('milestones', 'Milestone') },
    ...(service.confidential ? [confidential] : []),
    { id: 'submit', title: service.submit, mark: '›', tone: 'accent', run: submit },
  ];
}

/** Makes the issue, once it has a title. */
function useSubmit(context: IssueContext, draft: Draft, { templates, onMade }: { templates: IssueTemplates; onMade: (number: number) => void }): () => Promise<void> {
  const { service, link, ref, dialogs, change } = context;
  return async () => {
    const title = draft.title.trim();
    const problem = titleProblem(title);
    if (problem) {
      dialogs.notice(problem, 'error');
      return;
    }
    const { users, labels, milestones } = draft.picks;
    const ids = (options: readonly Option[]): string[] => options.map((one) => one.id);
    const params = templates.create({ title, body: draft.body, labels: ids(labels), assignees: ids(users), milestone: ids(milestones).join(''), confidential: draft.confidential });
    let number = 0;
    const make = async (): Promise<Changed> => {
      const answer = await service.edit(link, ref, params);
      number = service.created(answer);
      return answer;
    };
    if (!(await change.send(make, 'Issue created.', `${service.name} did not create the issue.`))) return;
    draft.clear();
    onMade(number);
  };
}

interface FieldsProps extends Pick<Props, 'focused' | 'onMade'> {
  readonly context: IssueContext;
  readonly draft: Draft;
  readonly templates: IssueTemplates;
  readonly describe: () => void;
  readonly startOver: () => void;
}

function Fields({ context, draft, templates, focused, onMade, describe, startOver }: FieldsProps): ReactNode {
  const submit = useSubmit(context, draft, { templates, onMade });
  useKeys(focused, [
    { key: 'ctrl+s', label: context.service.submit.toLowerCase(), run: () => void submit() },
    // Back to the templates.
    ...(templates.templates.length ? [{ key: 'ctrl+x', label: 'start over', run: startOver }] : []),
  ]);
  const rows = rowsOf({ context, draft, describe, submit: () => void submit() });
  return <List items={rows} keyOf={(row) => row.id} row={(row) => row} focused={focused} onOpen={(row) => row.run()} />;
}

function Written({ context: given, templates, focused, onMade }: Readonly<{ context: IssueContext; templates: IssueTemplates; focused: boolean; onMade: Props['onMade'] }>): ReactNode {
  const writer = useWriter(given, `new-issue:${given.service.name}:${given.ref.folder}`, focused, true);
  const { context } = writer;
  const draft = useNewDraft(context);
  const [started, setStarted] = useState(false);
  const describe = async (): Promise<void> => {
    const body = await context.dialogs.prompt({ title: 'Description', verb: 'set', initial: draft.body, multiline: true });
    if (body !== null) draft.setBody(body);
  };
  // A template is a file of the repository: no control character of it reaches a field.
  const start = ({ title, body }: Template): void => {
    draft.setTitle(editableText(title));
    draft.setBody(editableText(body));
    setStarted(true);
  };
  // A template as it came, or nothing at all, goes at once; what was written goes after a yes.
  const startOver = async (): Promise<void> => {
    const untouched = [...templates.templates, BLANK].some((one) => editableText(one.title) === draft.title && editableText(one.body) === draft.body);
    const asked = { title: 'Start over?', text: 'The title and the description you wrote are thrown away.', yes: 'Start over', danger: true };
    if (!untouched && !(await context.dialogs.confirm(asked))) return;
    draft.clear();
    setStarted(false);
  };
  // A text already written goes on; with no template there is nothing to choose.
  const choosing = templates.templates.length > 0 && !started && !draft.title && !draft.body;
  const live = focused && !writer.writing;
  return (
    <>
      {writer.box}
      <Under hidden={writer.writing}>
        {choosing ? (
          <>
            <Message text="Choose a template" />
            <List items={[...templates.templates, BLANK]} keyOf={(one) => one.name} row={(one) => ({ title: plainText(one.name), detail: plainText(one.about) })} focused={live} onOpen={start} />
          </>
        ) : (
          <Fields context={context} draft={draft} templates={templates} focused={live} onMade={onMade} describe={() => void describe()} startOver={() => void startOver()} />
        )}
      </Under>
    </>
  );
}

export function NewIssue({ service, repo, focused, onMade }: Props): ReactNode {
  const { link } = useShell();
  const dialogs = useRepoDialogs()(repo.folder);
  const change = useChange();
  const context: IssueContext = { link, dialogs, change, ref: repo, service };
  const here = useStillHere();
  // An issue made after the page was left takes no other page's place.
  const made = (number: number): void => {
    if (here()) onMade(number);
  };
  const templates = useLoaded(`new-issue ${service.name} ${repo.folder}`, () => service.templates(link, repo));
  return (
    <>
      <Message text="New issue" tone="accent" />
      <State of={templates}>{(read) => <Written context={context} templates={read} focused={focused} onMade={made} />}</State>
    </>
  );
}
