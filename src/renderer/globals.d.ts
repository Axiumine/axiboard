// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Types the renderer's TypeScript shares: the bridge islands put on window and
// window.api, typed by the IPC contract (src/common/ipc/types.d.ts).
import type { Unsubscribe, WindowApi } from '../common/ipc/types';
import type { CommandCatalog } from '../../shared/src/command-catalog-model';
import type { PromptImproverSettings } from '../../shared/src/prompt-improver-model';
import type { DiskFolderAnswer } from '../../shared/src/disk-tree';
import type { GraphsDeleted, GraphUsage } from '../../shared/src/graph-groups';
import type { RepoForges } from '../../shared/src/remote/dto-issues';
import type { FileTarget } from '../../shared/src/terminal-links';
import type { ProjectDiskUsage } from '../../shared/src/usage-chart';
import type { OwnerRef, ProcessUsage } from './views/task-manager/types';
import type { SbBridge } from './state/bridge';

declare module 'react' {
  interface CSSProperties {
    /** A custom property set on an element. */
    [name: `--${string}`]: string | number | undefined;
  }
}

// What these members of window.api answer, typed for the pages only: main and the preload compile common/ipc too, and
// these types would bring half of shared/ into their programs.
declare module '../common/ipc/commands-api' {
  interface CommandsApi {
    getCommandCatalog(sessionId?: unknown, options?: unknown): Promise<CommandCatalog | null>;
  }
}

declare module '../common/ipc/types' {
  /** What the prompt improver's settings are read with: them, and what Settings shows beside them. */
  export interface PromptImproverInfo {
    settings: PromptImproverSettings;
    defaultTemplate?: string;
    clis?: string[];
    placeholders?: { name: string; description: string }[];
  }

  interface WindowApi {
    getProjectForges(id?: unknown, opts?: unknown): Promise<{ repositories?: RepoForges[]; isAsking?: true } | null | undefined>;
    resolveTerminalFiles(references?: unknown, context?: unknown): Promise<(FileTarget | null | undefined)[] | null | undefined>;
    getProcessUsage(): Promise<ProcessUsage | null>;
    getProjectDiskUsage(force?: unknown): Promise<ProjectDiskUsage | null>;
    getDiskFolderChildren(dir?: unknown, force?: unknown, limit?: unknown): Promise<DiskFolderAnswer | null>;
    getGraphUsage(force?: unknown): Promise<GraphUsage>;
    deleteGraphs(state?: unknown, names?: unknown): Promise<GraphsDeleted>;
    reindexGraph(name?: unknown): Promise<{ ok: boolean; error?: string }>;
    onTaskManagerOpenOwner(callback: (owner: OwnerRef) => void): Unsubscribe;
    getPromptImproverSettings(): Promise<PromptImproverInfo>;
    onPromptImproverSettingsChanged(callback: (settings: PromptImproverSettings) => void): Unsubscribe;
  }
}

declare global {
  interface Window {
    __ax?: SbBridge;
    api: WindowApi;
  }
  // What Chromium has and TypeScript's own types do not.
  /** A piece of a track's sound (WebCodecs' AudioData, as far as this reads it). */
  interface SoundFrame {
    numberOfFrames: number;
    copyTo(into: Float32Array, options: { planeIndex: number; format: string }): void;
    close(): void;
  }
  interface AudioContextOptions {
    /** Where the sound comes out: nowhere, with 'none'. */
    sinkId?: string | { type: 'none' };
  }
  const MediaStreamTrackProcessor: new (options: { track: MediaStreamTrack }) => { readable: ReadableStream<SoundFrame> };
}

export {};
