// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The fakes of OpenCode's service that test/opencode-sessions*.test.js asks.

function fakeService(answer = () => ({ status: 200, body: null })) {
  const requests = [];
  return {
    requests,
    async request(method, path, options = {}) {
      requests.push({ method, path, ...options });
      return answer(method, path, options);
    },
  };
}

// --- Models, states and stops (design 5c) ---
//
// A fake of the shared service with the shapes of OpenCode 2.4.1 and 2.4.3's API, as the trials ran them: `data`, the
// effort as `model.variant`, a list of models with `{ location, data }`, `/api/session/active` as
// `{ data: { <id>: { type: 'running' } } }` for the whole service (a session waiting for the user is in it too), a
// session's own route for any folder, pending permission requests and forms only for the folder asked (without one,
// the home folder's: none of the project's), `{ interrupted }` for an interrupt, 204 for a new model.

const FOLDER = '/Users/demo/app';

const modelInfo = (providerID, id, variants = [], more = {}) => ({
  id,
  modelID: id,
  providerID,
  name: id,
  capabilities: { tools: true },
  variants: variants.map((variant) => ({ id: variant })),
  time: { released: 0 },
  cost: [],
  status: 'active',
  enabled: true,
  limit: { context: 128000, output: 8192 },
  ...more,
});

const sessionInfo = (id, parentID, model) => ({
  id,
  ...(parentID && { parentID }),
  projectID: 'prj_demo',
  cost: 0,
  tokens: { input: 0, output: 0 },
  time: { created: 1, updated: 1 },
  location: { directory: FOLDER },
  ...(model && { model }),
});

/** The service: `world` holds what it knows, and changes as an OpenCode would. Each request is kept. */
function fakeOpencode(world = {}) {
  const state = {
    models: [modelInfo('fake', 'fake', ['low', 'medium', 'high']), modelInfo('fake', 'fake2', ['quick', 'deep'])],
    defaultModel: 'fake/fake',
    sessions: {},
    active: new Set(),
    permissions: [],
    forms: [],
    automations: [],
    answers: {},
    onInterrupt: () => {},
    modelsFrom: 0,
    folder: FOLDER,
    ...world,
  };
  const requests = [];
  const answer = (status, body = null) => ({ status, body });
  const listRoute = (method, at, directory) => {
    if (method === 'GET' && at === '/api/model') {
      if (requests.filter((request) => request.path.startsWith('/api/model?') || request.path === '/api/model').length <= state.modelsFrom) {
        return answer(200, { location: { directory }, data: state.models.slice(0, 1) }); // the list right after a start
      }
      return answer(200, { location: { directory }, data: state.models });
    }
    if (method === 'GET' && at === '/api/model/default') {
      const [providerID, id] = (state.defaultModel || '').split('/');
      return answer(200, { location: { directory }, data: state.models.find((m) => m.providerID === providerID && m.id === id) ?? null });
    }
    if (method === 'GET' && at === '/api/session/active') {
      return answer(200, { data: Object.fromEntries([...state.active].map((id) => [id, { type: 'running' }])) });
    }
    return null;
  };
  const sessionRoute = (method, at, body) => {
    let match = /^\/api\/session\/(ses_\w+)$/.exec(at);
    if (match && method === 'GET') {
      return state.sessions[match[1]] ? answer(200, { data: state.sessions[match[1]] }) : answer(404, { _tag: 'SessionNotFoundError', sessionID: match[1] });
    }
    match = /^\/api\/session\/(ses_\w+)\/model$/.exec(at);
    if (match && method === 'POST') {
      if (!state.sessions[match[1]]) return answer(404, { _tag: 'NotFoundError' });
      state.sessions[match[1]].model = body.model;
      return answer(204);
    }
    match = /^\/api\/session\/(ses_\w+)\/interrupt$/.exec(at);
    if (match && method === 'POST') {
      const interrupted = state.active.delete(match[1]);
      state.onInterrupt(match[1], state);
      return answer(200, { interrupted });
    }
    return null;
  };
  const askedRoute = (method, at, directory) => {
    if (method === 'GET' && at === '/api/permission/request') return answer(200, { location: { directory }, data: directory === state.folder ? state.permissions : [] });
    if (method === 'GET' && at === '/api/form') return answer(200, { location: { directory }, data: directory === state.folder ? state.forms : [] });
    if (method === 'GET' && at === '/api/experimental/automation') return answer(200, { data: state.automations });
    return null;
  };
  const route = (method, path, directory, body) => {
    const at = new URL(path, 'http://service').pathname;
    return listRoute(method, at, directory) ?? sessionRoute(method, at, body) ?? askedRoute(method, at, directory) ?? answer(404, { _tag: 'NotFoundError' });
  };
  return {
    state,
    requests,
    async request(method, path, options = {}) {
      requests.push({ method, path, ...options });
      if (options.signal?.aborted) return answer(0);
      const given = state.answers[`${method} ${path.split('?')[0]}`];
      if (given) return typeof given === 'function' ? given(state, options) : given;
      return route(method, path, options.directory, options.body);
    },
  };
}

/** Time that passes at once: each wait moves the clock and resolves on the next turn. */
function fakeTimers() {
  const timers = {
    at: 0,
    now: () => timers.at,
    setTimeout: (fn, ms) => {
      timers.at += ms;
      setImmediate(fn);
      return {};
    },
    clearTimeout() {},
  };
  return timers;
}

module.exports = { fakeService, FOLDER, modelInfo, sessionInfo, fakeOpencode, fakeTimers };
