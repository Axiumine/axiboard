// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The apps outside Axiboard that may use its tools (src/main/external), as the
// main process and Settings both speak of them.

/** What an app may do; each level has what the one before it has. */
export const CLIENT_LEVELS = [
  { value: 'read', label: 'Read', help: 'Projects, sessions with their state, plans, and how Axiboard is now.' },
  { value: 'plan', label: 'Read and plan', help: 'Also changes the phases, items and todos of the plans.' },
  { value: 'start', label: 'Read, plan and start', help: 'Also starts Claude sessions, each one after your yes, waits for them and stops them, sends you notifications, and sends text and files of its projects to your devices.' },
] as const;

export type ClientLevel = (typeof CLIENT_LEVELS)[number]['value'];

export const isClientLevel = (value: unknown): value is ClientLevel => CLIENT_LEVELS.some((level) => level.value === value);

/** What the user chooses for an app. */
export interface ClientSpec {
  name: string;
  level: ClientLevel;
  /** Whether it may read what was said and done in the sessions. */
  readsContent: boolean;
  /** Every project, those made later too, instead of `projectIds`. */
  everyProject: boolean;
  projectIds: string[];
}

export interface ExternalClient extends ClientSpec {
  id: string;
  createdAt: number;
  lastUsedAt: number | null;
}

export const NAME_MAX = 60;

/** An address the apps may use: that of a tunnel, which answers only while the tunnel runs. */
export interface ExternalAddress {
  tunnel: 'cloudflare' | 'ngrok';
  url: string;
  isUp: boolean;
}

/** What Settings shows of all this. */
export interface ExternalAppsState {
  isOn: boolean;
  /** Whether Mobile access is on: the tunnels run only then. */
  hasRemoteAccess: boolean;
  addresses: ExternalAddress[];
  clients: ExternalClient[];
  /** Every project, to choose from. */
  projects: { id: string; name: string }[];
}

/** An app with its new token, which is told only here. */
export interface NewClient {
  client: ExternalClient;
  token: string;
}
