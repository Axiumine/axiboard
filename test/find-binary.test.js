// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { findBinary, pathWithHomebrew, HOMEBREW_BINS } = require(srcPaths.file('find-binary'));

test('the Homebrew folders are the two the Finder leaves out of PATH', () => {
  assert.deepEqual(HOMEBREW_BINS, ['/opt/homebrew/bin', '/usr/local/bin']);
});

test('findBinary returns the first PATH folder that holds the program', () => {
  const pathEnv = ['/one', '/two', '/three'].join(path.delimiter);
  const seen = [];
  const exists = (candidate) => {
    seen.push(candidate);
    return candidate === path.join('/two', 'tool');
  };
  assert.equal(findBinary('tool', { pathEnv, exists }), path.join('/two', 'tool'));
  assert.deepEqual(seen, [path.join('/one', 'tool'), path.join('/two', 'tool')]);
});

test("findBinary tries PATH first, then Homebrew's folders in order", () => {
  const seen = [];
  const exists = (candidate) => {
    seen.push(candidate);
    return false;
  };
  assert.equal(findBinary('tool', { pathEnv: '/one', exists }), null);
  assert.deepEqual(seen, [path.join('/one', 'tool'), path.join('/opt/homebrew/bin', 'tool'), path.join('/usr/local/bin', 'tool')]);
});

test("findBinary finds a program only Homebrew's folder has", () => {
  const exists = (candidate) => candidate === path.join('/usr/local/bin', 'gh');
  assert.equal(findBinary('gh', { pathEnv: '/one', exists }), path.join('/usr/local/bin', 'gh'));
});

test('findBinary skips empty PATH entries', () => {
  const seen = [];
  const pathEnv = [path.delimiter, '/one', path.delimiter + path.delimiter].join('');
  findBinary('tool', {
    pathEnv,
    exists: (c) => {
      seen.push(c);
      return false;
    },
  });
  assert.equal(seen[0], path.join('/one', 'tool'));
  assert.equal(seen.length, 3);
});

test("findBinary with an empty PATH searches only Homebrew's folders", () => {
  const seen = [];
  assert.equal(
    findBinary('tool', {
      pathEnv: '',
      exists: (c) => {
        seen.push(c);
        return false;
      },
    }),
    null,
  );
  assert.equal(seen.length, 2);
});

test('findBinary reads process.env.PATH and the real file system by default', () => {
  const saved = process.env.PATH;
  try {
    process.env.PATH = path.dirname(process.execPath);
    assert.equal(findBinary(path.basename(process.execPath)), process.execPath);
    assert.equal(findBinary('no-such-program-for-find-binary-test'), null);
  } finally {
    process.env.PATH = saved;
  }
});

test('pathWithHomebrew adds the missing Homebrew folders at the end', () => {
  assert.equal(pathWithHomebrew(['/one', '/two'].join(path.delimiter)), ['/one', '/two', '/opt/homebrew/bin', '/usr/local/bin'].join(path.delimiter));
});

test('pathWithHomebrew does not repeat a folder PATH already has', () => {
  const have = ['/usr/local/bin', '/one'].join(path.delimiter);
  assert.equal(pathWithHomebrew(have), ['/usr/local/bin', '/one', '/opt/homebrew/bin'].join(path.delimiter));
});

test('pathWithHomebrew drops empty entries and handles an empty PATH', () => {
  assert.equal(pathWithHomebrew(''), ['/opt/homebrew/bin', '/usr/local/bin'].join(path.delimiter));
  assert.equal(pathWithHomebrew(path.delimiter + '/one' + path.delimiter), ['/one', '/opt/homebrew/bin', '/usr/local/bin'].join(path.delimiter));
});

test('pathWithHomebrew reads process.env.PATH by default', () => {
  const saved = process.env.PATH;
  try {
    process.env.PATH = '/opt/homebrew/bin';
    assert.equal(pathWithHomebrew(), ['/opt/homebrew/bin', '/usr/local/bin'].join(path.delimiter));
  } finally {
    process.env.PATH = saved;
  }
});

test("with no PATH at all findBinary and pathWithHomebrew have Homebrew's folders alone", () => {
  const saved = process.env.PATH;
  try {
    delete process.env.PATH;
    const seen = [];
    assert.equal(
      findBinary('tool', {
        exists: (c) => {
          seen.push(c);
          return false;
        },
      }),
      null,
    );
    assert.deepEqual(seen, [path.join('/opt/homebrew/bin', 'tool'), path.join('/usr/local/bin', 'tool')]);
    assert.equal(pathWithHomebrew(), ['/opt/homebrew/bin', '/usr/local/bin'].join(path.delimiter));
  } finally {
    process.env.PATH = saved;
  }
});
