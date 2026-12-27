// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Starting the session with codebase-memory-mcp: the process, what is told when it goes, and the handshake.

import readline from 'node:readline';
import { codeOf, fieldsOf, messageOf } from '../common/unknown-values';
import { CbmError, PROTOCOL_VERSION, schemasOf } from './cbm-client-protocol';
import { handleLine, rawRequest, send } from './cbm-client-rpc';
import { crashed, failPending, findBinaryOf, stopProcess, type CbmProcess, type FoundBinary, type Session } from './cbm-client-session';

type Exit = { error: Error; code?: undefined; signal?: undefined } | { error?: undefined; code: number | null; signal: NodeJS.Signals | null };

/** The binary to run; throws when there is none or it is too old. */
function usableBinary(session: Session): FoundBinary {
  const found = findBinaryOf(session, { fresh: true });
  if (!found) throw new CbmError('codebase-memory-mcp is not installed', 'cbm-missing');
  if (!found.ok) throw new CbmError(`codebase-memory-mcp ${found.version} is too old for this app`, 'cbm-old', { version: found.version });
  return found;
}

function spawnBinary(session: Session, path: string): CbmProcess {
  const { spawnImpl, cwd, env } = session.settings;
  try {
    return spawnImpl(path, [], { cwd: typeof cwd === 'function' ? cwd() : cwd, env: env(), stdio: ['pipe', 'pipe', 'pipe'] });
  } catch (err) {
    throw new CbmError(`codebase-memory-mcp could not start: ${messageOf(err)}`, 'cbm-start');
  }
}

/** What the session ends with: why the process went, and the last lines it wrote on stderr. */
function exitMessage(how: Exit, stderr: string[]): string {
  const why = how.error ? how.error.message : how.signal || `code ${how.code}`;
  const tail = stderr.join('').trim().split('\n').slice(-2).join(' ');
  const detail = tail ? `: ${tail}` : '';
  return `codebase-memory-mcp stopped (${why})${detail}`;
}

/** Reads the process's output and settles the session when it goes; resolves when it has gone. */
function watchProcess(session: Session, proc: CbmProcess): Promise<Exit> {
  const stderr: string[] = [];
  proc.stderr?.on('data', (d: unknown) => {
    if (stderr.length < 50) stderr.push(String(d));
  });
  proc.stdin.on('error', () => {});
  readline.createInterface({ input: proc.stdout }).on('line', (line: string) => handleLine(session, proc, line));
  const exited = new Promise<Exit>((resolve) => {
    proc.on('error', (err) => resolve({ error: err }));
    proc.on('exit', (code, signal) => resolve({ code, signal }));
  });
  void exited.then((how) => {
    if (session.child !== proc) return;
    session.child = null;
    session.serverInfo = null;
    const lastError = exitMessage(how, stderr);
    session.lastError = lastError;
    failPending(session, new CbmError(lastError, 'cbm-exited'));
    if (!proc.stopping) {
      crashed(session);
      session.settings.log.warn?.(`[cbm] ${lastError}`);
    }
    session.events.emit('change');
  });
  return exited;
}

/** The arguments the tools declare; none when the list cannot be read. */
async function readSchemas(session: Session, proc: CbmProcess): Promise<void> {
  const { startTimeoutMs, log } = session.settings;
  session.schemas = new Map();
  try {
    session.schemas = schemasOf(await rawRequest(session, proc, { method: 'tools/list', params: {}, timeoutMs: startTimeoutMs }));
  } catch (err) {
    log.warn?.('[cbm] tools/list failed; arguments are sent as given', messageOf(err));
  }
}

async function handshake(session: Session, proc: CbmProcess, exited: Promise<Exit>): Promise<void> {
  const { clientInfo, startTimeoutMs } = session.settings;
  const init = await Promise.race<unknown>([
    rawRequest(session, proc, { method: 'initialize', params: { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo }, timeoutMs: startTimeoutMs }),
    exited.then(() => {
      throw new CbmError(session.lastError || 'codebase-memory-mcp stopped while starting', 'cbm-exited');
    }),
  ]);
  send(session, proc, { jsonrpc: '2.0', method: 'notifications/initialized', params: {} });
  await readSchemas(session, proc);
  const info = fieldsOf(init).serverInfo;
  session.serverInfo = info ? fieldsOf(info) : null;
  session.lastError = null;
  session.events.emit('change');
}

export async function startSession(session: Session): Promise<CbmProcess> {
  const found = usableBinary(session);
  const proc = spawnBinary(session, found.path);
  session.child = proc;
  session.liveness.reset();
  session.binary = { path: found.path, version: found.version, source: found.source };
  const exited = watchProcess(session, proc);
  try {
    await handshake(session, proc, exited);
    return proc;
  } catch (err) {
    // A session that never answers counts like one that stops: three in a minute and it waits for reset().
    if (!proc.stopping && codeOf(err) !== 'cbm-exited') crashed(session);
    session.lastError = messageOf(err);
    stopProcess(session, proc);
    throw err;
  }
}
