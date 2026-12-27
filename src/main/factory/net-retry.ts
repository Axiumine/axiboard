// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A read of git or GitHub that failed because of the network is asked again a few times, each after a longer wait: a dropped
// connection must not send a job to a person. Only reads go through here: a push, a merge or a comment is never sent twice blindly.

/** The waits before each new try. */
const WAITS_MS = [2_000, 8_000];

/** What git, ssh, gh and curl say when the network (or the server behind it) is the trouble, and not the question. */
const NETWORK = [
  /could not resolve host|name resolution|no such host|network is (?:unreachable|down)|no route to host/i,
  /connection (?:timed out|reset|refused|closed)|operation timed out|i\/o timeout|tls handshake|early eof|unexpected disconnect/i,
  /error connecting to|remote end hung up|http (?:500|502|503|504)\b|\b(?:502 bad gateway|503 service unavailable|504 gateway time-?out)/i,
];

const isNetworkError = (text: string): boolean => NETWORK.some((pattern) => pattern.test(text));

type Sleep = (ms: number) => Promise<void>;

const wait: Sleep = (ms) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/** `ask`, and again while its answer says the network failed, at most twice; the last answer comes back whatever it is. */
async function askAgain<T>(ask: () => Promise<T>, errorOf: (answer: T) => string | null, sleep: Sleep = wait): Promise<T> {
  let answer = await ask();
  for (const ms of WAITS_MS) {
    const error = errorOf(answer);
    if (error === null || !isNetworkError(error)) break;
    await sleep(ms);
    answer = await ask();
  }
  return answer;
}

export { askAgain, isNetworkError };
export type { Sleep };
