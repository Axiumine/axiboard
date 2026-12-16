// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');

const { readArguments } = require(srcPaths.file('session-control-tools'));

/** A tool whose one argument is an object the schema says nothing more about. */
const OBJECT_TOOL = {
  name: 'with_object',
  description: 'test',
  inputSchema: { type: 'object', properties: { options: { type: 'object' } }, additionalProperties: false },
  annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
};

test('an argument that is an object with no properties of its own given takes the empty object and nothing else', () => {
  assert.deepEqual(readArguments(OBJECT_TOOL, { options: {} }), { values: { options: {} } });
  assert.deepEqual(readArguments(OBJECT_TOOL, {}), { values: {} });
  assert.deepEqual(readArguments(OBJECT_TOOL, { options: { extra: 1 } }), { error: '"options" must be text.' });
  assert.deepEqual(readArguments(OBJECT_TOOL, { options: [] }), { error: '"options" must be text.' });
});
