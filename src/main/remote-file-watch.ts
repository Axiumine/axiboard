// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files a paired device has open, followed as the computer's own viewers follow theirs (app/file-watch.ts): when one
// changes on disk, that device alone is told, and reads it again. Only a file it may read (remote-drafts.ts finds it), and
// by an id, as its drafts. The watches end with the connection.

import { stagedVersion } from './git';
import type { DraftPlace } from '../../shared/src/remote/dto-drafts';
import type { FileWatched } from '../../shared/src/remote/dto-files';
import { allow } from './remote-api';
import { isString } from './remote-checks';
import { draftId, isPlace } from './remote-drafts';

allow('watch-open-file', [isPlace], { local: true });
allow('unwatch-open-file', [isString(64)], { local: true });
allow('get-file-change-base', [isPlace], { local: true });

/** More than a device shows at once: one that never lets go must not watch without end. */
const MOST_WATCHED = 50;

interface Device {
  send(message: unknown): void;
}

export interface RemoteFileWatchDeps {
  /** The path of a file a device may read; null for any other. */
  pathOf: (place: DraftPlace) => string | null;
  /** Opens the file off the main thread: what macOS asks first is answered there (remote-listed-files.ts). */
  probe: (filePath: string) => Promise<void>;
  /** The computer's watches: one for every file, however many have it open. */
  watches: { watch: (filePath: string) => { ok: boolean; error?: unknown }; unwatch: (filePath: string) => unknown };
  /** Hears every event of the computer. */
  addSink: (sink: (channel: string, args: unknown[]) => void) => unknown;
  staged?: typeof stagedVersion;
}

const REFUSED = { ok: false, error: 'Not a file this device can read' } as const;

/** What each device has open, and how many of its screens have it. */
class DeviceWatches {
  private readonly open = new Map<Device, Map<string, number>>();
  private readonly left = new WeakSet<Device>();
  private readonly deps: RemoteFileWatchDeps;

  constructor(deps: RemoteFileWatchDeps) {
    this.deps = deps;
  }

  /** A file changed on disk: the devices that have it open are told. */
  changed(filePath: string): void {
    for (const [device, files] of this.open) if (files.has(filePath)) device.send({ event: 'open-file-changed', args: [draftId(filePath)] });
  }

  async watch(device: Device, place: DraftPlace): Promise<FileWatched> {
    const { pathOf, probe } = this.deps;
    const filePath = pathOf(place);
    if (!filePath) return REFUSED;
    try {
      await probe(filePath);
    } catch {
      return { ok: false, error: 'The file cannot be read now' };
    }
    // It went while the file was being opened: nobody would ever let go of the watch.
    return this.left.has(device) ? REFUSED : this.follow(device, filePath);
  }

  private follow(device: Device, filePath: string): FileWatched {
    const files = this.open.get(device) ?? new Map<string, number>();
    const users = files.get(filePath) ?? 0;
    if (!users && files.size >= MOST_WATCHED) return { ok: false, error: 'Too many files are open' };
    if (!users && !this.deps.watches.watch(filePath).ok) return { ok: false, error: 'The file cannot be followed' };
    files.set(filePath, users + 1);
    this.open.set(device, files);
    return { ok: true, id: draftId(filePath) };
  }

  /** By the id `watch` gave: the file may be gone by now, and its path with it. */
  unwatch(device: Device, id: string): boolean {
    const files = this.open.get(device);
    const [filePath, users] = [...(files ?? [])].find(([each]) => draftId(each) === id) ?? [];
    if (!files || filePath === undefined || users === undefined) return false;
    if (users > 1) files.set(filePath, users - 1);
    else {
      files.delete(filePath);
      this.deps.watches.unwatch(filePath);
    }
    return true;
  }

  /** The device went: nothing of it is followed any more. */
  gone(device: Device): void {
    this.left.add(device);
    for (const filePath of this.open.get(device)?.keys() ?? []) this.deps.watches.unwatch(filePath);
    this.open.delete(device);
  }
}

export function createRemoteFileWatch(deps: RemoteFileWatchDeps) {
  const { pathOf, addSink, staged = stagedVersion } = deps;
  const watches = new DeviceWatches(deps);
  addSink((channel, [filePath]) => {
    if (channel === 'file-changed') watches.changed(String(filePath));
  });
  return {
    methods: {
      'watch-open-file': (device: Device, place: DraftPlace) => watches.watch(device, place),
      'unwatch-open-file': (device: Device, id: string) => watches.unwatch(device, id),
      // What the marks beside the lines are measured from: git's staged copy, as in the computer's editors.
      'get-file-change-base': async (_device: Device, place: DraftPlace) => {
        const filePath = pathOf(place);
        return { base: filePath ? await staged(filePath) : null };
      },
    },
    gone: (device: Device) => {
      watches.gone(device);
    },
  };
}
