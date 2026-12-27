// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One request to Ollama, and its answer a line at a time. Node's own http, with
// an agent of ours: it follows no redirect and asks no proxy, so what is said to
// the model goes to this computer and nowhere else.
import http from 'node:http';
import { fieldsOf, messageOf } from '../../common/unknown-values';
import type { Endpoint } from './address';
import { ModelProblem, problem } from './problem';

export interface Asked {
  path: string;
  /** With a body it is a POST. */
  body?: object;
  /** Ends it, and Ollama's work on it: it stops when the connection closes. */
  signal: AbortSignal;
}

/** Longer than this a line is no answer of Ollama's. */
const MAX_LINE = 4_000_000;
/** What Ollama says when a model writes a call of a tool that cannot be read. */
const UNREADABLE_CALL = /syntax error|tool call|unexpected end of json/i;

const agent = new http.Agent({ keepAlive: false });

function connect({ host, port }: Endpoint, { path, body, signal }: Asked): Promise<http.IncomingMessage> {
  return new Promise((resolve, reject) => {
    const sent = body && JSON.stringify(body);
    const request = http.request(
      {
        host,
        port,
        path,
        agent,
        signal,
        method: sent ? 'POST' : 'GET',
        headers: sent ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(sent) } : {},
      },
      resolve,
    );
    request.on('error', reject);
    request.end(sent);
  });
}

async function* linesOf(answer: http.IncomingMessage): AsyncGenerator<string> {
  let rest = '';
  const pieces: AsyncIterable<unknown, unknown, unknown> = answer.setEncoding('utf8');
  for await (const piece of pieces) {
    rest += String(piece);
    const end = rest.lastIndexOf('\n') + 1;
    yield* rest.slice(0, end).split('\n');
    rest = rest.slice(end);
    if (rest.length > MAX_LINE) problem('too-long', 'A line of Ollama has no end');
  }
  yield rest;
}

function parsed(line: string): Record<string, unknown> {
  try {
    return fieldsOf(JSON.parse(line));
  } catch (err) {
    return problem('failed', 'Ollama answered with something that is no JSON', err);
  }
}

/** What Ollama's own words of an error stand for. They may quote what the model wrote: only the status is kept. */
function refusalOf(status: number | undefined, said: string): ModelProblem {
  if (status === 403) return new ModelProblem('cloud', 'Ollama refused it: 403');
  if (status === 404) return new ModelProblem('missing', 'Ollama does not have it: 404');
  return new ModelProblem(UNREADABLE_CALL.test(said) ? 'bad-call' : 'failed', `Ollama answered ${status}`);
}

function whyBroken(err: unknown, signal: AbortSignal): ModelProblem {
  if (err instanceof ModelProblem) return err;
  if (signal.aborted) return new ModelProblem('cancelled', 'It was cancelled', err);
  return new ModelProblem('offline', `Ollama does not answer: ${messageOf(err)}`, err);
}

/** Each line of an answer, or the refusal it is. */
async function* answered(answer: http.IncomingMessage): AsyncGenerator<Record<string, unknown>> {
  const { statusCode: status } = answer;
  for await (const line of linesOf(answer)) {
    if (!line.trim()) continue;
    if (status !== 200) throw refusalOf(status, line);
    const fields = parsed(line);
    if (typeof fields.error === 'string') throw refusalOf(500, fields.error);
    yield fields;
  }
  if (status !== 200) throw refusalOf(status, '');
}

/** Each line of the answer, as it comes. Whatever goes wrong is a ModelProblem. */
export async function* ask(endpoint: Endpoint, asked: Asked): AsyncGenerator<Record<string, unknown>, void, undefined> {
  try {
    yield* answered(await connect(endpoint, asked));
  } catch (err) {
    throw whyBroken(err, asked.signal);
  }
}

/** An answer of one line. */
export async function askOnce(endpoint: Endpoint, asked: Asked): Promise<Record<string, unknown>> {
  const lines = ask(endpoint, asked);
  try {
    const first = await lines.next();
    return first.done ? problem('failed', 'Ollama answered nothing') : first.value;
  } finally {
    // The rest of the answer is not read: this lets go of the connection.
    await lines.return(undefined);
  }
}
