// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// knowledge.js — the Node Knowledge tab: a project's folders as
// codebase-memory-mcp (CBM) code graphs.
//
// The tab's folders are the project folder (project.root: plans, notes, tools,
// and where the agents' sessions start) and the attached ones. Each is one CBM
// project, under a name this module picks once and keeps in the project's
// settings: the name CBM already has for that folder when it is indexed (by
// the agents, by hand), else the folder's name, made unique; the project
// folder takes the name CBM gives it, the one an agent's session there finds.
// Every call is about a folder of the project, and the CBM name is filled in
// here: the renderer and the phone never name a CBM project or a path to index
// themselves, so they cannot reach other indexes or folders.
//
// A file is in one graph: the one of the innermost folder of the tab that holds
// it. A folder inside another (a worktree in the project folder's repos/, a
// repository attached on its own inside an attached one) has a graph of its
// own, and the graph around it leaves it out through a block this module keeps
// in that folder's .cbmignore (reconcileExclusions). Repositories inside a
// folder that are not folders of the tab (submodules, clones) are read with it
// (modules() says which ones, and which its rules leave out).
//
// Indexing runs as a CBM job (index_repository async) that this module polls
// and reports with 'knowledge-changed'. CBM's own watcher only follows the
// project of an agent's session, not the indexes made here, so keeping them
// fresh is this module's job too: scheduleRefresh() re-indexes (incremental,
// under a second when little changed) when the folder's git state moves.
//
// Like worktrees.js this is a singleton initialised with init(ctx), so tests
// can hand it a fake db, client and projects.

//
// The parts are in knowledge-*.ts: the settings, the folders and their names, the status, the queries, the
// indexing and its jobs, the .cbmignore blocks, the links, the agents, the repositories inside a folder, CBM's
// own settings and program; what init() is handed and what is remembered is in knowledge-state.ts.

import childProcess from 'node:child_process';
import { keysOf } from '../common/unknown-values';
import { resetState, type Deps } from './knowledge-state';
import { getSettings, globalSettings, normalizeSettings, settingsFor } from './knowledge-settings';
import { knowledgeFolders, PROJECT_MODE } from './knowledge-folders';
import { nameFor } from './knowledge-names';
import { deleteInnerGraph, status } from './knowledge-status';
import { adr, compare, prompt, query, READ_TOOLS, readOnlyCypher } from './knowledge-query';
import { ingestTraces, ingestTracesFile, parseTraces } from './knowledge-traces';
import { index, indexAll, reconcileExclusions, refreshProjectFolders, scheduleRefresh, sessionEnded, startWatching, stopWatching, watchedFolders, watchEnabledFolders } from './knowledge-index';
import { foldersToLeaveOut, ignorePattern } from './knowledge-ignore';
import { linkCrossRepo } from './knowledge-links';
import { agentsStatus, briefSection, sessionLaunch } from './knowledge-agents';
import { findModules, modules } from './knowledge-modules';
import { applyConfigDefaults, binary, CONFIG_DEFAULTS, CONFIG_KEYS, defaultRunConfig, defaultRunInstall, downloadBinary, getConfig, installAgents, lens, LENS_WORKSPACES, parseConfigList, restart, setConfig, setGlobalSettings } from './knowledge-config';
import { deleteIndex, folderChanged, forgetFolder, projectCreated, projectDeleted, setSettings, sweepOrphans } from './knowledge-lifecycle';
import type { CbmLocator, KnowledgeContext, RunGit } from './knowledge-types';

const defaultRunGit: RunGit = (cwd, args) =>
  new Promise((resolve) => {
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- the user's own Git, as everywhere in the app
    childProcess.execFile('git', args, { cwd, encoding: 'utf8', timeout: 10000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => {
      resolve(err ? null : stdout || '');
    });
  });

/** What init() is handed, with the app's own for what it leaves out. */
function depsOf(ctx: KnowledgeContext): Deps {
  const given: KnowledgeContext = { ...ctx };
  for (const key of keysOf(given).filter((name) => !given[name])) Reflect.deleteProperty(given, key);
  return {
    log: console,
    emit: () => {},
    runConfig: defaultRunConfig,
    fetchImpl: globalThis.fetch,
    now: () => Date.now(),
    timers: { setTimeout, clearTimeout },
    watchRepo: null,
    syncBrief: async () => {},
    cbmDir: null,
    runInstall: defaultRunInstall,
    runGit: defaultRunGit,
    // The graph turned off for a project: (projectId, its folders), for what OpenCode's service was given.
    onGraphOff: () => {},
    ...given,
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy, as it was: the app's own locator is loaded only when no other is given
    locator: ctx.locator || (require('./cbm-locator') as CbmLocator),
  };
}

function init(ctx: KnowledgeContext): void {
  resetState(depsOf(ctx));
}

const api = {
  init,
  READ_TOOLS,
  CONFIG_KEYS,
  LENS_WORKSPACES,
  normalizeSettings,
  readOnlyCypher,
  getSettings,
  setSettings,
  settingsFor,
  globalSettings,
  setGlobalSettings,
  nameFor,
  status,
  query,
  compare,
  prompt,
  index,
  indexAll,
  linkCrossRepo,
  scheduleRefresh,
  watchedFolders,
  watchEnabledFolders,
  startWatching,
  stopWatching,
  deleteIndex,
  deleteInnerGraph,
  knowledgeFolders,
  PROJECT_MODE,
  projectCreated,
  projectDeleted,
  sessionEnded,
  refreshProjectFolders,
  reconcileExclusions,
  foldersToLeaveOut,
  ignorePattern,
  modules,
  findModules,
  folderChanged,
  forgetFolder,
  sweepOrphans,
  applyConfigDefaults,
  CONFIG_DEFAULTS,
  adr,
  ingestTraces,
  ingestTracesFile,
  parseTraces,
  getConfig,
  setConfig,
  parseConfigList,
  lens,
  downloadBinary,
  binary,
  briefSection,
  sessionLaunch,
  agentsStatus,
  installAgents,
  restart,
};

Object.assign(module, { exports: api }); // module.exports itself would be untyped (`any`)
