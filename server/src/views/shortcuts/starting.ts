// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The desktop's New commands: in the project in front (its folder for sessions), else in the folder of the session in
// front. A session of a CLI starts with the folder's defaults, as its row of the + menu does; "Start a session…" asks
// the CLI and then the model; "New, for where you are" starts the project's usual session, or makes a project. With
// neither in front, the New menu asks for the project first, as the desktop's + New session of its start page. A CLI the
// user added is in the + menu and the palette too, and is only started.
import { isList } from '@axiboard/shared/is-record';
import { FIELDS, fieldsFor } from '@axiboard/shared/session-config';
import { shortProjectPath } from '@axiboard/shared/session-rows';
import type { Project } from '@axiboard/shared/remote/dto';
import { useContext } from 'react';
import { START_ONLY, START_ONLY_MEANS, type SavedCli } from '../../../../src/common/other-clis';
import { fieldsOf } from '../../../../src/common/unknown-values';
import { titleOf, type CommandId } from '../../ui/commands';
import type { Choice, ViewTarget } from '../../ui/contract';
import { useShell } from '../../ui/hooks';
import type { LiveSessions } from '../../ui/live-sessions';
import type { Command } from '../../ui/palette-model';
import { plainText } from '../../ui/plain-text';
import { PreferencesContext } from '../../ui/preferences';
import { sessionsOf } from '../../ui/sidebar-model';
import { attempt } from '../attempt';
import { useOtherClis } from '../sessions/other-clis';
import { newTrack } from '../sessions/project-parts';
import { start, startOtherCli, startUsual, type Deps } from '../sessions/session-actions';
import { useStaying } from '../sessions/session-front';

const FAILED = 'Could not start the session';
/** The models Claude Code's own field suggests, as the desktop offers them. */
const CLAUDE_MODELS = ['fable', 'opus', 'sonnet'];

/** Where a new session starts, and how it is named. */
interface Here {
  readonly where: { readonly projectPath: string; readonly projectId?: string };
  readonly name: string;
  readonly project?: Project | undefined;
}

const hereIn = (project: Project): Here => ({ where: { projectPath: project.defaultCwd || project.root, projectId: project.id }, name: project.name, project });

function hereOf(target: ViewTarget, data: LiveSessions): Here | null {
  const project = data.projects.find((one) => one.id === target.projectId);
  if (project) return hereIn(project);
  const session = sessionsOf(data).find((one) => one.sessionId === target.sessionId);
  return session ? { where: { projectPath: session.projectPath }, name: shortProjectPath(session.projectPath) } : null;
}

const startCli = (deps: Deps, here: Here, runtime: string): Promise<void> => start(deps, { mode: 'new', ...here.where, runtime }, FAILED);

const enabledClis = async (deps: Deps): Promise<Choice[]> => (await deps.link.request('get-harnesses')).filter((cli) => cli.enabled).map(({ id, label }) => ({ id, title: label }));

interface Item extends Choice {
  readonly run: () => unknown;
}

async function pickAndRun(deps: Deps, title: string, items: readonly Item[]): Promise<void> {
  const picked = await deps.dialogs.pick({ title, choices: items.map(({ id, title: words, detail }) => ({ id, title: words, ...(detail ? { detail } : {}) })) });
  await items.find(({ id }) => id === picked)?.run();
}

/** What the project's + menu has beside sessions. */
function projectItems(deps: Deps, project: Project): Item[] {
  return [
    { id: 'track', title: 'New track…', run: () => newTrack(deps, project) },
    { id: 'squad', title: 'New squad', run: () => deps.navigation.open('sessions.squad', { projectId: project.id }) },
    { id: 'schedule', title: 'New scheduled task…', run: () => deps.navigation.open('schedules.edit-project', { projectId: project.id }) },
  ];
}

/** A CLI the user added, with what is not done with it. */
const otherTitle = ({ name }: SavedCli): string => `New ${plainText(name)} session (${START_ONLY})`;

/** The + menu of the place: a session of each CLI that is on, of each one added, a terminal, the form, and a project's own. */
async function newMenu(deps: Deps, here: Here, others: readonly SavedCli[]): Promise<void> {
  const { projectPath, projectId } = here.where;
  await attempt(deps.dialogs, async () => {
    const clis = await enabledClis(deps);
    await pickAndRun(deps, `New · ${here.name}`, [
      ...clis.map(({ id, title }) => ({ id: `cli:${id}`, title: `New ${title} session`, run: () => startCli(deps, here, id) })),
      ...others.map((cli) => ({ id: `other:${cli.id}`, title: otherTitle(cli), detail: START_ONLY_MEANS, run: () => startOtherCli(deps, cli, here.where) })),
      { id: 'terminal', title: 'New terminal', run: () => startCli(deps, here, 'terminal') },
      { id: 'form', title: 'New session…', run: () => deps.navigation.open('sessions.new', { ...(projectId ? { projectId } : {}), folder: projectPath }) },
      ...(here.project ? projectItems(deps, here.project) : []),
    ]);
  });
}

/** The New menu with no project and no session in front: what starts from there, a project's own + menu first. */
async function anyMenu(deps: Deps, projects: readonly Project[], others: readonly SavedCli[]): Promise<void> {
  const open = projects.filter((project) => project.status !== 'done').toSorted((a, b) => a.name.localeCompare(b.name));
  await attempt(deps.dialogs, () =>
    pickAndRun(deps, 'New', [
      ...open.map((project) => ({ id: `project:${project.id}`, title: `In ${plainText(project.name)}…`, run: () => newMenu(deps, hereIn(project), others) })),
      { id: 'form', title: 'New session…', run: () => deps.navigation.open('sessions.new', {}) },
      ...(deps.link.has('create-project') ? [{ id: 'new-project', title: 'New project', run: () => deps.navigation.open('projects.new', {}) }] : []),
    ]),
  );
}

const OPTION_KEYS: readonly string[] = [...new Set(Object.keys(FIELDS).flatMap((runtime) => fieldsFor(runtime).map(({ key }) => key)))];

/** The folder's default options of a launch, as the desktop reads them before one. */
async function defaultsOf(deps: Deps, projectPath: string): Promise<Record<string, unknown>> {
  const effective = fieldsOf(await deps.link.request('get-effective-settings', projectPath));
  return Object.fromEntries(OPTION_KEYS.filter((key) => Object.hasOwn(effective, key)).map((key) => [key, effective[key]]));
}

function codexModel(entry: unknown): Choice[] {
  const { slug, label, visible } = fieldsOf(entry);
  if (typeof slug !== 'string' || visible === false) return [];
  return [{ id: slug, title: typeof label === 'string' ? label : slug }];
}

/** Claude's suggestions and Codex's catalog; another CLI starts on its own default. */
async function modelsOf(deps: Deps, runtime: string): Promise<Choice[]> {
  if (runtime === 'claude') return CLAUDE_MODELS.map((id) => ({ id, title: id }));
  if (runtime !== 'codex' || !deps.link.has('get-codex-models')) return [];
  const catalog = await deps.link.request('get-codex-models');
  return isList(catalog) ? catalog.flatMap(codexModel) : [];
}

async function startChosen(deps: Deps, here: Here): Promise<void> {
  await attempt(deps.dialogs, async () => {
    const runtime = await deps.dialogs.pick({ title: `Start a session · ${here.name}`, choices: await enabledClis(deps) });
    if (runtime === null) return;
    const models = await modelsOf(deps, runtime);
    if (!models.length) {
      await startCli(deps, here, runtime);
      return;
    }
    const model = await deps.dialogs.pick({ title: 'Model', choices: models });
    if (model === null) return;
    const options = { ...(await defaultsOf(deps, here.where.projectPath)), runtime, [runtime === 'claude' ? 'model' : 'codexModel']: model };
    await start(deps, { mode: 'new', ...here.where, runtime, options }, FAILED);
  });
}

const SESSIONS: readonly (readonly [CommandId, string])[] = [
  ['new-claude-session', 'claude'],
  ['new-codex-session', 'codex'],
  ['new-opencode-session', 'opencode'],
  ['new-terminal', 'terminal'],
];

function hereCommands(deps: Deps, here: Here, others: readonly SavedCli[]): Command[] {
  const group = `New · ${here.name}`;
  return [
    ...SESSIONS.map(([id, runtime]) => ({ id, label: titleOf(id), group, run: () => void startCli(deps, here, runtime) })),
    ...others.map((cli) => ({ id: `other-cli:${cli.id}`, label: otherTitle(cli), group, run: () => void startOtherCli(deps, cli, here.where) })),
    { id: 'session:start', label: 'Start a session…', group, run: () => void startChosen(deps, here) },
    { id: 'new-menu', label: titleOf('new-menu'), group, run: () => void newMenu(deps, here, others) },
  ];
}

/** On these tabs the desktop's "New" makes a file, a phase or a todo, never a session: it is theirs to offer. */
const MAKES_ITS_OWN: ReadonlySet<string | undefined> = new Set(['plan.plan', 'plan.todos', 'files.tree']);

/** "New" with no session in front: a session's own is in its menu. */
function newCommand(deps: Deps, here: Here | null): Command {
  const label = titleOf('new');
  if (here?.project) return { id: 'new', label, group: `New · ${here.project.name}`, run: () => void startUsual(deps, here.where) };
  return { id: 'new', label, group: 'New', run: () => deps.navigation.open('projects.new', {}) };
}

/** `where` is where the user is, which a new session is of; `target` the place on screen, whose session has its own New. */
export function useStartCommands(target: ViewTarget, data: LiveSessions, viewId: string | undefined, where: ViewTarget): Command[] {
  const { link, dialogs } = useShell();
  const navigation = useStaying(data);
  const preferences = useContext(PreferencesContext);
  const others = useOtherClis();
  const deps: Deps = { link, dialogs, navigation, reload: data.reload, preferences };
  if (!link.has('launch-session')) return [];
  const here = hereOf(where, data);
  const asksNew = !target.sessionId && !MAKES_ITS_OWN.has(viewId);
  const anywhere = { id: 'new-menu', label: titleOf('new-menu'), group: 'New', run: () => void anyMenu(deps, data.projects, others) };
  return [...(asksNew ? [newCommand(deps, here)] : []), ...(here ? hereCommands(deps, here, others) : [anywhere])];
}
