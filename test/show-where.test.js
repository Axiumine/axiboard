// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Show me where", in a plan the user is guided through: one look at the window
// of the step's app for each click, a mark at the place that was found, and
// nothing drawn when it was not, or when the window is no longer as it was.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { settled, step } = require('../testing/reasoning');
const { CHECKED, CLAUDE, FOUND, LOCAL, NOT_THERE, WRONG, guiding, otherPicture, windowOf } = require('../testing/show-where');
const { pictureWith } = require('../testing/screen-fakes');

const MARKED = 'It is marked in the window of "Firefox". The mark goes after 30 seconds.';
const NOT_NOW = 'It cannot be done now: the plan is not as it was.';
const drawings = ({ screen }) => screen.state.drawn.filter(drawn => drawn !== 'cleared');
const area = (x, y, width, height) => ({ x, y, width, height });

test('a click looks once at the window of the app and marks the place with the number of the step', async () => {
  const world = guiding();
  world.approve();
  assert.deepEqual(world.shown(), { apps: ['Firefox'], goesTo: null, whyNot: '', looking: null, waits: '', note: '' });
  assert.equal(world.click(), '');
  assert.equal(world.shown().looking, 'Firefox');
  await world.over();
  assert.equal(world.shown().note, MARKED);
  const [drawn, ...others] = drawings(world);
  // The place 500, 500 of 1001 is the middle of the window.
  const at = { x: 100 + 500.5 * 800 / 1001, y: 50 + 500.5 * 600 / 1001 };
  assert.deepEqual([drawn.by, drawn.near, others], ['Voice', area(100, 50, 800, 600), []]);
  assert.deepEqual(drawn.marks, [{ kind: 'pointer', at, text: null }, { kind: 'step', at: { x: at.x - 24, y: at.y - 24 }, number: 1, text: null }]);
  const [[question], [check]] = world.asked;
  assert.deepEqual([world.asked.length, question.images.length, world.recorded, world.keys], [2, 1, [[1, 'Firefox', 'done']], [true, false]]);
  assert.match(question.user, /^The step: Save the page\n\nIt is part of a plan whose goal is: The page is saved\n\nThe picture is of "Firefox"\./);
  assert.match(check.user, /^The step: Save the page\n\nThe place is 500, 500: from 0 to 1000 on both axes/);
  // It is not the look of hands that act, which a Mac unlocks apart.
  assert.ok(world.screen.acts.every(acts => acts === false));
});

test('only for a step of a plan that was approved with "Guide me", and only for the one to do now', async () => {
  const world = guiding();
  assert.deepEqual([world.shown(), world.click()], [null, NOT_NOW], 'nobody approved it yet');
  world.approve();
  assert.equal(world.shown(2), null);
  for (const more of [{ stepId: 'step-2' }, { app: 'Notes' }, { plan: { ...world.plan(), hash: 'x' } }]) assert.equal(world.click(more), NOT_NOW);
  world.plans.pause();
  assert.deepEqual([world.shown(), world.click()], [null, NOT_NOW]);
  world.plans.resume();
  world.done();
  assert.deepEqual([world.shown(1), world.shown(2)], [null, null], 'the second names no app');
  const does = guiding();
  does.approve('do-it');
  assert.deepEqual([does.shown(), does.click(), does.where.showByVoice(Date.now() + 5000).did], [null, NOT_NOW, 'none']);
  assert.deepEqual([world.screen.looked, does.screen.looked], [[], []]);
});

test('what was not found is said, and nothing is drawn; an answer that cannot be used is asked for once more', async () => {
  const world = guiding({ answers: [NOT_THERE, JSON.stringify({ found: true, x: 5000, y: 1 }), FOUND, CHECKED, 'Certainly!', 'Certainly!', FOUND, WRONG, FOUND, '{}', WRONG] });
  world.approve();
  assert.match(await world.look(), /^The place for this step is not in what the window of "Firefox" shows now, and it is never guessed\./);
  assert.deepEqual([drawings(world), world.recorded], [[], [[1, 'Firefox', 'failed']]]);
  assert.equal(await world.look(), MARKED);
  assert.match(world.asked[2][0].user, /could not be used: The place 5000, 1 is outside the picture\./);
  assert.match(await world.look(), /^Local model answered twice with something that cannot be used/);
  // A place where something else is, looked at by itself, is none.
  assert.match(await world.look(), /^The place for this step is not in what/);
  assert.match(await world.look(), /^The place for this step is not in what/);
  assert.match(world.asked.at(-1)[0].user, /"is" has to be there, true or false\./);
  assert.equal(drawings(world).length, 1);
});

test('nothing is drawn when the window moved, changed there, closed, or has another one over that place by then', async () => {
  const cases = [
    [({ screen }) => { screen.windows = [windowOf({ area: area(120, 50, 800, 600) })]; }, /changed while it was looked at/],
    [({ screen }) => { screen.picture = otherPicture(); }, /changed while it was looked at/],
    [({ screen }) => { screen.windows = [windowOf({ title: 'Another page' })]; }, /changed while it was looked at/],
    [({ screen }) => { screen.windows = []; }, /^The window of "Firefox" did not come to the front in 20 seconds, so nothing was drawn\. Ask again\.$/],
    [({ screen }) => { screen.windows = [windowOf({ id: '9', app: 'Notes', area: area(400, 300, 200, 200) }), windowOf({ isActive: true })]; }, /^Another window is over that place/],
    [({ screen }) => { screen.windows = [windowOf({ id: '1', app: 'Axiboard', isOurs: true, area: area(400, 300, 200, 200) }), windowOf({ isActive: true })]; }, /^A window of Axiboard stayed over "Firefox", so nothing was drawn\. Move it aside, then ask again\.$/],
    [({ state }) => { state.isAsking = true; }, /^A question of Axiboard waits for you/],
    [({ state }) => { state.covers = []; }, /^Too little of the window is on the screen/],
    [({ state }) => { state.locked = true; }, /^The screen is locked/],
  ];
  for (const [change, why] of cases) {
    const world = guiding();
    world.approve();
    world.onThink = () => { change(world.screen); };
    assert.match(await world.look(), why);
    assert.deepEqual([drawings(world), world.recorded], [[], [[1, 'Firefox', 'failed']]]);
  }
});

test('a window that comes over the place takes the mark away, one elsewhere does not', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const world = guiding();
  world.approve();
  await world.look();
  const { screen } = world.screen;
  const later = async () => { t.mock.timers.tick(1000); await settled(); return world.screen.state.drawn.at(-1) === 'cleared'; };
  screen.windows = [windowOf({ id: '9', app: 'Notes', area: area(110, 60, 50, 50) }), windowOf()];
  assert.equal(await later(), false);
  screen.windows = [windowOf({ id: '9', app: 'Notes', area: area(400, 300, 200, 200) }), windowOf()];
  assert.equal(await later(), true);
});

test('the mark goes with its step, and never the drawing of somebody else that took its place', async () => {
  const world = guiding({ answers: [FOUND, CHECKED, FOUND, CHECKED] });
  world.approve();
  await world.look();
  world.plans.pause();
  assert.equal(world.screen.state.drawn.at(-1), 'cleared');
  world.plans.resume();
  await world.look();
  const { shot } = await world.screen.look();
  await world.screen.looks.annotate(world.screen.looker, { shot, marks: [{ kind: 'pointer', x: 9, y: 9 }] });
  world.done();
  assert.equal(world.screen.lastDrawn().by, 'Fix the parser');
});

test('nothing is drawn on a picture whose place is not known, nor once whoever looks may no longer', async () => {
  const { screen: { looks, looker, state } } = guiding();
  const own = { ...looker, isOn: () => true };
  const shot = await looks.shoot(own, 'Firefox');
  const drawOn = (/** @type {object} */ more) => looks.drawOn(own, { shot: { ...shot, ...more }, marks: [], bare: [] });
  await assert.rejects(drawOn({ window: null, area: null }), /does not say where/);
  state.hasEnded = true;
  await assert.rejects(drawOn({}), /The yes of the user has ended/);
  assert.deepEqual(state.drawn, []);
});

test('a click while it looks begins nothing, and another one after it takes the mark there was away first', async () => {
  const world = guiding({ answers: [FOUND, CHECKED, FOUND, CHECKED] });
  world.approve();
  world.click();
  assert.equal(world.click(), 'It is looking already.');
  await world.over();
  world.click();
  assert.equal(world.screen.state.drawn.at(-1), 'cleared');
  assert.equal(world.shown().note, '');
  await world.over();
  assert.deepEqual([drawings(world).length, world.asked.length], [2, 4]);
});

test('what ends a look ends it at once, whoever thinks: the step is done, a stop, or the yes that is taken back', async () => {
  const cases = [
    [world => { world.done(); }, undefined],
    [world => { world.where.stop(); }, 'It was stopped, and nothing was drawn. 1 picture of the window went to Claude Code.'],
    [world => { world.where.disallowed('codex'); world.where.disallowed('claude'); }, 'You no longer allow Claude Code, so nothing was drawn. “Show me where” asks you for a new yes. 1 picture of the window went to Claude Code.'],
  ];
  for (const [end, note] of cases) {
    const world = guiding({ who: CLAUDE });
    world.approve();
    let answer = () => {};
    world.onThink = () => new Promise((resolve) => { answer = resolve; });
    world.click();
    for (let turn = 0; turn < 50 && !world.asked.length; turn += 1) await settled();
    end(world);
    assert.deepEqual([world.where.isLooking, world.asked[0][1].signal.aborted, world.shown()?.note], [false, true, note]);
    answer();
    await settled();
    await settled();
    assert.deepEqual([drawings(world), world.recorded, world.errors], [[], [[1, 'Firefox', 'stopped']], []]);
    world.where.stop();
    world.where.disallowed('claude');
    assert.equal(world.recorded.length, 1);
  }
});

test('a drawing that comes as the look ends is taken away', async () => {
  const world = guiding();
  world.approve();
  const { looks } = world.screen;
  let taken = 0;
  world.where.seeWith({ sees: 'windows', looking: () => {}, looks: { shoot: (...args) => looks.shoot(...args), unlock: async () => {}, findInFront: (...args) => looks.findInFront(...args), firstBare: async () => 0, drawOn: async () => { world.where.stop(); return () => { taken += 1; }; } } });
  await world.look();
  assert.deepEqual([taken, world.recorded], [1, [[1, 'Firefox', 'stopped']]]);
});

test('with Claude Code the board says who gets the picture, and it goes only to the one the user read, once they let it', async () => {
  const world = guiding({ who: CLAUDE });
  world.approve();
  assert.equal(world.shown().goesTo, 'Claude Code');
  assert.match(world.click({ goesTo: null }), /^Who looks is another one now\./);
  world.isLetOut = false;
  assert.equal(await world.look(), 'You said no, so nothing was looked at.');
  assert.deepEqual([world.screen.looked, world.asked], [[], []]);
  world.isLetOut = true;
  assert.equal(await world.look(), `${MARKED} 1 picture of the window went to Claude Code.`);
  assert.equal(world.asked.length, 1, 'no second question, and no second picture');
  const twice = guiding({ who: CLAUDE, answers: ['?', FOUND] });
  twice.approve();
  assert.equal(await twice.look(), `${MARKED} 2 pictures of the window went to Claude Code.`);
});

test('where it cannot be done the board says why, and the click does nothing', async () => {
  const cases = [
    [{ sees: 'user-picks' }, () => {}, /^With Wayland a program sees only what you pick/], [{ sees: 'nothing' }, () => {}, /on this system/], [{ sees: null }, () => {}, /on this system/],
    [{}, (world) => { world.isOn = false; }, /^To be shown where, turn on .* in Settings › Features › Screen\.$/],
    [{ who: { provider: 'local', model: '', effort: '' } }, () => {}, /no local model/],
    [{ who: { provider: 'codex', model: '', effort: '' } }, () => {}, /^Codex can read a picture only from a file/], [{ who: { provider: 'opencode', model: '', effort: '' } }, () => {}, /^OpenCode can read/],
  ];
  for (const [options, change, why] of cases) {
    const world = guiding(options);
    change(world);
    world.approve();
    assert.match(world.shown().whyNot, why);
    assert.match(world.click(), why);
    assert.deepEqual([world.screen.looked, world.where.isLooking], [[], false]);
    world.where.disallowed('claude');
  }
});

test('an app that is never touched is not looked at either, whatever its window says it is', async () => {
  const none = guiding({ steps: [step({ apps: ['Terminal'] })] });
  none.approve();
  assert.deepEqual([none.shown(), none.click({ app: 'Terminal' }), none.where.showByVoice(Date.now() + 5000).did], [null, NOT_NOW, 'none']);
  const mixed = guiding({ steps: [step({ apps: ['Terminal', 'Firefox'] })] });
  mixed.approve();
  assert.deepEqual([mixed.shown().apps, mixed.click({ app: 'Terminal' })], [['Firefox'], NOT_NOW]);
  // Of a program only its id, the title or the class of its window, or what it says it is for may tell.
  for (const [more, why] of [[{ program: 'com.apple.Terminal' }, /^Axiboard never looks at "Firefox": It can run commands\.$/], [{ title: 'Developer Tools' }, /^Axiboard never looks at/],
    [{ kind: 'ConsoleWindowClass' }, /It can run commands/], [{ categories: ['System', 'TerminalEmulator'] }, /It can run commands/]]) {
    const world = guiding();
    world.screen.screen.windows = [windowOf(more)];
    world.approve();
    assert.match(await world.look(), why);
    assert.deepEqual([world.asked, drawings(world)], [[], []]);
  }
  const alias = guiding();
  // The name a plan has is the id of a terminal.
  alias.screen.screen.windows = [windowOf({ app: 'xterm', program: 'org.mozilla.Firefox' })];
  alias.approve();
  assert.match(await alias.look(), /^Axiboard never looks at "xterm"/);
  assert.deepEqual(alias.screen.looked, []);
  const locked = guiding();
  locked.screen.screen.windows = [windowOf(), windowOf({ id: '8', app: '1Password' })];
  locked.approve();
  assert.equal(await locked.look(), 'A password manager is on the screen, so nothing was looked at. Close or hide it first.');
});

test('where the Mac asks too, the user is asked first, with the code it will show', async () => {
  const world = guiding({ who: CLAUDE });
  world.screen.screen.code = '123';
  world.say = async () => { world.screen.screen.code = null; };
  world.approve();
  assert.match(await world.look(), /^It is marked/);
  assert.deepEqual(world.unlocked.map(({ app, code, goesTo, step: { place } }) => [app, code, goesTo, place]), [['Firefox', '123', 'Claude Code', 1]]);
  const no = guiding();
  no.screen.screen.code = '123';
  no.say = async () => { no.where.stop(); };
  no.approve();
  assert.equal(await no.look(), 'It was stopped, and nothing was drawn.');
  assert.deepEqual([no.screen.looked, no.screen.opened], [[], []]);
});

test('eyes that ask for something else than the app, or say of no window, are refused; a bug is logged', async () => {
  for (const [shoot, why, errors] of [
    [looker => looker.allow({ kind: 'screen' }, { signal: new AbortController().signal, code: null }), /does not say which window/, 0],
    [async () => ({ window: null }), /does not say which window/, 0],
    [async () => { throw new TypeError('no'); }, /^Something went wrong, and nothing was drawn\.$/, 1],
  ]) {
    const world = guiding();
    world.where.seeWith({ sees: 'windows', looking: () => {}, looks: { shoot, unlock: async () => {}, findInFront: async () => ({ window: windowOf(), why: null }), firstBare: async () => 0, drawOn: async () => () => {} } });
    world.approve();
    assert.match(await world.look(), why);
    assert.equal(world.errors.length, errors);
  }
});

test('said, it is for the step that was in front, for its only app, and takes a click after a text of others', async () => {
  const world = guiding();
  assert.equal(world.where.showByVoice(Date.now()).did, 'none');
  world.approve();
  assert.equal(world.where.showByVoice(Date.now()).did, 'too-soon');
  assert.equal(world.where.showByVoice(Date.now() + 1500).did, 'looking');
  await world.over();
  assert.equal(world.shown().note, MARKED);
  world.isOn = false;
  assert.match(world.where.showByVoice(Date.now() + 1500).whyNot, /^To be shown where/);
  const several = guiding({ steps: [step({ apps: ['Firefox', 'Notes'] })] });
  several.approve();
  assert.deepEqual([several.shown().apps, several.where.showByVoice(Date.now() + 1500)], [['Firefox', 'Notes'], { did: 'not-shown', whyNot: 'This step names more than one app: click the one you mean.' }]);
  const others = guiding({ level: 'click' });
  others.approve();
  assert.match(others.where.showByVoice(Date.now() + 1500).whyNot, /takes a click/);
  assert.equal(await others.look(), MARKED);
  // A step that may not come back makes the plan a click's, and not a look.
  const marked = guiding({ steps: [step({ does: ['deletes'], apps: ['Firefox'] })] });
  marked.approve();
  assert.deepEqual([marked.plan().answers, marked.where.showByVoice(Date.now() + 1500).did], ['click', 'looking']);
  await marked.over();
});

test('nothing is looked at until the window is in front, and the step says what to do meanwhile', async () => {
  const world = guiding();
  world.approve();
  const { screen, state } = world.screen;
  const own = windowOf({ id: '1', app: 'Axiboard', isOurs: true });
  screen.windows = [own, windowOf()];
  state.front = own.area;
  const said = [];
  world.onSleep = () => {
    said.push(world.shown().waits);
    assert.deepEqual([world.screen.looked, world.asked, world.shown().looking], [[], [], 'Firefox']);
    if (said.length === 2) { state.front = null; screen.windows = [own, windowOf({ isActive: true })]; }
    if (said.length === 4) screen.windows = [windowOf(), own];
  };
  assert.equal(await world.look(), MARKED);
  const [bring, move] = ['Bring "Firefox" to the front: Axiboard looks as soon as it is there.', 'A window of Axiboard is over "Firefox". Move it aside: Axiboard looks as soon as it is.'];
  assert.deepEqual(said, [bring, bring, move, move]);
  assert.equal(world.shown().waits, '');
});

test('one that does not come in 20 seconds is not looked at, and a stop ends the wait', async () => {
  const world = guiding();
  world.approve();
  world.screen.screen.windows = [windowOf({ id: '8', app: 'Mail' }), windowOf()];
  assert.equal(await world.look(), 'The window of "Firefox" did not come to the front in 20 seconds, so nothing was looked at. Ask again.');
  assert.ok(world.slept >= 20_000 && world.slept < 20_500);
  assert.deepEqual([world.screen.looked, world.asked, world.recorded], [[], [], [[1, 'Firefox', 'failed']]]);
  world.onSleep = () => { world.where.stop(); };
  assert.equal(await world.look(), 'It was stopped, and nothing was drawn.');
  assert.deepEqual(world.errors, []);
});

test('a window that went behind as its picture was taken is waited for again, and that picture goes to nobody', async () => {
  const world = guiding();
  world.approve();
  const { screen, eyes, looked } = world.screen;
  const { lookAt } = eyes;
  eyes.lookAt = (window) => {
    if (!looked.length) screen.windows = [windowOf({ id: '8', app: 'Mail' }), windowOf()];
    return lookAt(window);
  };
  world.onSleep = () => { assert.equal(world.asked.length, 0); screen.windows = [windowOf()]; };
  assert.equal(await world.look(), MARKED);
  assert.equal(looked.length, 3);
});

test('once the place is found the window has to be in front again to be marked, and the step says so', async () => {
  const world = guiding();
  world.approve();
  const { screen } = world.screen;
  const said = [];
  world.onThink = () => { screen.windows = [windowOf({ id: '8', app: 'Mail' }), windowOf()]; };
  world.onSleep = () => { said.push(world.shown().waits); screen.windows = [windowOf()]; };
  assert.equal(await world.look(), MARKED);
  assert.deepEqual(said, ['The place is found. Bring "Firefox" to the front, and Axiboard marks it.']);
});

test('what tells that it is a terminal is looked at before its picture is taken', async () => {
  const world = guiding();
  world.screen.screen.windows = [windowOf({ kind: 'ConsoleWindowClass' })];
  world.approve();
  assert.match(await world.look(), /^Axiboard never looks at "Firefox": It can run commands\.$/);
  assert.deepEqual(world.screen.looked, []);
});

test('in an empty field the whole window has to be as it was, and a cursor that blinks there is waited for', async () => {
  // Every part of it looks like any other, but for the top of the page.
  const page = (/** @type {string} */ top, cursor = '') => pictureWith({ width: 1600, height: 1200 }, ({ x, y, width, height }) =>
    Buffer.from([`${width}x${height}`, y === 0 && height > 1000 ? top : '', x <= 800 && x + width > 800 && y <= 600 && y + height > 600 ? cursor : ''].join('|')));
  const world = guiding({ answers: [FOUND, CHECKED, FOUND, CHECKED] });
  world.approve();
  const { screen } = world.screen;
  screen.picture = page('Sign in');
  world.onThink = () => { screen.picture = page('Another page'); };
  assert.match(await world.look(), /changed while it was looked at/);
  screen.picture = page('Sign in');
  let blinks = 0;
  world.onThink = () => { screen.picture = page('Sign in', 'I'); };
  world.onSleep = () => { blinks += 1; if (blinks === 3) screen.picture = page('Sign in'); };
  assert.equal(await world.look(), MARKED);
  assert.equal(blinks, 3);
});

test('that it is marked is said for as long as the mark is there', async () => {
  const world = guiding({ who: CLAUDE, answers: [FOUND, FOUND] });
  world.approve();
  assert.match(await world.look(), /^It is marked/);
  const before = world.told;
  world.screen.looks.clearMarks();
  assert.deepEqual([world.shown().note, world.told], ['1 picture of the window went to Claude Code.', before + 1]);
  await world.look();
  // The plan that is paused takes it away, and brings no mark back.
  world.plans.pause();
  world.plans.resume();
  assert.equal(world.shown().note, '1 picture of the window went to Claude Code.');
});

test('the number is on the window too, on the side where nothing is over it, and the place alone where none is', async () => {
  const [x, y] = [100 + 500.5 * 800 / 1001, 50 + 500.5 * 600 / 1001];
  const over = (/** @type {ReturnType<typeof area>[]} */ ...areas) => [...areas.map((of, index) => windowOf({ id: `${20 + index}`, app: 'Notes', area: of })), windowOf({ isActive: true })];
  const numberWith = async (/** @type {ReturnType<typeof over>} */ windows) => {
    const world = guiding();
    world.screen.screen.windows = windows;
    world.approve();
    assert.equal(await world.look(), MARKED);
    const [place, number] = drawings(world)[0].marks;
    assert.deepEqual(place.at, { x, y });
    return number?.at ?? null;
  };
  assert.deepEqual(await numberWith(over(area(x - 60, y - 60, 40, 40))), { x: x + 24, y: y - 24 });
  assert.deepEqual(await numberWith(over(area(x - 60, y - 60, 120, 45))), { x: x - 24, y: y + 24 });
  assert.equal(await numberWith(over(area(x - 60, y - 60, 120, 45), area(x - 60, y + 15, 120, 45))), null);
});

test('said, a picture that leaves the computer takes a click unless who gets it was read before', async () => {
  const world = guiding({ who: CLAUDE, answers: [FOUND, FOUND, FOUND] });
  world.approve();
  const say = (/** @type {number} */ ago = 0) => world.where.showByVoice(Date.now() + world.slept - ago);
  const CLICK = 'The picture goes to Claude Code. Read that in the step, then click “Show me where”.';
  world.slept += 5000;
  assert.deepEqual([say(), world.shown().note], [{ did: 'not-shown', whyNot: CLICK }, CLICK]);
  world.read(500);
  assert.equal(say().did, 'not-shown', 'it was not there for long enough');
  world.read(1000);
  assert.equal(say(1000).did, 'not-shown', 'it came while that was said');
  assert.equal(say().did, 'looking');
  await world.over();
  assert.match(world.shown().note, /^It is marked/);
  // The page shows another step, or another one who gets it, or nothing any more.
  world.where.inSight({ plan: world.plan(), stepId: 'step-1', goesTo: 'Claude Code' }, 1, false);
  assert.equal(say().did, 'not-shown');
  world.read(2000, 'Codex');
  assert.equal(say().did, 'not-shown');
  world.where.inSight({ plan: world.plan(), stepId: 'step-2', goesTo: 'Claude Code' }, 1, true);
  world.where.inSight({ plan: { ...world.plan(), hash: 'x' }, stepId: 'step-1', goesTo: 'Claude Code' }, 1, true);
  world.slept += 1000;
  assert.equal(say().did, 'not-shown');
  world.isOn = false;
  assert.match(say().whyNot, /^To be shown where/);
  assert.deepEqual([world.screen.looked.length, world.asked.length], [2, 1]);
});

const ANOTHER = 'Who looks is another one now. Read who gets the picture, then ask again.';

test('once the user chooses another one to think, a look that waits for the window ends at once', async () => {
  const world = guiding({ who: CLAUDE });
  world.approve();
  world.screen.screen.windows = [windowOf({ id: '8', app: 'Mail' }), windowOf()];
  world.onSleep = () => {
    if (world.slept < 1000) return;
    world.who = LOCAL;
    world.where.settingsChanged();
    world.screen.screen.windows = [windowOf()];
  };
  assert.equal(await world.look(), ANOTHER);
  assert.deepEqual([world.screen.looked, world.asked, drawings(world), world.recorded], [[], [], [], [[1, 'Firefox', 'stopped']]]);
  world.where.settingsChanged();
  assert.equal(world.recorded.length, 1);
});

test('nothing goes to one the user no longer chooses, also when nobody told that the settings changed', async () => {
  const waiting = guiding({ who: CLAUDE });
  waiting.approve();
  waiting.screen.screen.windows = [windowOf({ id: '8', app: 'Mail' }), windowOf()];
  waiting.onSleep = () => { waiting.who = LOCAL; waiting.screen.screen.windows = [windowOf()]; };
  assert.equal(await waiting.look(), ANOTHER);
  assert.deepEqual([waiting.asked, drawings(waiting)], [[], []]);
  // The first answer cannot be used: the second question would take a second picture there.
  const twice = guiding({ who: CLAUDE, answers: ['?', FOUND] });
  twice.approve();
  twice.onThink = () => { twice.who = LOCAL; };
  assert.equal(await twice.look(), `${ANOTHER} 1 picture of the window went to Claude Code.`);
  assert.deepEqual([twice.asked.length, drawings(twice)], [1, []]);
});

test('another one chosen while it is thought about ends the look, another model of the same one does not', async () => {
  const world = guiding({ who: CLAUDE });
  world.approve();
  world.onThink = () => { world.who = LOCAL; world.where.settingsChanged(); };
  assert.equal(await world.look(), `${ANOTHER} 1 picture of the window went to Claude Code.`);
  await settled();
  assert.deepEqual([world.asked[0][1].signal.aborted, drawings(world), world.recorded], [true, [], [[1, 'Firefox', 'stopped']]]);
  const same = guiding({ who: CLAUDE });
  same.approve();
  same.onThink = () => { same.who = { ...CLAUDE, model: 'another' }; same.where.settingsChanged(); };
  assert.equal(await same.look(), `${MARKED} 1 picture of the window went to Claude Code.`);
});
