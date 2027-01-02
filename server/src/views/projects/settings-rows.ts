// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project's settings as rows, in the desktop's order and words: the project, its folders, its tracks, what is kept of
// its activity and its data, the editor's language servers, and finishing, waking or removing it. Each saves as it is
// changed.
import { settingRows } from '@axiboard/shared/activity-rows';
import { OLD_DATA_HELP } from '@axiboard/shared/maintenance-text';
import { baseName } from '@axiboard/shared/overview/paths';
import { branchHelp, folderDetail, projectBranchName, projectCwdChoices } from '@axiboard/shared/project-questions';
import type { Project, ProjectFolder, Track } from '@axiboard/shared/remote/dto';
import { liveFromStates } from '@axiboard/shared/session-rows';
import { projectSnoozed, snoozeWakeDescription } from '@axiboard/shared/snooze';
import { isList } from '@axiboard/shared/is-record';
import { toggleSetting } from '../activity/changes';
import { iconText } from '../sessions/projects-model';
import { chooseBranch, chooseCwd, removeIcon, removeProject, renameProject, wake } from '../sessions/project-actions';
import { chooseIcon } from '../sessions/project-files';
import { toggleDone } from '../sessions/project-flows';
import { attachFolder, folderMenu, newTrack, trackMenu } from '../sessions/project-parts';
import type { Deps } from '../sessions/session-actions';
import { chooseAccount } from './account';
import { chooseDefaultAgent, defaultAgentText } from './default-agent';
import { downloadHistoryNow } from './history';
import type { SettingsData } from './settings-data';

export interface SettingsRow {
  readonly key: string;
  readonly title: string;
  readonly detail?: string;
  /** What the setting is, said under the list while the cursor is on it. */
  readonly help?: string;
  /** The cursor passes over it: a heading, or a note where a list of the project is empty. */
  readonly heading?: boolean;
  readonly note?: boolean;
  /** A folder whose repository's web page is linked under the list. */
  readonly folder?: string;
  readonly run?: () => unknown;
}

const heading = (title: string): SettingsRow => ({ key: `heading:${title}`, title, heading: true });
const note = (title: string): SettingsRow => ({ ...heading(title), note: true });

function iconRow({ project }: SettingsData, deps: Deps): SettingsRow {
  const row = { key: 'icon', title: 'Icon', detail: project.icon ? 'A picture' : `Initials ${iconText(project)}`, help: 'A PNG, JPEG, GIF or WebP in place of the initials, at most 1024 × 1024 pixels and 1 MB.' };
  if (!deps.link.has('import-project-icon')) return row;
  const run = async (): Promise<void> => {
    const remove = project.icon && deps.link.has('remove-project-icon') ? [{ id: 'remove', title: 'Remove', detail: 'Show the initials again' }] : [];
    const picked = await deps.dialogs.pick({ title: 'Icon', choices: [{ id: 'choose', title: project.icon ? 'Change image…' : 'Choose image…' }, ...remove] });
    if (picked === 'choose') await chooseIcon(deps, project);
    if (picked === 'remove') await removeIcon(deps, project);
  };
  return { ...row, run };
}

function startRow({ project }: SettingsData, deps: Deps): SettingsRow {
  const chosen = projectCwdChoices(project).filter(({ key }) => key === (project.defaultCwd ?? ''));
  return { key: 'cwd', title: 'Sessions start in', detail: chosen.map(({ label }) => label).join(''), help: 'A track can pick its own.', run: () => chooseCwd(deps, project) };
}

function accountRows({ project, accounts }: SettingsData, deps: Deps): SettingsRow[] {
  if (!deps.link.has('get-claude-accounts')) return [];
  const chosen = project.claudeConfigDir;
  const detail = chosen ? (accounts.find((account) => account.id === chosen)?.label ?? chosen) : 'Automatic';
  return [{ key: 'account', title: 'Claude account', detail, help: 'The folder Claude Code runs with. A session can pick its own.', run: () => chooseAccount(deps, project) }];
}

function agentRows({ project, agents, defaultAgent }: SettingsData, deps: Deps): SettingsRow[] {
  const detail = defaultAgentText(agents, defaultAgent);
  if (detail === null) return [];
  const run = (): Promise<void> => chooseDefaultAgent(deps, { scope: 'project', id: project.id, projectId: project.id });
  return [{ key: 'agent', title: 'Default agent', detail, help: 'Offered first by New session and Start. A track can pick its own.', run }];
}

function projectRows(data: SettingsData, deps: Deps): SettingsRow[] {
  const { project } = data;
  const files = (): void => deps.navigation.open('files.tree', { projectId: project.id, folder: project.root });
  const landing = { key: 'landing', title: 'Review before landing…', run: () => deps.navigation.open('landing.rules', { projectId: project.id }) };
  return [
    heading('Project'),
    { key: 'name', title: 'Name', detail: project.name, run: () => renameProject(deps, project) },
    iconRow(data, deps),
    { key: 'root', title: 'Project folder', detail: project.root, folder: project.root, help: 'The brief, plan and todos live here. Enter shows it in Files.', run: files },
    startRow(data, deps),
    ...accountRows(data, deps),
    ...agentRows(data, deps),
    ...(deps.link.has('get-agent-landing-settings') ? [landing] : []),
  ];
}

function folderRow(folder: ProjectFolder, { project, git }: SettingsData, deps: Deps): SettingsRow {
  const name = baseName(folder.path);
  return {
    key: `folder:${folder.path}`,
    title: folder.mode === 'worktree' ? `⎇ ${name}` : name,
    detail: folderDetail(folder, git[folder.path]),
    folder: folder.path,
    help: folder.path,
    run: () => folderMenu(deps, project, folder),
  };
}

function folderRows(data: SettingsData, deps: Deps): SettingsRow[] {
  const { project } = data;
  const shared = project.sharedBranch !== false;
  const branch = shared ? `${projectBranchName(project) ?? project.name} · same in every repo` : 'each worktree names its own';
  return [
    heading('Folders'),
    // Two short lines: a row cuts what is longer.
    ...(project.folders.length ? project.folders.map((folder) => folderRow(folder, data, deps)) : [note('None attached.'), note('Sessions run in the project folder.')]),
    { key: 'attach', title: 'Attach folder…', run: () => attachFolder(deps, project) },
    { key: 'branch', title: 'Worktree branch', detail: branch, help: branchHelp(shared), run: () => chooseBranch(deps, project) },
  ];
}

function trackRow(track: Track, { project, harnesses }: SettingsData, deps: Deps): SettingsRow {
  const cli = track.cli ? (harnesses.find((harness) => harness.id === track.cli)?.label ?? track.cli) : 'Ask each time';
  const detail = [track.status === 'done' ? 'done' : '', `starts in ${baseName(track.cwd || project.defaultCwd || project.root)}`, cli].filter(Boolean).join(' · ');
  return { key: `track:${track.id}`, title: track.name, detail, run: () => trackMenu(deps, project, track) };
}

const TRACK_HELP = 'A track is one line of work with its own sessions, start folder and CLI.';

function trackRows(data: SettingsData, deps: Deps): SettingsRow[] {
  const { project } = data;
  return [heading('Tracks'), ...(project.tracks.length ? project.tracks.map((track) => trackRow(track, data, deps)) : [note('No tracks.')]), { key: 'new-track', title: 'New track…', help: TRACK_HELP, run: () => newTrack(deps, project) }];
}

const HISTORY_HELP = 'A file with the brief, the sessions and what they did, to keep or to hand over. Without the index only the PRD and the legend can be written.';

function activityRows({ project, activity }: SettingsData, deps: Deps): SettingsRow[] {
  if (!activity) return [];
  const switches = settingRows(activity, deps.link.has('start-memory-update')).map((row): SettingsRow => {
    const title = `[${row.on && !row.disabled ? 'x' : ' '}] ${row.label}`;
    const shown = { key: `activity:${row.use}`, title, help: row.disabled ? `${row.hint} Needs the index of the actions.` : row.hint };
    const run = async (): Promise<void> => {
      await toggleSetting(deps, project.id, row);
      deps.reload();
    };
    return row.disabled ? shown : { ...shown, run };
  });
  return [heading('Activity'), ...switches, { key: 'history', title: 'Download the history…', help: HISTORY_HELP, run: () => downloadHistoryNow(deps, project.id) }];
}

function dataRows({ project, space }: SettingsData, deps: Deps): SettingsRow[] {
  if (space === null) return [];
  // The form is open at once, as the desktop's button opens its dialog.
  const old = (): void => deps.navigation.open('database.project-data', { projectId: project.id, focusOn: { delete: 'old' } });
  return [heading('Data'), { key: 'space', title: 'Space', ...space }, { key: 'old', title: 'Delete old data…', help: OLD_DATA_HELP, run: old }];
}

function serverRows({ project }: SettingsData, deps: Deps): SettingsRow[] {
  if (!deps.link.has('lsp-project-servers')) return [];
  const run = (): void => deps.navigation.open('knowledge.language-servers', { projectId: project.id, folder: project.root });
  return [heading('Language servers'), { key: 'servers', title: 'Language servers of the editor…', help: 'Which run for this project’s folders, and looking for new languages again.', run }];
}

/** What stops is told by what runs at the moment of asking, not by what ran when the page was drawn. */
async function finish(deps: Deps, project: Project): Promise<void> {
  const states: unknown = await deps.link.request('get-session-states').catch(() => []);
  await toggleDone(deps, project, liveFromStates(isList(states) ? states : []));
}

function footRows({ project }: SettingsData, deps: Deps): SettingsRow[] {
  const snoozed = projectSnoozed(project, Date.now());
  const woken = { key: 'wake', title: 'Wake now', help: `Wakes ${snoozeWakeDescription(String(project.snoozedUntil))}`, run: () => wake(deps, project) };
  return [heading('Changes save as you make them'), ...(snoozed ? [woken] : []), { key: 'done', title: project.status === 'done' ? 'Reopen project' : 'Mark as done', run: () => finish(deps, project) }, { key: 'remove', title: 'Remove project…', run: () => removeProject(deps, project) }];
}

export const settingsRows = (data: SettingsData, deps: Deps): SettingsRow[] => [projectRows, folderRows, trackRows, activityRows, dataRows, serverRows, footRows].flatMap((rows) => rows(data, deps));
