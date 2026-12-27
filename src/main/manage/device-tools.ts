// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tools with which an agent sends the user text and files, to the devices
// it names: what Send does in the notification center (sent-center.ts), which
// keeps the limits. Sessions have them, and the apps outside Axiboard that may
// notify the user (external/tool-list.ts).

import os from 'node:os';
import path from 'node:path';
import { MAX_SENT_FILES, MAX_SENT_TEXT } from '../../../shared/src/send-model';
import type { SendAnswer, SendTarget } from '../../../shared/src/send-model';
import { refuse } from '../session-control-messages';
import type { Caller } from '../session-control-read';
import { CHANGES, READS, schema, text, type Tool } from '../tool-schema';

/** Send, as an agent uses it (app/notifications-wiring.ts). */
export interface DeviceSends {
  /** The paired devices, connected or not; never this computer. */
  targets(): SendTarget[];
  /** From a session, or an app outside Axiboard, to the devices with these ids. */
  send(callerId: string, outgoing: { to: string[]; text: string; paths: string[] }): Promise<SendAnswer>;
}

export interface SendArgs {
  to: string[];
  text?: string;
  files?: string[];
}

const MAX_RECEIVERS = 50;
const EVERYONE = 'all';
const NO_DEVICES = 'The user has no other device paired with Axiboard.';
const NO_FOLDER = 'This session has no folder: give full paths.';
const NONE_READY = 'No device of the user can receive this: the app on them has to be updated.';

export const DEVICE_TOOLS: Tool[] = [
  {
    name: 'list_devices',
    description: 'List the user\'s other devices, which send_to_devices sends to: their paired phones and the computers with Axiboard Remote. "online" is whether it is connected now; one that is not "ready" cannot receive until its app is updated.',
    inputSchema: schema({}),
    annotations: READS,
  },
  {
    name: 'send_to_devices',
    description:
      'Send the user a text, files or both, on the devices you choose. Call it only when they ask to have something on a device, such as a file on their phone. Each device gets a notification with the text and the files, to save there; one that is offline ("offline" in the answer) gets it when it connects. If the user names no device, look at list_devices, and ask when it is not clear which. To only tell them something, use notify_user.',
    inputSchema: schema(
      {
        to: { type: 'array', description: 'The devices, each by its name or id from list_devices, or ["all"] for every one that can receive.', items: { type: 'string', minLength: 1, maxLength: 200 }, minItems: 1, maxItems: MAX_RECEIVERS },
        text: text('What to write with it, or the whole of what you send.', { minLength: 0, maxLength: MAX_SENT_TEXT }),
        files: { type: 'array', description: 'The files, from your folder or absolute, 500 MB each at most. Not folders: send a zip.', items: { type: 'string', minLength: 1, maxLength: 4096 }, minItems: 1, maxItems: MAX_SENT_FILES },
      },
      ['to'],
    ),
    annotations: CHANGES,
  },
];

/** Said for a wrong argument instead of the sentence made from the schema (session-control-tools.ts). */
export const DEVICE_ERRORS: Record<string, string> = {
  'send_to_devices.to': `"to" must be a list of 1 to ${MAX_RECEIVERS} devices, each by its name or id from list_devices, or ["all"].`,
  'send_to_devices.files': `"files" must be a list of 1 to ${MAX_SENT_FILES} paths, each of 1 to 4096 characters.`,
};

const isNamed = (name: string, given: string): boolean => name.trim().toLowerCase() === given.trim().toLowerCase();

function deviceOf(targets: SendTarget[], given: string): SendTarget {
  const own = targets.find(({ id }) => id === given);
  if (own) return own;
  const found = targets.filter(({ name }) => isNamed(name, given));
  if (found.length > 1) refuse(`More than one device is called "${given}": give the id that list_devices has.`);
  return found.at(0) ?? refuse(`There is no device "${given}". The devices are: ${targets.map(({ name }) => name).join(', ')}.`);
}

/** The devices an agent named, each once. */
function receivers(targets: SendTarget[], to: string[]): SendTarget[] {
  if (!targets.length) refuse(NO_DEVICES);
  if (!to.some((given) => isNamed(EVERYONE, given))) return [...new Set(to.map((given) => deviceOf(targets, given)))];
  const ready = targets.filter((target) => target.ready);
  return ready.length ? ready : refuse(NONE_READY);
}

const namesOf = (targets: SendTarget[]): string[] => targets.map(({ name }) => name);

/** `paths`: where the files are on this computer, for who may send them. */
export async function sendToDevices(devices: DeviceSends, callerId: string, { to, text: words = '' }: SendArgs, paths: string[]) {
  const chosen = receivers(devices.targets(), to);
  const answer = await devices.send(callerId, { to: chosen.map(({ id }) => id), text: words, paths: [...new Set(paths)] });
  if ('error' in answer) refuse(answer.error);
  const offline = namesOf(chosen.filter(({ online }) => !online));
  return { sentTo: namesOf(chosen), ...(offline.length ? { offline } : {}) };
}

interface DeviceToolsDeps {
  app: { devices: DeviceSends };
  reads: { rowOf(id: string): { projectPath?: string | null } };
}

/** The tools as a session calls them: it reads the files of this computer anyway, with its CLI's own permissions. */
export function createDeviceTools({ app: { devices }, reads }: DeviceToolsDeps) {
  const placeOf = (callerId: string, file: string): string => {
    if (file.startsWith('~/')) return path.join(os.homedir(), file.slice(2));
    return path.isAbsolute(file) ? path.normalize(file) : path.resolve(reads.rowOf(callerId).projectPath ?? refuse(NO_FOLDER), file);
  };
  return {
    list_devices: (): SendTarget[] => devices.targets(),
    send_to_devices: (caller: Caller, args: SendArgs) =>
      sendToDevices(
        devices,
        caller.id,
        args,
        (args.files ?? []).map((file) => placeOf(caller.id, file)),
      ),
  };
}
