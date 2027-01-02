// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A job: where it is, what ran, its files, its spec, its pull request and its live log, and what the user can do to it.
// What takes words is written in place of the page (composer.tsx).
import { prOfJob } from '@axiboard/shared/factory-board-model';
import { SPEC_LABELS, isSpecReview, specToggleLabel, type ComposerMode } from '@axiboard/shared/factory-job-actions';
import { detailOf, detailRequest, fileView, namesView, takesMessages, type DetailButton } from '@axiboard/shared/factory-job-detail';
import { buttonRequest, composerOf, inboxRow, wordsRequest } from '@axiboard/shared/factory-jobs-rows';
import type { FullState } from '@axiboard/shared/factory-run-view';
import type { FactoryStage } from '@axiboard/shared/factory-types';
import type { FactoryJobDto } from '@axiboard/shared/remote/dto-factory';
import type { BoxRenderable } from '@opentui/core';
import { useRef, useState, type ReactNode, type RefObject } from 'react';
import type { Link } from '../../link/link';
import { attempt } from '../../ui/attempt';
import { useCopy } from '../../ui/clipboard';
import type { KeyBinding } from '../../ui/contract';
import { inSight } from '../../ui/guards';
import { messageOf, useKeys, useLoaded, useShell, type Shell } from '../../ui/hooks';
import { plainText } from '../../ui/kit';
import { LogText } from '../../ui/log-text';
import { MarkdownText } from '../../ui/markdown-text';
import { Prepared, usePrepared, type Yes } from '../../ui/prepared';
import { Scroll } from '../../ui/scroll';
import { Message } from '../../ui/state';
import { StyledLines } from '../../ui/styled-lines';
import { VIEW_IDS } from '../links';
import { Composer } from './composer';
import { ACTION_KEYS, jobLines } from './job-model';
import { send } from './send';
import { fileReader, useLiveLog } from './use-live-log';

export interface JobProps {
  readonly projectId: string;
  readonly job: FactoryJobDto;
  readonly state: FullState;
  readonly focused: boolean;
  /** Opened to be answered: a question has its box open, and a spec that waits is shown. */
  readonly toWrite: boolean;
  readonly onBack: () => void;
}

interface Opened {
  readonly name: string;
  readonly text: string;
  readonly markdown: boolean;
}

/** What is being written to the job, which was at `stage` when the box opened: a job that moved on since is left alone. */
interface Writing {
  readonly mode: ComposerMode;
  readonly stage: FactoryStage;
  readonly asked: string;
}

const SPEC_FILE = 'spec.md';

/**
 * Asks for the words a button needs in a dialog, then sends them, from a screen that is not the job's, as a pull
 * request's. A rejection asks no second time, its words are the yes. What the engine refuses is asked again with the
 * words still there, and why.
 */
export async function say({ link, dialogs }: Pick<Shell, 'link' | 'dialogs'>, { projectId, job }: Pick<JobProps, 'projectId' | 'job'>, mode: ComposerMode): Promise<void> {
  const composer = composerOf(mode);
  const asked = composer.message ?? composer.confirm;
  let label = asked;
  let initial = '';
  for (;;) {
    const verb = mode === 'reject' ? 'reject' : 'send';
    const text = await dialogs.prompt({ title: composer.title, label, verb, initial, multiline: true });
    if (!text?.trim()) return;
    try {
      await send(link, projectId, wordsRequest(job, mode, text));
      return;
    } catch (error) {
      label = `${messageOf(error)} — ${asked}`;
      initial = text;
    }
  }
}

/** A question is answered under its words; changes to a spec are written under the spec, when it is on screen. */
function askedOf(job: FactoryJobDto, mode: ComposerMode, shown: Opened | null): string {
  if (mode === 'answer') return inboxRow(job).question ?? '';
  return mode === 'changes' && shown?.name === SPEC_FILE ? shown.text : '';
}

const writingOf = (job: FactoryJobDto, mode: ComposerMode, shown: Opened | null): Writing => ({ mode, stage: job.stage, asked: askedOf(job, mode, shown) });

async function readFile(link: Link, { projectId, job }: Pick<JobProps, 'projectId' | 'job'>, name: string): Promise<Opened> {
  const shown = fileView(name, await fileReader(link, projectId, job.id)(name), name === SPEC_FILE ? SPEC_LABELS.missing : undefined);
  if (shown.kind === 'note') return { name, text: shown.text, markdown: false };
  return { name, text: shown.cut ? `${shown.cut}\n${shown.text}` : shown.text, markdown: shown.markdown };
}

async function pickFile({ link, dialogs }: Shell, props: JobProps): Promise<Opened | null> {
  const names = namesView(await fileReader(link, props.projectId, props.job.id)(''));
  if (names.kind === 'note') {
    dialogs.notice(names.text, names.error ? 'error' : 'info');
    return null;
  }
  const name = await dialogs.pick({ title: 'Files of the job', choices: names.names.map((one) => ({ id: one, title: plainText(one) })) });
  return name === null ? null : await readFile(link, props, name);
}

/** What stands in place of the job's facts: a file picked, or the spec that waits. */
function useShown(props: JobProps) {
  const { job, toWrite } = props;
  const [opened, setOpened] = useState<Opened | null>(null);
  const [wanted, setSpec] = useState(() => toWrite && isSpecReview(job));
  // A spec that no longer waits leaves the screen to the job: its stage and its log.
  const spec = wanted && isSpecReview(job);
  const loaded = useLoaded(`factory-spec ${job.id} ${job.updatedAt} ${spec}`, async (link) => (spec ? await readFile(link, props, SPEC_FILE) : null));
  const toggleSpec = (): void => {
    setOpened(null);
    setSpec(!spec);
  };
  /** Closes the file, else the spec; false when neither was open. */
  const close = (): boolean => {
    if (opened) setOpened(null);
    else if (spec) setSpec(false);
    return opened !== null || spec;
  };
  return { shown: opened ?? loaded.data ?? null, spec, open: setOpened, toggleSpec, close };
}

interface View extends ReturnType<typeof useShown> {
  readonly write: (mode: ComposerMode) => void;
}

/** A key that does something the engine may refuse: its words are said. */
function guarded({ dialogs }: Shell) {
  return (work: () => Promise<unknown>) => (): void => void attempt(dialogs, work);
}

async function press(shell: Shell, { projectId, job }: JobProps, button: DetailButton): Promise<void> {
  if (button.action === 'stop' && !(await shell.dialogs.confirm({ title: button.label, text: 'Stop this job?', yes: button.label, danger: true }))) return;
  const direct = detailRequest(job, button.action);
  if (direct) await send(shell.link, projectId, direct);
}

/** What a job that waits can be answered with, besides the buttons of its screen. What lets agents run is a key and Enter. */
function inboxKeys(shell: Shell, { job, projectId }: JobProps, { write, prepared }: { write: View['write']; prepared: Yes }): KeyBinding[] {
  if (job.stage !== 'needs-info' && job.stage !== 'needs-human') return [];
  return inboxRow(job).buttons.flatMap(({ action, label, mode }): KeyBinding[] => {
    if (action === 'answer') return [{ key: 'a', label: label.toLowerCase(), run: () => write('answer') }];
    if (action === 'changes' && mode) return [{ key: 'c', label: label.toLowerCase(), run: () => write(mode) }];
    const direct = buttonRequest(job, action);
    if (action !== 'approve-spec' || !direct) return [];
    const approve = guarded(shell)(() => send(shell.link, projectId, direct));
    return [{ key: 'y', label: label.toLowerCase(), run: () => prepared.prepare(`${label}?`, approve) }];
  });
}

/** The buttons of the job's screen; those that take words open the box. */
function actionKeys(shell: Shell, props: JobProps, { write, prepared }: { write: View['write']; prepared: Yes }): KeyBinding[] {
  return detailOf(props.job, takesMessages(props.state)).buttons.map((button): KeyBinding => {
    const { action, label, mode } = button;
    const key = { key: ACTION_KEYS[action], label: label.toLowerCase() };
    if (mode) return { ...key, run: () => write(mode) };
    const pressed = guarded(shell)(() => press(shell, props, button));
    // A retry sets the agents to work at once.
    return { ...key, run: action === 'retry' ? () => prepared.prepare(`${label}?`, pressed) : pressed };
  });
}

/** The job's pull request: its page here, and its address for a browser. */
function prKeys({ navigation }: Shell, { projectId, job }: JobProps, copy: (text: string) => boolean): KeyBinding[] {
  const pr = prOfJob(job);
  if (!pr) return [];
  const folder = job.folder === undefined ? {} : { folder: job.folder };
  const page = { key: 'p', label: 'pull request', run: () => navigation.open(VIEW_IDS.pulls, { projectId, ...folder, focusOn: { number: String(pr.number) } }) };
  const { url } = pr;
  return url === undefined ? [page] : [page, { key: 'l', label: 'copy link', run: () => copy(url) }];
}

function viewKeys(shell: Shell, props: JobProps, view: View): KeyBinding[] {
  const { projectId, job, onBack } = props;
  const session = detailOf(job).sessionId;
  const back = (): void => {
    if (!view.close()) onBack();
  };
  const files = guarded(shell)(async () => {
    const picked = await pickFile(shell, props);
    if (picked) view.open(picked);
  });
  return [
    { key: 'escape', label: view.shown ? 'close file' : 'jobs', run: back },
    { key: 'v', label: 'files', run: files },
    ...(isSpecReview(job) ? [{ key: 's', label: specToggleLabel(view.spec).toLowerCase(), run: view.toggleSpec }] : []),
    ...(session ? [{ key: 'o', label: 'session', run: () => shell.navigation.open(VIEW_IDS.session, { projectId, sessionId: session }) }] : []),
  ];
}

/** Fewer rows than this show nothing of what a job's yes is about. */
const LEAST_BODY = 3;

function useJobKeys(props: JobProps, view: View, writing: boolean, body: RefObject<BoxRenderable | null>): Yes {
  const shell = useShell();
  const copy = useCopy();
  const { job, focused } = props;
  const live = focused && !writing;
  const prepared = usePrepared(`${job.id}\n${job.stage}`, live, () => inSight(body.current, LEAST_BODY));
  const inbox = inboxKeys(shell, props, { write: view.write, prepared });
  const taken = new Set(inbox.map((one) => one.key));
  const actions = actionKeys(shell, props, { write: view.write, prepared }).filter((one) => !taken.has(one.key));
  useKeys(live, [...viewKeys(shell, props, view), ...prKeys(shell, props, copy), ...inbox, ...actions]);
  return prepared;
}

function PrLink({ job }: Readonly<{ job: FactoryJobDto }>): ReactNode {
  const url = prOfJob(job)?.url;
  if (!url) return null;
  const shown = plainText(url);
  return (
    <box flexShrink={0}>
      <text wrapMode="char">
        <a href={shown}>{shown}</a>
      </text>
    </box>
  );
}

function Body({ props, shown }: Readonly<{ props: JobProps; shown: Opened | null }>): ReactNode {
  const { projectId, job, state, focused } = props;
  const log = useLiveLog(projectId, job, focused && !shown);
  // A spec and a .md file are an agent's words.
  if (shown) return shown.markdown ? <MarkdownText content={shown.text} focused={focused} /> : <LogText text={shown.text} focused={focused} />;
  const question = job.stage === 'needs-info' || job.stage === 'needs-human' || job.stage === 'pr-ready' ? inboxRow(job).question : undefined;
  const lines = jobLines(detailOf(job, takesMessages(state)), question);
  if (!job.active) {
    return (
      <Scroll focused={focused}>
        <StyledLines lines={lines} />
        <PrLink job={job} />
      </Scroll>
    );
  }
  return (
    <box flexDirection="column" flexGrow={1}>
      <box flexDirection="column" flexShrink={1} overflow="hidden">
        <StyledLines lines={lines} />
        <PrLink job={job} />
      </box>
      <Message text="Live log" tone="accent" />
      <LogText text={log} focused={focused} />
    </box>
  );
}

interface BoxProps {
  readonly props: JobProps;
  readonly writing: Writing;
  readonly onClose: () => void;
}

/** The box the words are written in, named after what it sends. */
function Words({ props, writing, onClose }: BoxProps): ReactNode {
  const { link } = useShell();
  const { projectId, job, focused } = props;
  const { mode, stage, asked } = writing;
  const composer = composerOf(mode);
  const words = (text: string) => send(link, projectId, wordsRequest({ id: job.id, stage }, mode, text));
  return <Composer draftKey={`factory-words:${projectId}:${job.id}:${mode}`} title={`${composer.title} · ${job.title}`} asked={asked} help={composer.message ?? ''} submit={composer.confirm} focused={focused} send={words} onClose={onClose} />;
}

export function JobScreen(props: JobProps): ReactNode {
  const { job, toWrite } = props;
  const [writing, setWriting] = useState<Writing | null>(() => (toWrite && job.stage === 'needs-info' ? writingOf(job, 'answer', null) : null));
  const shown = useShown(props);
  const write = (mode: ComposerMode): void => setWriting(writingOf(job, mode, shown.shown));
  const body = useRef<BoxRenderable>(null);
  const prepared = useJobKeys(props, { ...shown, write }, writing !== null, body);
  if (writing) return <Words props={props} writing={writing} onClose={() => setWriting(null)} />;
  return (
    <box flexDirection="column" flexGrow={1} paddingLeft={1}>
      {shown.shown ? <Message text={plainText(shown.shown.name)} tone="accent" /> : null}
      <Prepared yes={prepared} />
      <box ref={body} flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
        <Body props={props} shown={shown.shown} />
      </box>
    </box>
  );
}
