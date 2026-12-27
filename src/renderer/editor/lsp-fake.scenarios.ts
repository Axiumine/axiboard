// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A language server for the tests of lsp.ts: it stands where the main process stands (window.api's lsp calls) and answers
// the JSON-RPC the real client sends, so the real LSPClient runs against it.
import { vi } from 'vitest';

/** A request or notification the client sent. */
export interface Sent {
  id?: number;
  method: string;
  params?: Record<string, unknown>;
}

/** What answers a request: a result, or a thrown error the server sends back as one. */
type Responder = (params: Record<string, unknown>) => unknown;

export interface FakeServer {
  api: {
    onLspMessage: ReturnType<typeof vi.fn>;
    onLspState: ReturnType<typeof vi.fn>;
    lspSend: ReturnType<typeof vi.fn>;
    lspApplyEdits: ReturnType<typeof vi.fn>;
    readFileForPanel: ReturnType<typeof vi.fn>;
  };
  /** Everything the client sent, in order. */
  sent: Sent[];
  /** The answers by method (initialize answers by itself). */
  responders: Record<string, Responder>;
  /** A state event of the main process for a session. */
  state(sessionId: string, state: { state: string; message?: string }): void;
  /** A message of the server for a session. */
  push(sessionId: string, message: Record<string, unknown>): void;
  /** The methods the client sent, in order. */
  methods(): string[];
  /** Waits until the server saw `method`. */
  seen(method: string): Promise<Sent>;
}

type Push = (sessionId: string, message: Record<string, unknown>) => void;

/** Answers a request: initialize with the capabilities, the others with their responder's result, or its error. */
function answerer(push: Push, capabilities: Record<string, unknown>, responders: Record<string, Responder>) {
  return (sessionId: string, request: Sent): void => {
    const id = request.id;
    if (request.method === 'initialize') {
      push(sessionId, { id, result: { capabilities } });
      return;
    }
    const responder = Object.hasOwn(responders, request.method) ? responders[request.method] : undefined;
    try {
      push(sessionId, { id, result: responder ? responder(request.params ?? {}) : null });
    } catch (err) {
      push(sessionId, { id, error: { code: -32000, message: err instanceof Error ? err.message : String(err) } });
    }
  };
}

/** Puts a fake server on window.api: `capabilities` are what it says at initialize. */
export function installFakeServer(capabilities: Record<string, unknown>): FakeServer {
  const sent: Sent[] = [];
  let onMessage: ((sessionId: string, message: string) => void) | null = null;
  let onState: ((sessionId: string, state: unknown) => void) | null = null;
  const responders: Record<string, Responder> = {};
  const push = (sessionId: string, message: Record<string, unknown>): void => {
    onMessage?.(sessionId, JSON.stringify({ jsonrpc: '2.0', ...message }));
  };
  const answer = answerer(push, capabilities, responders);
  const api: FakeServer['api'] = {
    onLspMessage: vi.fn((callback: (sessionId: string, message: string) => void) => {
      onMessage = callback;
      return vi.fn();
    }),
    onLspState: vi.fn((callback: (sessionId: string, state: unknown) => void) => {
      onState = callback;
      return vi.fn();
    }),
    lspSend: vi.fn((sessionId: string, text: string) => {
      const message = JSON.parse(text) as Sent;
      sent.push(message);
      if (message.id !== undefined && message.method)
        queueMicrotask(() => {
          answer(sessionId, message);
        });
    }),
    lspApplyEdits: vi.fn(() => Promise.resolve(null)),
    readFileForPanel: vi.fn(() => Promise.resolve({ ok: false })),
  };
  Object.assign(window, { api });
  return {
    api,
    sent,
    responders,
    state: (sessionId, state) => {
      onState?.(sessionId, state);
    },
    push,
    methods: () => sent.map((message) => message.method),
    seen: (method) =>
      vi.waitFor(() => {
        const found = sent.find((message) => message.method === method);
        if (!found) throw new Error(`the server has not seen ${method}`);
        return found;
      }),
  };
}
