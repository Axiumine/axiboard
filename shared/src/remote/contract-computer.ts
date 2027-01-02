// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The methods about the computer and what it keeps: installers, downloads and sent files, settings and updates, sessions set
// aside, the merge queue, the factory, activity, dictation, voice, maintenance and the Overview (part of
// contract.ts, which has the rules).

import type { PermissionCall } from '../permission-call';
import type { ClientSpec, ExternalAppsState } from '../external-apps';
import type { ComputerLogPiece, DeviceShortcutChange, DeviceShortcuts, DeviceShortcutSaved, ExternalAppMade } from './dto-computer';
import type { PreparedDownload } from './dto-downloads';
import type { DeviceInstallers, DeviceInstallerSettings, DeviceSkillUsage } from './dto-installers';
import type { ActivityMemory, ActivityOverview, ActivityPage, ActivitySearch, ActivitySettings, ActivityUse } from '../activity-types';
import type { Dictated } from '../dictation';
import type { LensAnswer, LensOpened, LensPiece, LensRequest } from './dto-lens';
import type { LocalModelsDto, LocalModelTry } from './dto-local-model';
import type { SpeechEnginesDto } from './dto-speech';
import type { VoiceAllowedDto, VoiceNowDto, VoiceTurnDto } from './dto-voice';
import type { VoicePlanExact, VoicePlanRemoteAct, VoiceWholeBoard } from './dto-voice-plan';
import type { InstallationPart, InstallationRow } from '../installation';
import type { GithubStar } from '../star-prompt';
import type { CompactResult, DatabaseState, OldDataDeleted, OldDataPart, ProjectDataState } from '../maintenance-types';
import type { FactoryActionAnswer, FactoryAskAnswerDto, FactoryJobFileDto, FactoryJobFileOptions, FactoryModelsDto, FactoryPreflightDto, FactoryRemoteAction, FactorySaveAnswer, FactorySettingsPatchDto, FactoryStateDto, FactoryWorkItemDto } from './dto-factory';
import type { FactorySource } from '../factory-types';
import type { FileChunk, SentUploadAnswer } from './dto-files';
import type { ProjectVcs } from './dto-git';
import type { MergeQueueActivationDto, MergeQueueAnswer, MergeQueueRemoteAction, MergeQueueRequestDto, MergeQueueSetupDto, MergeQueueStateDto } from './dto-merge-queue';
import type { GlobalSettingsInfo, KnowledgeBinary, KnowledgeConfig, SavedGlobalSettings } from './dto-review';
import type { LanguageServersAnswer } from './dto-lsp';
import type { ScreenQuestions, ScreenSignature } from './dto-screen-yes';
import type { CodeCompletions, CodeEdit, CodeEdited, CodeFileAnswer, CodeFormatAnswer, CodeFormatAt, CodeRelatedAnswer, CodeRelation, CodeRenameAnswer, CodeRenameAt, CodeSignature, CodeSpot, CodeSymbolAnswer, CodeSymbolAt, CodeUsageCounts } from './dto-code';
import type { SourceAnswer } from '../overview/sources';
import type { OverviewLayout } from '../overview/types';
import type { ChooseRemoteAnswer, ChosenRemote, OverviewLayoutDto, ResetOverviewLayoutAnswer, SaveOverviewLayoutAnswer, SeeProjectAnswer } from './dto-overview';
import type { SendAnswer, SendTarget, SendTo } from '../send-model';
import type { SessionMapAnswer } from '../session-map/types';
import type { ContinuationPlanDto, OpenQuestionDto, SessionChangeDto, SessionLaunchDto, SessionLinksDto, SessionPullRequestsAnswer, SessionsLaterAnswer, SetAsideDto } from './dto-session-extras';
import type { Maybe } from './maybe';

type ComputerMethods = {
  // remote-screen-yes.ts: a yes to the screen of a Mac is signed by the phone. Its key goes in base64.
  'get-screen-questions': { params: []; result: ScreenQuestions };
  'add-screen-phone': { params: [p1: string]; result: { ok: true } };
  'get-screen-yes-text': { params: [p1: string]; result: { text: string } };
  'answer-screen-question': { params: [p1: string, p2: boolean, p3?: Maybe<ScreenSignature>]; result: { ok: boolean } };
  // remote-installers.ts: the list of the computer, its prompt and the user's own entries as a file's text.
  'save-installer': { params: [p1: string | null, p2: { url: string; description: string; category: string }]; result: { ok: true; id: string } | { ok: false; error: string } };
  'export-installers-text': { params: []; result: { ok: true; text: string; count: number } | { ok: false; error: string } };
  'import-installers-text': { params: [p1: string]; result: { ok: true; added: number; duplicates: number; invalid: number } | { ok: false; error: string } };
  'get-installers': { params: []; result: DeviceInstallers };
  'get-installer-prompt': { params: [p1: string, p2: 'claude' | 'codex' | 'opencode']; result: { prompt: string } | { ok: false; error: string } };
  'run-installer': { params: [p1: string, p2: { sessionId: string; cli: string }]; result: { ok: boolean; error?: string } };
  'cancel-installer': { params: [p1: string]; result: { ok: boolean } };
  'delete-installer': { params: [p1: string]; result: { ok: boolean } };
  'restore-default-installers': { params: []; result: { ok: boolean } };
  'set-installer-settings': { params: [p1: Partial<DeviceInstallerSettings>]; result: { ok: boolean; error?: string } };
  'get-skill-usage': { params: [p1: string, p2?: string]; result: DeviceSkillUsage | null };
  // remote-downloads.ts: the computer writes a file, the device reads it with read-download-chunk and discards it.
  'prepare-actions-artifact': { params: [p1: string, p2: string, p3: { remote?: string | null; artifactId: number; name?: string }]; result: PreparedDownload };
  'prepare-actions-log': { params: [p1: string, p2: string, p3: { remote?: string | null; jobId?: number; runId?: number; attempt?: number | null; name?: string }]; result: PreparedDownload };
  'prepare-git-graph-archive': { params: [p1: string, p2: string, p3: { ref: string; refType: 'hash' | 'branch' | 'tag' | 'remote-branch'; remote?: string | null; format: 'zip' | 'tar'; suggestedName?: string | null }]; result: PreparedDownload };
  'prepare-gitlab-download': { params: [p1: string, p2: string, p3: { remote?: string | null; jobId: number; what: 'log' | 'artifacts'; name?: string }]; result: PreparedDownload };
  'prepare-history-download': { params: [p1: string, p2: { sections: string[]; since?: string; until?: string }]; result: PreparedDownload };
  'read-download-chunk': { params: [p1: string, p2: number]; result: FileChunk };
  'discard-download': { params: [p1: string]; result: { ok: true } };
  // remote-sent.ts
  'get-send-targets': { params: []; result: SendTarget[] };
  'read-sent-file-chunk': { params: [p1: string, p2: number]; result: FileChunk };
  'send-notification': { params: [p1: { to: SendTo; text: string; files: string[] }]; result: SendAnswer };
  'upload-sent-file-chunk': { params: [p1: string, p2: { upload: string; offset: number; size?: number | null; base64?: string | null; last?: boolean | null; abort?: boolean | null }]; result: SentUploadAnswer };
  // remote-settings.js
  // A folder's own settings, by its key ('project:<folder>'): only the fields it overrides.
  'get-folder-settings': { params: [p1: string]; result: Record<string, unknown> | null };
  'set-folder-settings': { params: [p1: string, p2: object]; result: SavedGlobalSettings | { ok: false; error?: string } };
  // Axiboard's own update on the computer (app-updates.ts): `manual` cannot install it, `off` does not look.
  'updater-state': { params: []; result: { mode: 'auto' | 'manual' | 'off'; phase: 'idle' | 'checking' | 'current' | 'available' | 'downloading' | 'ready' | 'installing' | 'failed'; version?: string; percent?: number; step?: 'checking' | 'asking'; problem?: string; details?: string } };
  'updater-check': { params: []; result: unknown };
  'updater-download': { params: []; result: unknown };
  // The device has asked its user before: the computer does not ask again.
  'updater-install': { params: [p1: true]; result: unknown };
  // What the code of a file says at a place, and the rename of what is there (lsp/device-code.ts).
  'get-code-symbol': { params: [p1: string, p2: string, p3: CodeSymbolAt]; result: CodeSymbolAnswer };
  'rename-code-symbol': { params: [p1: string, p2: string, p3: CodeRenameAt]; result: CodeRenameAnswer };
  'find-code-places': { params: [p1: string, p2: string, p3: CodeSymbolAt & { relation: CodeRelation }]; result: CodeRelatedAnswer };
  'get-code-usage-counts': { params: [p1: string, p2: string]; result: CodeUsageCounts };
  'format-code-file': { params: [p1: string, p2: string, p3: CodeFormatAt]; result: CodeFormatAnswer };
  // A file the device shows, kept open at its language server until it is closed or the connection ends (lsp/device-live.ts).
  'open-code-file': { params: [p1: string, p2: string]; result: CodeFileAnswer };
  'change-code-file': { params: [p1: string, p2: CodeEdit]; result: CodeEdited };
  'close-code-file': { params: [p1: string]; result: boolean };
  'get-code-completions': { params: [p1: string, p2: CodeSpot & { trigger?: string }]; result: CodeCompletions | null };
  'get-code-signature': { params: [p1: string, p2: CodeSpot & { trigger?: string }]; result: CodeSignature | null };
  // A project's language servers (lsp/project-servers.ts), and whether they run at all.
  'get-language-servers': { params: []; result: boolean };
  'set-language-servers': { params: [p1: boolean]; result: { ok: boolean; error?: string } };
  'lsp-project-servers': { params: [p1: string]; result: LanguageServersAnswer };
  'lsp-detect': { params: [p1: string]; result: LanguageServersAnswer };
  'set-project-lsp-server': { params: [p1: string, p2: string, p3: boolean]; result: { ok?: boolean; error?: string } };
  'get-global-settings': { params: []; result: GlobalSettingsInfo };
  'get-knowledge-binary': { params: []; result: { binary: KnowledgeBinary } };
  'get-knowledge-config': { params: []; result: KnowledgeConfig };
  'set-global-settings': { params: [p1: object]; result: SavedGlobalSettings | { ok: false; error?: string } };
  'set-knowledge-config': { params: [p1: unknown, p2: string]; result: Partial<KnowledgeConfig> & { error?: string } };
  // remote-session-extras.js. A session set aside until later, by its id; null brings it back.
  'get-sessions-later': { params: []; result: SessionsLaterAnswer };
  // What the map of the sessions needs beside the lists: for these sessions, and for those that started some and are in no list.
  'get-session-map': { params: [p1: readonly string[], p2: readonly string[]]; result: SessionMapAnswer };
  'get-session-pull-requests': { params: []; result: SessionPullRequestsAnswer };
  'link-pull-request': { params: [p1: string, p2: string]; result: { ok?: boolean; error?: string } };
  'unlink-pull-request': { params: [p1: string, p2: string]; result: { ok?: boolean; error?: string } };
  'get-open-questions': { params: []; result: OpenQuestionDto[] };
  'dismiss-open-question': { params: [p1: string]; result: unknown };
  // What a session of Claude Code asks a permission for, and the answer: the call the device shows, and whether it is allowed.
  'get-asked-permission': { params: [p1: string]; result: PermissionCall | null };
  'answer-permission': { params: [p1: string, p2: string, p3: boolean]; result: { ok: true } | { error: string } };
  'get-changed-sessions': { params: []; result: string[] };
  'get-session-changes': { params: [p1: string]; result: SessionChangeDto[] };
  'undo-session-change': { params: [p1: string, p2: number]; result: { ok: true } | { ok: false; error: string } };
  // remote-handoff.js: a new session that carries on the work of another and may read it.
  'get-session-launch': { params: [p1: string]; result: SessionLaunchDto | null };
  'start-session-again': { params: [p1: string]; result: { sessionId?: string; error?: string } };
  'get-handoffs': { params: []; result: SessionLinksDto };
  'plan-continuation': { params: [p1: string]; result: ContinuationPlanDto | { error: string } };
  'continue-session': { params: [p1: string, p2: { runtime: string; options: Record<string, unknown>; instructions: string }]; result: { sessionId?: string; error?: string } };
  'set-session-later': { params: [p1: string, p2: SetAsideDto | null]; result: { ok: true } | { error: string } };
  // remote-merge-queue.js. A computer that lists activate-merge-queue lets a phone turn the queue and its automatic fixer on and off.
  'activate-merge-queue': { params: [p1: string, p2: MergeQueueRequestDto]; result: MergeQueueActivationDto | { error: string } };
  'deactivate-merge-queue': { params: [p1: string]; result: MergeQueueAnswer };
  'get-merge-queue': { params: [p1: string]; result: MergeQueueStateDto | { error: string } };
  'get-merge-queue-setup': { params: [p1: string]; result: MergeQueueSetupDto | { error: string } };
  'merge-queue-action': { params: [p1: string, p2: MergeQueueRemoteAction]; result: MergeQueueAnswer };
  'read-merge-queue-log': { params: [p1: string, p2: string]; result: { text: string } | { error: string } };
  // remote-factory.js
  'ask-factory': { params: [p1: string, p2: string]; result: FactoryAskAnswerDto | { error: string } };
  'factory-action': { params: [p1: string, p2: FactoryRemoteAction]; result: FactoryActionAnswer };
  // The methods that let a phone do what the Factory tab does: a computer that lists them sends the full state (the hello says).
  'factory-models': { params: [p1: 'openrouter', p2?: { refresh?: boolean }]; result: FactoryModelsDto | { error: string } };
  'factory-preflight': { params: [p1: string, p2: string]; result: FactoryPreflightDto | { error: string } };
  'get-factory-state': { params: [p1: string]; result: FactoryStateDto | { error: string } };
  'get-factory-work-items': { params: [p1: string, p2: FactorySource]; result: FactoryWorkItemDto[] | { error: string } };
  'read-factory-job-file': { params: [p1: string, p2: string, p3: string, p4?: FactoryJobFileOptions]; result: FactoryJobFileDto | { error: string } };
  'save-factory-settings': { params: [p1: string, p2: FactorySettingsPatchDto]; result: FactorySaveAnswer };
  // remote-activity.ts: what the agents did in a project. A computer that lists get-activity has the Activity tab; the history is downloaded on the computer only.
  'get-activity': { params: [p1: string, p2?: { since?: string }]; result: ActivityOverview | { error: string } };
  'get-activity-memory': { params: [p1: string]; result: ActivityMemory | { error: string } };
  'start-memory-update': { params: [p1: string]; result: { sessionId: string } | { error: string } };
  /** The copy by its name, and the hash of memory.md the user was asked about. */
  'restore-memory': { params: [p1: string, p2: string, p3: string]; result: { saved: string | null } | { error: string } };
  'get-activity-settings': { params: [p1: string]; result: ActivitySettings | { error: string } };
  'review-activity': { params: [p1: string]; result: { sessionId: string } | { error: string } };
  'save-activity-setting': { params: [p1: string, p2: ActivityUse, p3: boolean]; result: ActivitySettings | { error: string } };
  'search-activity': { params: [p1: string, p2: ActivitySearch]; result: ActivityPage | { error: string } };
  // remote-dictation.ts: what this device's microphone hears, for the computer to write (dictation.ts). The device names the dictation and numbers its pieces from 0; the last call says how many they were. `isReady`: the computer has an engine now.
  'cancel-dictation': { params: [p1: string]; result: { ok: true } };
  'finish-dictation': { params: [p1: string, p2: number]; result: Dictated };
  'get-dictation': { params: []; result: { isReady: boolean } };
  'send-dictation-piece': { params: [p1: string, p2: number, p3: string]; result: { ok: true } };
  'start-dictation': { params: [p1: string]; result: { ok: true } };
  // remote-speech.ts: the engines that write it, by their id in the list. A download is answered as it starts and goes on without the device; get-speech says where it is.
  'cancel-speech-download': { params: [p1: string]; result: { error: string | null } };
  'delete-speech-engine': { params: [p1: string]; result: { error: string | null } };
  'download-speech-engine': { params: [p1: string]; result: { error: string | null } };
  'get-speech': { params: []; result: SpeechEnginesDto };
  'use-speech-engine': { params: [p1: string]; result: { error: string | null } };
  // remote-local-model.ts: the models that Ollama has on the computer and those that are offered, to choose the one that understands the commands (the voiceModel setting). A download is answered as it starts and goes on without the device; get-local-model says where it is.
  'get-local-model': { params: []; result: LocalModelsDto };
  'download-local-model': { params: [p1: string]; result: { error: string | null } };
  'cancel-local-model-download': { params: []; result: { error: string | null } };
  'try-local-model': { params: []; result: LocalModelTry };
  // remote-voice.ts: what the voice of the computer is at and its board, to look at. The plan that is being carried out can be paused and stopped, by the id the device shows.
  'get-voice': { params: []; result: VoiceNowDto };
  'pause-voice-plan': { params: [p1: string]; result: { error: string | null } };
  'stop-voice-plan': { params: [p1: string]; result: { error: string | null } };
  // remote-voice-plan.ts: the whole board, to read, and the plan to approve, by the text the device shows, and to change. `error`: why it was not done.
  'get-voice-board': { params: []; result: VoiceWholeBoard | null };
  'approve-voice-plan': { params: [p1: VoicePlanExact, p2: 'do-it' | 'guide']; result: { error: string | null } };
  'act-on-voice-plan': { params: [p1: VoicePlanRemoteAct]; result: { error: string | null } };
  // remote-voice-said.ts: what the device says to the voice, which goes on without it. Each answers, and get-voice-turns reads, what this device said alone; words from a device answer no question.
  'get-voice-turns': { params: []; result: VoiceTurnDto[] };
  'say-to-voice': { params: [p1: string]; result: VoiceTurnDto[] };
  'pick-for-voice': { params: [p1: number, p2: number]; result: { ok: boolean } };
  'stop-voice-thinking': { params: []; result: { ok: true } };
  // The CLIs that the user let think about their tasks, by their provider. Taking a yes back answers those that are left.
  'get-voice-thinkers': { params: []; result: VoiceAllowedDto[] };
  'disallow-voice-thinker': { params: [p1: string]; result: VoiceAllowedDto[] };
  // remote-installation.ts: whether what Axiboard works with on the computer is in order, to read. A computer that lists them has the Installation section; one part is checked at a time, by its id in the list.
  'check-installation-part': { params: [p1: string]; result: InstallationRow | { error: string } };
  'get-installation-parts': { params: []; result: InstallationPart[] | { error: string } };
  // remote-lens.ts: codebase-memory-mcp's own page, which listens on the computer alone: the computer asks it for the device. `isClosed`: it is to be opened again first.
  'open-lens': { params: [p1: string, p2: string, p3?: string | null]; result: LensOpened | { error: string } };
  'ask-lens': { params: [p1: LensRequest]; result: LensAnswer | { error: string; isClosed?: true } };
  'read-lens-piece': { params: [p1: string, p2: number]; result: LensPiece | { error: string } };
  'turn-on-lens': { params: []; result: { error?: string } };
  // remote-first-steps.ts: who has still to see Set up Axiboard ('all': nobody closed it in a new install), that it was closed, and whether the computer's GitHub account starred Axiboard.
  'get-first-steps': { params: []; result: 'all' | 'voice' | null };
  'end-first-steps': { params: []; result: { ok: true } };
  'get-github-star': { params: []; result: GithubStar };
  // The end of the computer's log, or what is before the byte a piece began at.
  'read-computer-log': { params: [p1?: Maybe<number>]; result: ComputerLogPiece };
  // remote-shortcuts.ts: the keyboard shortcuts of the computer, as its Settings › Shortcuts changes them.
  'get-computer-shortcuts': { params: []; result: DeviceShortcuts };
  'set-computer-shortcut': { params: [p1: string, p2: DeviceShortcutChange]; result: DeviceShortcutSaved };
  'reset-computer-shortcuts': { params: []; result: { ok: true } };
  // remote-external-apps.ts: the apps outside Axiboard. A token is in the answer to the device that made it, and nowhere else.
  'get-external-apps': { params: []; result: ExternalAppsState };
  'set-external-apps-on': { params: [p1: boolean]; result: ExternalAppsState };
  'add-external-app': { params: [p1: ClientSpec]; result: ExternalAppMade };
  'update-external-app': { params: [p1: string, p2: ClientSpec]; result: { ok: true } | { error: string } };
  'renew-external-app': { params: [p1: string]; result: ExternalAppMade };
  'remove-external-app': { params: [p1: string]; result: { ok: boolean } };
  // remote-maintenance.ts: the room the computer's database takes, and a project's old data in it. A day is YYYY-MM-DD, the computer's.
  'compact-database': { params: []; result: CompactResult | { error: string } };
  'delete-old-project-data': { params: [p1: string, p2: string, p3: OldDataPart[]]; result: OldDataDeleted | { error: string } };
  'get-database-space': { params: []; result: DatabaseState | { error: string } };
  'get-project-data': { params: [p1: string, p2?: string | null]; result: ProjectDataState | { error: string } };
  'get-project-vcs': { params: [p1: string]; result: ProjectVcs };
  // remote-overview.ts: the layout of a project's Overview, saved from the revision it was read with; null saves the common one. A computer that lists get-overview-layout has the Overview made of widgets. Its sources are read by name (SourceData has the type of each value); a name the computer does not know is answered as missing.
  'get-overview-layout': { params: [p1: string]; result: OverviewLayoutDto | { error: string } };
  'read-overview-source': { params: [p1: string, p2: string, p3?: Maybe<{ force?: Maybe<boolean> }>]; result: SourceAnswer<unknown> };
  'reset-overview-layout': { params: [p1: string]; result: ResetOverviewLayoutAnswer };
  'save-overview-layout': { params: [p1: string | null, p2: OverviewLayout, p3: number]; result: SaveOverviewLayoutAnswer };
  /** The project came on the phone's screen (again about once a minute while it stays there), or with false was left. */
  'see-project': { params: [p1: string, p2: boolean]; result: SeeProjectAnswer };
  /**
   * The remote chosen for a repository, one for the computer and its phones; with true, one the phone kept by itself before,
   * which holds only where there is none. A computer that lists it uses the choice wherever a call names no remote, and
   * takes `maxAge` (milliseconds) in the calls for lists: an answer it has had for no longer than that will do.
   */
  'set-chosen-remote': { params: [p1: ChosenRemote, p2?: Maybe<boolean>]; result: ChooseRemoteAnswer };
};

export type { ComputerMethods };
