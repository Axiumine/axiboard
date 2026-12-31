// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The methods a phone has that the terminal interface does not call, each with why (parity.test.ts).

const DICTATION = 'the terminal version has no dictation';
const SPEECH = 'the models of dictation and of the voice, which the terminal version does not have';
const VOICE = 'the terminal version has no voice';
const PICTURE = 'a terminal draws no picture: it shows the name, type, size and path';
const PAGE = 'a terminal shows no web page';
const HERE = 'the files are on this computer already: there is nothing to send from another device';
const CLOCK = "the computer's clock opens a task's session with it: the views ask run-schedule";
const LISTED = 'get-project-worktrees answers the settings with the list';
const BY_ID = 'the terminal changes a plan by id (apply-plan-ops): this is for a computer from before it';
const LIVE = 'the live sessions come from get-session-states';
const PREVIEWS = 'the list shows get-session-previews: the phone does not call this either';
const WALKED = 'folders are picked by walking list-folders: the phone does not call this either';
const ICON = 'the counts on the tab icons of the phone: the tabs of the terminal carry no number';

const AGENTS = 'the terminal is the computer: it reads the agents with the computer’s own methods (link/agent-methods.ts), which give all of them and everything of each';

const STATUS = 'get-knowledge-status answers the settings with the status';
const TRACES = 'traces of a run are read into the graph from the computer app: the phone does not call this either';

export const EXCLUDED: Readonly<Record<string, string>> = {
  'get-agent-page': AGENTS,
  'get-knowledge-settings': STATUS,
  'knowledge-ingest-traces': TRACES,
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
  'get-local-model': VOICE,
  'pause-voice-plan': VOICE,
  'stop-voice-plan': VOICE,
  'get-project-icon': PICTURE,
  'get-git-graph-avatar-url': PICTURE,
  'set-git-graph-avatars-gitlab-host': PICTURE,
  'get-gen-ui-page': PAGE,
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
