const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('api', {
  // Invoke (request-response)
  getPlans: () => ipcRenderer.invoke('get-plans'),
  getGithubStar: () => ipcRenderer.invoke('get-github-star'),
  getGitlabMergeRequests: (id, folderPath, opts) => ipcRenderer.invoke('get-gitlab-merge-requests', id, folderPath, opts),
  getGitlabMergeRequest: (id, folderPath, opts) => ipcRenderer.invoke('get-gitlab-merge-request', id, folderPath, opts),
  getGitlabMergeRequestCandidates: (id, folderPath, opts) => ipcRenderer.invoke('get-gitlab-merge-request-candidates', id, folderPath, opts),
  editGitlabMergeRequest: (id, folderPath, opts) => ipcRenderer.invoke('edit-gitlab-merge-request', id, folderPath, opts),
  getGitlabStatus: (id, folderPath, opts) => ipcRenderer.invoke('get-gitlab-status', id, folderPath, opts),
  getGitlabIssues: (id, folderPath, opts) => ipcRenderer.invoke('get-gitlab-issues', id, folderPath, opts),
  getGitlabIssue: (id, folderPath, opts) => ipcRenderer.invoke('get-gitlab-issue', id, folderPath, opts),
  getGitlabIssueCandidates: (id, folderPath, opts) => ipcRenderer.invoke('get-gitlab-issue-candidates', id, folderPath, opts),
  getGitlabIssueTemplates: (id, folderPath, opts) => ipcRenderer.invoke('get-gitlab-issue-templates', id, folderPath, opts),
  editGitlabIssue: (id, folderPath, params) => ipcRenderer.invoke('edit-gitlab-issue', id, folderPath, params),
  getGitlabPipelines: (id, folderPath, opts) => ipcRenderer.invoke('get-gitlab-pipelines', id, folderPath, opts),
  getGitlabPipeline: (id, folderPath, opts) => ipcRenderer.invoke('get-gitlab-pipeline', id, folderPath, opts),
  getGitlabJob: (id, folderPath, opts) => ipcRenderer.invoke('get-gitlab-job', id, folderPath, opts),
  getGitlabJobLog: (id, folderPath, opts) => ipcRenderer.invoke('get-gitlab-job-log', id, folderPath, opts),
  getGitlabCiFile: (id, folderPath, opts) => ipcRenderer.invoke('get-gitlab-ci-file', id, folderPath, opts),
  getGitlabRunForm: (id, folderPath, opts) => ipcRenderer.invoke('get-gitlab-run-form', id, folderPath, opts),
  getGitlabPipelinesManage: (id, folderPath, opts) => ipcRenderer.invoke('get-gitlab-pipelines-manage', id, folderPath, opts),
  editGitlabPipelines: (id, folderPath, params) => ipcRenderer.invoke('edit-gitlab-pipelines', id, folderPath, params),
  saveGitlabJobLog: (id, folderPath, opts) => ipcRenderer.invoke('save-gitlab-job-log', id, folderPath, opts),
  saveGitlabJobArtifacts: (id, folderPath, opts) => ipcRenderer.invoke('save-gitlab-job-artifacts', id, folderPath, opts),
  getSidebarCounts: () => ipcRenderer.invoke('get-sidebar-counts'),
  readPlan: (filename, dir) => ipcRenderer.invoke('read-plan', filename, dir),
  savePlan: (filePath, content, options) => ipcRenderer.invoke('save-plan', filePath, content, options),
  getStats: (account) => ipcRenderer.invoke('get-stats', account),
  refreshStats: (account) => ipcRenderer.invoke('refresh-stats', account),
  getUsage: (account, force) => ipcRenderer.invoke('get-usage', account, force),
  getClaudeAccounts: (sessionId, cwd) => ipcRenderer.invoke('get-claude-accounts', sessionId, cwd),
  addClaudeFolder: (folder, confirmed) => ipcRenderer.invoke('add-claude-folder', folder, confirmed),
  forgetClaudeFolder: (account) => ipcRenderer.invoke('forget-claude-folder', account),
  chooseClaudeFolder: () => ipcRenderer.invoke('choose-claude-folder'),
  onClaudeAccountsChanged: (callback) => {
    ipcRenderer.on('claude-accounts-changed', (_event, sessionId) => callback(sessionId));
  },
  getCodexUsage: (force) => ipcRenderer.invoke('get-codex-usage', force),
  getMemories: () => ipcRenderer.invoke('get-memories'),
  readMemory: (filePath) => ipcRenderer.invoke('read-memory', filePath),
  saveMemory: (filePath, content) => ipcRenderer.invoke('save-memory', filePath, content),
  // The Files tab's opened and pinned files (main.js, opened-files.js).
  getOpenedFiles: () => ipcRenderer.invoke('get-opened-files'),
  addOpenedFiles: (paths) => ipcRenderer.invoke('add-opened-files', paths),
  removeOpenedFile: (filePath) => ipcRenderer.invoke('remove-opened-file', filePath),
  setFilePinned: (filePath, pinned) => ipcRenderer.invoke('set-file-pinned', filePath, pinned),
  movePinnedFile: (filePath, toIndex) => ipcRenderer.invoke('move-pinned-file', filePath, toIndex),
  setFilesProjectPinned: (key, pinned) => ipcRenderer.invoke('set-files-project-pinned', key, pinned),
  movePinnedFilesProject: (key, toIndex) => ipcRenderer.invoke('move-pinned-files-project', key, toIndex),
  openFileWindow: (filePath) => ipcRenderer.invoke('open-file-window', filePath),
  getProjects: (showArchived) => ipcRenderer.invoke('get-projects', showArchived),
  getHarnesses: () => ipcRenderer.invoke('get-harnesses'),
  getCodexModels: () => ipcRenderer.invoke('get-codex-models'),
  getActiveSessions: () => ipcRenderer.invoke('get-active-sessions'),
  getActiveTerminals: () => ipcRenderer.invoke('get-active-terminals'),
  stopSession: (id) => ipcRenderer.invoke('stop-session', id),
  // RAM task manager: memory per session/task tree, and the ways to end one
  getProcessUsage: () => ipcRenderer.invoke('get-process-usage'),
  getProjectDiskUsage: (force) => ipcRenderer.invoke('get-project-disk-usage', force === true),
  getDiskFolderChildren: (dir, force, limit) => ipcRenderer.invoke('get-disk-folder-children', dir, force, limit),
  getGraphUsage: (force) => ipcRenderer.invoke('get-graph-usage', force),
  deleteGraphs: (state, names) => ipcRenderer.invoke('delete-graphs', state, names),
  reindexGraph: (name) => ipcRenderer.invoke('reindex-graph', name),
  stopOwner: (owner) => ipcRenderer.invoke('stop-owner', owner),
  killOwnedProcess: (owner, pid, force) => ipcRenderer.invoke('kill-owned-process', owner, pid, force),
  forceStopOwner: (owner) => ipcRenderer.invoke('force-stop-owner', owner),
  // The Task Manager and Stats in a window of their own ('task-manager', 'stats'),
  // and whether the window a page runs in stays above the others.
  openToolWindow: (kind) => ipcRenderer.invoke('open-tool-window', kind),
  zoomPage: (step) => ipcRenderer.send('zoom-page', step),
  // The sidebar in a window of its own (sidebar-window.js).
  closeSidebarWindow: () => ipcRenderer.invoke('sidebar-window-close'),
  focusSidebarWindow: () => ipcRenderer.invoke('sidebar-window-focus'),
  revealMainFromSidebar: (takeFocus) => ipcRenderer.invoke('sidebar-window-reveal-main', !!takeFocus),
  getSidebarWindowOnTop: () => ipcRenderer.invoke('sidebar-window-get-on-top'),
  setSidebarWindowOnTop: (onTop) => ipcRenderer.invoke('sidebar-window-set-on-top', !!onTop),
  onSidebarWindowCloseRequested: (callback) => {
    ipcRenderer.on('sidebar-window-close-requested', () => callback());
  },
  // A project's tab in a window of its own, and what that window asks the main window to do.
  openProjectWindow: (projectId, tab, show) => ipcRenderer.invoke('open-project-window', projectId, tab, show),
  focusProjectWindow: (projectId, tab) => ipcRenderer.invoke('focus-project-window', projectId, tab),
  switchProjectWindowTab: (tab) => ipcRenderer.invoke('switch-project-window-tab', tab),
  openGitCompareWindow: (projectId, repoPath, hashes, labels, subjects) => ipcRenderer.invoke('open-git-compare-window', projectId, repoPath, hashes, labels, subjects),
  openGitFileWindow: (projectId, repoPath, file) => ipcRenderer.invoke('open-git-file-window', projectId, repoPath, file),
  openGitChangesWindow: (projectId, repoPath) => ipcRenderer.invoke('open-git-changes-window', projectId, repoPath),
  runInMainWindow: (name, args) => ipcRenderer.invoke('project-window-run', name, args),
  onProjectWindowRun: (callback) => {
    ipcRenderer.on('project-window-run', (_event, name, args, windowId) => callback(name, args, windowId));
  },
  // A start the main window ran for this window, and could not do: the window hears why (src/main/ipc/windows.ts).
  relayedStartFailed: (windowId, startId, error) => ipcRenderer.invoke('relayed-start-failed', windowId, startId, error),
  onRelayedStartFailed: (callback) => {
    ipcRenderer.on('relayed-start-failed', (_event, startId, error) => callback(startId, error));
  },
  // A session in a window of its own (session-windows.js). ownerKind is 'main',
  // 'window' or 'returning' (its window closed: the main window takes it back);
  // `mine` says whether the window that hears it shows the session now.
  openSessionWindow: (sessionId) => ipcRenderer.invoke('open-session-window', sessionId),
  focusSessionWindow: (sessionId) => ipcRenderer.invoke('focus-session-window', sessionId),
  closeSessionWindow: (sessionId) => ipcRenderer.invoke('close-session-window', sessionId),
  onSessionOwnerChanged: (callback) => {
    ipcRenderer.on('session-owner-changed', (_event, sessionId, ownerKind, mine) => callback(sessionId, ownerKind, mine));
  },
  sessionWindowRun: (name, args) => ipcRenderer.invoke('session-window-run', name, args),
  onSessionWindowRun: (callback) => {
    ipcRenderer.on('session-window-run', (_event, name, args, windowId) => callback(name, args, windowId));
  },
  moveSessionToWindow: (sessionId, windowId, relayId) => ipcRenderer.invoke('move-session-to-window', sessionId, windowId, relayId),
  onMoveSessionToWindow: (callback) => {
    ipcRenderer.on('move-session-to-window', (_event, sessionId, relayId) => callback(sessionId, relayId));
  },
  setSessionWindowViewing: (sessionId) => ipcRenderer.send('session-window-viewing', sessionId),
  // The end of a reattach's replay, after its terminal-data (public/session-window.js).
  onTerminalReplayed: (callback) => {
    ipcRenderer.on('terminal-replayed', (_event, sessionId) => callback(sessionId));
  },
  getWindowOnTop: () => ipcRenderer.invoke('get-window-on-top'),
  setWindowOnTop: (onTop) => ipcRenderer.invoke('set-window-on-top', onTop),
  openInMainWindow: (owner) => ipcRenderer.invoke('task-manager-open-owner', owner),
  onTaskManagerOpenOwner: (callback) => {
    ipcRenderer.on('task-manager-open-owner', (_event, owner) => callback(owner));
  },
  getTerminalEngine: () => ipcRenderer.invoke('get-terminal-engine'),
  toggleStar: (id) => ipcRenderer.invoke('toggle-star', id),
  setPinnedOrder: (sessionIds) => ipcRenderer.invoke('set-pinned-order', sessionIds),
  renameSession: (id, name) => ipcRenderer.invoke('rename-session', id, name),
  archiveSession: (id, archived) => ipcRenderer.invoke('archive-session', id, archived),
  openTerminal: (id, projectPath, isNew, sessionOptions) => ipcRenderer.invoke('open-terminal', id, projectPath, isNew, sessionOptions),
  // What a new session was started with, kept by main until it has a transcript (src/main/app/session-launches.ts).
  getSessionLaunch: (sessionId) => ipcRenderer.invoke('get-session-launch', sessionId),
  forgetSessionLaunch: (sessionId) => ipcRenderer.invoke('forget-session-launch', sessionId),
  search: (type, query, titleOnly) => ipcRenderer.invoke('search', type, query, titleOnly),
  searchSessionIds: (query, sessionIds) => ipcRenderer.invoke('search-session-ids', query, sessionIds),
  findSessions: (query, options) => ipcRenderer.invoke('find-sessions', query, options),
  searchSessions: (query, options) => ipcRenderer.invoke('search-sessions', query, options),
  getSessionPreviews: (sessionIds) => ipcRenderer.invoke('get-session-previews', sessionIds),
  readSessionJsonl: (sessionId) => ipcRenderer.invoke('read-session-jsonl', sessionId),
  getSessionLastMessage: (sessionId) => ipcRenderer.invoke('get-session-last-message', sessionId),
  readSessionEntries: (sessionId, cursor) => ipcRenderer.invoke('read-session-entries', sessionId, cursor),
  readSessionEnd: (sessionId, count) => ipcRenderer.invoke('read-session-end', sessionId, count),
  readSessionPlace: (sessionId, cursor, shown, messages) => ipcRenderer.invoke('read-session-place', sessionId, cursor, shown, messages),
  readSessionTail: (sessionId, count) => ipcRenderer.invoke('read-session-tail', sessionId, count),
  getGenUi: (id) => ipcRenderer.invoke('get-gen-ui', id),
  readSessionBefore: (sessionId, before, count) => ipcRenderer.invoke('read-session-before', sessionId, before, count),
  getSquadStory: (sessionId) => ipcRenderer.invoke('get-squad-story', sessionId),
  startSquad: (request) => ipcRenderer.invoke('start-squad', request),
  getSessionStates: () => ipcRenderer.invoke('get-session-states'),
  getSessionOwners: () => ipcRenderer.invoke('get-session-owners'),
  // Remote access (the mobile companion app)
  remoteAccessStatus: () => ipcRenderer.invoke('remote-access-status'),
  setRemoteAccessEnabled: (enabled) => ipcRenderer.invoke('remote-access-set-enabled', enabled),
  setRemoteAccessPort: (port) => ipcRenderer.invoke('remote-access-set-port', port),
  startRemotePairing: (asLink) => ipcRenderer.invoke('remote-access-start-pairing', asLink),
  setupRemoteTunnel: (provider, params) => ipcRenderer.invoke('remote-tunnel-setup', provider, params),
  removeRemoteTunnel: (provider, params) => ipcRenderer.invoke('remote-tunnel-remove', provider, params),
  cancelRemotePairing: () => ipcRenderer.invoke('remote-access-cancel-pairing'),
  listRemoteDevices: () => ipcRenderer.invoke('remote-access-list-devices'),
  revokeRemoteDevice: (id) => ipcRenderer.invoke('remote-access-revoke-device', id),
  getScreenPhones: () => ipcRenderer.invoke('get-screen-phones'),
  removeScreenPhone: (id) => ipcRenderer.invoke('remove-screen-phone', id),

  // Settings
  getSetting: (key) => ipcRenderer.invoke('get-setting', key),
  setSetting: (key, value) => ipcRenderer.invoke('set-setting', key, value),
  // One field saved at a time: ({ ok: true, settings } | { ok: false, error }).
  patchSetting: (key, patch) => ipcRenderer.invoke('patch-setting', key, patch),
  saveSidebarWidth: (width) => ipcRenderer.invoke('save-sidebar-width', width),
  onGlobalSettingsChanged: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('global-settings-changed', handler);
    return () => ipcRenderer.removeListener('global-settings-changed', handler);
  },
  deleteSetting: (key) => ipcRenderer.invoke('delete-setting', key),
  getEffectiveSettings: (projectPath) => ipcRenderer.invoke('get-effective-settings', projectPath),
  getShellProfiles: () => ipcRenderer.invoke('get-shell-profiles'),

  // Project/worktree tasks
  listProjectTasks: (projectPath) => ipcRenderer.invoke('list-project-tasks', projectPath),
  listTasksForProjects: (projectPaths) => ipcRenderer.invoke('list-tasks-for-projects', projectPaths),
  getTaskRun: (projectPath, label) => ipcRenderer.invoke('get-task-run', projectPath, label),
  startTask: (projectPath, label) => ipcRenderer.invoke('start-task', projectPath, label),
  stopTask: (projectPath, label, startedAt) => ipcRenderer.invoke('stop-task', projectPath, label, startedAt),
  stopAllTasks: (projectPath) => ipcRenderer.invoke('stop-all-tasks', projectPath),
  restartTask: (projectPath, label, startedAt) => ipcRenderer.invoke('restart-task', projectPath, label, startedAt),

  browseFolder: (lastAdded) => ipcRenderer.invoke('browse-folder', lastAdded),
  browseFolders: (lastAdded) => ipcRenderer.invoke('browse-folders', lastAdded),
  addProject: (projectPath) => ipcRenderer.invoke('add-project', projectPath),
  removeProject: (projectPath) => ipcRenderer.invoke('remove-project', projectPath),

  // Projects (a piece of work with a folder on disk; see projects.js)
  getProjectTree: (showArchived) => ipcRenderer.invoke('get-project-tree', showArchived),
  createProject: (spec) => ipcRenderer.invoke('create-project', spec),
  updateProject: (id, patch) => ipcRenderer.invoke('update-project', id, patch),
  setStarredOrder: (ids) => ipcRenderer.invoke('set-starred-order', ids),
  setProjectIcon: (id, png) => ipcRenderer.invoke('set-project-icon', id, png),
  deleteProject: (id) => ipcRenderer.invoke('delete-project', id),
  attachProjectFolder: (id, spec) => ipcRenderer.invoke('attach-project-folder', id, spec),
  detachProjectFolder: (id, folderPath, opts) => ipcRenderer.invoke('detach-project-folder', id, folderPath, opts),
  setSessionAssignment: (sessionId, projectId, trackId) => ipcRenderer.invoke('set-session-assignment', sessionId, projectId, trackId),
  getProjectsRoot: () => ipcRenderer.invoke('get-projects-root'),
  getProjectGitStatus: (id, opts) => ipcRenderer.invoke('get-project-git-status', id, opts),
  getProjectVcs: (id) => ipcRenderer.invoke('get-project-vcs', id),
  getProjectForges: (id, opts) => ipcRenderer.invoke('get-project-forges', id, opts),
  getProjectGitInfo: (id) => ipcRenderer.invoke('get-project-git-info', id),
  initProjectFolderGit: (id) => ipcRenderer.invoke('init-project-folder-git', id),
  getProjectGitDiff: (id, folderPath, filePath, side) => ipcRenderer.invoke('get-project-git-diff', id, folderPath, filePath, side),
  stageProjectGitFiles: (id, folderPath, paths, stage) => ipcRenderer.invoke('stage-project-git-files', id, folderPath, paths, stage),
  getProjectGitCommitMessage: (id, folderPath) => ipcRenderer.invoke('get-project-git-commit-message', id, folderPath),
  stageProjectGitLines: (id, folderPath, filePath, side, diffId, lines) => ipcRenderer.invoke('stage-project-git-lines', id, folderPath, filePath, side, diffId, lines),
  discardProjectGitFiles: (id, folderPath, paths) => ipcRenderer.invoke('discard-project-git-files', id, folderPath, paths),
  ignoreProjectGitPaths: (id, folderPath, paths, untrack, folders) => ipcRenderer.invoke('ignore-project-git-paths', id, folderPath, paths, untrack, folders),
  readProjectGitEditFile: (id, folderPath, filePath) => ipcRenderer.invoke('read-project-git-edit-file', id, folderPath, filePath),
  saveProjectGitEditFile: (id, folderPath, filePath, content, version, eolChosen) => ipcRenderer.invoke('save-project-git-edit-file', id, folderPath, filePath, content, version, eolChosen),
  getFolderGitStatus: (folderPath) => ipcRenderer.invoke('get-folder-git-status', folderPath),
  getFolderRepoUrl: (folderPath) => ipcRenderer.invoke('get-folder-repo-url', folderPath),
  findFolderRepositories: (folderPath) => ipcRenderer.invoke('find-folder-repositories', folderPath),

  // Git Graph tab
  getProjectGitGraph: (id, folderPath, opts) => ipcRenderer.invoke('get-project-git-graph', id, folderPath, opts),
  getGitGraphCommitDetail: (id, folderPath, hash) => ipcRenderer.invoke('get-git-graph-commit-detail', id, folderPath, hash),
  getGitGraphCompareDetail: (id, folderPath, fromHash, toHash) => ipcRenderer.invoke('get-git-graph-compare-detail', id, folderPath, fromHash, toHash),
  getGitGraphFileAtRevision: (id, folderPath, rev, filePath) => ipcRenderer.invoke('get-git-graph-file-at-revision', id, folderPath, rev, filePath),
  getGitGraphFileDiffBetween: (id, folderPath, fromRev, toRevOrNull, filePath) => ipcRenderer.invoke('get-git-graph-file-diff-between', id, folderPath, fromRev, toRevOrNull, filePath),
  getGitGraphRepoConfig: (id, folderPath) => ipcRenderer.invoke('get-git-graph-repo-config', id, folderPath),
  setGitGraphRepoConfig: (id, folderPath, patch) => ipcRenderer.invoke('set-git-graph-repo-config', id, folderPath, patch),
  trustGitGraphRepoConfig: (id, folderPath, trusted) => ipcRenderer.invoke('trust-git-graph-repo-config', id, folderPath, trusted),
  exportGitGraphRepoConfig: (id, folderPath) => ipcRenderer.invoke('export-git-graph-repo-config', id, folderPath),
  getGitGraphUserDetails: (id, folderPath) => ipcRenderer.invoke('get-git-graph-user-details', id, folderPath),
  getGitGraphGlobalPreferences: () => ipcRenderer.invoke('get-git-graph-global-preferences'),
  setGitGraphGlobalPreferences: (patch) => ipcRenderer.invoke('set-git-graph-global-preferences', patch),
  getGitGraphRemotes: (id, folderPath) => ipcRenderer.invoke('get-git-graph-remotes', id, folderPath),
  getGitGraphTagDetails: (id, folderPath, tagName) => ipcRenderer.invoke('get-git-graph-tag-details', id, folderPath, tagName),
  getGitGraphAvatarUrl: (id, folderPath, email) => ipcRenderer.invoke('get-git-graph-avatar-url', id, folderPath, email),
  clearGitGraphAvatarCache: () => ipcRenderer.invoke('clear-git-graph-avatar-cache'),
  runGitGraphAction: (id, folderPath, actionId, params) => ipcRenderer.invoke('run-git-graph-action', id, folderPath, actionId, params),
  cancelGitGraphAction: (id, folderPath, actionId) => ipcRenderer.invoke('cancel-git-graph-action', id, folderPath, actionId),
  saveGitGraphArchive: (id, folderPath, opts) => ipcRenderer.invoke('save-git-graph-archive', id, folderPath, opts),
  confirmGitGraphAvatarsGitLabHost: (id, folderPath, host) => ipcRenderer.invoke('confirm-git-graph-avatars-gitlab-host', id, folderPath, host),
  onGitGraphRepoChanged: (callback) => {
    ipcRenderer.on('git-graph-repo-changed', (_event, folderPath, info) => callback(folderPath, info));
  },
  onGitGraphActionProgress: (callback) => {
    ipcRenderer.on('git-graph-action-progress', (_event, payload) => callback(payload));
  },
  // Pull Requests tab (pull-requests.js)
  getIssues: (id, folderPath, opts) => ipcRenderer.invoke('get-issues', id, folderPath, opts),
  getIssue: (id, folderPath, opts) => ipcRenderer.invoke('get-issue', id, folderPath, opts),
  getIssueCandidates: (id, folderPath, opts) => ipcRenderer.invoke('get-issue-candidates', id, folderPath, opts),
  getIssueTemplates: (id, folderPath, opts) => ipcRenderer.invoke('get-issue-templates', id, folderPath, opts),
  editIssue: (id, folderPath, params) => ipcRenderer.invoke('edit-issue', id, folderPath, params),
  getPullRequests: (id, folderPath, opts) => ipcRenderer.invoke('get-pull-requests', id, folderPath, opts),
  getPullRequestsPage: (id, folderPath, opts) => ipcRenderer.invoke('get-pull-requests-page', id, folderPath, opts),
  getPullRequestFiles: (id, folderPath, opts) => ipcRenderer.invoke('get-pull-request-files', id, folderPath, opts),
  getPullRequestFileDiff: (id, folderPath, opts) => ipcRenderer.invoke('get-pull-request-file-diff', id, folderPath, opts),
  runPullRequestAction: (id, folderPath, params) => ipcRenderer.invoke('run-pull-request-action', id, folderPath, params),
  getPullRequestConversation: (id, folderPath, opts) => ipcRenderer.invoke('get-pull-request-conversation', id, folderPath, opts),
  getPullRequestCommits: (id, folderPath, opts) => ipcRenderer.invoke('get-pull-request-commits', id, folderPath, opts),
  getPullRequestCommitFiles: (id, folderPath, opts) => ipcRenderer.invoke('get-pull-request-commit-files', id, folderPath, opts),
  getPullRequestChecks: (id, folderPath, opts) => ipcRenderer.invoke('get-pull-request-checks', id, folderPath, opts),
  getPullRequestJobLog: (id, folderPath, opts) => ipcRenderer.invoke('get-pull-request-job-log', id, folderPath, opts),
  getPullRequestViewed: (id, folderPath, opts) => ipcRenderer.invoke('get-pull-request-viewed', id, folderPath, opts),
  getPullRequestBranches: (id, folderPath, opts) => ipcRenderer.invoke('get-pull-request-branches', id, folderPath, opts),
  getPullRequestCandidates: (id, folderPath, opts) => ipcRenderer.invoke('get-pull-request-candidates', id, folderPath, opts),
  renderPullRequestMarkdown: (id, folderPath, opts) => ipcRenderer.invoke('render-pull-request-markdown', id, folderPath, opts),
  getPullRequestTexts: (id, folderPath, opts) => ipcRenderer.invoke('get-pull-request-texts', id, folderPath, opts),
  getOverlappingPulls: (id, folderPath, opts) => ipcRenderer.invoke('get-overlapping-pulls', id, folderPath, opts),
  getPullConflicts: (id, folderPath, opts) => ipcRenderer.invoke('get-pull-conflicts', id, folderPath, opts),
  resolvePullConflicts: (id, folderPath, opts) => ipcRenderer.invoke('resolve-pull-conflicts', id, folderPath, opts),
  editPullRequest: (id, folderPath, params) => ipcRenderer.invoke('edit-pull-request', id, folderPath, params),
  // Actions tab (actions.js)
  getActionsWorkflows: (id, folderPath, opts) => ipcRenderer.invoke('get-actions-workflows', id, folderPath, opts),
  getActionsRuns: (id, folderPath, opts) => ipcRenderer.invoke('get-actions-runs', id, folderPath, opts),
  getActionsRun: (id, folderPath, opts) => ipcRenderer.invoke('get-actions-run', id, folderPath, opts),
  getActionsJob: (id, folderPath, opts) => ipcRenderer.invoke('get-actions-job', id, folderPath, opts),
  getActionsStepLog: (id, folderPath, opts) => ipcRenderer.invoke('get-actions-step-log', id, folderPath, opts),
  getActionsJobLog: (id, folderPath, opts) => ipcRenderer.invoke('get-actions-job-log', id, folderPath, opts),
  getActionsWorkflowFile: (id, folderPath, opts) => ipcRenderer.invoke('get-actions-workflow-file', id, folderPath, opts),
  getActionsDispatchForm: (id, folderPath, opts) => ipcRenderer.invoke('get-actions-dispatch-form', id, folderPath, opts),
  getActionsRefs: (id, folderPath, opts) => ipcRenderer.invoke('get-actions-refs', id, folderPath, opts),
  getActionsCaches: (id, folderPath, opts) => ipcRenderer.invoke('get-actions-caches', id, folderPath, opts),
  getActionsRunners: (id, folderPath, opts) => ipcRenderer.invoke('get-actions-runners', id, folderPath, opts),
  getActionsPending: (id, folderPath, opts) => ipcRenderer.invoke('get-actions-pending', id, folderPath, opts),
  getActionsDeployments: (id, folderPath, opts) => ipcRenderer.invoke('get-actions-deployments', id, folderPath, opts),
  editActions: (id, folderPath, params) => ipcRenderer.invoke('edit-actions', id, folderPath, params),
  saveActionsArtifact: (id, folderPath, opts) => ipcRenderer.invoke('save-actions-artifact', id, folderPath, opts),
  saveActionsLog: (id, folderPath, opts) => ipcRenderer.invoke('save-actions-log', id, folderPath, opts),
  listEnvFiles: (folderPath) => ipcRenderer.invoke('list-env-files', folderPath),
  saveProjectBrief: (id, content, read) => ipcRenderer.invoke('save-project-brief', id, content, read),
  createProjectFile: (id, name, content) => ipcRenderer.invoke('create-project-file', id, name, content),
  projectEnvFiles: (id) => ipcRenderer.invoke('project-env-files', id),
  createProjectEnvFile: (id, folderPath) => ipcRenderer.invoke('create-project-env-file', id, folderPath),
  excludeProjectEnvFile: (id, folderPath) => ipcRenderer.invoke('exclude-project-env-file', id, folderPath),
  addProjectFiles: (id, sourcePaths) => ipcRenderer.invoke('add-project-files', id, sourcePaths),
  getProjectPlan: (id, opts) => ipcRenderer.invoke('get-project-plan', id, opts),
  setPlanItem: (id, kind, line, done, expected) => ipcRenderer.invoke('set-plan-item', id, kind, line, done, expected),
  appendPlanItem: (id, kind, text) => ipcRenderer.invoke('append-plan-item', id, kind, text),
  editPlanItem: (id, kind, line, text, expected) => ipcRenderer.invoke('edit-plan-item', id, kind, line, text, expected),
  adoptPlan: (id, filename, opts) => ipcRenderer.invoke('adopt-plan', id, filename, opts),
  applyPlanOps: (id, ops) => ipcRenderer.invoke('apply-plan-ops', id, ops),
  exportPlanFiles: (id) => ipcRenderer.invoke('export-plan-files', id),
  openPlanBackup: (id) => ipcRenderer.invoke('open-plan-backup', id),
  retryPlanMigration: (id) => ipcRenderer.invoke('retry-plan-migration', id),
  listTemplates: () => ipcRenderer.invoke('list-templates'),
  // Node Knowledge tab (knowledge.js, codebase-memory-mcp)
  getKnowledgeStatus: (id) => ipcRenderer.invoke('get-knowledge-status', id),
  setKnowledgeSettings: (id, patch) => ipcRenderer.invoke('set-knowledge-settings', id, patch),
  knowledgeQuery: (id, folder, tool, args) => ipcRenderer.invoke('knowledge-query', id, folder, tool, args),
  knowledgeCompare: (id, base, target, opts) => ipcRenderer.invoke('knowledge-compare', id, base, target, opts),
  knowledgePrompt: (id, folder, name, args) => ipcRenderer.invoke('knowledge-prompt', id, folder, name, args),
  knowledgeIndex: (id, folder, opts) => ipcRenderer.invoke('knowledge-index', id, folder, opts),
  knowledgeIndexAll: (id, opts) => ipcRenderer.invoke('knowledge-index-all', id, opts),
  knowledgeLinkCrossRepo: (id) => ipcRenderer.invoke('knowledge-link-cross-repo', id),
  knowledgeDeleteIndex: (id, folder) => ipcRenderer.invoke('knowledge-delete-index', id, folder),
  knowledgeModules: (id, folder) => ipcRenderer.invoke('knowledge-modules', id, folder),
  knowledgeDeleteInnerGraph: (id, folder, name) => ipcRenderer.invoke('knowledge-delete-inner-graph', id, folder, name),
  knowledgeAdr: (id, folder, opts) => ipcRenderer.invoke('knowledge-adr', id, folder, opts),
  knowledgeIngestTraces: (id, folder, opts) => ipcRenderer.invoke('knowledge-ingest-traces', id, folder, opts),
  knowledgeImportTracesFile: (id, folder, label) => ipcRenderer.invoke('knowledge-import-traces-file', id, folder, label),
  getKnowledgeConfig: () => ipcRenderer.invoke('get-knowledge-config'),
  setKnowledgeConfig: (key, value) => ipcRenderer.invoke('set-knowledge-config', key, value),
  getKnowledgeGlobal: () => ipcRenderer.invoke('get-knowledge-global'),
  setKnowledgeGlobal: (patch) => ipcRenderer.invoke('set-knowledge-global', patch),
  knowledgePickBinary: () => ipcRenderer.invoke('knowledge-pick-binary'),
  knowledgeLens: (id, folder, workspace) => ipcRenderer.invoke('knowledge-lens', id, folder, workspace),
  knowledgeDownloadBinary: () => ipcRenderer.invoke('knowledge-download-binary'),
  knowledgeRestart: () => ipcRenderer.invoke('knowledge-restart'),
  getKnowledgeBinary: () => ipcRenderer.invoke('get-knowledge-binary'),
  knowledgeInstallAgents: (opts) => ipcRenderer.invoke('knowledge-install-agents', opts),
  onKnowledgeChanged: (callback) => {
    const handler = (_event, payload) => callback(payload || {});
    ipcRenderer.on('knowledge-changed', handler);
    return () => ipcRenderer.removeListener('knowledge-changed', handler);
  },
  // Worktrees tab (worktrees.js)
  getProjectWorktrees: (id) => ipcRenderer.invoke('get-project-worktrees', id),
  getWorktreeSettings: (id) => ipcRenderer.invoke('get-worktree-settings', id),
  setWorktreeSettings: (id, patch) => ipcRenderer.invoke('set-worktree-settings', id, patch),
  listWorktreeBranches: (id, repoPath) => ipcRenderer.invoke('list-worktree-branches', id, repoPath),
  suggestWorktreePath: (id, repoPath, ref) => ipcRenderer.invoke('suggest-worktree-path', id, repoPath, ref),
  createWorktree: (id, spec) => ipcRenderer.invoke('worktree-create', id, spec),
  runWorktreePostCreate: (id, worktreePath) => ipcRenderer.invoke('worktree-run-post-create', id, worktreePath),
  removeWorktree: (id, worktreePath, opts) => ipcRenderer.invoke('worktree-remove', id, worktreePath, opts),
  deleteWorktreeBranch: (id, repoPath, branch, opts) => ipcRenderer.invoke('worktree-delete-branch', id, repoPath, branch, opts),
  getMergedWorktrees: (id, repoPath, base) => ipcRenderer.invoke('worktree-merged', id, repoPath, base),
  lockWorktree: (id, worktreePath, reason) => ipcRenderer.invoke('worktree-lock', id, worktreePath, reason),
  unlockWorktree: (id, worktreePath) => ipcRenderer.invoke('worktree-unlock', id, worktreePath),
  moveWorktree: (id, worktreePath, newPath) => ipcRenderer.invoke('worktree-move', id, worktreePath, newPath),
  repairWorktrees: (id, repoPath, paths) => ipcRenderer.invoke('worktree-repair', id, repoPath, paths),
  previewWorktreePrune: (id, repoPath) => ipcRenderer.invoke('worktree-prune-preview', id, repoPath),
  pruneWorktrees: (id, repoPath, opts) => ipcRenderer.invoke('worktree-prune', id, repoPath, opts),
  attachWorktreeToProject: (id, worktreePath) => ipcRenderer.invoke('worktree-attach', id, worktreePath),
  detachWorktreeFromProject: (id, worktreePath) => ipcRenderer.invoke('worktree-detach', id, worktreePath),
  getWorktreeChanges: (id, worktreePath) => ipcRenderer.invoke('worktree-changes', id, worktreePath),
  getWorktreeFileDiff: (id, worktreePath, filePath) => ipcRenderer.invoke('worktree-file-diff', id, worktreePath, filePath),
  onProjectPlanChanged: (callback) => {
    ipcRenderer.on('project-plan-changed', (_event, projectId) => callback(projectId));
  },
  onProjectPlanStraggler: (callback) => {
    ipcRenderer.on('project-plan-straggler', (_event, projectId, info) => callback(projectId, info));
  },
  onProjectNoteChanged: (callback) => {
    ipcRenderer.on('project-note-changed', (_event, projectId, hasNote) => callback(projectId, hasNote));
  },
  listSchedules: () => ipcRenderer.invoke('list-schedules'),
  createSchedule: (spec) => ipcRenderer.invoke('create-schedule', spec),
  updateSchedule: (id, patch) => ipcRenderer.invoke('update-schedule', id, patch),
  deleteSchedule: (id) => ipcRenderer.invoke('delete-schedule', id),
  resolveScheduleLaunch: (id) => ipcRenderer.invoke('resolve-schedule-launch', id),
  getScheduleContext: (spec) => ipcRenderer.invoke('get-schedule-context', spec),
  testScheduleCheck: (spec) => ipcRenderer.invoke('test-schedule-check', spec),
  onScheduleDue: (callback) => {
    ipcRenderer.on('schedule-due', (_event, launch) => callback(launch));
  },
  createTrack: (projectId, spec) => ipcRenderer.invoke('create-track', projectId, spec),
  updateTrack: (id, patch) => ipcRenderer.invoke('update-track', id, patch),
  deleteTrack: (id, options) => ipcRenderer.invoke('delete-track', id, options),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  openPath: (target) => ipcRenderer.invoke('open-path', target),
  revealFile: (filePath) => ipcRenderer.invoke('reveal-file', filePath),
  reportPageError: (entry) => ipcRenderer.send('page-error', entry),
  writeClipboard: (text) => ipcRenderer.invoke('clipboard-write-text', text),
  // A pull request's page on GitHub in a window of its own (main.js openWebWindow).
  openWebWindow: (url, title) => ipcRenderer.invoke('open-web-window', url, title),
  // The terminal's Commands palette for one session, in a window of its own (main.js openCommandsWindow).
  openCommandsWindow: (info) => ipcRenderer.invoke('open-commands-window', info),
  insertInChat: (sessionId, text, kind) => ipcRenderer.invoke('insert-in-chat', sessionId, text, kind),
  answerChatInsert: (id, taken) => ipcRenderer.invoke('chat-insert-done', id, taken),
  onChatInsertRequest: (callback) => {
    ipcRenderer.on('chat-insert-request', (_event, request) => callback(request));
  },

  // Send (fire-and-forget)
  sendInput: (id, data) => ipcRenderer.send('terminal-input', id, data),
  savePastedAttachment: (sessionId, name, bytes) => ipcRenderer.invoke('save-pasted-attachment', sessionId, name, bytes),
  resizeTerminal: (id, cols, rows) => ipcRenderer.send('terminal-resize', id, cols, rows),
  closeTerminal: (id) => ipcRenderer.send('close-terminal', id),
  sendTaskInput: (projectPath, label, data) => ipcRenderer.send('task-input', projectPath, label, data),
  resizeTask: (projectPath, label, cols, rows) => ipcRenderer.send('task-resize', projectPath, label, cols, rows),

  // Listeners (main → renderer)
  onTerminalData: (callback) => {
    ipcRenderer.on('terminal-data', (_event, sessionId, data) => callback(sessionId, data));
  },
  onSessionDetected: (callback) => {
    ipcRenderer.on('session-detected', (_event, tempId, realId) => callback(tempId, realId));
  },
  onHarnessesChanged: (callback) => {
    ipcRenderer.on('harnesses-changed', () => callback());
  },
  onProcessExited: (callback) => {
    ipcRenderer.on('process-exited', (_event, sessionId, exitCode, signal, userStopped) =>
      callback(sessionId, exitCode, signal, userStopped));
  },
  onTerminalNotification: (callback) => {
    ipcRenderer.on('terminal-notification', (_event, sessionId, message, kind) => callback(sessionId, message, kind));
  },
  onCliBusyState: (callback) => {
    ipcRenderer.on('cli-busy-state', (_event, sessionId, busy) => callback(sessionId, busy));
  },  onCliSubagentState: (callback) => {
    ipcRenderer.on('cli-subagent-state', (_event, sessionId, running) => callback(sessionId, running));
  },
  onSessionContext: (callback) => {
    ipcRenderer.on('session-context', (_event, sessionId, context) => callback(sessionId, context));
  },
  onSessionQuiet: (callback) => {
    ipcRenderer.on('session-quiet', (_event, sessionId, quiet) => callback(sessionId, quiet));
  },
  onSessionAwaiting: (callback) => {
    ipcRenderer.on('session-awaiting', (_event, sessionId, awaiting, background) => callback(sessionId, awaiting, background));
  },

  onSessionForked: (callback) => {
    ipcRenderer.on('session-forked', (_event, oldId, newId) => callback(oldId, newId));
  },
  onProjectsChanged: (callback) => {
    ipcRenderer.on('projects-changed', (_e, reason) => callback(reason || 'project'));
  },
  onRemoteAccessStatus: (callback) => {
    ipcRenderer.on('remote-access-status', (_event, status) => callback(status));
  },
  // Seen elsewhere, and marks shared with paired phones (session-notices.js)
  onWindowVisibility: (callback) => {
    ipcRenderer.on('window-visibility', (_event, visible) => callback(visible));
  },
  onRemoteViewing: (callback) => {
    ipcRenderer.on('remote-viewing', (_event, sessionIds) => callback(sessionIds));
  },
  onRemoteMarkRead: (callback) => {
    ipcRenderer.on('remote-mark-read', (_event, sessionId, read) => callback(sessionId, read));
  },
  publishSessionNotices: (notices) => ipcRenderer.send('session-notices', notices),
  // The session in front in the main window: its notifications are not needed.
  setFrontSession: (sessionId) => ipcRenderer.send('front-session', sessionId),
  // A session's notification was clicked.
  getNotifications: (box, before) => ipcRenderer.invoke('get-notifications', box, before),
  moveNotifications: (ids, to) => ipcRenderer.invoke('move-notifications', ids, to),
  moveAllNotifications: (from, to, upTo) => ipcRenderer.invoke('move-all-notifications', from, to, upTo),
  deleteNotifications: (ids) => ipcRenderer.invoke('delete-notifications', ids),
  deleteAllNotifications: (box, upTo) => ipcRenderer.invoke('delete-all-notifications', box, upTo),
  openNotification: (id) => ipcRenderer.invoke('open-notification', id),
  getOpenQuestions: () => ipcRenderer.invoke('get-open-questions'),
  dismissOpenQuestion: (callId) => ipcRenderer.invoke('dismiss-open-question', callId),
  getAskedPermission: (sessionId) => ipcRenderer.invoke('get-asked-permission', sessionId),
  answerPermission: (sessionId, callId, yes) => ipcRenderer.invoke('answer-permission', sessionId, callId, yes),
  openQuestionSession: (sessionId) => ipcRenderer.invoke('open-question-session', sessionId),
  getSendTargets: () => ipcRenderer.invoke('get-send-targets'),
  chooseFilesToSend: () => ipcRenderer.invoke('choose-files-to-send'),
  describeFilesToSend: (paths) => ipcRenderer.invoke('describe-files-to-send', paths),
  sendNotification: (outgoing) => ipcRenderer.invoke('send-notification', outgoing),
  saveSentFile: (id) => ipcRenderer.invoke('save-sent-file', id),
  onNotificationsChanged: (callback) => {
    ipcRenderer.on('notifications-changed', (_event, counts, own) => callback(counts, own));
  },
  onOpenSessionAlert: (callback) => {
    ipcRenderer.on('open-session-alert', (_event, sessionId) => callback(sessionId));
  },
  getAgentSetupChanges: (projectId) => ipcRenderer.invoke('get-agent-setup-changes', projectId),
  acceptAgentSetup: (projectId, hash) => ipcRenderer.invoke('accept-agent-setup', projectId, hash),
  onOpenAgentSetup: (callback) => {
    ipcRenderer.on('open-agent-setup', (_event, projectId) => callback(projectId));
  },
  onStatusUpdate: (callback) => {
    ipcRenderer.on('status-update', (_event, text, type) => callback(text, type));
  },
  onTaskOutput: (callback) => {
    ipcRenderer.on('task-output', (_event, projectPath, label, data) => callback(projectPath, label, data));
  },
  onTaskStateChanged: (callback) => {
    ipcRenderer.on('task-state-changed', (_event, run) => callback(run));
  },
  onProjectTasksChanged: (callback) => {
    ipcRenderer.on('project-tasks-changed', (_event, projectPath) => callback(projectPath));
  },

  // File drag-and-drop
  getPathForFile: (file) => webUtils.getPathForFile(file),

  // Platform
  platform: process.platform,

  // App version
  getAppVersion: () => ipcRenderer.invoke('get-app-version'),

  // Licences (license-documents.js): documents by id, never by path
  licenseDocuments: {
    list: () => ipcRenderer.invoke('license-documents-list'),
    read: (id) => ipcRenderer.invoke('license-documents-read', id),
    open: (id) => ipcRenderer.invoke('license-documents-open', id),
    onShow: (callback) => {
      ipcRenderer.on('show-licenses', () => callback());
    },
  },

  // Auto-updater
  getUpdaterState: () => ipcRenderer.invoke('updater-state'),
  updaterCheck: () => ipcRenderer.invoke('updater-check'),
  updaterDownload: () => ipcRenderer.invoke('updater-download'),
  updaterInstall: () => ipcRenderer.invoke('updater-install'),
  onUpdaterEvent: (callback) => {
    ipcRenderer.on('updater-event', (_event, state) => callback(state));
  },

  // MCP bridge (main → renderer)
  onMcpOpenDiff: (callback) => {
    ipcRenderer.on('mcp-open-diff', (_event, sessionId, diffId, data) => callback(sessionId, diffId, data));
  },
  onMcpOpenFile: (callback) => {
    ipcRenderer.on('mcp-open-file', (_event, sessionId, data) => callback(sessionId, data));
  },
  onMcpCloseAllDiffs: (callback) => {
    ipcRenderer.on('mcp-close-all-diffs', (_event, sessionId) => callback(sessionId));
  },
  onMcpCloseTab: (callback) => {
    ipcRenderer.on('mcp-close-tab', (_event, sessionId, diffId) => callback(sessionId, diffId));
  },
  onMcpDiffResolved: (callback) => {
    ipcRenderer.on('mcp-diff-resolved', (_event, sessionId, diffId, action) => callback(sessionId, diffId, action));
  },

  // What sessions change and show with their tools
  getChangedSessions: () => ipcRenderer.invoke('get-changed-sessions'),
  getSessionChanges: (sessionId) => ipcRenderer.invoke('get-session-changes', sessionId),
  getConfirmations: () => ipcRenderer.invoke('get-confirmations'),
  answerConfirmation: (id, yes) => ipcRenderer.invoke('answer-confirmation', id, yes),
  confirmationInSight: (id, isInSight) => ipcRenderer.invoke('confirmation-in-sight', id, isInSight),
  onConfirmationsChanged: (callback) => {
    ipcRenderer.on('confirmations-changed', (_event, open) => callback(open));
  },
  undoSessionChange: (sessionId, changeId) => ipcRenderer.invoke('undo-session-change', sessionId, changeId),
  onSessionChangesChanged: (callback) => {
    ipcRenderer.on('session-changes-changed', (_event, sessionIds) => callback(sessionIds));
  },
  onOpenInApp: (callback) => {
    ipcRenderer.on('open-in-app', (_event, request) => callback(request));
  },

  // MCP bridge (renderer → main)
  // Resolves whether this answer was the one taken (the first answer wins).
  mcpDiffResponse: (sessionId, diffId, action, editedContent, eolChosen) =>
    ipcRenderer.invoke('mcp-diff-response', sessionId, diffId, action, editedContent, eolChosen),
  readFileForPanel: (filePath) => ipcRenderer.invoke('read-file-for-panel', filePath),
  getFileChangeBase: (filePath) => ipcRenderer.invoke('get-file-change-base', filePath),
  // The editor's language servers (lsp/manager.js): one session per window, folder and server.
  lspOpen: (filePath) => ipcRenderer.invoke('lsp-open', filePath),
  lspSend: (sessionId, message) => ipcRenderer.send('lsp-send', sessionId, message),
  lspClose: (sessionId) => ipcRenderer.invoke('lsp-close', sessionId),
  lspRestart: (sessionId) => ipcRenderer.invoke('lsp-restart', sessionId),
  onLspMessage: (callback) => {
    const handler = (_event, sessionId, message) => callback(sessionId, message);
    ipcRenderer.on('lsp-message', handler);
    return () => ipcRenderer.removeListener('lsp-message', handler);
  },
  onLspState: (callback) => {
    const handler = (_event, sessionId, state) => callback(sessionId, state);
    ipcRenderer.on('lsp-state', handler);
    return () => ipcRenderer.removeListener('lsp-state', handler);
  },
  lspProjectServers: (projectId) => ipcRenderer.invoke('lsp-project-servers', projectId),
  setProjectLspServer: (projectId, serverId, on) => ipcRenderer.invoke('set-project-lsp-server', projectId, serverId, on),
  lspDetect: (projectId) => ipcRenderer.invoke('lsp-detect', projectId),
  // The app's switch for every language server (Settings › Editor).
  getLanguageServers: () => ipcRenderer.invoke('get-language-servers'),
  setLanguageServers: (on) => ipcRenderer.invoke('set-language-servers', on),
  onLanguageServersChanged: (callback) => {
    const handler = (_event, on) => callback(on);
    ipcRenderer.on('language-servers-changed', handler);
    return () => ipcRenderer.removeListener('language-servers-changed', handler);
  },
  lspApplyEdits: (fileEdits, options) => ipcRenderer.invoke('lsp-apply-edits', fileEdits, options),
  editorFindDefinition: (filePath, word) => ipcRenderer.invoke('editor-find-definition', filePath, word),
  editorFindUsages: (filePath, at) => ipcRenderer.invoke('editor-find-usages', filePath, at),
  editorFindRelatives: (filePath, at, relation) => ipcRenderer.invoke('editor-find-relatives', filePath, at, relation),
  editorUsageCounts: (filePath) => ipcRenderer.invoke('editor-usage-counts', filePath),
  editorFormat: (request) => ipcRenderer.invoke('editor-format', request),
  openFileExternally: (filePath, projectRoot) => ipcRenderer.invoke('open-file-externally', filePath, projectRoot),
  shareFile: (filePath) => ipcRenderer.invoke('share-file', filePath),
  resolveTerminalFiles: (references, context) => ipcRenderer.invoke('resolve-terminal-files', references, context),
  resolveDocumentLink: (reference, fromFile) => ipcRenderer.invoke('resolve-document-link', reference, fromFile),
  // The command catalog of a session (command-catalog.js): which CLIs have one, and a session's.
  getCommandCatalogClis: () => ipcRenderer.invoke('get-command-catalog-clis'),
  getSkillUsage: (sessionId, runtime) => ipcRenderer.invoke('get-skill-usage', sessionId, runtime),
  getCommandCatalog: (sessionId, options) => ipcRenderer.invoke('get-command-catalog', sessionId, options),
  onCommandCatalogUpdated: (callback) => {
    ipcRenderer.on('command-catalog-updated', (_event, info) => callback(info));
  },
  // The installers of the Commands palette (src/main/installers): the list, its settings and the runs in the background.
  getShortcuts: () => ipcRenderer.invoke('get-shortcuts'),
  setShortcut: (id, keys, take) => ipcRenderer.invoke('set-shortcut', id, keys, take),
  resetShortcuts: () => ipcRenderer.invoke('reset-shortcuts'),
  pauseShortcuts: (on) => ipcRenderer.invoke('pause-shortcuts', on),
  onShortcutsChanged: (callback) => {
    const handler = (_event, changes) => callback(changes);
    ipcRenderer.on('shortcuts-changed', handler);
    return () => ipcRenderer.removeListener('shortcuts-changed', handler);
  },
  saveUntitledFile: (text) => ipcRenderer.invoke('save-untitled-file', text),
  openUntitledFile: () => ipcRenderer.send('open-untitled-file'),
  setUntitledDirty: (dirty) => ipcRenderer.send('set-untitled-dirty', dirty),
  onUntitledCloseAsked: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('untitled-close-asked', handler);
    return () => ipcRenderer.removeListener('untitled-close-asked', handler);
  },
  acknowledgeUntitledClose: () => ipcRenderer.send('ack-untitled-close'),
  answerUntitledClose: (goes) => ipcRenderer.send('answer-untitled-close', goes),
  onPlaceFolderAsked: (callback) => {
    const handler = (_event, id) => callback(id);
    ipcRenderer.on('place-folder-asked', handler);
    return () => ipcRenderer.removeListener('place-folder-asked', handler);
  },
  answerPlaceFolder: (id, folder, place) => ipcRenderer.send('answer-place-folder', id, folder, place),
  onAppCommandAsked: (callback) => {
    const handler = (_event, id, command) => callback(id, command);
    ipcRenderer.on('app-command-asked', handler);
    return () => ipcRenderer.removeListener('app-command-asked', handler);
  },
  answerAppCommand: (id, isDone) => ipcRenderer.send('answer-app-command', id, isDone),
  openVoiceWindow: () => ipcRenderer.invoke('open-voice-window'),
  getVoiceTurns: () => ipcRenderer.invoke('get-voice-turns'),
  sayToVoice: (text, startedAt) => ipcRenderer.invoke('say-to-voice', text, startedAt),
  pickForVoice: (turn, place) => ipcRenderer.invoke('pick-for-voice', turn, place),
  voiceListInSight: (turn, isInSight) => ipcRenderer.invoke('voice-list-in-sight', turn, isInSight),
  stopVoiceThinking: () => ipcRenderer.invoke('stop-voice-thinking'),
  getVoiceBoard: () => ipcRenderer.invoke('get-voice-board'),
  onVoiceBoardChanged: (callback) => {
    const handler = (_event, board) => callback(board);
    ipcRenderer.on('voice-board-changed', handler);
    return () => ipcRenderer.removeListener('voice-board-changed', handler);
  },
  voicePlanInSight: (exact, isInSight) => ipcRenderer.invoke('voice-plan-in-sight', exact, isInSight),
  approveVoicePlan: (exact, mode) => ipcRenderer.invoke('approve-voice-plan', exact, mode),
  actOnVoicePlan: (act) => ipcRenderer.invoke('act-on-voice-plan', act),
  getScreenControl: () => ipcRenderer.invoke('get-screen-control'),
  onScreenControlChanged: (callback) => {
    const handler = (_event, now) => callback(now);
    ipcRenderer.on('screen-control-changed', handler);
    return () => ipcRenderer.removeListener('screen-control-changed', handler);
  },
  askScreenControl: (what) => ipcRenderer.invoke('ask-screen-control', what),
  getVoiceThinkers: () => ipcRenderer.invoke('get-voice-thinkers'),
  onVoiceThinkersChanged: (callback) => {
    const handler = (_event, allowed) => callback(allowed);
    ipcRenderer.on('voice-thinkers-changed', handler);
    return () => ipcRenderer.removeListener('voice-thinkers-changed', handler);
  },
  disallowVoiceThinker: (provider) => ipcRenderer.invoke('disallow-voice-thinker', provider),
  getLocalModel: () => ipcRenderer.invoke('get-local-model'),
  downloadLocalModel: (name) => ipcRenderer.invoke('download-local-model', name),
  cancelLocalModelDownload: () => ipcRenderer.invoke('cancel-local-model-download'),
  tryLocalModel: () => ipcRenderer.invoke('try-local-model'),
  onLocalModelChanged: (callback) => {
    const handler = (_event, state) => callback(state);
    ipcRenderer.on('local-model-changed', handler);
    return () => ipcRenderer.removeListener('local-model-changed', handler);
  },
  onVoiceTurnsChanged: (callback) => {
    const handler = (_event, turns) => callback(turns);
    ipcRenderer.on('voice-turns-changed', handler);
    return () => ipcRenderer.removeListener('voice-turns-changed', handler);
  },
  getListening: () => ipcRenderer.invoke('get-listening'),
  onListeningChanged: (callback) => {
    const handler = (_event, now) => callback(now);
    ipcRenderer.on('listening-changed', handler);
    return () => ipcRenderer.removeListener('listening-changed', handler);
  },
  openVoiceCommand: () => ipcRenderer.invoke('open-voice-command'),
  closeMicrophone: () => ipcRenderer.invoke('close-microphone'),
  openDictation: (request) => ipcRenderer.invoke('open-dictation', request),
  endDictation: (id) => ipcRenderer.invoke('end-dictation', id),
  putDictated: (sessionId, text) => ipcRenderer.invoke('put-dictated', sessionId, text),
  onDictationHeard: (callback) => {
    const handler = (_event, event) => callback(event);
    ipcRenderer.on('dictation-heard', handler);
    return () => ipcRenderer.removeListener('dictation-heard', handler);
  },
  getMicrophoneWanted: () => ipcRenderer.invoke('get-microphone-wanted'),
  onMicrophoneWanted: (callback) => {
    const handler = (_event, wanted) => callback(wanted);
    ipcRenderer.on('microphone-wanted', handler);
    return () => ipcRenderer.removeListener('microphone-wanted', handler);
  },
  sendMicrophoneHeard: (samples) => ipcRenderer.send('microphone-heard', samples),
  sendMicrophoneLost: (why) => ipcRenderer.send('microphone-lost', why),
  sendMicrophoneDevicesChanged: () => ipcRenderer.send('microphone-devices-changed'),
  getSpeech: () => ipcRenderer.invoke('get-speech'),
  onSpeechChanged: (callback) => {
    const handler = (_event) => callback();
    ipcRenderer.on('speech-changed', handler);
    return () => ipcRenderer.removeListener('speech-changed', handler);
  },
  downloadSpeechEngine: (id) => ipcRenderer.invoke('download-speech-engine', id),
  cancelSpeechDownload: (id) => ipcRenderer.invoke('cancel-speech-download', id),
  deleteSpeechEngine: (id) => ipcRenderer.invoke('delete-speech-engine', id),
  getInstallers: () => ipcRenderer.invoke('get-installers'),
  saveInstaller: (id, fields) => ipcRenderer.invoke('save-installer', id, fields),
  deleteInstaller: (id) => ipcRenderer.invoke('delete-installer', id),
  restoreDefaultInstallers: () => ipcRenderer.invoke('restore-default-installers'),
  setInstallerSettings: (changes) => ipcRenderer.invoke('set-installer-settings', changes),
  importInstallers: () => ipcRenderer.invoke('import-installers'),
  exportInstallers: () => ipcRenderer.invoke('export-installers'),
  runInstaller: (id, from) => ipcRenderer.invoke('run-installer', id, from),
  cancelInstaller: (id) => ipcRenderer.invoke('cancel-installer', id),
  onInstallersChanged: (callback) => {
    ipcRenderer.on('installers-changed', (_event, state) => callback(state));
  },
  // The prompt improver (prompt-improver.js): rewrite a session's prompt with its CLI, and its settings.
  improvePrompt: (sessionId, prompt, options) => ipcRenderer.invoke('improve-prompt', sessionId, prompt, options),
  cancelPromptImprovement: (sessionId) => ipcRenderer.invoke('cancel-prompt-improvement', sessionId),
  getPromptImproverSettings: () => ipcRenderer.invoke('get-prompt-improver-settings'),
  setPromptImproverSettings: (changes) => ipcRenderer.invoke('set-prompt-improver-settings', changes),
  onPromptImproverSettingsChanged: (callback) => {
    ipcRenderer.on('prompt-improver-settings-changed', (_event, settings) => callback(settings));
  },
  // The Improve prompt window in a window of its own (prompt-improver-windows.js).
  openPromptImproverWindow: (state) => ipcRenderer.invoke('open-prompt-improver-window', state),
  getPromptImproverWindowState: (token) => ipcRenderer.invoke('get-prompt-improver-window-state', token),
  applyPromptImprovement: (request) => ipcRenderer.invoke('apply-prompt-improvement', request),
  onPromptImproverApplyRequest: (callback) => {
    ipcRenderer.on('prompt-improver-apply-request', (_event, request) => callback(request));
  },
  promptImproverApplied: (id, result) => ipcRenderer.send('prompt-improver-applied', id, result),
  listProjectDirectory: (projectPath, relativePath) => ipcRenderer.invoke('list-project-directory', projectPath, relativePath),
  readProjectFile: (projectPath, relativePath) => ipcRenderer.invoke('read-project-file', projectPath, relativePath),
  listProjectFileNames: (folders) => ipcRenderer.invoke('list-project-file-names', folders),
  searchProjectFiles: (root, options) => ipcRenderer.invoke('search-project-files', root, options),
  replaceInProjectFiles: (root, options) => ipcRenderer.invoke('replace-in-project-files', root, options),
  manageProjectEntry: (projectPath, relativePath, action, newName) => ipcRenderer.invoke('manage-project-entry', projectPath, relativePath, action, newName),
  trashProjectEntries: (projectPath, relativePaths) => ipcRenderer.invoke('trash-project-entries', projectPath, relativePaths),
  createProjectEntry: (projectPath, folderRelative, name, kind) => ipcRenderer.invoke('create-project-entry', projectPath, folderRelative, name, kind),
  duplicateProjectEntry: (projectPath, relativePath) => ipcRenderer.invoke('duplicate-project-entry', projectPath, relativePath),
  pasteProjectEntry: (sourcePath, sourceRelative, targetPath, targetRelative, mode) => ipcRenderer.invoke('paste-project-entry', sourcePath, sourceRelative, targetPath, targetRelative, mode),
  getFileTimeline: (projectPath, relativePath) => ipcRenderer.invoke('get-file-timeline', projectPath, relativePath),
  getFileTimelineDiff: (projectPath, relativePath, hash, repoPath, oldPath) => ipcRenderer.invoke('get-file-timeline-diff', projectPath, relativePath, hash, repoPath, oldPath),
  getFileAtCommit: (projectPath, relativePath, hash, repoPath) => ipcRenderer.invoke('get-file-at-commit', projectPath, relativePath, hash, repoPath),
  openFileWithApp: (filePath, projectRoot, appPath) => ipcRenderer.invoke('open-file-with-app', filePath, projectRoot, appPath),
  saveFileForPanel: (filePath, content, options) => ipcRenderer.invoke('save-file-for-panel', filePath, content, options),
  // 'save', 'discard' or 'cancel', for an editor with unsaved changes.
  confirmUnsavedChanges: (fileName) => ipcRenderer.invoke('confirm-unsaved-changes', fileName),
  // Unsaved edits, kept until saved or dropped (file-drafts.js). Synchronous:
  // a window that closes writes its last keys before it goes.
  getDraft: (filePath) => ipcRenderer.sendSync('draft-get', filePath),
  setDraft: (filePath, draft) => ipcRenderer.sendSync('draft-set', filePath, draft),
  removeDraft: (filePath, change) => ipcRenderer.sendSync('draft-remove', filePath, change),
  listDrafts: () => ipcRenderer.invoke('list-drafts'),
  onDraftChanged: (callback) => {
    ipcRenderer.on('draft-changed', (_event, change) => callback(change));
  },
  watchFile: (filePath) => ipcRenderer.invoke('watch-file', filePath),
  unwatchFile: (filePath) => ipcRenderer.invoke('unwatch-file', filePath),
  onFileChanged: (callback) => {
    ipcRenderer.on('file-changed', (_event, filePath) => callback(filePath));
  },
  getFactoryState: (projectId) => ipcRenderer.invoke('get-factory-state', projectId),
  getFactoryWorkItems: (projectId, source) => ipcRenderer.invoke('get-factory-work-items', projectId, source),
  factoryAction: (projectId, action) => ipcRenderer.invoke('factory-action', projectId, action),
  saveFactorySettings: (projectId, patch) => ipcRenderer.invoke('save-factory-settings', projectId, patch),
  readFactoryJobFile: (projectId, jobId, name) => ipcRenderer.invoke('read-factory-job-file', projectId, jobId, name),
  factoryPreflight: (projectId, folder) => ipcRenderer.invoke('factory-preflight', projectId, folder),
  askFactory: (projectId, text) => ipcRenderer.invoke('ask-factory', projectId, text),
  factoryModels: (provider, options) => ipcRenderer.invoke('factory-models', provider, options),
  onFactoryChanged: (callback) => {
    ipcRenderer.on('factory-changed', (_event, projectId) => callback(projectId));
  },
  onOpenedFilesChanged: (callback) => {
    ipcRenderer.on('opened-files-changed', () => callback());
  },
  getActivity: (projectId, options) => ipcRenderer.invoke('get-activity', projectId, options),
  searchActivity: (projectId, search) => ipcRenderer.invoke('search-activity', projectId, search),
  getActivitySettings: (projectId) => ipcRenderer.invoke('get-activity-settings', projectId),
  saveActivitySetting: (projectId, use, on) => ipcRenderer.invoke('save-activity-setting', projectId, use, on),
  reviewActivity: (projectId) => ipcRenderer.invoke('review-activity', projectId),
  downloadHistory: (projectId, request) => ipcRenderer.invoke('download-history', projectId, request),
  getActivityMemory: (projectId) => ipcRenderer.invoke('get-activity-memory', projectId),
  startMemoryUpdate: (projectId) => ipcRenderer.invoke('start-memory-update', projectId),
  restoreMemory: (projectId, name, hash) => ipcRenderer.invoke('restore-memory', projectId, name, hash),
  onActivityChanged: (callback) => {
    ipcRenderer.on('activity-changed', (_event, projectId) => callback(projectId));
  },
  getHandoffs: () => ipcRenderer.invoke('get-handoffs'),
  planHandoff: (sessionId) => ipcRenderer.invoke('plan-handoff', sessionId),
  writeHandoff: (sessionId) => ipcRenderer.invoke('write-handoff', sessionId),
  onHandoffsChanged: (callback) => {
    ipcRenderer.on('handoffs-changed', () => callback());
  },
  getSessionMap: (sessionIds, missing) => ipcRenderer.invoke('get-session-map', sessionIds, missing),
  getSessionPullRequests: () => ipcRenderer.invoke('get-session-pull-requests'),
  linkPullRequest: (sessionId, address) => ipcRenderer.invoke('link-pull-request', sessionId, address),
  unlinkPullRequest: (sessionId, url) => ipcRenderer.invoke('unlink-pull-request', sessionId, url),
  onSessionPullRequestsChanged: (callback) => {
    ipcRenderer.on('session-pull-requests-changed', () => callback());
  },
  getSessionsLater: () => ipcRenderer.invoke('get-sessions-later'),
  setSessionLater: (sessionId, later) => ipcRenderer.invoke('set-session-later', sessionId, later),
  onSessionsLaterChanged: (callback) => {
    ipcRenderer.on('sessions-later-changed', () => callback());
  },
  getExternalApps: () => ipcRenderer.invoke('external-apps-state'),
  setExternalAppsOn: (isOn) => ipcRenderer.invoke('external-apps-set-on', isOn),
  addExternalApp: (spec) => ipcRenderer.invoke('external-apps-add', spec),
  updateExternalApp: (id, spec) => ipcRenderer.invoke('external-apps-update', id, spec),
  renewExternalApp: (id) => ipcRenderer.invoke('external-apps-renew', id),
  removeExternalApp: (id) => ipcRenderer.invoke('external-apps-remove', id),
  onExternalAppsChanged: (callback) => {
    ipcRenderer.on('external-apps-changed', () => callback());
  },
  getOtherClis: () => ipcRenderer.invoke('get-other-clis'),
  saveOtherCli: (id, spec) => ipcRenderer.invoke('save-other-cli', id, spec),
  removeOtherCli: (id) => ipcRenderer.invoke('remove-other-cli', id),
  onOtherClisChanged: (callback) => {
    ipcRenderer.on('other-clis-changed', () => callback());
  },
  getInstallationParts: () => ipcRenderer.invoke('get-installation-parts'),
  checkInstallationPart: (id) => ipcRenderer.invoke('check-installation-part', id),
  showLog: () => ipcRenderer.invoke('show-log'),
  getFirstSteps: () => ipcRenderer.invoke('get-first-steps'),
  endFirstSteps: () => ipcRenderer.invoke('end-first-steps'),
  getBypassNotice: () => ipcRenderer.invoke('get-bypass-notice'),
  endBypassNotice: () => ipcRenderer.invoke('end-bypass-notice'),
  getDatabaseSpace: () => ipcRenderer.invoke('get-database-space'),
  compactDatabase: () => ipcRenderer.invoke('compact-database'),
  getProjectData: (projectId, day) => ipcRenderer.invoke('get-project-data', projectId, day),
  deleteOldProjectData: (projectId, day, parts) => ipcRenderer.invoke('delete-old-project-data', projectId, day, parts),
  onDatabaseChanged: (callback) => {
    ipcRenderer.on('database-changed', () => callback());
  },
  getAgentProfiles: () => ipcRenderer.invoke('get-agent-profiles'),
  getUnattendedSettings: () => ipcRenderer.invoke('get-unattended-settings'),
  saveUnattendedSettings: (change) => ipcRenderer.invoke('save-unattended-settings', change),
  getAgentUsage: (id) => ipcRenderer.invoke('get-agent-usage', id),
  setAgentWeeklyLimit: (id, tokens) => ipcRenderer.invoke('set-agent-weekly-limit', id, tokens),
  getUnattendedState: () => ipcRenderer.invoke('get-unattended-state'),
  cancelSessionWait: (id) => ipcRenderer.invoke('cancel-session-wait', id),
  getContinueAt: (sessionId) => ipcRenderer.invoke('get-continue-at', sessionId),
  continueAtReset: (sessionId) => ipcRenderer.invoke('continue-at-reset', sessionId),
  getHandOverChoices: (projectId) => ipcRenderer.invoke('get-hand-over-choices', projectId),
  handOverTonight: (request) => ipcRenderer.invoke('hand-over-tonight', request),
  changeNightItem: (id, change) => ipcRenderer.invoke('change-night-item', id, change),
  cancelNightItem: (id) => ipcRenderer.invoke('cancel-night-item', id),
  sendBackPullRequest: (sessionId, url) => ipcRenderer.invoke('send-back-pull-request', sessionId, url),
  getMorningSummary: () => ipcRenderer.invoke('get-morning-summary'),
  previewAgentExport: (id, scope) => ipcRenderer.invoke('preview-agent-export', id, scope),
  saveAgentExport: (id, scope, hash) => ipcRenderer.invoke('save-agent-export', id, scope, hash),
  getImportableSubagents: (projectId) => ipcRenderer.invoke('get-importable-subagents', projectId),
  pickAgentImport: (kind) => ipcRenderer.invoke('pick-agent-import', kind),
  readImportableSubagent: (path) => ipcRenderer.invoke('read-importable-subagent', path),
  importAgent: (token, asItWas) => ipcRenderer.invoke('import-agent', token, asItWas),
  getSessionAgents: (sessionId) => ipcRenderer.invoke('get-session-agents', sessionId),
  getAgentCatalog: () => ipcRenderer.invoke('get-agent-catalog'),
  getCatalogAgent: (id) => ipcRenderer.invoke('get-catalog-agent', id),
  getCatalogSkill: (name) => ipcRenderer.invoke('get-catalog-skill', name),
  getCatalogSkillFile: (name, path) => ipcRenderer.invoke('get-catalog-skill-file', name, path),
  adoptCatalogAgent: (id) => ipcRenderer.invoke('adopt-catalog-agent', id),
  getAgentSkillFile: (skillId, path, isWaiting) => ipcRenderer.invoke('get-agent-skill-file', skillId, path, isWaiting),
  getAgentSquads: () => ipcRenderer.invoke('get-agent-squads'),
  saveAgentSquad: (id, fields) => ipcRenderer.invoke('save-agent-squad', id, fields),
  duplicateAgentSquad: (id) => ipcRenderer.invoke('duplicate-agent-squad', id),
  deleteAgentSquad: (id) => ipcRenderer.invoke('delete-agent-squad', id),
  restoreAgentSquad: (id) => ipcRenderer.invoke('restore-agent-squad', id),
  restoreDefaultSquads: () => ipcRenderer.invoke('restore-default-squads'),
  getChangedAgents: () => ipcRenderer.invoke('get-changed-agents'),
  restoreDefaultAgent: (id) => ipcRenderer.invoke('restore-default-agent', id),
  restoreDefaultAgents: () => ipcRenderer.invoke('restore-default-agents'),
  exportAgentsFile: (kind) => ipcRenderer.invoke('export-agents-file', kind),
  getAgentsFile: (kind, squadId) => ipcRenderer.invoke('get-agents-file', kind, squadId),
  pickAgentsFile: () => ipcRenderer.invoke('pick-agents-file'),
  readAgentsFile: (text) => ipcRenderer.invoke('read-agents-file', text),
  importAgentsFile: (token) => ipcRenderer.invoke('import-agents-file', token),
  getRepositoryAgents: () => ipcRenderer.invoke('get-repository-agents'),
  lookAtRepositoryItem: (repository, what, id, replace) => ipcRenderer.invoke('look-at-repository-item', repository, what, id, replace),
  importRepositoryItem: (token) => ipcRenderer.invoke('import-repository-item', token),
  previewRepositoryWrite: (repository, what, id) => ipcRenderer.invoke('preview-repository-write', repository, what, id),
  writeRepositoryFiles: (token) => ipcRenderer.invoke('write-repository-files', token),
  stopFollowingRepository: (what, id) => ipcRenderer.invoke('stop-following-repository', what, id),
  onAgentSquadsChanged: (callback) => {
    ipcRenderer.on('agent-squads-changed', () => callback());
  },
  previewAgentAsk: (request) => ipcRenderer.invoke('preview-agent-ask', request),
  prepareAgentAsk: (request) => ipcRenderer.invoke('prepare-agent-ask', request),
  prepareAgentLearn: (request) => ipcRenderer.invoke('prepare-agent-learn', request),
  sendAgentLearn: (jobId) => ipcRenderer.invoke('send-agent-learn', jobId),
  cancelAgentLearn: (jobId) => ipcRenderer.invoke('cancel-agent-learn', jobId),
  applyAgentLearn: (jobId, choice) => ipcRenderer.invoke('apply-agent-learn', jobId, choice),
  getAgentAskOrigin: (sessionId) => ipcRenderer.invoke('get-agent-ask-origin', sessionId),
  insertAgentAnswer: (sessionId, how) => ipcRenderer.invoke('insert-agent-answer', sessionId, how),
  insertAgentRequest: (sessionId, profileId, how) => ipcRenderer.invoke('insert-agent-request', sessionId, profileId, how),
  previewAgentReview: (request) => ipcRenderer.invoke('preview-agent-review', request),
  askAgentReview: (request) => ipcRenderer.invoke('ask-agent-review', request),
  getAgentReviews: (sessionId) => ipcRenderer.invoke('get-agent-reviews', sessionId),
  getAgentLandingSettings: (projectId) => ipcRenderer.invoke('get-agent-landing-settings', projectId),
  setAgentLandingRules: (projectId, rules) => ipcRenderer.invoke('set-agent-landing-rules', projectId, rules),
  setAgentProjectRole: (projectId, role, profileId) => ipcRenderer.invoke('set-agent-project-role', projectId, role, profileId),
  checkAgentLanding: (request) => ipcRenderer.invoke('check-agent-landing', request),
  allowAgentLanding: (request) => ipcRenderer.invoke('allow-agent-landing', request),
  getAgentDuelRepositories: (projectId) => ipcRenderer.invoke('get-agent-duel-repositories', projectId),
  startAgentDuel: (request) => ipcRenderer.invoke('start-agent-duel', request),
  getAgentDuel: (sessionId) => ipcRenderer.invoke('get-agent-duel', sessionId),
  keepAgentDuel: (duelId, slot) => ipcRenderer.invoke('keep-agent-duel', duelId, slot),
  getAgentResumeNote: (sessionId) => ipcRenderer.invoke('get-agent-resume-note', sessionId),
  dismissAgentResumeNote: (sessionId) => ipcRenderer.invoke('dismiss-agent-resume-note', sessionId),
  getAgentProfile: (id) => ipcRenderer.invoke('get-agent-profile', id),
  createAgentProfile: (draft) => ipcRenderer.invoke('create-agent-profile', draft),
  updateAgentProfile: (id, change) => ipcRenderer.invoke('update-agent-profile', id, change),
  approveAgentProfile: (id) => ipcRenderer.invoke('approve-agent-profile', id),
  duplicateAgentProfile: (id) => ipcRenderer.invoke('duplicate-agent-profile', id),
  setAgentProfileStatus: (id, status) => ipcRenderer.invoke('set-agent-profile-status', id, status),
  moveAgentProfile: (id, toIndex) => ipcRenderer.invoke('move-agent-profile', id, toIndex),
  resetAgentProfile: (id) => ipcRenderer.invoke('reset-agent-profile', id),
  deleteAgentProfile: (id) => ipcRenderer.invoke('delete-agent-profile', id),
  getAgentRevisions: (id) => ipcRenderer.invoke('get-agent-revisions', id),
  restoreAgentRevision: (id, revision) => ipcRenderer.invoke('restore-agent-revision', id, revision),
  getAgentSessions: (id, offset) => ipcRenderer.invoke('get-agent-sessions', id, offset),
  getAgentTemplates: () => ipcRenderer.invoke('get-agent-templates'),
  getAgentContext: (id, projectId) => ipcRenderer.invoke('get-agent-context', id, projectId),
  getAgentToolSets: () => ipcRenderer.invoke('get-agent-tool-sets'),
  checkAgentStart: (request) => ipcRenderer.invoke('check-agent-start', request),
  getBranchReport: (sessionId, repository) => ipcRenderer.invoke('get-branch-report', sessionId, repository),
  draftBranchFindings: (sessionId, how, repository) => ipcRenderer.invoke('draft-branch-findings', sessionId, how, repository),
  prepareRedProof: (sessionId, repository) => ipcRenderer.invoke('prepare-red-proof', sessionId, repository),
  runRedProof: (sessionId, command, repository) => ipcRenderer.invoke('run-red-proof', sessionId, command, repository),
  cancelRedProof: () => ipcRenderer.invoke('cancel-red-proof'),
  getFileSessions: (filePath) => ipcRenderer.invoke('get-file-sessions', filePath),
  getAgentExperience: (sessionId) => ipcRenderer.invoke('get-agent-experience', sessionId),
  getFileConflicts: () => ipcRenderer.invoke('get-file-conflicts'),
  getDiffCommentSessions: (projectId, repo) => ipcRenderer.invoke('get-diff-comment-sessions', projectId, repo),
  draftDiffComments: (sessionId, how, request) => ipcRenderer.invoke('draft-diff-comments', sessionId, how, request),
  claimPrompt: (sessionId, seen, drop) => ipcRenderer.invoke('claim-prompt', sessionId, seen, drop),
  getBranchChanges: (projectId, repo) => ipcRenderer.invoke('get-branch-changes', projectId, repo),
  getBranchDiff: (projectId, repo, file) => ipcRenderer.invoke('get-branch-diff', projectId, repo, file),
  getAgentMemory: (id) => ipcRenderer.invoke('get-agent-memory', id),
  getAgentRepositories: () => ipcRenderer.invoke('get-agent-repositories'),
  checkAgentMemory: (id) => ipcRenderer.invoke('check-agent-memory', id),
  verifyAgentMemory: (entryId, keep) => ipcRenderer.invoke('verify-agent-memory', entryId, keep),
  getAgentMemoryMove: (entryId, file) => ipcRenderer.invoke('get-agent-memory-move', entryId, file),
  moveAgentMemory: (entryId, file, before) => ipcRenderer.invoke('move-agent-memory', entryId, file, before),
  getAgentLearnings: (id) => ipcRenderer.invoke('get-agent-learnings', id),
  proposeAgentNote: (id, note) => ipcRenderer.invoke('propose-agent-note', id, note),
  getInvalidReferences: (projectId) => ipcRenderer.invoke('get-invalid-references', projectId),
  addAgentMemory: (id, draft) => ipcRenderer.invoke('add-agent-memory', id, draft),
  changeAgentMemory: (entryId, change) => ipcRenderer.invoke('change-agent-memory', entryId, change),
  decideAgentMemory: (entryId, accept) => ipcRenderer.invoke('decide-agent-memory', entryId, accept),
  removeAgentMemory: (entryId) => ipcRenderer.invoke('remove-agent-memory', entryId),
  getAgentSkills: (id) => ipcRenderer.invoke('get-agent-skills', id),
  saveAgentSkill: (id, draft) => ipcRenderer.invoke('save-agent-skill', id, draft),
  decideAgentSkill: (skillId, accept, seen) => ipcRenderer.invoke('decide-agent-skill', skillId, accept, seen),
  setAgentSkillOn: (skillId, on) => ipcRenderer.invoke('set-agent-skill-on', skillId, on),
  removeAgentSkill: (skillId) => ipcRenderer.invoke('remove-agent-skill', skillId),
  getImportableSkills: (projectId) => ipcRenderer.invoke('get-importable-skills', projectId),
  importAgentSkills: (id, paths) => ipcRenderer.invoke('import-agent-skills', id, paths),
  getAgentActions: (id) => ipcRenderer.invoke('get-agent-actions', id),
  saveAgentAction: (id, draft) => ipcRenderer.invoke('save-agent-action', id, draft),
  removeAgentAction: (actionId) => ipcRenderer.invoke('remove-agent-action', actionId),
  moveAgentAction: (actionId, toIndex) => ipcRenderer.invoke('move-agent-action', actionId, toIndex),
  onOpenAgentPage: (callback) => {
    ipcRenderer.on('open-agent-page', (_event, target) => callback(target));
  },
  getAgentDefaults: (projectId) => ipcRenderer.invoke('get-agent-defaults', projectId),
  getAgentTrials: (id) => ipcRenderer.invoke('get-agent-trials', id),
  getAgentTrialFolders: (projectId) => ipcRenderer.invoke('get-agent-trial-folders', projectId),
  saveAgentTrial: (id, draft) => ipcRenderer.invoke('save-agent-trial', id, draft),
  removeAgentTrial: (caseId) => ipcRenderer.invoke('remove-agent-trial', caseId),
  draftAgentTrial: (request) => ipcRenderer.invoke('draft-agent-trial', request),
  planAgentTrials: (id) => ipcRenderer.invoke('plan-agent-trials', id),
  startAgentTrials: (id) => ipcRenderer.invoke('start-agent-trials', id),
  stopAgentTrials: () => ipcRenderer.invoke('stop-agent-trials'),
  decideAgentTrials: (id, adopt) => ipcRenderer.invoke('decide-agent-trials', id, adopt),
  proposeAgentInstructions: (id, instructions) => ipcRenderer.invoke('propose-agent-instructions', id, instructions),
  decideAgentProposal: (id, accept) => ipcRenderer.invoke('decide-agent-proposal', id, accept),
  planAgentCalibration: (id, projectId, folder) => ipcRenderer.invoke('plan-agent-calibration', id, projectId, folder),
  startAgentCalibration: (id, projectId, folder) => ipcRenderer.invoke('start-agent-calibration', id, projectId, folder),
  getAgentResults: (id) => ipcRenderer.invoke('get-agent-results', id),
  setAgentDefault: (scope, scopeId, profileId) => ipcRenderer.invoke('set-agent-default', scope, scopeId, profileId),
  onUnattendedChanged: (callback) => {
    ipcRenderer.on('unattended-changed', () => callback());
  },
  onAgentProfilesChanged: (callback) => {
    ipcRenderer.on('agent-profiles-changed', (_event, profileId) => callback(profileId));
  },
  getMergeQueue: (projectId) => ipcRenderer.invoke('get-merge-queue', projectId),
  getMergeQueueSetup: (projectId) => ipcRenderer.invoke('get-merge-queue-setup', projectId),
  activateMergeQueue: (projectId, request) => ipcRenderer.invoke('activate-merge-queue', projectId, request),
  deactivateMergeQueue: (projectId) => ipcRenderer.invoke('deactivate-merge-queue', projectId),
  mergeQueueAction: (projectId, action) => ipcRenderer.invoke('merge-queue-action', projectId, action),
  readMergeQueueLog: (projectId, entryId) => ipcRenderer.invoke('read-merge-queue-log', projectId, entryId),
  openMergeQueueDashboard: (projectId, size) => ipcRenderer.invoke('open-merge-queue-dashboard', projectId, size),
  sendMergeQueueDashboardInput: (id, data) => {
    ipcRenderer.send('merge-queue-dashboard-input', id, data);
  },
  resizeMergeQueueDashboard: (id, size) => {
    ipcRenderer.send('resize-merge-queue-dashboard', id, size);
  },
  closeMergeQueueDashboard: (id) => {
    ipcRenderer.send('close-merge-queue-dashboard', id);
  },
  onMergeQueueChanged: (callback) => {
    ipcRenderer.on('merge-queue-changed', (_event, projectId) => callback(projectId));
  },
  onMergeQueueDashboardData: (callback) => {
    ipcRenderer.on('merge-queue-dashboard-data', (_event, id, data) => callback(id, data));
  },
  onMergeQueueDashboardExit: (callback) => {
    ipcRenderer.on('merge-queue-dashboard-exit', (_event, id) => callback(id));
  },
  getOverviewLayout: (projectId) => ipcRenderer.invoke('get-overview-layout', projectId),
  saveOverviewLayout: (projectId, layout, revision) => ipcRenderer.invoke('save-overview-layout', projectId, layout, revision),
  resetOverviewLayout: (projectId) => ipcRenderer.invoke('reset-overview-layout', projectId),
  onOverviewLayoutChanged: (callback) => {
    ipcRenderer.on('overview-layout-changed', (_event, projectId) => callback(projectId));
  },
  readOverviewSource: (projectId, source, opts) => ipcRenderer.invoke('read-overview-source', projectId, source, opts),
  onOverviewSourceChanged: (callback) => {
    ipcRenderer.on('overview-source-changed', (_event, projectId, sources) => callback(projectId, sources));
  },
  seeProject: (projectId, inView) => ipcRenderer.invoke('see-project', projectId, inView),
  getChosenRemotes: () => ipcRenderer.invoke('get-chosen-remotes'),
  setChosenRemote: (choice, isOld) => ipcRenderer.invoke('set-chosen-remote', choice, isOld),
  onChosenRemoteChanged: (callback) => {
    ipcRenderer.on('chosen-remote-changed', (_event, projectId, service, path, remote) => callback(projectId, service, path, remote));
  },
  askTabWindow: (tab, action, sources) => ipcRenderer.invoke('ask-tab-window', tab, action, sources),
  onTabWindowAction: (callback) => {
    ipcRenderer.on('tab-window-action', (_event, action, sources) => callback(action, sources));
  },
  tabWindowReady: () => {
    ipcRenderer.send('tab-window-ready');
  },
  setOverviewUnsaved: (unsaved) => {
    ipcRenderer.send('set-overview-unsaved', unsaved);
  },
  onOverviewCloseAsked: (callback) => {
    ipcRenderer.on('overview-close-asked', () => callback());
  },
  answerOverviewClose: (answer) => {
    ipcRenderer.send('answer-overview-close', answer);
  },
});
