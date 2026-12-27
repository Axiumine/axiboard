// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Worktrees tab's "New worktree" dialog (the former project-worktrees-view.js,
// wtCreateDialog) over the WtFormDialog shell: the body is CreateDialogBody (WtCreateParts.tsx; createDialogHtml in
// worktrees-create.tsx is its markup twin), the controls and the
// submit are worktrees-create.tsx's; this opens the dialog, marks the tab busy
// while it is open and runs what comes after. What the tab owns comes through a
// WtDialogHost, by default the tab's own functions, read when the dialog opens,
// never at module load.
import { createRepos, createStartRepo, wireCreateForm, wtAfterCreate } from './worktrees-create';
import { CreateDialogBody } from './WtCreateParts';
import type { ApiAnswer, CreateApi, CreatedWorktree, CreateOutcome } from './worktrees-create';
import { defaultDialogHost, wtApi, wtWithDialog } from './worktrees-dialogs';
import type { WtDialogHost, WtDialogProject } from './worktrees-dialogs';
import { wtFormDialog } from './WtFormDialog';
import { wtShownGroups } from './worktrees-list';
import { wtActions } from './worktrees-tab';
import { wtIsHg } from './worktrees-vcs';
import type { WorktreeRepo } from './worktrees-list';

/** What the create dialog needs besides the dialogs' host: the session start. */
export interface WtCreateHost extends WtDialogHost {
  startSession(project: WtDialogProject, wt: { path: string }, runtime: string): Promise<unknown>;
}

let createHost: WtCreateHost | null = null;
/** Made at first use: worktrees-dialogs.tsx may load after this module (an import cycle), so its host is read then, not at load. */
const madeCreateHost = (): WtCreateHost =>
  (createHost ??= {
    ...defaultDialogHost,
    startSession: (project, wt, runtime) => wtActions().startSession(project, wt, runtime),
  });

/** A host that stands for the one `made` gives, looked up at each read. A Proxy forwards them, which the compiler cannot express: the overload says it. */
function forwarded(made: () => WtCreateHost): WtCreateHost;
function forwarded(made: () => object): object {
  return new Proxy(
    {},
    {
      get: (_target, key) => {
        const held: unknown = Reflect.get(made(), key);
        return held;
      },
      has: (_target, key) => key in made(),
      ownKeys: () => Reflect.ownKeys(made()),
      getOwnPropertyDescriptor: (_target, key) => {
        const desc = Reflect.getOwnPropertyDescriptor(made(), key);
        return desc ? { ...desc, configurable: true } : undefined;
      },
    },
  );
}

/** The dialog's host on the page: the dialogs' host and the session start. */
export const defaultCreateHost: WtCreateHost = forwarded(madeCreateHost);

/**
 * Open the dialog for a repository (the first shown when null). Resolves with
 * what createWorktree answered once the worktree is made and what was asked
 * after it is done; null when cancelled, or at once when no repository can
 * take a worktree.
 */
export function wtCreateDialog(project: WtDialogProject, repo: WorktreeRepo | null, host: WtCreateHost = defaultCreateHost, homeDir = ''): Promise<CreatedWorktree | null> | null {
  const state = host.tabState(project.id);
  // The repositories shown in the tabs are the ones to choose from.
  const repos = createRepos(wtShownGroups(state));
  if (!repos.length) return null;
  const start = createStartRepo(repo, repos);
  const settings = state.settings || {};
  const body = <CreateDialogBody repos={repos} current={start} settings={settings} homeDir={homeDir} hg={wtIsHg(project.id)} />;
  const api: CreateApi = (name, ...args) => wtApi<ApiAnswer>(name, ...args);
  let handle: ReturnType<typeof wireCreateForm> | null = null;
  return wtWithDialog(
    project,
    () =>
      wtFormDialog<CreateOutcome>({
        title: 'New worktree',
        body,
        confirm: 'Create worktree',
        wide: true,
        onReady: (ui) => {
          handle = wireCreateForm(ui, { projectId: project.id, repos, start, api });
        },
        submit: () => (handle ? handle.submit() : Promise.resolve({ error: 'Not ready.' })),
      }),
    host,
  ).then(async (outcome) => {
    if (!outcome || outcome === true) return null;
    await wtAfterCreate(project.id, outcome, {
      api,
      setNotice: (notice) => host.setNotice(project, notice),
      reload: () => Promise.resolve(host.reload(project)),
      startSession: (wt, runtime) => host.startSession(project, wt, runtime),
    });
    return outcome.result;
  });
}
