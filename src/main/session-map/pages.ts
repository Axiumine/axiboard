// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pages the sessions serve: what the programs they started listen on, when it answers with a page.

import type { MapThing } from '../../../shared/src/session-map/types';
import type { ProcessTable } from '../process-monitor-parsers';
import { collectTree } from '../process-monitor-tree';
import type { OpenPort } from '../process-ports';

export interface PagesDeps {
  /** The sessions that run, with the process each hangs from. */
  running(): { id: string; pid: number }[];
  snapshot(): Promise<ProcessTable>;
  openPorts(): Promise<OpenPort[]>;
  fetch: (address: string, options: RequestInit) => Promise<Pick<Response, 'headers' | 'status' | 'body'>>;
}

/** A server that does not answer by then serves no page for now. */
const WITHIN_MS = 1500;

export class SessionPages {
  readonly #deps: PagesDeps;
  /** What answered at a port of a process: it is asked once, until the process ends. */
  readonly #answers = new Map<string, boolean>();

  constructor(deps: PagesDeps) {
    this.#deps = deps;
  }

  /** The pages of the sessions that run. None is looked for when none runs. */
  async list(): Promise<MapThing[]> {
    const running = this.#deps.running();
    if (!running.length) return [];
    const [table, ports] = await Promise.all([this.#deps.snapshot(), this.#deps.openPorts()]);
    const served = running.flatMap(({ id, pid }) => {
      const tree = new Map(collectTree(table, pid).map((process) => [process.pid, process.name]));
      const own = ports.flatMap(({ pid: owner, port }) => {
        const program = tree.get(owner);
        return program === undefined ? [] : [{ pid: owner, port, sessionId: id, program }];
      });
      // Once each, as a server listens on the two addresses of the computer.
      return [...new Map(own.map((one) => [one.port, one])).values()];
    });
    this.#forgetEnded(ports);
    const isPage = await Promise.all(served.map((one) => this.#isPage(one)));
    return served.filter((_, index) => isPage[index]).map(({ sessionId, port, program }) => ({ id: `${sessionId}:port-${port}`, sessionId, kind: 'page', name: `localhost:${port}`, place: `http://localhost:${port}`, note: program, at: null }));
  }

  #forgetEnded(ports: readonly OpenPort[]): void {
    const open = new Set(ports.map(({ pid, port }) => `${pid}:${port}`));
    for (const key of this.#answers.keys()) if (!open.has(key)) this.#answers.delete(key);
  }

  async #isPage({ pid, port }: OpenPort): Promise<boolean> {
    const key = `${pid}:${port}`;
    const known = this.#answers.get(key);
    if (known !== undefined) return known;
    try {
      const { headers, status, body } = await this.#deps.fetch(`http://localhost:${port}/`, { headers: { accept: 'text/html' }, redirect: 'manual', signal: AbortSignal.timeout(WITHIN_MS) });
      void body?.cancel();
      const isPage = (status >= 300 && status < 400) || (headers.get('content-type') ?? '').includes('text/html');
      this.#answers.set(key, isPage);
      return isPage;
    } catch {
      // It speaks something else, or is still starting: it is asked again.
      return false;
    }
  }
}
