// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The engine's own rules for the parameters of a call, loaded from src/main and never copied: the allow() tables of its
// remote-*.ts. The modules that list their methods only when the engine offers them are offered here with nothing behind.
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const MAIN = path.join(import.meta.dirname, '..', '..', '..', 'src', 'main');
const load = createRequire(import.meta.url);

type Call = (...given: unknown[]) => unknown;

/** What each of them asks of the engine while it lists its methods: nothing is ever called afterwards. */
const nothing = (): void => undefined;
const OFFERED_LATER: readonly (readonly [module: string, offer: string, given: readonly unknown[]])[] = [
  ['remote-dictation.ts', 'offerDictation', [{}]],
  ['remote-handoff.ts', 'offerContinuation', [{}]],
  ['remote-local-model.ts', 'offerLocalModels', [{}]],
  ['remote-speech.ts', 'offerEngines', [{}, {}]],
  ['remote-voice.ts', 'offerVoice', [{ board: { view: () => null }, plans: {}, turns: () => [], onListening: nothing, addSink: nothing }]],
];

const isCall = (value: unknown): value is Call => typeof value === 'function';

function exported(module: string, name: string): Call {
  const loaded: unknown = load(path.join(MAIN, module));
  const found: unknown = typeof loaded === 'object' && loaded !== null ? Reflect.get(loaded, name) : undefined;
  if (!isCall(found)) throw new Error(`src/main/${module} has no ${name}`);
  return found;
}

function loadRules(): Call {
  const refusal = exported('remote-api.ts', 'refusal');
  const listing = readdirSync(MAIN).filter((name) => name.startsWith('remote-') && name.endsWith('.ts') && readFileSync(path.join(MAIN, name), 'utf8').includes('allow('));
  for (const name of listing) load(path.join(MAIN, name));
  for (const [module, offer, given] of OFFERED_LATER) exported(module, offer)(...given);
  return refusal;
}

let rules: Call | null = null;

/** Why the engine would refuse this call for its parameters, as they travel to it, or null when it takes them. */
export function refusedByEngine(method: string, params: readonly unknown[]): string | null {
  rules ??= loadRules();
  const wire: unknown = JSON.parse(JSON.stringify(params));
  const said = rules(method, wire);
  return typeof said === 'string' ? said : null;
}
