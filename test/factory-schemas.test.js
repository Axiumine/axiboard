// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/factory/schemas.ts: the JSON Schemas of the factory's structured answers match src/common/factory/outputs.d.ts.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');

const schemas = require(srcPaths.file('src/main/factory/schemas'));

const FIELDS = {
  INTAKE_SCHEMA: ['decision', 'risk', 'surfaces', 'rescoped', 'summary', 'scope', 'why', 'questions', 'assumed', 'rest', 'dependsOn'],
  SPEC_SCHEMA: ['title', 'summary', 'context', 'requirements', 'acceptance', 'outOfScope', 'assumptions', 'touches'],
  BUILD_SCHEMA: ['status', 'summary', 'changes', 'acceptance', 'validation', 'log', 'blocked'],
  REVIEW_SCHEMA: ['verdict', 'summary', 'findings', 'notes'],
  APPROVE_SCHEMA: ['decision', 'summary', 'why', 'acceptance', 'forHuman', 'kind'],
  OPINION_SCHEMA: ['move', 'why', 'guidance'],
};

/** Every object of a schema, the root included. */
function objects(schema) {
  const found = [];
  const walk = (node) => {
    if (node.type === 'object') {
      found.push(node);
      Object.values(node.properties).forEach(walk);
    }
    if (node.type === 'array') walk(node.items);
  };
  walk(schema);
  return found;
}

test('the factory exports one schema for each stage and nothing else', () => {
  assert.deepEqual(Object.keys(schemas).sort(), Object.keys(FIELDS).sort());
});

for (const [name, fields] of Object.entries(FIELDS)) {
  test(`${name} requires exactly the fields of its type`, () => {
    const schema = schemas[name];
    assert.equal(schema.type, 'object');
    assert.deepEqual(schema.required, fields);
    assert.deepEqual(Object.keys(schema.properties), fields);
  });

  test(`${name} allows nothing else, in every object it holds`, () => {
    for (const node of objects(schemas[name])) {
      assert.equal(node.additionalProperties, false);
      assert.deepEqual(node.required, Object.keys(node.properties));
    }
  });
}

test('the intake answers with fixed decisions, risk and surfaces', () => {
  const { properties } = schemas.INTAKE_SCHEMA;
  assert.deepEqual(properties.decision.enum, ['ACCEPT', 'NEEDS-INFO', 'REJECT']);
  assert.deepEqual(properties.risk.enum, ['low', 'medium', 'high']);
  assert.deepEqual(properties.surfaces, { type: 'array', items: { type: 'string', enum: ['ui', 'security'] }, description: properties.surfaces.description });
  assert.equal(properties.rescoped.type, 'boolean');
  assert.deepEqual(properties.dependsOn.items, { type: 'string' });
});

test('the spec carries acceptance criteria with a way to verify each', () => {
  const { acceptance } = schemas.SPEC_SCHEMA.properties;
  assert.deepEqual(acceptance.items.required, ['criterion', 'verify']);
  for (const key of ['requirements', 'outOfScope', 'assumptions', 'touches']) {
    assert.deepEqual(schemas.SPEC_SCHEMA.properties[key].items, { type: 'string' });
  }
});

test('the build is READY or BLOCKED, with evidence for each criterion', () => {
  const { properties } = schemas.BUILD_SCHEMA;
  assert.deepEqual(properties.status.enum, ['READY', 'BLOCKED']);
  assert.deepEqual(properties.acceptance.items.required, ['criterion', 'met', 'evidence']);
  assert.equal(properties.acceptance.items.properties.met.type, 'boolean');
});

test('a review is PASS or CHANGES, with findings that say where, what and how to fix', () => {
  const { properties } = schemas.REVIEW_SCHEMA;
  assert.deepEqual(properties.verdict.enum, ['PASS', 'CHANGES']);
  assert.deepEqual(properties.findings.items.required, ['where', 'problem', 'fix']);
  assert.deepEqual(properties.notes.items, { type: 'string' });
});

test('the approval is APPROVE or ESCALATE, with the kind of question', () => {
  const { properties } = schemas.APPROVE_SCHEMA;
  assert.deepEqual(properties.decision.enum, ['APPROVE', 'ESCALATE']);
  assert.deepEqual(properties.kind.enum, ['product', 'rule', 'quality', 'none']);
  assert.deepEqual(properties.acceptance.items.required, ['criterion', 'met', 'how']);
});

test('every schema asks for a summary of short bullets, and describes each field', () => {
  for (const name of Object.keys(FIELDS)) {
    const { properties } = schemas[name];
    // The second opinion is one cause and one guidance: it has nothing to sum up.
    if (name !== 'OPINION_SCHEMA') assert.deepEqual([properties.summary.type, properties.summary.items], ['array', { type: 'string' }]);
    for (const value of Object.values(properties)) assert.equal(typeof value.description, 'string');
  }
});

test('the schemas are plain JSON', () => {
  for (const name of Object.keys(FIELDS)) assert.deepEqual(JSON.parse(JSON.stringify(schemas[name])), schemas[name]);
});
