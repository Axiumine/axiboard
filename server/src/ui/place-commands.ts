// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The commands of the palette that go to a page: the desktop's tabs, project tabs and pages of Settings, each with the
// view that shows it here. The palette lists such a view by its command alone (palette-model.ts), and
// views/shortcuts/front.tsx offers them.
import type { RemoteMethod } from '@axiboard/shared/remote/contract';
import { titleOf, type CommandId } from './commands';

interface PlaceCommand {
  readonly id: string;
  readonly label: string;
  readonly group: string;
  readonly view: string;
  /** The remote method without which the view is not offered. */
  readonly needs?: RemoteMethod | undefined;
  /** What the view is asked to do as it opens; none for the view itself. */
  readonly focusOn?: Readonly<Record<string, string>> | undefined;
  /** It is of the project in front. */
  readonly ofProject?: boolean | undefined;
}

const named = (id: CommandId, group: string, view: string): PlaceCommand => ({ id, label: titleOf(id), group, view });

const app = (id: CommandId, view: string, needs: RemoteMethod): PlaceCommand => ({ ...named(id, 'App', view), needs });

const ofProject = (id: CommandId, view: string, needs: RemoteMethod): PlaceCommand => ({ ...named(id, id.startsWith('project-') ? 'Project tabs' : 'Project', view), needs, ofProject: true });

const page = (id: string, label: string, view: string): PlaceCommand => ({ id: `settings:${id}`, label: `Settings: ${label}`, group: 'App', view });

const tab = (id: string, label: string): PlaceCommand => ({ ...page(id, label, 'settings.settings'), focusOn: { tab: id } });

export const PLACES: readonly PlaceCommand[] = [
  ofProject('project-overview', 'overview.main', 'read-overview-source'),
  ofProject('project-sessions', 'sessions.project', 'get-projects'),
  ofProject('project-plan', 'plan.plan', 'get-project-plan'),
  ofProject('project-todos', 'plan.todos', 'get-project-plan'),
  ofProject('project-files', 'files.tree', 'list-project-directory'),
  ofProject('project-git', 'git.changes', 'get-project-git-info'),
  ofProject('new-squad', 'sessions.squad', 'start-squad'),
  ofProject('project-note', 'sessions.note', 'read-project-file'),
  { ...ofProject('edit-overview', 'overview.main', 'save-overview-layout'), focusOn: { edit: '1' } },
  app('tab-sessions', 'sessions.list', 'get-projects'),
  app('tab-projects', 'sessions.projects', 'get-project-tree'),
  app('tab-agents', 'agents.list', 'get-agents'),
  { ...app('new-agent', 'agents.list', 'get-agents'), focusOn: { new: '1' } },
  app('tab-plans', 'plan.plans', 'get-plans'),
  app('tab-files', 'files.listed', 'get-opened-files'),
  app('tab-stats', 'usage.main', 'get-usage'),
  { ...app('search', 'sessions.list', 'get-projects'), focusOn: { search: '1' } },
  app('notifications', 'alerts.notifications', 'get-notifications'),
  app('task-manager', 'processes.processes', 'get-process-usage'),
  named('settings', 'App', 'settings.settings'),
  tab('application', 'Application'),
  tab('claude', 'Claude Code'),
  tab('notifications', 'Notifications'),
  tab('features', 'Features'),
  tab('agents', 'CLIs'),
  { ...page('squads', 'Agents & Squads', 'agents.settings'), needs: 'get-agents' },
  tab('voice', 'Voice'),
  tab('editor', 'Editor'),
  { ...page('knowledge', 'Node Knowledge', 'knowledge.program'), needs: 'get-knowledge-binary' },
  { ...page('improver', 'Prompt Improver', 'prompt-improver.settings'), needs: 'get-prompt-improver-settings' },
  { ...page('installers', 'Installers', 'installers.list'), needs: 'get-installers' },
  page('shortcuts', 'Shortcuts', 'shortcuts.settings'),
  // "Show Log" of the check of the installation. Its id is not that channel's name: a server's log is read from its file.
  { id: 'server-log', label: 'Show the log', group: 'App', view: 'installers.log' },
];
