// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "New squad…" for a paired device: the presets and the squads of agents the computer's dialog offers, and the window's own handler that
// starts one (app/squad-start.ts). Its sessions start as every session a device starts: unattended. And "Squad messages" in
// a session's menu: the text of the file the window opens, as a device is told no path of the data folder.

import fs from 'node:fs';

import * as SquadPresetsModule from '../common/squad-presets';
import { fieldsOf } from '../common/unknown-values';
import { squadsAsPresets } from './agents/squads/launch';
import type { AgentSquads } from './agents/squads/service';
import { allow } from './remote-api';
import { fields, isPlainObject, isString, optional, type Check } from './remote-checks';

/** common/squad-presets.ts is a UMD module: its module.exports is the default export, here and in the built app. */
const presetsModule: { default?: unknown } = SquadPresetsModule;

const isId = isString(200);
/** A CLI chosen for a member, by the member's name; which CLIs a squad takes is checked as it is planned. */
const isClis: Check = (v) => isPlainObject(v) && Object.keys(v).length <= 20 && Object.values(v).every(isString(50));
const isRequest = fields({ projectId: isId, trackId: optional(isId), presetId: isString(50), goal: isString(20_000), clis: isClis }, ['projectId', 'presetId', 'goal', 'clis']);

let agentSquads: (() => AgentSquads) | null = null;

/** Gives the methods the squads of agents (app/squad-start.ts). */
export function bindRemoteSquads(get: () => AgentSquads): void {
  agentSquads = get;
}

allow('get-squad-presets', [], {
  run: () => {
    const { SQUAD_PRESETS: presets, SQUAD_CLIS: clis } = fieldsOf(presetsModule.default);
    const ofAgents = agentSquads ? squadsAsPresets(agentSquads()) : { presets: {}, squads: [] };
    return { presets: { ...fieldsOf(presets), ...ofAgents.presets }, clis, squads: ofAgents.squads };
  },
});
allow('start-squad', [isRequest]);

/** More than a phone draws at once: the newest messages are at the end. */
const MOST_CHARS = 500_000;

function readMessages(story: { file: string } | { error: string }): { text: string } | { error: string } {
  if ('error' in story) return story;
  const text = fs.readFileSync(story.file, 'utf8');
  return { text: text.length > MOST_CHARS ? `*The oldest messages are left out.*\n\n${text.slice(-MOST_CHARS)}` : text };
}

/** Gives the devices the messages of a session's squad, written now (ipc/squads.ts). */
export function offerSquadMessages(storyOf: (sessionId: string) => { file: string } | { error: string }): void {
  allow('read-squad-messages', [isId], { run: (_client: unknown, sessionId: string) => readMessages(storyOf(sessionId)) });
}
