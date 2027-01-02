// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A comment on a diff once the file changed (shared/src/diff-comment-anchor.ts), over what real git prints of a real
// repository: it follows its line, or it is out of date, and never sits on a line of another function.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { git, repository, write, commit } = require('./helpers/checks-repo');

const { parseUnifiedDiff } = require(paths.file('shared/src/git-diff-model.ts'));
const { anchorAt, beyondOf, placeIn } = require(paths.file('shared/src/diff-comment-anchor.ts'));

/** A function of the file: all of them alike but for their name. */
const fn = (name, result = 0) => [`function ${name}(order) {`, '  const total = sum(order);', '  audit(total);', `  return ${result};`, '}', ''];
const file = (...parts) => parts.flat().join('\n') + '\n';
const money = (pay, refund, ship) => file(fn('payInvoice', pay), fn('refund', refund), fn('ship', ship));

/** A repository with money.js committed, and what the Git tab reads of it. */
function repo(content = money(0, 0, 0)) {
  const root = repository({ 'money.js': content });
  let text = content;
  const diff = (...args) => {
    const out = git(root, 'diff', '--no-color', '--unified=3', ...args, '--', 'money.js');
    return out ? parseUnifiedDiff(out) : null;
  };
  return {
    root,
    write: (next) => {
      text = next;
      write(root, { 'money.js': next });
    },
    stage: () => git(root, 'add', 'money.js'),
    commit: (message) => commit(root, message),
    sides: () => ({ unstaged: diff(), staged: diff('--cached'), branch: undefined }),
    /** The name of the function that holds a line of the file on disk. */
    functionAt: (line) =>
      text
        .split('\n')
        .slice(0, line)
        .findLast((one) => one.trimStart().startsWith('function '))
        ?.split(/[ (]+/)
        .find((word) => word !== '' && word !== 'function'),
  };
}

/** The comment on the nth added line with this text, from 0. */
function on(world, text, nth = 0) {
  const sides = world.sides();
  const line = sides.unstaged.hunks.flatMap((hunk) => hunk.lines).filter((one) => one.kind === 'add' && one.text === text)[nth];
  const comment = { ...anchorAt(sides.unstaged, line.index, line.index), where: 'unstaged' };
  return { ...comment, beyond: beyondOf(comment, sides) };
}

/** Where it is: its side and the function, or null when it is out of date. */
function now(world, comment) {
  const at = placeIn(comment, world.sides());
  return at ? [at.side, world.functionAt(at.new[0])] : at;
}

const RETURN = '  return -1;';

/** Two of three alike functions changed, with a comment on each change. */
function twins() {
  const world = repo();
  world.write(money(-1, -1, 0));
  const comments = [on(world, RETURN, 0), on(world, RETURN, 1)];
  assert.deepEqual(
    comments.map((one) => now(world, one)),
    [
      ['unstaged', 'payInvoice'],
      ['unstaged', 'refund'],
    ],
  );
  return { world, comments };
}

const places = ({ world, comments }) => comments.map((one) => now(world, one));

test('one twin reverted and another made: the comment is out of date, not on the next function', () => {
  const all = twins();
  all.world.write(money(0, -1, -1));
  assert.deepEqual(places(all), [null, ['unstaged', 'refund']]);
});

test('the first twin reverted and a fourth appended', () => {
  const all = twins();
  all.world.write(money(0, -1, 0) + file(fn('cancel', -1)));
  assert.deepEqual(places(all), [null, ['unstaged', 'refund']]);
});

test('a twin inserted before, between or after: each comment stays in its own function', () => {
  const [pay, refund, ship, copy] = [fn('payInvoice', -1), fn('refund', -1), fn('ship'), fn('copy', -1)];
  for (const content of [file(copy, pay, refund, ship), file(pay, copy, refund, ship), file(pay, refund, copy, ship), file(pay, refund, ship, copy)]) {
    const all = twins();
    all.world.write(content);
    assert.deepEqual(places(all), [
      ['unstaged', 'payInvoice'],
      ['unstaged', 'refund'],
    ]);
  }
});

/** Each comment is out of date or in the function it was written in. */
function neverElsewhere(all) {
  for (const [at, name] of places(all).map((place, i) => [place, ['payInvoice', 'refund'][i]])) {
    if (at) assert.equal(at[1], name);
  }
}

test('twins swapped, and a block moved, never take a comment to another function', () => {
  for (const content of [file(fn('refund', -1), fn('payInvoice', -1), fn('ship')), file(fn('refund', -1), fn('ship'), fn('payInvoice', -1)), file(fn('ship'), fn('payInvoice', -1), fn('refund', -1))]) {
    const all = twins();
    all.world.write(content);
    neverElsewhere(all);
  }
});

test('the whole file indented: the lines are other lines', () => {
  const all = twins();
  all.world.write(
    money(-1, -1, 0)
      .split('\n')
      .map((line) => (line ? `  ${line}` : line))
      .join('\n'),
  );
  assert.deepEqual(places(all), [null, null]);
});

test('lines added above, also right above a line, leave the comments on their lines', () => {
  const all = twins();
  all.world.write(file(['// a', '// b', '']) + money(-1, -1, 0));
  assert.deepEqual(places(all), [
    ['unstaged', 'payInvoice'],
    ['unstaged', 'refund'],
  ]);
  all.world.write(money(-1, -1, 0).replace('  return -1;', '  log(total);\n  return -1;'));
  assert.deepEqual(places(all), [
    ['unstaged', 'payInvoice'],
    ['unstaged', 'refund'],
  ]);
});

test('staged, the comments go with their lines; committed, they are out of date', () => {
  const all = twins();
  all.world.stage();
  assert.deepEqual(places(all), [
    ['staged', 'payInvoice'],
    ['staged', 'refund'],
  ]);
  all.world.commit('done');
  assert.deepEqual(places(all), [null, null]);
});

test('in another old version what stands around tells them apart, and a revert still does not move one', () => {
  const all = twins();
  const head = ['const rate = 1;', '', ''];
  all.world.write(file(head) + money(0, 0, 0));
  all.world.stage();
  all.world.write(file(head) + money(-1, -1, 0));
  assert.deepEqual(places(all), [
    ['unstaged', 'payInvoice'],
    ['unstaged', 'refund'],
  ]);
  // The hunk is shorter now, and no longer shows what told refund from the others: out of date, never moved.
  all.world.write(file(head) + money(0, -1, -1));
  assert.deepEqual(places(all), [null, null]);
});

test('of two methods alike in two classes, a comment stays in its own and is never taken for the other', () => {
  const body = (type, value) => [`class ${type} {`, '  a() {}', '  b() {}', '  c() {}', '  save() {', '    one();', '    two();', '    three();', `    return ${value};`, '  }', '}', ''];
  const classes = (first, second) => file(body('Cart', first), body('Order', second));
  const world = repo(classes(0, 0));
  world.write(classes(1, 1));
  const comment = on(world, '    return 1;', 0);
  const line = () => placeIn(comment, world.sides())?.new[0] ?? null;
  assert.equal(line(), 9);
  world.write(file(['// header']) + classes(1, 1));
  assert.equal(line(), 10);
  // Cart's change reverted: Order's line is all that is left, and it is not the one.
  world.write(classes(0, 1));
  assert.equal(line(), null);
});

test('a comment on a line with none like it follows it through edits around it', () => {
  const world = repo();
  world.write(money(0, 0, 0).replace('  audit(total);', '  audit(total, order.id);'));
  const comment = on(world, '  audit(total, order.id);');
  const check = (content, at) => {
    world.write(content);
    assert.deepEqual(now(world, comment), at);
  };
  const changed = money(0, 0, 0).replace('  audit(total);', '  audit(total, order.id);');
  check(file(['// a', '// b', '// c', '// d', '// e', '']) + changed, ['unstaged', 'payInvoice']);
  check(changed.replace('  audit(total, order.id);', '  check();\n  audit(total, order.id);'), ['unstaged', 'payInvoice']);
  check(changed + file(fn('cancel')), ['unstaged', 'payInvoice']);
  // The same line in another function, and not in its own, is not it.
  check(money(0, 0, 0).replace('function ship(order) {\n  const total = sum(order);\n  audit(total);', 'function ship(order) {\n  const total = sum(order);\n  audit(total, order.id);'), null);
});

/** Two sections with the same lines all around, at the margin: no name tells them apart. */
const settings = (a, b, extra = []) => {
  const section = (name, mode) => [`[${name}]`, 'x = 1', 'y = 2', 'z = 3', `mode = ${mode}`, 'u = 1', 'v = 2', 'w = 3'];
  return file(section('a', a), section('b', b), extra);
};

test('once what was commented is committed, a line made like it since is not it', () => {
  const world = repo(settings('off', 'off'));
  world.write(settings('on', 'off'));
  const added = on(world, 'mode = on');
  world.commit('as reviewed');
  world.write(settings('on', 'on'));
  assert.equal(placeIn(added, world.sides()), null);
  // Its own line, unchanged beside another change, is still shown where it is.
  world.write(settings('on', 'off').replace('z = 3', 'z = 4'));
  assert.deepEqual(placeIn(added, world.sides())?.new, [5, 5]);
});

test('a comment on a line that was taken away is never put on one taken away since', () => {
  const world = repo(settings('old', 'old'));
  world.write(settings('new', 'old'));
  const line = world.sides().unstaged.hunks[0].lines.find((one) => one.kind === 'remove');
  const comment = { ...anchorAt(world.sides().unstaged, line.index, line.index), where: 'unstaged' };
  const kept = { ...comment, beyond: beyondOf(comment, world.sides()) };
  world.commit('as reviewed');
  world.write(settings('new', 'new'));
  assert.equal(placeIn(kept, world.sides()), null);
});
