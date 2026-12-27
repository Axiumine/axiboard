// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The fake window.api answers of the Node Knowledge golden (knowledge.page.ts).
import * as F from './knowledge.fixtures';
import { fieldsIn, isObject } from '../../../src/common/unknown-values';
import { invoke, jsonList } from '../read';

// --- The answers of window.api ---

type Json = Record<string, unknown>;
const clone = (value: unknown): unknown => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

const DEFAULT_TOOLS: Record<string, unknown> = {
  get_architecture: (args: Json) => (String(args.aspects) === 'cycles' ? F.CYCLES : F.ARCHITECTURE),
  get_graph_schema: F.SCHEMA,
  search_graph: (args: Json) => (args.offset ? F.SEARCH_PAGE_2 : F.SEARCH_PAGE_1),
  search_code: (args: Json) => (args.result_offset ? F.CODE_PAGE_2 : F.CODE_PAGE_1),
  get_code_snippet: F.SNIPPET,
  get_file_outline: F.OUTLINE,
  trace_path: (args: Json) => {
    if (args.function_name === 'work-demo-app.src.main.run') return F.TRACE_RUN;
    return args.function_name === 'work-demo-app.src.io.readFile' ? { function: args.function_name, callers: { cols: [], rows: [] }, callees: { cols: [], rows: [] } } : F.TRACE;
  },
  detect_changes: (args: Json) => {
    if (args.scope === 'tests') return F.IMPACT_TESTS;
    return args.impact_cursor ? F.IMPACT_PAGE_2 : F.IMPACT_PAGE_1;
  },
  query_graph: (args: Json) => (args.offset ? F.QUERY_PAGE_2 : F.QUERY_PAGE_1),
  index_status: F.GAPS,
  check_index_coverage: F.COVERAGE_CHECK,
};

/** The IPC methods the Node Knowledge files call. */
const METHODS = [
  'getKnowledgeStatus',
  'knowledgeQuery',
  'knowledgeIndex',
  'knowledgeIndexAll',
  'knowledgeDownloadBinary',
  'knowledgePickBinary',
  'knowledgeRestart',
  'knowledgeImportTracesFile',
  'knowledgeLens',
  'knowledgeLinkCrossRepo',
  'knowledgeModules',
  'knowledgeCompare',
  'knowledgeAdr',
  'knowledgeDeleteIndex',
  'knowledgeDeleteInnerGraph',
  'knowledgePrompt',
  'knowledgeInstallAgents',
  'setKnowledgeSettings',
  'setKnowledgeConfig',
  'setKnowledgeGlobal',
  'openExternal',
  'readProjectFile',
  'createProjectEntry',
  'attachProjectFolder',
];

function adr(args: unknown[]): unknown {
  const opts = fieldsIn(args[2]);
  if (opts.mode === 'outline') return F.ADR_OUTLINE;
  return opts.mode === 'update' ? { ok: true } : { content: F.ADR_TEXT };
}

export class Answers {
  status: unknown = F.fullStatus();
  private methods = new Map<string, unknown>();
  private tools = new Map<string, unknown>();
  private holds = new Map<string, { promise: Promise<unknown>; resolve(value: unknown): void }>();
  private taken = new Map<string, { resolve(value: unknown): void }>();

  setMethod(method: string, value: unknown): void {
    this.methods.set(method, value);
  }
  setTool(tool: string, value: unknown): void {
    this.tools.set(tool, value);
  }
  hold(method: string): void {
    let resolve!: (value: unknown) => void;
    const promise = new Promise<unknown>((r) => {
      resolve = r;
    });
    this.holds.set(method, { promise, resolve });
  }
  release(method: string, value?: unknown): void {
    const held = this.holds.get(method) ?? this.taken.get(method);
    if (!held) throw new Error(`nothing held for ${method}`);
    held.resolve(clone(value ?? { ok: true }));
  }

  call(method: string, args: unknown[]): Promise<unknown> {
    const held = this.holds.get(method);
    if (held) {
      this.holds.delete(method);
      this.taken.set(method, held);
      return held.promise;
    }
    return Promise.resolve(clone(this.value(method, args)));
  }

  private value(method: string, args: unknown[]): unknown {
    const custom = this.methods.get(method);
    if (custom !== undefined) return typeof custom === 'function' ? invoke(custom, ...args) : custom;
    switch (method) {
      case 'getKnowledgeStatus':
        return this.status ?? null;
      case 'knowledgeQuery':
        return this.query(args);
      case 'setKnowledgeSettings':
        return this.settings(args);
      case 'knowledgeAdr':
        return adr(args);
      case 'knowledgeInstallAgents':
        return fieldsIn(args[0]).dryRun ? { output: 'Would add the server to Claude Code\nWould add its skill' } : { ok: true, output: 'Installed' };
      case 'knowledgePickBinary':
        return { canceled: true };
      case 'knowledgeImportTracesFile':
        return { sent: 3, skipped: 1, label: 'run-1' };
      case 'knowledgeLens':
        return F.LENS;
      case 'knowledgeModules':
        return F.MODULES;
      case 'knowledgeCompare':
        return F.COMPARE;
      case 'knowledgePrompt':
        return { text: 'Explore the demo app, graph first.' };
      case 'readProjectFile':
        return { content: '' };
      default:
        return { ok: true };
    }
  }

  private query(args: unknown[]): unknown {
    const [, folder, tool, toolArgs] = args;
    const name = String(tool);
    const answer = this.tools.has(name) ? this.tools.get(name) : DEFAULT_TOOLS[name];
    if (answer === undefined) return { error: `No fixture answers ${name}` };
    return typeof answer === 'function' ? invoke(answer, toolArgs ?? {}, folder) : answer;
  }

  private settings(args: unknown[]): unknown {
    const patch = fieldsIn(args[1]);
    const status = isObject(this.status) ? this.status : null;
    const settings = { ...fieldsIn(status?.settings) };
    for (const [key, value] of Object.entries(patch)) if (key !== 'share') settings[key] = value;
    if (status) {
      status.settings = settings;
      for (const [folder, shared] of Object.entries(fieldsIn(patch.share))) {
        for (const f of jsonList(status.folders ?? [])) if (f.path === folder) f.shared = shared;
      }
    }
    return { settings };
  }
}

export function createAnswers(): Answers {
  return new Answers();
}

export function results(answers: Answers): Record<string, unknown> {
  return Object.fromEntries(METHODS.map((method) => [method, (...args: unknown[]) => answers.call(method, args)]));
}
