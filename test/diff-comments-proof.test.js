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
const { ofFile, placedOn, renamed } = require(paths.file('shared/src/diff-comment-list.ts'));
const { parsePorcelain } = require(paths.file('src/main/git-parse.ts'));

/** A function of the file: all of them alike but for their name. */
const fn = (name, result = 0) => [`function ${name}(order) {`, '  const total = sum(order);', '  audit(total);', `  return ${result};`, '}', ''];
const file = (...parts) => parts.flat().join('\n') + '\n';
const money = (pay, refund, ship) => file(fn('payInvoice', pay), fn('refund', refund), fn('ship', ship));

/** A repository with one file committed, money.js unless named, and what the Git tab reads of it. */
function repo(content = money(0, 0, 0), name = 'money.js') {
  const root = repository({ [name]: content });
  let text = content;
  const diff = (...args) => {
    const out = git(root, 'diff', '--no-color', '--unified=3', ...args, '--', name);
    return out ? parseUnifiedDiff(out) : null;
  };
  return {
    root,
    write: (next) => {
      text = next;
      write(root, { [name]: next });
    },
    stage: () => git(root, 'add', name),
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

const ini = (name, n) => [`[${name}]`, 'host = db', 'port = 1', `retries = ${n}`, 'timeout = 3', 'verbose = no'];
const yaml = (name, n) => ['---', `env: ${name}`, 'host: a', `retries: ${n}`, 'log: x'];
const json = (name, n) => [`"name": "${name}",`, '"port": 1,', `"retries": ${n},`, '"log": "x"'];
const markdown = (name, n) => [`## ${name}`, '', `retries: ${n}`, 'log: x', 'port: 1', 'host: a', ''];

/** Files of two blocks that are alike but for their names, and the line of each that is commented on. */
const ALIKE = [
  ['conf.ini', 'retries = 5', (a, b, n) => file(ini(a, n), ini(b, n))],
  ['docs.yaml', 'retries: 5', (a, b, n) => file(yaml(a, n), yaml(b, n))],
  ['conf.json', '"retries": 5,', (a, b, n) => file('[', '{', json(a, n), '},', '{', json(b, n), '}', ']')],
  ['notes.md', 'retries: 5', (a, b, n) => file(markdown(a, n), markdown(b, n))],
];

test('two alike blocks swap places: a comment goes with its own, and never to the other', () => {
  for (const [name, line, text] of ALIKE) {
    const world = repo(text('dev', 'prod', 1), name);
    world.write(text('dev', 'prod', 5));
    const comment = on(world, line, 0);
    const swapped = text('prod', 'dev', 5);
    world.write(swapped);
    assert.deepEqual(placeIn(comment, world.sides())?.new[0], swapped.split('\n').lastIndexOf(line) + 1, name);
    // Its own block has another name now: the one left is not taken for it.
    world.write(text('qa', 'prod', 5));
    assert.equal(placeIn(comment, world.sides()), null, name);
  }
});

test('a title out of sight when the comment was written cannot tell it after a swap: it is on neither block', () => {
  const far = (name, n) => [`## ${name}`, '', 'host: a', 'port: 1', `retries: ${n}`, 'log: x', ''];
  const text = (a, b, n) => file(far(a, n), far(b, n));
  const world = repo(text('dev', 'prod', 1), 'notes.md');
  world.write(text('dev', 'prod', 5));
  const comment = on(world, 'retries: 5', 0);
  world.write(text('prod', 'dev', 5));
  assert.equal(placeIn(comment, world.sides()), null);
});

test('a line of a paragraph keeps its comment when lines put above it bring the title into sight', () => {
  const line = 'gamma says five';
  const first = (third) => ['alpha line', 'beta line', third, 'delta line'];
  const doc = (paragraph, before = []) => file('# Notes', '', before, paragraph, '', 'another paragraph', 'of two lines');
  const world = repo(doc(first('gamma says one')), 'notes.md');
  world.write(doc(first(line)));
  const comment = on(world, line);
  const added = [doc(['alpha line', 'new line', 'beta line', line, 'delta line']), doc(['new line', ...first(line)]), doc(first(line), ['a new paragraph', 'of its own', ''])];
  for (const next of added) {
    world.write(next);
    assert.equal(placeIn(comment, world.sides())?.new[0], next.split('\n').indexOf(line) + 1, next);
  }
  // The same paragraph further on, put there by hand, is not at the point of the old version where the comment was.
  world.write(file('# Notes', '', 'nothing', 'like it', '', first('gamma says one'), '', '## Elsewhere', '', first(line)));
  assert.equal(placeIn(comment, world.sides()), null);
  // In another version of the file the title that came into sight may be another section's: it is not taken.
  const other = (paragraph) => doc(paragraph).replace('of two lines', 'of three lines');
  world.write(other(first(line)));
  world.commit('as reviewed');
  world.write(other(['new line', ...first(line)]));
  assert.equal(placeIn(comment, world.sides()), null);
});

/** A record of a list written with indents: its "{" names nothing. */
const record = (name, n) => ['  {', `    "name": "${name}",`, `    "retries": ${n},`, '    "a": 1,', '    "b": 2,', '    "c": 3'];
const commented = (name, n) => [`[${name}]`, '# how many times', `retries = ${n}`, 'timeout = 3', 'verbose = no', 'log = x', ''];
const tall = (name, n) => [`function ${name}(`, '  order,', ') {', '  const total = sum(order);', '  audit(total);', `  return ${n};`, '}', ''];

/** Blocks whose names are not the line right above them that is less indented. */
const HIDDEN = [
  ['list.json', '    "retries": 5,', (a, b, n) => file('[', record(a, n), '  },', record(b, n), '  }', ']')],
  ['commented.ini', 'retries = 5', (a, b, n) => file(commented(a, n), commented(b, n))],
  ['tall.js', '  return 5;', (a, b, n) => file(tall(a, n), tall(b, n))],
];

test('alike blocks swap places where what names them is not plain: a comment is never on the other', () => {
  for (const [name, line, text] of HIDDEN) {
    const world = repo(text('dev', 'prod', 1), name);
    world.write(text('dev', 'prod', 5));
    const comment = on(world, line, 0);
    const swapped = text('prod', 'dev', 5);
    world.write(swapped);
    const own = swapped.split('\n').lastIndexOf(line) + 1;
    assert.ok([undefined, own].includes(placeIn(comment, world.sides())?.new[0]), name);
  }
});

test('a comment of a new file under the old name of a renamed one is not shown on the renamed one', () => {
  const diff = { repo: 'r', path: 'b.js', from: 'a.js', where: 'unstaged' };
  const kept = (base) => ({ repo: 'r', path: 'a.js', where: 'unstaged', proof: { base } });
  assert.deepEqual(ofFile([kept('0000000')], diff), []);
  assert.deepEqual(
    ofFile([kept('1a2b3c4')], diff).map((one) => one.path),
    ['b.js'],
  );
});

test('the commented function moved whole within its file: the comment goes with it', () => {
  for (const content of [file(fn('refund', -1), fn('ship'), fn('payInvoice', -1)), file(fn('refund', -1), fn('payInvoice', -1), fn('ship'))]) {
    const all = twins();
    all.world.write(content);
    assert.deepEqual(places(all)[0], ['unstaged', 'payInvoice']);
    // Not where another was like it when it was written, nor where its name is not among the lines it kept.
    for (const unsure of [{ isSole: false }, { up: [] }]) assert.equal(now(all.world, { ...all.comments[0], proof: { ...all.comments[0].proof, ...unsure } }), null);
  }
});

test('a comment kept before names were read is placed as it was', () => {
  const { world, comments } = twins();
  const { head, ...proof } = comments[0].proof;
  assert.deepEqual(head.names, ['function payInvoice(order) {']);
  world.write(file(['// a', '']) + money(-1, -1, 0));
  assert.deepEqual(now(world, { ...comments[0], proof }), ['unstaged', 'payInvoice']);
});

test('where the heading is out of sight, blocks that changed places above leave the comment out of date', () => {
  const long = (name, n) => [`[${name}]`, ...Array.from({ length: 8 }, (_, i) => `k${i} = ${i}`), `retries = ${n}`, 'z = 0'];
  const text = (a, b, n) => file(long(a, n), long(b, n));
  const world = repo(text('dev', 'prod', 1), 'long.ini');
  world.write(text('dev', 'prod', 5));
  const comment = on(world, 'retries = 5', 0);
  world.write(file(['[new]', 'x = 1', '']) + text('dev', 'prod', 5));
  assert.deepEqual(placeIn(comment, world.sides())?.new, [13, 13]);
  world.write(text('prod', 'dev', 5));
  assert.equal(placeIn(comment, world.sides()), null);
});

test('after git mv the comment is of the name Git says the file has now', () => {
  const { world, comments } = twins();
  const kept = { ...comments[0], id: 'one', repo: world.root, path: 'money.js', text: 'why', at: 1 };
  git(world.root, 'mv', 'money.js', 'cash.js');
  const changes = parsePorcelain(git(world.root, 'status', '--porcelain=v1', '-z'));
  const moved = renamed(kept, changes);
  assert.deepEqual([moved.path, moved.from], ['cash.js', 'money.js']);
  const diff = (...args) => parseUnifiedDiff(git(world.root, 'diff', '--no-color', '--unified=3', ...args));
  const sides = { unstaged: diff('--', 'cash.js'), staged: diff('--cached', '-M', '--', 'money.js', 'cash.js'), branch: undefined };
  assert.equal(placeIn(moved, sides)?.side, 'unstaged');
  // The diff of the new file shows it, by the old name the diff has.
  const shown = placedOn([kept], { repo: world.root, path: 'cash.js', from: 'money.js', where: 'unstaged', sides });
  assert.deepEqual([shown.isAny, shown.under.size, shown.outdated.length], [true, 1, 0]);
  // A file that is there under its own name is not renamed, and neither is one Git says nothing of.
  assert.equal(renamed(kept, [{ path: 'money.js', status: 'modified' }, ...changes]), kept);
  assert.equal(renamed(kept, []), kept);
  // Renamed once more, it is found by the name it had first.
  assert.equal(renamed(moved, [{ path: 'bank.js', status: 'renamed', oldPath: 'money.js' }]).path, 'bank.js');
});
