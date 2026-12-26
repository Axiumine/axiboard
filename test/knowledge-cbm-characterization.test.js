// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Characterization of knowledge, cbm-locator and cbm-client exports that no
// other test pins: their outputs today, so the TypeScript port keeps them.
// Expected values were captured from the JavaScript version.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const knowledge = require(srcPaths.file('knowledge'));
const locator = require(srcPaths.file('cbm-locator'));
const client = require(srcPaths.file('cbm-client'));

const EXPECTED = {
  "constants": {
    "CONFIG_KEYS": {
      "auto_index": "bool",
      "auto_index_limit": "count",
      "auto_watch": "bool",
      "watch_non_git": "bool",
      "ignore_worktrees": "bool",
      "doc_candidates": [
        "auto",
        "true",
        "false"
      ],
      "index_max_files": "limit",
      "index_max_source_mb": "limit",
      "index_max_rss_mb": "limit",
      "index_max_duration_seconds": "limit",
      "ui_enabled": "bool",
      "ui_port": "port"
    },
    "LENS_WORKSPACES": {
      "set": [
        "explore",
        "galaxy",
        "architecture",
        "adr",
        "coverage",
        "system"
      ]
    },
    "PROJECT_MODE": "project",
    "CONFIG_DEFAULTS": {
      "auto_index": {
        "from": "false",
        "to": "true"
      },
      "auto_index_limit": {
        "from": "50000",
        "to": "2147483647"
      }
    },
    "READ_TOOLS": {
      "set": [
        "search_graph",
        "search_code",
        "trace_path",
        "get_code_snippet",
        "get_file_outline",
        "get_graph_schema",
        "get_architecture",
        "query_graph",
        "detect_changes",
        "index_status",
        "check_index_coverage"
      ]
    }
  },
  "cypher": [
    [
      "MATCH (n) RETURN n",
      true
    ],
    [
      "match (n) delete n",
      false
    ],
    [
      "MATCH (n {name: 'CREATE'}) RETURN n",
      true
    ],
    [
      "MATCH (n) // SET x\nRETURN n",
      true
    ],
    [
      "MATCH (n) /* MERGE */ RETURN n",
      true
    ],
    [
      "CALL db.labels()",
      false
    ],
    [
      "MATCH (n) RETURN n.set",
      true
    ],
    [
      "MATCH (n) SET n.x = 1",
      false
    ],
    [
      "",
      true
    ],
    [
      "MATCH (n) RETURN \"DROP\" AS x",
      true
    ],
    [
      "LOAD CSV FROM x",
      false
    ],
    [
      "MATCH (a)-[:CALLS]->(b) RETURN a.remove",
      true
    ]
  ],
  "traces": [
    [
      [
        {
          "path": [
            "a",
            "b"
          ]
        }
      ],
      {
        "ok": {
          "traces": [
            {
              "path": [
                "a",
                "b"
              ],
              "count": 1
            }
          ],
          "label": null,
          "skipped": 0
        }
      }
    ],
    [
      {
        "traces": [
          {
            "path": [
              " a ",
              "",
              "b",
              "c"
            ],
            "count": 3
          },
          {
            "caller": "x",
            "callee": "y",
            "count": 0
          },
          null,
          {
            "path": [
              "only"
            ]
          }
        ],
        "label": "run 1"
      },
      {
        "ok": {
          "traces": [
            {
              "path": [
                "a",
                "b",
                "c"
              ],
              "count": 3
            },
            {
              "caller": "x",
              "callee": "y",
              "count": 1
            }
          ],
          "label": "run 1",
          "skipped": 2
        }
      }
    ],
    [
      {
        "traces": [
          {
            "caller": " x ",
            "callee": "y "
          }
        ],
        "label": 5
      },
      {
        "ok": {
          "traces": [
            {
              "caller": "x",
              "callee": "y",
              "count": 1
            }
          ],
          "label": null,
          "skipped": 0
        }
      }
    ],
    [
      "nope",
      {
        "error": "No traces: expected an array, or an object with \"traces\""
      }
    ],
    [
      {},
      {
        "error": "No traces: expected an array, or an object with \"traces\""
      }
    ],
    [
      [],
      {
        "error": "None of the traces has a path of two names or a caller and a callee"
      }
    ],
    [
      [
        {
          "path": [
            "a"
          ]
        }
      ],
      {
        "error": "None of the traces has a path of two names or a caller and a callee"
      }
    ],
    [
      [
        null,
        1,
        "x"
      ],
      {
        "error": "None of the traces has a path of two names or a caller and a callee"
      }
    ]
  ],
  "configs": [
    [
      "a = 1\nb=two words  \n  bad line\nC_d-e = \n1x = 3\n  auto_index = true",
      {
        "a": "1",
        "b": "two words",
        "C_d-e": "",
        "auto_index": "true"
      }
    ],
    [
      "",
      {}
    ],
    [
      42,
      {}
    ]
  ],
  "locator": {
    "CBM_VERSION": "0.13.0",
    "MIN_VERSION": [
      0,
      12,
      1
    ],
    "SERVER_NAME": "codebase-memory-mcp",
    "RELEASE_PAGE": "https://github.com/DeusData/codebase-memory-mcp/releases",
    "exeName": "codebase-memory-mcp"
  },
  "client": {
    "PROTOCOL_VERSION": "2025-06-18"
  },
  "keys": {
    "knowledge": [
      "init",
      "READ_TOOLS",
      "CONFIG_KEYS",
      "LENS_WORKSPACES",
      "normalizeSettings",
      "readOnlyCypher",
      "getSettings",
      "setSettings",
      "settingsFor",
      "globalSettings",
      "setGlobalSettings",
      "nameFor",
      "status",
      "query",
      "compare",
      "prompt",
      "index",
      "indexAll",
      "linkCrossRepo",
      "scheduleRefresh",
      "watchedFolders",
      "watchEnabledFolders",
      "startWatching",
      "stopWatching",
      "deleteIndex",
      "deleteInnerGraph",
      "knowledgeFolders",
      "PROJECT_MODE",
      "projectCreated",
      "projectDeleted",
      "sessionEnded",
      "refreshProjectFolders",
      "reconcileExclusions",
      "foldersToLeaveOut",
      "ignorePattern",
      "modules",
      "findModules",
      "folderChanged",
      "forgetFolder",
      "sweepOrphans",
      "applyConfigDefaults",
      "CONFIG_DEFAULTS",
      "adr",
      "ingestTraces",
      "ingestTracesFile",
      "parseTraces",
      "getConfig",
      "setConfig",
      "parseConfigList",
      "lens",
      "downloadBinary",
      "binary",
      "briefSection",
      "sessionLaunch",
      "agentsStatus",
      "installAgents",
      "restart"
    ],
    "locator": [
      "CBM_VERSION",
      "MIN_VERSION",
      "SERVER_NAME",
      "RELEASE_PAGE",
      "exeName",
      "defaultInstallDir",
      "parseVersion",
      "versionAtLeast",
      "isNewerVersion",
      "readVersion",
      "claudeConfigPath",
      "registeredServer",
      "codexConfigPath",
      "codexRegistered",
      "opencodeRegistered",
      "locateCbm",
      "listCbm",
      "assetFor",
      "checksumFor",
      "latestCbm",
      "downloadCbm",
      "createCbmLocate"
    ],
    "client": [
      "createCbmClient",
      "toolResult",
      "CbmError",
      "PROTOCOL_VERSION"
    ]
  }
};

const ser = v => v instanceof Set ? { set: [...v] } : v;

test('the three modules export the same names, in the same order', () => {
  assert.deepEqual(Object.keys(knowledge), EXPECTED.keys.knowledge);
  assert.deepEqual(Object.keys(locator), EXPECTED.keys.locator);
  assert.deepEqual(Object.keys(client), EXPECTED.keys.client);
});

test('knowledge constants', () => {
  const c = EXPECTED.constants;
  assert.deepEqual(knowledge.CONFIG_KEYS, c.CONFIG_KEYS);
  assert.deepEqual(ser(knowledge.LENS_WORKSPACES), c.LENS_WORKSPACES);
  assert.equal(knowledge.PROJECT_MODE, c.PROJECT_MODE);
  assert.deepEqual(knowledge.CONFIG_DEFAULTS, c.CONFIG_DEFAULTS);
  assert.deepEqual(ser(knowledge.READ_TOOLS), c.READ_TOOLS);
});

test('readOnlyCypher: write clauses outside strings and comments', () => {
  for (const [text, readOnly] of EXPECTED.cypher) assert.equal(knowledge.readOnlyCypher(text), readOnly, text);
});

test('parseTraces: accepted shapes, cleaning and errors', () => {
  for (const [input, expected] of EXPECTED.traces) {
    let got;
    try { got = { ok: knowledge.parseTraces(input) }; } catch (err) { got = { error: err.message }; }
    assert.deepEqual(got, expected, JSON.stringify(input));
  }
});

test('parseTraces refuses more than 10000 traces', () => {
  const many = Array.from({ length: 10001 }, () => ({ path: ['a', 'b'] }));
  assert.throws(() => knowledge.parseTraces(many), /At most 10000 traces at a time/);
});

test('parseConfigList: key = value lines', () => {
  for (const [input, expected] of EXPECTED.configs) assert.deepEqual(knowledge.parseConfigList(input), expected);
});

test('cbm-locator constants and exeName', () => {
  const l = EXPECTED.locator;
  assert.equal(locator.CBM_VERSION, l.CBM_VERSION);
  assert.deepEqual(locator.MIN_VERSION, l.MIN_VERSION);
  assert.equal(locator.SERVER_NAME, l.SERVER_NAME);
  assert.equal(locator.RELEASE_PAGE, l.RELEASE_PAGE);
  assert.equal(locator.exeName('darwin'), 'codebase-memory-mcp');
  assert.equal(locator.exeName('linux'), 'codebase-memory-mcp');
  assert.equal(locator.exeName('win32'), 'codebase-memory-mcp.exe');
});

test('cbm-locator readVersion: parses the output, null on failure', () => {
  const calls = [];
  const exec = (bin, args, opts) => { calls.push({ bin, args, opts }); return 'codebase-memory-mcp 0.12.3\n'; };
  assert.deepEqual(locator.readVersion('/opt/cbm', exec), locator.parseVersion('codebase-memory-mcp 0.12.3\n'));
  assert.deepEqual(calls, [{ bin: '/opt/cbm', args: ['--version'], opts: { encoding: 'utf8', timeout: 10000, stdio: ['ignore', 'pipe', 'ignore'] } }]);
  assert.equal(locator.readVersion('/opt/cbm', () => { throw new Error('ENOENT'); }), null);
});

test('cbm-locator config paths', () => {
  assert.equal(locator.claudeConfigPath({ env: {}, home: '/home/u' }), path.join('/home/u', '.claude.json'));
  assert.equal(locator.claudeConfigPath({ env: { CLAUDE_CONFIG_DIR: '/cfg' }, home: '/home/u' }), path.join('/cfg', '.claude.json'));
  assert.equal(locator.codexConfigPath({ env: {}, home: '/home/u' }), path.join('/home/u', '.codex', 'config.toml'));
  assert.equal(locator.codexConfigPath({ env: { CODEX_HOME: '/cx' }, home: '/home/u' }), path.join('/cx', 'config.toml'));
});

test('cbm-locator codexRegistered: by server name or by command', () => {
  const reg = text => locator.codexRegistered({ configPath: '/x/config.toml', readFile: () => text });
  assert.equal(reg('[mcp_servers.codebase-memory-mcp]\ncommand = "/bin/x"\n'), true);
  assert.equal(reg('[mcp_servers."codebase-memory-mcp"]\n'), true);
  assert.equal(reg('[mcp_servers.cbm]\ncommand = "/home/u/.local/bin/codebase-memory-mcp"\n'), true);
  assert.equal(reg('[mcp_servers.cbm]\ncommand = "C:/x/codebase-memory-mcp.exe"\n'), true);
  assert.equal(reg('[mcp_servers.other]\ncommand = "/bin/other"\n'), false);
  assert.equal(reg(''), false);
  assert.equal(locator.codexRegistered({ configPath: '/x', readFile: () => { throw new Error('ENOENT'); } }), false);
});

test('cbm-client PROTOCOL_VERSION', () => {
  assert.equal(client.PROTOCOL_VERSION, EXPECTED.client.PROTOCOL_VERSION);
});
