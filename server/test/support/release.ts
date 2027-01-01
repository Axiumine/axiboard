// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A release served on this computer, and an install made by the real install-server.sh in a home folder of its own: no
// test of an update goes to the network.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../../scripts/install-server.sh', import.meta.url));
export const ARCH = process.arch === 'arm64' ? 'arm64' : 'x64';
export const nameOf = (version: string): string => `Axiboard-Server-${version}-linux-${ARCH}.tar.gz`;
export const downloads = (version: string): string => `/Axiumine/axiboard/releases/download/v${version}/${nameOf(version)}`;

export function temp(t: TestContext): string {
  const folder = mkdtempSync(join(tmpdir(), 'axiboard-update-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

/** An archive as pack.mjs lays it out, whose programs print their version; answers its path. */
export function archive(folder: string, version: string): string {
  const name = nameOf(version).replace('.tar.gz', '');
  for (const [file, said] of [
    ['bin/axiboard-server', version],
    ['node/bin/node', `node ${version}`],
  ] as const) {
    mkdirSync(join(folder, name, file, '..'), { recursive: true });
    writeFileSync(join(folder, name, file), `#!/bin/sh\necho '${said}'\n`, { mode: 0o755 });
  }
  mkdirSync(join(folder, name, 'resources'), { recursive: true });
  copyFileSync(SCRIPT, join(folder, name, 'resources', 'install-server.sh'));
  const made = join(folder, nameOf(version));
  execFileSync('/usr/bin/tar', ['-czf', made, '-C', folder, name]);
  writeFileSync(`${made}.sha256`, `${sha256(readFileSync(made))}  ${nameOf(version)}\n`);
  return made;
}

export const sha256 = (bytes: Buffer | string): string => createHash('sha256').update(bytes).digest('hex');

/** A home with `version` installed by the script, and the environment its launcher would give. */
export function installed(t: TestContext, version: string): { home: string; base: string; env: NodeJS.ProcessEnv } {
  const home = temp(t);
  const env = { HOME: home, PATH: process.env['PATH'], AXIBOARD_SERVER_INSTALL: 'archive' };
  execFileSync('/bin/sh', [SCRIPT, '--from', archive(temp(t), version)], { env });
  const base = join(home, '.local', 'share', 'axiboard-server');
  return { home, base, env: { ...env, AXIBOARD_SERVER_ROOT: join(base, version) } };
}

type Answer = (response: ServerResponse) => void;

export const gives =
  (body: Buffer | string, status = 200): Answer =>
  (response) => {
    response.writeHead(status, { 'content-length': String(Buffer.byteLength(body)) });
    response.end(body);
  };

export interface Served {
  readonly routes: Map<string, Answer>;
  /** `fetch`, with GitHub's addresses answered by the server of this computer. */
  readonly fetch: typeof fetch;
  readonly origin: string;
}

export async function serve(t: TestContext): Promise<Served> {
  const routes = new Map<string, Answer>();
  const server = createServer((request, response) => {
    const answer = routes.get(request.url ?? '') ?? gives('Not here', 404);
    answer(response);
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const address = server.address();
  const origin = `http://127.0.0.1:${typeof address === 'object' && address !== null ? address.port : 0}`;
  const local: typeof fetch = (input, init) => fetch(typeof input === 'string' ? input.replace(/^https:\/\/(api\.)?github\.com/, origin) : input, init);
  return { routes, fetch: local, origin };
}

/** The latest release is `version`, with the archive in `file`. */
export function publish({ routes }: Served, version: string, file: string): void {
  routes.set('/repos/Axiumine/axiboard/releases/latest', gives(JSON.stringify({ tag_name: `v${version}` })));
  routes.set(downloads(version), gives(readFileSync(file)));
  routes.set(`${downloads(version)}.sha256`, gives(readFileSync(`${file}.sha256`)));
}
