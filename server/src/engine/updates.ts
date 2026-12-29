// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The notice of a new version. As the desktop app does (src/main/app-updates.ts), it asks GitHub for the latest release
// after the start and every four hours; unlike it, it installs nothing: it gives the command that does, for the way this
// copy was installed, which the launcher and the Docker image say in AXIBOARD_SERVER_INSTALL.
import { REPOSITORY, REPOSITORY_URL, releasePage } from '../../../src/common/repository';

export type InstallKind = 'archive' | 'deb' | 'docker';

export interface UpdateNotice {
  readonly version: string;
  /** What to run on the server to have it. */
  readonly command: string;
  /** The page of its release. */
  readonly page: string;
}

/** The part of `fetch` that is used; a test gives its own. */
export type Get = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<{ ok: boolean; json: () => Promise<unknown> }>;

const FIRST_CHECK_MS = 5000;
const CHECK_EVERY_MS = 4 * 60 * 60 * 1000;
const ANSWER_MS = 10_000;
const LATEST = `https://api.github.com/repos/${REPOSITORY.owner}/${REPOSITORY.name}/releases/latest`;
const RELEASE = /^(\d+)\.(\d+)\.(\d+)$/;
const REGISTRY = 'https://ghcr.io';
const IMAGE = 'axiumine/axiboard-server';
/** One name for both processors. */
const INDEX_TYPES = 'application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json';

/** How this copy was installed, or null when it runs from its source. */
export function installKind(env: NodeJS.ProcessEnv): InstallKind | null {
  const kind = env['AXIBOARD_SERVER_INSTALL'];
  return kind === 'archive' || kind === 'deb' || kind === 'docker' ? kind : null;
}

/** The command that installs `version` over a copy installed that way. */
export function updateCommand(kind: InstallKind, version: string, arch: string): string {
  // The container is then made again from it (docs/guide.md, Updating the container).
  if (kind === 'docker') return `docker pull ghcr.io/${IMAGE}:latest`;
  if (kind === 'archive') return `curl -fsSL ${REPOSITORY_URL}/releases/latest/download/install-server.sh | sh`;
  const file = `axiboard-server_${version}_${arch === 'arm64' ? 'arm64' : 'amd64'}.deb`;
  return `curl -fsSLO ${REPOSITORY_URL}/releases/download/v${version}/${file} && sudo apt install ./${file}`;
}

/** Whether `latest` is a release newer than `current`. A test package (1.2.3-test.1) is told of none. */
export function isNewer(latest: string, current: string): boolean {
  const next = RELEASE.exec(latest);
  const mine = RELEASE.exec(current);
  if (!next || !mine) return false;
  const differs = [1, 2, 3].find((part) => next[part] !== mine[part]);
  return differs !== undefined && Number(next[differs]) > Number(mine[differs]);
}

const tagOf = (body: unknown): unknown => (typeof body === 'object' && body !== null && 'tag_name' in body ? body.tag_name : null);

/** The version of the latest release, or null when GitHub does not say: it is asked again later. */
export async function latestVersion(get: Get): Promise<string | null> {
  try {
    const answer = await get(LATEST, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'axiboard-server' }, signal: AbortSignal.timeout(ANSWER_MS) });
    const tag = answer.ok ? tagOf(await answer.json()) : null;
    return typeof tag === 'string' ? tag.replace(/^v/, '') : null;
  } catch {
    return null;
  }
}

const tokenOf = (body: unknown): unknown => (typeof body === 'object' && body !== null && 'token' in body ? body.token : null);

/**
 * Whether the image of `version` is in the registry: it is made only once the release is published, and takes a while.
 * The token is the one the registry gives anybody for a public image.
 */
export async function imageExists(version: string, get: Get): Promise<boolean> {
  try {
    const signal = AbortSignal.timeout(ANSWER_MS);
    const asked = await get(`${REGISTRY}/token?scope=repository:${IMAGE}:pull`, { headers: { 'User-Agent': 'axiboard-server' }, signal });
    const token = asked.ok ? tokenOf(await asked.json()) : null;
    if (typeof token !== 'string') return false;
    const manifest = await get(`${REGISTRY}/v2/${IMAGE}/manifests/${version}`, { headers: { Accept: INDEX_TYPES, Authorization: `Bearer ${token}`, 'User-Agent': 'axiboard-server' }, signal });
    return manifest.ok;
  } catch {
    return false;
  }
}

export interface WatchOptions {
  /** The version that runs (Engine.version). */
  readonly current: string;
  readonly env: NodeJS.ProcessEnv;
  readonly arch: string;
  /** Told once for each newer version. */
  readonly tell: (notice: UpdateNotice) => void;
  readonly get?: Get;
}

/** Looks for a new version from now on; answers how to stop. AXIBOARD_UPDATES=off switches it off, as on the desktop. */
export function watchUpdates({ current, env, arch, tell, get = fetch }: WatchOptions): () => void {
  const kind = installKind(env);
  if (!kind || env['AXIBOARD_UPDATES'] === 'off') return () => undefined;
  let told: string | null = null;
  const check = async (): Promise<void> => {
    const version = await latestVersion(get);
    if (version === null || version === told || !isNewer(version, current)) return;
    // A container is told once there is an image to pull: asked again at the next check.
    if (kind === 'docker' && !(await imageExists(version, get))) return;
    told = version;
    tell({ version, command: updateCommand(kind, version, arch), page: releasePage(version) });
  };
  const first = setTimeout(() => void check(), FIRST_CHECK_MS);
  const again = setInterval(() => void check(), CHECK_EVERY_MS);
  // It never keeps the program open.
  first.unref();
  again.unref();
  return () => {
    clearTimeout(first);
    clearInterval(again);
  };
}
