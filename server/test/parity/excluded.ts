// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The methods a phone has that the terminal interface does not call, each with why (parity.test.ts).
//
// Parts of the agents that the window has and the terminal does not. A phone has methods for them, listed below: the
// terminal reads the agents with channels of the computer (link/agent-methods.ts), which names none of these.
// - Trials and duels, and the review of a branch with its verdicts and landing: no screen of the terminal shows them or
//   compares two diffs side by side with them yet.
// - Export and import of an agent: the computer's import and export are built on the window's file dialogs and on a
//   preview of each file, and no screen of the terminal does either yet.
// - Learn from a session, a phase, a project or a description: what goes to a model is shown first and its drafts are
//   corrected before they are kept, and no screen of the terminal does that yet. What an agent proposes by itself is
//   read and decided here.
// - Unattended work (night shift, morning report): its settings and its reports have no screen here.
// - The catalog of ready agents: no screen of the terminal shows it yet. The terminal carries it for the phones
//   connected to it.
// - Ask an agent is here, but the agent does not get to read the session it is asked from: the terminal starts sessions
//   with launch-session, which takes no `continueFrom`. Putting the answer back in that session is not here either.

const DICTATION = 'the terminal version has no dictation';
const SPEECH = 'the models of dictation and of the voice, which the terminal version does not have';
const VOICE = 'the terminal version has no voice';
const PICTURE = 'a terminal draws no picture: it shows the name, type, size and path';
const PAGE = 'a terminal shows no web page';
const FOLDERS = 'the terminal starts a session in any folder: no screen of it adds one to the lists or hides one yet';
const MOVE = 'no screen of the terminal tries the move of a plan into the database again yet';
const PINS = 'the terminal pins and unpins a file: it does not put the pinned ones in order, or pin a project, yet';
const HERE = 'the files are on this computer already: there is nothing to send from another device';
const CLOCK = "the computer's clock opens a task's session with it: the views ask run-schedule";
const SCREEN = 'a yes to the screen of a Mac, which a phone signs in its chip: the terminal version sees no screen';
const MAP = 'the session map is drawn with cards and arrows, which the terminal has no view for yet';
const PLAIN_TEXT = 'the list of the terminal looks for the text as it is: its field has no buttons for case, whole words and regular expressions yet';
const LISTED = 'get-project-worktrees answers the settings with the list';
const BY_ID = 'the terminal changes a plan by id (apply-plan-ops): this is for a computer from before it';
const LIVE = 'the live sessions come from get-session-states';
const PREVIEWS = 'the list shows get-session-previews: the phone does not call this either';
const WALKED = 'folders are picked by walking list-folders: the phone does not call this either';
const ICON = 'the counts on the tab icons of the phone: the tabs of the terminal carry no number';

const AGENTS = 'the terminal is the computer: it reads the agents with the computer’s own methods (link/agent-methods.ts), which give all of them and everything of each';
const MENTIONS = 'the `@` of a message: a session of the terminal is its own CLI, which has a field of its own';
const SQUADS = 'no screen of the terminal changes the squads, or reads and writes the files of agents and squads, yet: New squad… lists and starts them (get-squad-presets)';

const STATUS = 'get-knowledge-status answers the settings with the status';
const TRACES = 'traces of a run are read into the graph from the computer app: the phone does not call this either';
const INSTALLERS = 'the terminal reads and writes the file of the installers at a path of this computer: a phone sends its text';
const ASKED = "a permission is answered in the session's own terminal, which is here, and from the Overview";
const CODE = 'no screen of the terminal goes from a name to where it is defined yet: a file is read and edited as text';
const LINKS = 'a session of the terminal is opened from its list, which says who started it: no menu goes from one to another yet';
const WINDOWS = 'the shortcuts are those of the windows of the computer app, which the terminal version has not: its own keys are fixed';
const LOG = 'the log is a file of this computer, in the data folder: it is read with any program';
const LAUNCH = 'no screen of the terminal starts again a session that ended before its first message: a new one is started from the list';
const OUTSIDE = 'the terminal is the computer: its page of the apps outside Axiboard (views/access) uses the computer’s own methods (external-apps-…)';
const DRAFTS = 'the editor of the terminal keeps no unsaved text yet: it asks before a text that is not saved is left';
const ON_DISK = 'the editor of the terminal reads a file as it opens it: it does not follow it on disk, nor mark its changes, yet';
const GO_TO = 'no screen of the terminal goes to a file by its name yet: its files are walked in the tree and searched by their text';
const PICKED = 'no screen of the terminal picks a file of the computer yet';
const PROJECTS_ONLY = 'the tasks are those of a project: no screen of the terminal shows a folder outside the projects yet';
const FIRST = 'the terminal version has no first steps: each thing they set is in its settings';
const STAR = 'the terminal version asks for no star';
const CONFLICTS = 'no screen of the terminal shows the conflicts of a pull request side by side yet';
const OVERLAP = 'no screen of the terminal says which other pull requests change the same files yet';
const TEXTS = 'the list of pull requests of the terminal has no search yet';

export const EXCLUDED: Readonly<Record<string, string>> = {
  'get-agent-page': AGENTS,
  'adopt-catalog-agent': AGENTS,
  'allow-agent-landing': AGENTS,
  'apply-agent-learn': AGENTS,
  'ask-agent-review': AGENTS,
  'cancel-agent-learn': AGENTS,
  'cancel-night-item': AGENTS,
  'cancel-red-proof': AGENTS,
  'cancel-session-wait': AGENTS,
  'change-night-item': AGENTS,
  'check-agent-landing': AGENTS,
  'check-agent-memory': AGENTS,
  'continue-at-reset': AGENTS,
  'decide-agent-proposal': AGENTS,
  'decide-agent-trials': AGENTS,
  'dismiss-agent-resume-note': AGENTS,
  'draft-agent-trial': AGENTS,
  'draft-branch-findings': AGENTS,
  'get-agent-ask-origin': AGENTS,
  'get-agent-catalog': AGENTS,
  'get-agent-duel': AGENTS,
  'get-agent-duel-repositories': AGENTS,
  'get-agent-experience': AGENTS,
  'get-agent-landing-settings': AGENTS,
  'get-agent-learnings': AGENTS,
  'get-catalog-agent': AGENTS,
  'get-catalog-skill': AGENTS,
  'get-catalog-skill-file': AGENTS,
  'get-agent-memory-move': AGENTS,
  'get-agent-repositories': AGENTS,
  'get-agent-results': AGENTS,
  'get-agent-resume-note': AGENTS,
  'get-agent-reviews': AGENTS,
  'get-agent-trial-folders': AGENTS,
  'get-agent-trials': AGENTS,
  'get-agent-usage': AGENTS,
  'get-branch-report': AGENTS,
  'get-continue-at': AGENTS,
  'get-file-conflicts': AGENTS,
  'get-file-sessions': AGENTS,
  'get-hand-over-choices': AGENTS,
  'get-importable-subagents': AGENTS,
  'get-invalid-references': AGENTS,
  'get-morning-summary': AGENTS,
  'get-unattended-settings': AGENTS,
  'get-unattended-state': AGENTS,
  'hand-over-tonight': AGENTS,
  'import-agent': AGENTS,
  'insert-agent-answer': AGENTS,
  'insert-agent-request': AGENTS,
  'keep-agent-duel': AGENTS,
  'move-agent-memory': AGENTS,
  'plan-agent-calibration': AGENTS,
  'plan-agent-trials': AGENTS,
  'prepare-agent-learn': AGENTS,
  'prepare-red-proof': AGENTS,
  'preview-agent-export': AGENTS,
  'preview-agent-review': AGENTS,
  'propose-agent-instructions': AGENTS,
  'propose-agent-note': AGENTS,
  'read-agent-import': AGENTS,
  'read-agent-import-text': AGENTS,
  'read-importable-subagent': AGENTS,
  'remove-agent-trial': AGENTS,
  'run-red-proof': AGENTS,
  'save-agent-export-to': AGENTS,
  'save-agent-trial': AGENTS,
  'save-unattended-settings': AGENTS,
  'send-agent-learn': AGENTS,
  'send-back-pull-request': AGENTS,
  'set-agent-landing-rules': AGENTS,
  'set-agent-project-role': AGENTS,
  'set-agent-weekly-limit': AGENTS,
  'start-agent-calibration': AGENTS,
  'start-agent-duel': AGENTS,
  'start-agent-trials': AGENTS,
  'stop-agent-trials': AGENTS,
  'verify-agent-memory': AGENTS,
  'get-session-agents': MENTIONS,
  'delete-agent-squad': SQUADS,
  'duplicate-agent-squad': SQUADS,
  'get-agent-squads': SQUADS,
  'get-agents-file': SQUADS,
  'get-changed-agents': SQUADS,
  'import-agents-file': SQUADS,
  'read-agents-file': SQUADS,
  'restore-agent-squad': SQUADS,
  'restore-default-agent': SQUADS,
  'restore-default-agents': SQUADS,
  'restore-default-squads': SQUADS,
  'save-agent-squad': SQUADS,
  'get-knowledge-settings': STATUS,
  'knowledge-ingest-traces': TRACES,
  'export-installers-text': INSTALLERS,
  'find-sessions': PLAIN_TEXT,
  'get-session-map': MAP,
  'get-screen-questions': SCREEN,
  'get-screen-yes-text': SCREEN,
  'answer-screen-question': SCREEN,
  'add-screen-phone': SCREEN,
  'import-installers-text': INSTALLERS,
  'get-asked-permission': ASKED,
  'get-code-symbol': CODE,
  'rename-code-symbol': CODE,
  'find-code-places': CODE,
  'get-code-usage-counts': CODE,
  'format-code-file': CODE,
  'open-code-file': CODE,
  'change-code-file': CODE,
  'close-code-file': CODE,
  'get-code-completions': CODE,
  'get-code-signature': CODE,
  'get-pull-conflicts': CONFLICTS,
  'resolve-pull-conflicts': CONFLICTS,
  'get-overlapping-pulls': OVERLAP,
  'get-pull-request-texts': TEXTS,
  'get-computer-shortcuts': WINDOWS,
  'set-computer-shortcut': WINDOWS,
  'reset-computer-shortcuts': WINDOWS,
  'read-computer-log': LOG,
  'get-first-steps': FIRST,
  'end-first-steps': FIRST,
  'get-github-star': STAR,
  'get-external-apps': OUTSIDE,
  'set-external-apps-on': OUTSIDE,
  'add-external-app': OUTSIDE,
  'update-external-app': OUTSIDE,
  'renew-external-app': OUTSIDE,
  'remove-external-app': OUTSIDE,
  'list-folder-files': PICKED,
  'add-opened-file': PICKED,
  'use-knowledge-program-file': PICKED,
  'list-folder-tasks': PROJECTS_ONLY,
  'start-dictation': DICTATION,
  'send-dictation-piece': DICTATION,
  'finish-dictation': DICTATION,
  'cancel-dictation': DICTATION,
  'get-dictation': DICTATION,
  'get-speech': SPEECH,
  'download-speech-engine': SPEECH,
  'cancel-speech-download': SPEECH,
  'delete-speech-engine': SPEECH,
  'use-speech-engine': SPEECH,
  'get-voice': VOICE,
  'get-voice-board': VOICE,
  'approve-voice-plan': VOICE,
  'act-on-voice-plan': VOICE,
  'get-voice-turns': VOICE,
  'say-to-voice': VOICE,
  'pick-for-voice': VOICE,
  'stop-voice-thinking': VOICE,
  'get-voice-thinkers': VOICE,
  'disallow-voice-thinker': VOICE,
  'get-local-model': VOICE,
  'download-local-model': VOICE,
  'cancel-local-model-download': VOICE,
  'try-local-model': VOICE,
  'pause-voice-plan': VOICE,
  'stop-voice-plan': VOICE,
  'get-project-icon': PICTURE,
  'get-git-graph-avatar-url': PICTURE,
  'prepare-git-graph-archive': 'the terminal is on this computer: create-git-graph-archive writes the archive in its Downloads folder',
  'read-git-graph-avatar': PICTURE,
  'set-git-graph-avatars-gitlab-host': PICTURE,
  'get-folder-repo-url': PAGE,
  'get-file-draft': DRAFTS,
  'save-file-draft': DRAFTS,
  'drop-file-draft': DRAFTS,
  'list-file-drafts': DRAFTS,
  'watch-open-file': ON_DISK,
  'unwatch-open-file': ON_DISK,
  'get-file-change-base': ON_DISK,
  'set-file-line-ends': ON_DISK,
  'find-project-files': GO_TO,
  'get-gen-ui-page': PAGE,
  'open-lens': PAGE,
  'ask-lens': PAGE,
  'read-lens-piece': PAGE,
  'turn-on-lens': PAGE,
  'add-project': FOLDERS,
  'remove-project': FOLDERS,
  'retry-plan-migration': MOVE,
  'move-pinned-file': PINS,
  'move-pinned-files-project': PINS,
  'set-files-project-pinned': PINS,
  'get-gen-ui': PAGE,
  'get-handoffs': LINKS,
  'get-session-launch': LAUNCH,
  'start-session-again': LAUNCH,
  'read-squad-messages': LINKS,
  'look-at-prompt': "the terminal version attaches the session's own terminal, where a menu is seen: its Chat sends no message",
  'render-pull-request-markdown': 'the terminal draws the Markdown itself: it cannot draw the HTML GitHub makes of it',
  'upload-project-file-chunk': HERE,
  'resolve-schedule-launch': CLOCK,
  'get-worktree-settings': LISTED,
  'append-plan-item': BY_ID,
  'edit-plan-item': BY_ID,
  'get-active-terminals': LIVE,
  'get-session-last-message': PREVIEWS,
  'get-projects-root': WALKED,
  'get-sidebar-counts': ICON,
};
