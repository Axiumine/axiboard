// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// forge-runs.ts — the widgets of what runs on GitHub Actions and in GitLab's pipelines: the latest runs, how the default
// branch does, and what is deployed.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { formatDuration } from '../../actions-model';
import { CATALOG } from '../catalog';
import { itemsOf, partsSummary, partTime } from '../repo-parts';
import type { RepoPart } from '../sources';
import type { BranchHealth, DeployItem, DeploymentsSource, HealthSource, RunItem, RunsSource, RunVerdict } from '../sources-forge';
import type { Action, Cell, IconName, ReadyView, Row, Tone, WidgetView } from '../types';
import { fromSources } from '../view-state';
import { agoText } from '../when';
import type { WidgetDef } from '../widget';
import { iconOf, joined, rowsView, timeIn, underneath, type Told } from './forge-words';
import { agoLong, countText, isOfSeveral, noneOr, numberText } from './git-words';

const TONES: Readonly<Record<RunVerdict, Tone>> = { passed: 'good', failed: 'bad', none: 'neutral', running: 'busy', waiting: 'warn' };
const ICONS: Readonly<Record<RunVerdict, IconName>> = { passed: 'check', failed: 'cross', none: 'dot', running: 'play', waiting: 'pause' };

const openRun = ({ service, repoPath, id }: RunItem): Action => ({ op: 'open-run', repoPath, runId: id, ...(service === 'gitlab' && { service }) });

/** “CI”, “Pipeline #812” where it has no name. */
const runName = ({ workflow, number, id }: RunItem): string => workflow || `Pipeline #${number ?? id}`;

const MINUTE = 60_000;

/** “45s”, “4m”, “1h 10m”: to the minute, from one on. */
const roughly = (ms: number): string => (ms < MINUTE ? formatDuration(ms) : formatDuration(Math.round(ms / MINUTE) * MINUTE).replace(/ 0[ms]$/, ''));

const newestFirst = (a: RunItem, b: RunItem): number => timeIn(b.startedAt) - timeIn(a.startedAt) || b.id - a.id;

function runRow(run: RunItem, part: RepoPart<RunItem>, { told, now }: { told: Told; now: number }): Row {
  const { service, id, branch, title, verdict, word, startedAt, took } = run;
  const when = agoText(startedAt, now);
  return {
    key: `${service}:${part.key}:${id}`,
    icon: iconOf(service, told, ICONS[verdict]),
    tone: TONES[verdict],
    // The title is in sight with the name: many runs in a row are of the same workflow.
    text: joined([runName(run), title]),
    detail: joined([told.repository && part.name, partTime(part, now), branch, took !== null && `took ${roughly(took)}`]),
    state: word,
    ...(when && { meta: when }),
    open: openRun(run),
  };
}

const howMany = (runs: readonly RunItem[], verdict: RunVerdict): number => runs.filter((run) => run.verdict === verdict).length;

/** Of the runs listed: “1 failed”, else “2 running”. Nothing when all is well: how many ever ran says little. */
function runsCount(all: readonly RunItem[]): { count?: string } {
  const failed = howMany(all, 'failed');
  if (failed) return { count: `${numberText(failed)} failed` };
  const running = howMany(all, 'running');
  return running ? { count: `${numberText(running)} running` } : {};
}

/** Only the latest are listed. How many more there ever were says little: only that there are. */
function runsTotal(listed: number, { total = listed, isLeast }: Pick<ReadyView, 'total' | 'isLeast'>): Pick<ReadyView, 'total' | 'isLeast'> {
  const hasMore = total > listed;
  return { total: listed + (hasMore ? 1 : 0), ...((hasMore || isLeast) && { isLeast: true }) };
}

function runsView({ parts }: RunsSource, now: number): WidgetView {
  const view = rowsView({
    parts,
    source: 'runs',
    noun: 'runs',
    none: 'No runs yet',
    order: newestFirst,
    row: (run, part, told) => runRow(run, part, { told, now }),
  });
  if (view.state !== 'ready') return view;
  delete view.count;
  const all = itemsOf(parts);
  return { ...view, ...runsTotal(all.length, view), ...runsCount(all) };
}

const runs: WidgetDef = {
  ...CATALOG.runs,
  sources: ['runs'],
  shape: 'rows',
  opens: { op: 'open-tab', tab: 'git', view: 'actions' },
  view: (input) => fromSources(input, ['runs'], ({ runs: source }) => runsView(source, input.now)),
};

function medianOf(values: readonly number[]): number | null {
  const inOrder = [...values];
  inOrder.sort((a, b) => a - b);
  const middle = inOrder.slice(Math.ceil(inOrder.length / 2) - 1, Math.floor(inOrder.length / 2) + 1);
  return middle.length ? middle.reduce((sum, value) => sum + value, 0) / middle.length : null;
}

/** What the runs of a branch say: only those that passed or failed do, and the time is that of the ones that passed. */
function healthText({ runs: all }: BranchHealth): { passed: string; time: string } {
  const good = howMany(all, 'passed');
  const judged = good + howMany(all, 'failed');
  const time = medianOf(all.flatMap(({ verdict, took }) => (verdict === 'passed' && took !== null ? took : [])));
  return { passed: judged ? `${Math.round((good / judged) * 100)}% passed` : 'none finished', time: time === null ? '' : `about ${roughly(time)}` };
}

const lastText = ({ branch, runs: all }: BranchHealth): string => `${branch}, last ${all.length}`;

/** How dark a cell is, beside its colour: what has no verdict is lighter. */
const LEVELS: Readonly<Record<RunVerdict, Cell['level']>> = { passed: 4, failed: 4, none: 1, running: 2, waiting: 2 };

/** The oldest first, as they were run. */
function cellsOf({ runs: all }: BranchHealth, now: number): Cell[] {
  const cells = all.map((run): Cell => {
    const { id, workflow, number, verdict, word, startedAt, title } = run;
    const name = workflow && number !== null ? `${workflow} #${number}` : runName(run);
    return {
      key: String(id),
      level: LEVELS[verdict],
      tone: TONES[verdict],
      title: joined([`${name}: ${word}`, startedAt && agoLong(timeIn(startedAt), now), title]),
      open: openRun(run),
    };
  });
  return cells.reverse();
}

/** A branch with runs. `last` is the last one with a verdict, or the last one while none has. */
type Judged = { part: RepoPart<BranchHealth>; health: BranchHealth; last: RunItem };

function judgedIn(part: RepoPart<BranchHealth>): Judged[] {
  return part.items.flatMap((health) => {
    const last = health.runs.find(({ verdict }) => verdict === 'passed' || verdict === 'failed') ?? health.runs.at(0);
    return last ? { part, health, last } : [];
  });
}

/** A repository of several: the colour is that of its last run, which it opens. */
function healthRow({ part, health, last }: Judged, now: number): Row {
  const { passed, time } = healthText(health);
  return {
    key: part.key,
    icon: ICONS[last.verdict],
    tone: TONES[last.verdict],
    text: part.name,
    detail: joined([partTime(part, now), lastText(health), last.verdict === 'failed' && 'the last one failed']),
    state: passed,
    ...(time && { meta: time }),
    open: openRun(last),
  };
}

function noRunsText(parts: HealthSource['parts']): string {
  const branches = [...new Set(itemsOf(parts).map(({ branch }) => branch))];
  if (!branches.length) return 'No runs yet';
  return branches.length === 1 ? `No runs on ${branches.join('')}` : 'No runs on the default branches';
}

function healthView({ parts }: HealthSource, now: number): WidgetView {
  const { asOf, trouble } = partsSummary(parts, 'health', '');
  const judged = parts.flatMap(judgedIn);
  const first = judged.at(0);
  if (!first) return noneOr(noRunsText(parts), trouble);
  const more = { ...(asOf !== undefined && { asOf }), ...(trouble && { trouble }) };
  if (judged.length > 1) return { state: 'ready', body: { kind: 'rows', rows: judged.map((one) => underneath(healthRow(one, now))) }, total: judged.length, ...more };
  const { passed, time } = healthText(first.health);
  return {
    state: 'ready',
    body: { kind: 'strip', cells: cellsOf(first.health, now), rowsPerColumn: 1, caption: joined([isOfSeveral(parts) && first.part.name, passed, time]) },
    count: lastText(first.health),
    ...more,
  };
}

const cihealth: WidgetDef = {
  ...CATALOG.cihealth,
  sources: ['health'],
  shape: 'strip',
  opens: { op: 'open-tab', tab: 'git', view: 'actions' },
  view: (input) => fromSources(input, ['health'], ({ health }) => healthView(health, input.now)),
};

const DEPLOYS: Readonly<Record<DeployItem['state'], { word: string; tone: Tone }>> = {
  waiting: { word: 'approve?', tone: 'warn' },
  failed: { word: 'failed', tone: 'bad' },
  running: { word: 'deploying', tone: 'busy' },
  live: { word: '', tone: 'good' },
};
const DEPLOY_ORDER = Object.keys(DEPLOYS);

function deployRow({ repoPath, id, environment, version, state, createdAt, runId }: DeployItem, part: RepoPart<DeployItem>, { told, now }: { told: Told; now: number }): Row {
  const { word, tone } = DEPLOYS[state];
  const meta = agoText(createdAt, now);
  return {
    key: `${part.key}:${id}`,
    icon: 'server',
    tone,
    text: `${environment} ${version}`.trim(),
    detail: joined([told.repository && part.name, partTime(part, now)]),
    ...(word && { state: word }),
    ...(meta && { meta }),
    // Nothing is approved from here: its run says what is asked, and of whom.
    open: runId === null ? { op: 'open-deployments', repoPath } : { op: 'open-run', repoPath, runId },
  };
}

function deploysView({ parts }: DeploymentsSource, now: number): WidgetView {
  const view = rowsView({
    parts,
    source: 'deployments',
    noun: 'deployments',
    none: 'No deployments',
    order: (a, b) => DEPLOY_ORDER.indexOf(a.state) - DEPLOY_ORDER.indexOf(b.state) || timeIn(b.createdAt) - timeIn(a.createdAt),
    row: (deploy, part, told) => deployRow(deploy, part, { told, now }),
  });
  if (view.state !== 'ready') return view;
  const all = itemsOf(parts);
  const waiting = all.filter(({ state }) => state === 'waiting');
  const live = all.filter(({ state }) => state === 'live').length;
  const repoPath = [...waiting, ...all].at(0)?.repoPath;
  return { ...view, ...(repoPath && { opens: { op: 'open-deployments', repoPath } }), count: waiting.length ? `${numberText(waiting.length)} to approve` : countText(live, 'environment', view.isLeast) };
}

const deploys: WidgetDef = {
  ...CATALOG.deploys,
  sources: ['deployments'],
  shape: 'rows',
  opens: { op: 'open-tab', tab: 'git', view: 'actions' },
  view: (input) => fromSources(input, ['deployments'], ({ deployments }) => deploysView(deployments, input.now)),
};

export { cihealth, deploys, openRun, runName, runs };
