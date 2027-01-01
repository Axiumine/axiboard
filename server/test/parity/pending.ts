// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the terminal interface does not have yet of the desktop app's channels and of a phone's methods (parity.test.ts).
// A name leaves these lists when the interface names it, or goes to excluded.ts with why a terminal does not have it.

/** The phone's methods whose view is being written. Empty before a release. */
export const PENDING: readonly string[] = [];

/**
 * What the phases of the plan to mirror the desktop app still have to bring, by phase. It does not stop a release yet. It
 * must be empty when the last phase, 11, is done: that phase takes it away.
 */
export const PENDING_BY_PHASE: Readonly<Record<2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11, readonly string[]>> = {
  // Sessions on screen
  2: [],
  // Lists and chat
  3: [],
  // Agents
  4: [],
  // Git
  5: ['get-git-graph-avatar-url', 'set-git-graph-avatars-gitlab-host', 'confirm-git-graph-avatars-gitlab-host'],
  // GitHub and GitLab
  6: ['get-chosen-remotes', 'get-pull-request-texts', 'get-overlapping-pulls', 'get-pull-conflicts', 'resolve-pull-conflicts'],
  // Files and editor
  7: [
    'add-opened-files',
    'move-pinned-file',
    'set-files-project-pinned',
    'move-pinned-files-project',
    'opened-files-changed',
    'get-file-change-base',
    'get-file-at-commit',
    'draft-get',
    'draft-set',
    'draft-remove',
    'list-drafts',
    'draft-changed',
    'resolve-document-link',
    'save-untitled-file',
    'open-file-externally',
    'open-file-with-app',
    'lsp-open',
    'lsp-send',
    'lsp-close',
    'lsp-restart',
    'lsp-message',
    'lsp-state',
    'language-servers-changed',
    'lsp-apply-edits',
    'editor-find-definition',
    'editor-find-usages',
    'editor-find-relatives',
    'editor-usage-counts',
    'editor-format',
    'get-code-symbol',
    'rename-code-symbol',
  ],
  // Projects, Overview and knowledge
  // add-project-files: the terminal adds a file of up to 8 MB (add-project-file-bytes); the window one of any size.
  8: ['add-project-files', 'get-project-icon', 'read-plan', 'save-plan', 'retry-plan-migration', 'project-plan-straggler', 'project-note-changed', 'get-folder-repo-url', 'knowledge-ingest-traces', 'knowledge-import-traces-file', 'set-knowledge-global', 'knowledge-lens'],
  // Work
  9: ['list-tasks-for-projects', 'project-tasks-changed', 'task-resize'],
  // Settings
  10: ['get-github-star', 'claude-accounts-changed', 'harnesses-changed', 'external-apps-changed', 'get-shortcuts', 'set-shortcut', 'reset-shortcuts', 'shortcuts-changed', 'show-log', 'get-first-steps', 'end-first-steps', 'updater-event'],
  // Voice
  11: [
    'patch-setting',
    'confirmation-in-sight',
    'get-listening',
    'listening-changed',
    'open-voice-command',
    'close-microphone',
    'open-dictation',
    'end-dictation',
    'put-dictated',
    'dictation-heard',
    'get-microphone-wanted',
    'microphone-wanted',
    'microphone-heard',
    'microphone-lost',
    'microphone-devices-changed',
    'get-speech',
    'speech-changed',
    'download-speech-engine',
    'cancel-speech-download',
    'delete-speech-engine',
    'use-speech-engine',
    'start-dictation',
    'send-dictation-piece',
    'finish-dictation',
    'cancel-dictation',
    'get-dictation',
    'get-voice',
    'pause-voice-plan',
    'stop-voice-plan',
    'app-command-asked',
    'answer-app-command',
    'get-voice-turns',
    'say-to-voice',
    'pick-for-voice',
    'voice-list-in-sight',
    'stop-voice-thinking',
    'voice-turns-changed',
    'get-local-model',
    'download-local-model',
    'cancel-local-model-download',
    'try-local-model',
    'local-model-changed',
    'get-voice-board',
    'voice-board-changed',
    'voice-plan-in-sight',
    'approve-voice-plan',
    'act-on-voice-plan',
    'get-voice-thinkers',
    'voice-thinkers-changed',
    'disallow-voice-thinker',
  ],
};
