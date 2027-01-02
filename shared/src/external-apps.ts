// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The apps outside Axiboard that may use its tools (src/main/external), as the main process, its Settings and those of a
// paired device speak of them: what an app may do, and the words both show.

/** What an app may do; each level has what the one before it has. */
const CLIENT_LEVELS = [
  { value: 'read', label: 'Read', help: 'Projects, sessions with their state, plans, and how Axiboard is now.' },
  { value: 'plan', label: 'Read and plan', help: 'Also changes the phases, items and todos of the plans.' },
  { value: 'start', label: 'Read, plan and start', help: 'Also starts Claude sessions, each one after your yes, waits for them and stops them, sends you notifications, and sends text and files of its projects to your devices.' },
] as const;

type ClientLevel = (typeof CLIENT_LEVELS)[number]['value'];

const isClientLevel = (value: unknown): value is ClientLevel => CLIENT_LEVELS.some((level) => level.value === value);

/** What the user chooses for an app. */
interface ClientSpec {
  name: string;
  level: ClientLevel;
  /** Whether it may read what was said and done in the sessions. */
  readsContent: boolean;
  /** Every project, those made later too, instead of `projectIds`. */
  everyProject: boolean;
  projectIds: string[];
}

interface ExternalClient extends ClientSpec {
  id: string;
  createdAt: number;
  lastUsedAt: number | null;
}

const NAME_MAX = 60;

/** An address the apps may use: that of a tunnel, which answers only while the tunnel runs. */
interface ExternalAddress {
  tunnel: 'cloudflare' | 'ngrok';
  url: string;
  isUp: boolean;
}

/** What Settings shows of all this. */
interface ExternalAppsState {
  isOn: boolean;
  /** Whether Mobile access is on: the tunnels run only then. */
  hasRemoteAccess: boolean;
  addresses: ExternalAddress[];
  clients: ExternalClient[];
  /** Every project, to choose from. */
  projects: { id: string; name: string }[];
}

/** An app with its new token, which is told only here. */
interface NewClient {
  client: ExternalClient;
  token: string;
}

/** An app before the user says anything of it. */
const NEW_APP: ClientSpec = { name: '', level: 'read', readsContent: false, everyProject: false, projectIds: [] };

const TUNNEL_NAMES: Record<ExternalAddress['tunnel'], string> = { cloudflare: 'Cloudflare', ngrok: 'ngrok' };

const EXTERNAL_WORDS = {
  section: 'Apps outside Axiboard',
  allow: 'Let other apps use Axiboard',
  allowHelp: 'An app such as Claude, on the web or on your phone, can read your projects and plans here, and more if you allow it. It comes from the Internet, through the tunnel of Mobile access, with a token you give it. Cloudflare or ngrok, which carry it, can see what passes.',
  isUp: 'It answers now.',
  isDown: 'It does not answer now: the tunnel is not running.',
  hasApps: 'Each app has a token of its own, so that you can remove one and keep the others.',
  noApps: 'No app yet.',
  nameHelp: 'Its questions to you, and the sessions it starts, carry this name.',
  reads: 'Read what was said in sessions',
  readsHelp: 'The messages, the actions of the agents with their results, the notifications and the logs of the tasks. They may hold code and secrets. Without it, the app sees only names and states.',
  projects: 'Projects it sees',
  everyProject: 'Every project, also those you add later',
  projectsHelp: 'The others are not there for it: it is not even told that they exist.',
  renewHelp: 'The one it has stops working at once, and what it is doing now is stopped.',
  removeHelp: 'Its token stops working at once. The sessions it started go on.',
  tokenOnce: 'Copy the token now: Axiboard does not keep it and cannot show it again. Whoever has it can do what you allowed this app.',
  header: 'Value of the Authorization header',
  claudeCode: 'In Claude Code, on another computer',
  otherApps: 'In any other app that uses MCP servers: an HTTP server with the same address and header.',
} as const;

/** "Read and plan · reads what was said · 2 projects · last used 3m ago"; `used`: when it was used last, in words. */
function describeClient({ level, readsContent, everyProject, projectIds, lastUsedAt }: ExternalClient, used: (at: number) => string): string {
  const chosen = `${projectIds.length} project${projectIds.length === 1 ? '' : 's'}`;
  return [CLIENT_LEVELS.find(({ value }) => value === level)?.label, ...(readsContent ? ['reads what was said'] : []), everyProject ? 'every project' : chosen, lastUsedAt === null ? 'never used' : `last used ${used(lastUsedAt)}`].join(' · ');
}

/** The address to give an app: one that answers now, else the first there is. */
const addressToGive = (addresses: readonly ExternalAddress[]): string | undefined => (addresses.find(({ isUp }) => isUp) ?? addresses.at(0))?.url;

const headerOf = (token: string): string => `Bearer ${token}`;

/** The command that adds the server to Claude Code. */
const claudeCodeCommand = (address: string, token: string): string => `claude mcp add --transport http my-axiboard ${address} --header "Authorization: ${headerOf(token)}"`;

export type { ClientLevel, ClientSpec, ExternalClient, ExternalAddress, ExternalAppsState, NewClient };

export { CLIENT_LEVELS, NAME_MAX, NEW_APP, TUNNEL_NAMES, EXTERNAL_WORDS, isClientLevel, describeClient, addressToGive, headerOf, claudeCodeCommand };
