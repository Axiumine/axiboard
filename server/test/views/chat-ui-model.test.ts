// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A shown interface as lines of the terminal, component by component, and what a press sends.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ElementNode, ParseResult } from '@openuidev/lang-core';
import { choose } from '../../src/views/sessions/ui-acts';
import { isChosen, shownValue } from '../../src/views/sessions/ui-forms';
import { drawUi, parseUi, press, type Shown } from '../../src/views/sessions/ui-model';
import { str, textOf, type Button, type Field, type UiState } from '../../src/views/sessions/ui-types';
import { at } from './support/pick';

const el = (typeName: string, props: Record<string, unknown> = {}, more: Partial<ElementNode> = {}): ElementNode => ({ type: 'element', typeName, props, partial: false, ...more });

const resultOf = (root: ElementNode): ParseResult => ({ root, meta: { incomplete: false, unresolved: [], orphaned: [], statementCount: 1, errors: [] }, stateDeclarations: {}, queryStatements: [], mutationStatements: [] });

const EMPTY: UiState = { vars: {}, values: {}, picked: {} };

const draw = (children: readonly unknown[], state: UiState = EMPTY) => drawUi(resultOf(el('Stack', { children })), state);

const text = (children: readonly unknown[], state?: UiState): string =>
  draw(children, state)
    .lines.map((line) => `${'  '.repeat(line.indent)}${line.text}`)
    .join('\n');

test('what a value says in a line', () => {
  assert.equal(str(3), '3');
  assert.equal(str(true), 'true');
  assert.equal(str(null), '');
  assert.equal(textOf(el('Tag', { text: 'new' })), 'new');
  assert.equal(textOf(el('Icon', { name: 'x' })), '');
  assert.equal(textOf(['a', '', el('Button', { label: 'b' })]), 'a, b');
});

test('the words of the components', () => {
  const said = text([
    el('CardHeader', { title: 'Head', subtitle: 'Under' }),
    el('InlineHeader', { heading: 'In' }),
    el('CardHeader', {}),
    el('TextContent', { text: 'Body' }),
    el('MarkDownRenderer', { textMarkdown: '**md**' }),
    el('Label', { text: 'Label' }),
    el('Text', { value: 'Value', subtext: 'sub' }),
    el('MetricIndicatorWithStrikethrough', { value: '9', previousValue: '12', trend: { value: 'down' } }),
    el('Callout', { variant: 'error', title: 'Bad', description: 'thing' }),
    el('TextCallout', { title: 'Note' }),
    el('TextCallout', { variant: 'odd', title: 'Odd' }),
    el('Callout', { visible: false, title: 'hidden' }),
    el('CodeBlock', { language: 'sh', codeString: 'ls\npwd' }),
    el('CodeBlock', { codeString: 'x' }),
    el('Separator'),
    el('Tag', { text: 'one' }),
    el('TagBlock', { tags: ['a', 'b'] }),
    el('Slice', { category: 'c', value: 2 }),
    el('Icon', { name: 'x' }),
    el('SomethingNew', { title: 'unknown', gap: 'l' }),
    'loose words',
    '',
  ]);
  for (const part of ['Head\nUnder\nIn\nBody', 'Value sub', '9 (was 12) down', '▌ error: Bad: thing', '▌ neutral: Note', '▌ odd: Odd', 'sh\n  ls\n  pwd', 'code\n  x', '[one]', '[a] [b]', 'c: 2', 'unknown\nloose words']) assert.ok(said.includes(part), part);
  assert.doesNotMatch(said, /hidden/);
});

test('pictures of the source are drawn, those of the web are named', () => {
  const lines = draw([
    el('Image', { alt: 'in', src: 'data:image/png;base64,AA==' }),
    el('ImageBlock', { src: 'https://example.org/a.png', alt: 'far' }),
    el('Image', { alt: 'none' }),
    el('ImageGallery', { images: [{ src: '', details: 'from details' }, { alt: 'with alt' }] }),
    el('ImageTextLarge', { src: '', title: 'Card', subtitle: 'sub' }),
  ]).lines;
  assert.equal(lines[0]?.picture, 'data:image/png;base64,AA==');
  const said = lines.map((line) => line.text).join('\n');
  assert.match(said, /Picture: far \(https:\/\/example\.org\/a\.png\) · a terminal draws no picture from the web/);
  assert.match(said, /Picture: none\nPicture: from details\nPicture: with alt\nPicture: \nCard\nsub/);
});

test('a row with fewer cells than the header leaves the others empty', () => {
  const said = text([
    el('EditableTable', {
      columns: [{ header: 'Name' }, { header: 'Size' }, { header: 'Kind' }],
      data: [{ values: ['a', 'small', 'x'] }, { values: ['b'] }],
    }),
  ]);
  assert.ok(said.startsWith('Name  Size   Kind\na     small  x\nb\n'), said);
});

test('tables, lists and steps', () => {
  const said = text([
    el('Table', {
      columns: [el('Col', { label: 'Name', data: ['a', 'bb'] }), el('Col', { label: 'State', data: [el('Tag', { text: 'ok' })] })],
    }),
    el('Table', { columns: [] }),
    el('EditableTable', { columns: [{ header: 'H' }, { key: 'k' }], data: [{ values: ['1', 2] }] }),
    el('EntityList', { header: { left: 'L', right: 'R' }, rows: [{ left: 'a', right: 'b' }], footer: { left: 'end' } }),
    el('EntityList', { rows: [] }),
    el('Steps', { items: [el('StepsItem', { title: 'First', details: 'Do this' })] }),
    el('ListBlock', { items: [el('ListItem', { title: 'Plain' }), el('ListItem', { title: 'Go', subtitle: 'there', action: { steps: [] } }), el('ListItem', { title: 'Named', actionLabel: 'Run it', action: { steps: [] } })] }),
  ]);
  for (const part of ['Name  State\na     ok\nbb', 'H  k\n1  2', 'Its cells cannot be edited in a terminal.', 'L  R\na  b\nend', '1. First\n  Do this', '1. Plain\n2. Go — there\n  [ Go ]', '[ Run it ]']) assert.ok(said.includes(part), part);
});

test('charts as bars, shares, tables and points', () => {
  const series = [el('Series', { category: 'Views', values: [2, 4] }), el('Series', { category: 'Gaps', values: [null] })];
  const said = text([
    el('BarChart', { labels: ['mon', 'tuesday'], series }),
    el('HorizontalBarChart', { labels: [], series: [] }),
    el('LineChart', { labels: ['mon', 'tue'], series }),
    el('PieChart', { labels: ['a', 'b'], values: [1, 3] }),
    el('RadialChart', { labels: ['z'], values: [] }),
    el('ScatterChart', { datasets: [el('ScatterSeries', { name: 'set', points: [el('Point', { x: 1, y: 2 })] })] }),
  ]);
  for (const part of ['Views', 'mon     ██████████ 2', 'tuesday ████████████████████ 4', 'mon      -', 'Line chart, as its figures:', 'a █████ 1 (25%)', 'b ███████████████ 3 (75%)', 'z  0 (0%)', 'Scatter chart, as its points:\nset: (1, 2)']) assert.ok(said.includes(part), part);
});

test('shares of figures below zero are of their sizes', () => {
  const said = text([el('PieChart', { labels: ['a', 'b'], values: [5, -5] }), el('PieChart', { labels: ['c'], values: [-1] })]);
  for (const part of ['a ██████████ 5 (50%)', 'b ██████████ -5 (50%)', 'c ████████████████████ -1 (100%)']) assert.ok(said.includes(part), part);
});

test('a block of cards says that choosing one has no form here', () => {
  const cards = el('OverviewCardBlock', { items: [el('OverviewCardItem', { top: 'Top', bottom: 'Bottom' })], action: { steps: [] } });
  assert.match(text([cards]), /Top\nBottom\nChoosing a card has no form in a terminal/);
  assert.doesNotMatch(text([el('OverviewCardBlock', { items: [] })]), /Choosing/);
});

test('tabs, sections and a dialog follow what is chosen', () => {
  const tabs = el('Tabs', { items: [el('TabItem', { value: 'a', trigger: 'One', content: ['first'] }), el('TabItem', { value: 'b', trigger: 'Two', content: ['second'] })] }, { componentId: 't' });
  assert.equal(text([tabs]), '● One\n○ Two\n  first');
  assert.equal(text([tabs], { ...EMPTY, picked: { t: 'b' } }), '○ One\n● Two\n  second');
  assert.equal(text([el('Tabs', { items: [] })]), '');
  const sections = el('Accordion', { items: [el('AccordionItem', { value: 'x', trigger: 'More', content: ['inside'] })] }, { componentId: 's' });
  assert.equal(text([sections]), '▸ More');
  assert.equal(text([sections], { ...EMPTY, picked: { 's:x': 'open' } }), '▾ More\n  inside');
  assert.equal(text([el('Modal', { title: 'Shut', children: ['no'] })]), '');
  const open = draw([el('Modal', { title: 'Open', open: true, binding: '$show', children: ['yes'] })]).lines;
  assert.deepEqual(open.at(-1)?.control, { kind: 'close', variable: '$show' });
  const unbound = el('Modal', { title: 'Open', open: true, children: ['yes'] }, { componentId: 'm' });
  assert.deepEqual(draw([unbound]).lines.at(-1)?.control, { kind: 'pick', group: 'm:shut', value: 'shut' });
  assert.equal(text([unbound], { ...EMPTY, picked: { 'm:shut': 'shut' } }), '');
});

const option = (typeName: string, props: Record<string, unknown>) => el(typeName, props);

const form = el('Form', {
  name: 'f',
  fields: [
    el('FormControl', { label: 'Name', hint: 'Who', input: el('Input', { name: 'name', placeholder: 'you', rules: { required: true, pattern: '^(a+)+$', unknown: true } }) }),
    el('FormControl', { label: 'Key', input: el('Input', { name: 'key', type: 'password', value: 'abc' }) }),
    el('FormControl', { label: 'Notes', input: el('TextArea', { name: 'notes' }) }),
    el('FormControl', { label: 'Env', input: el('Select', { name: 'env', items: [option('SelectItem', { value: 'st', label: 'Staging' })], value: 'st' }) }),
    el('FormControl', { label: 'When', input: el('DatePicker', { name: 'when' }) }),
    el('FormControl', { label: 'Size', input: el('Slider', { name: 'size', defaultValue: [3], rules: { max: 5 } }) }),
    el('CheckBoxGroup', { name: 'checks', items: [option('CheckBoxItem', { label: 'A', name: 'a', defaultChecked: true }), option('CheckBoxItem', { name: 'b', description: 'bee' })] }),
    el('RadioGroup', { name: 'radio', defaultValue: 'y', items: [option('RadioItem', { label: 'Y', value: 'y' }), option('RadioItem', { label: 'N', value: 'n' })] }),
    el('Chips', { name: 'chips', defaultValue: 'q', items: [option('ChipItem', { value: 'q', label: 'Q' }), option('ChipItem', { value: 'r', label: 'R', disabled: true })] }),
    el('Chips', { name: 'one', type: 'single', items: [option('ChipItem', { value: 'o', label: 'O' })] }),
    el('OptionCards', { name: 'cards', type: 'multiple', items: [option('OptionCard', { value: 'c', title: 'Card', subtitle: 'about' })] }),
    el('OptionCards', { name: 'card', items: [] }),
    el('FormControl', { label: 'Other', input: el('Unknown', { name: 'other' }) }),
  ],
  buttons: el('Buttons', {
    buttons: [
      el('Button', { label: 'Send', action: { steps: [{ type: 'continue_conversation', message: 'Deploy', context: 'now' }] } }),
      el('Button', { label: 'Drop', variant: 'secondary', type: 'destructive' }),
      el('IconButton', { name: 'Help', action: { steps: [{ type: 'open_url', url: 'https://example.org' }] } }),
    ],
  }),
});

const shownOf = (state: UiState = EMPTY): Shown => ({ ...draw([form], state), state, declarations: { $n: 1 } });

const buttonOf = (shown: Shown, label: string): Button => {
  const found = shown.lines.map((line) => line.control).find((control) => control?.kind === 'button' && control.label === label);
  assert.ok(found?.kind === 'button');
  return found;
};

const fieldOf = (shown: Shown, name: string): Field => {
  const found = shown.fields.find((field) => field.name === name);
  assert.ok(found);
  return found;
};

test('a form shows what each field holds, and a line for each choice', () => {
  const said = text([form]);
  for (const part of ['Name: you', '  Who', 'Key: •••', 'Notes: —', 'Env: Staging', 'When: —', 'Size: 3', 'checks\n  [x] A\n  [ ] b — bee', 'radio\n  (●) Y\n  ( ) N', 'chips\n  [x] Q\n  [ ] R', 'one\n  ( ) O', 'cards\n  [ ] Card — about', 'card', '[ Send ]', '[ Drop ]', '[ Help ]'])
    assert.ok(said.includes(part), part);
  const when = fieldOf(shownOf(), 'when');
  assert.equal(shownValue(new Date('2026-03-04T00:00:00Z'), when), '2026-03-04');
  assert.equal(shownValue(['a', 'b'], when), 'a, b');
  assert.equal(shownValue('', fieldOf(shownOf(), 'key')), '—');
});

test('a choice is one, or one more or less where several can be', () => {
  const shown = shownOf();
  const checks = fieldOf(shown, 'checks');
  const chips = fieldOf(shown, 'chips');
  const radio = fieldOf(shown, 'radio');
  assert.deepEqual(choose(checks.initial, checks, at(checks.options, 0)), { a: false, b: false });
  assert.deepEqual(choose(chips.initial, chips, at(chips.options, 0)), []);
  assert.deepEqual(choose([], chips, at(chips.options, 1)), ['r']);
  assert.equal(choose('y', radio, at(radio.options, 1)), 'n');
  assert.equal(isChosen(undefined, checks, at(checks.options, 0)), false);
});

test('a press sends the words of the button and the values of the form, once its rules hold', () => {
  const empty = shownOf();
  assert.equal(press(buttonOf(empty, 'Send'), empty).refused, 'Name: This field is required');
  // A button that does not speak, or a second one, is not held by the rules.
  assert.equal(press(buttonOf(empty, 'Help'), empty).open, 'https://example.org/');
  assert.equal(press(buttonOf(empty, 'Drop'), empty).refused, null);
  const filled = shownOf({ ...EMPTY, values: { 'f\nname': 'Ann', 'f\nsize': [4] } });
  const pressed = press(buttonOf(filled, 'Send'), filled);
  assert.equal(pressed.refused, null);
  assert.match(pressed.send ?? '', /^Deploy\nname: Ann\nkey: abc\nenv: st\nsize: 4\n/);
  assert.match(pressed.send ?? '', /context: now$/);
  const long = shownOf({ ...EMPTY, values: { 'f\nname': 'Ann', 'f\nsize': [9] } });
  assert.match(press(buttonOf(long, 'Send'), long).refused ?? '', /^Size: /);
});

test('the steps of an action set and reset variables, and a button outside a form sends all it holds', () => {
  const action = {
    steps: [
      { type: 'set', target: '$a', valueAST: { k: 'Str', v: 'new' } },
      { type: 'reset', targets: ['$n'] },
      { type: 'continue_conversation', message: 'Go' },
      { type: 'run', statementId: 'q', refType: 'query' },
    ],
  };
  const shown: Shown = { ...draw([el('Input', { name: 'loose', value: 'v' }), el('Input', { name: 'unset' }), el('Button', { label: 'Set', action }), el('Button', { label: 'Bare' })]), state: { ...EMPTY, vars: { $a: 'old', $n: 5 } }, declarations: { $n: 1 } };
  const pressed = press(buttonOf(shown, 'Set'), shown);
  assert.deepEqual(pressed.vars, { $a: 'new', $n: 1 });
  assert.equal(pressed.send, 'Go\na: new\nn: 1\nloose: v');
  assert.equal(press(buttonOf(shown, 'Bare'), shown).send, 'Bare\na: old\nn: 5\nloose: v');
  const empty: Shown = { ...draw([el('Form', { name: 'g', buttons: el('Button', { label: 'Yes' }) })]), state: EMPTY, declarations: {} };
  assert.equal(press(buttonOf(empty, 'Yes'), empty).send, 'Yes');
});

test('a source is read, and what is wrong with it is said', () => {
  const good = parseUi('root = Stack([t])\nt = TextContent("Hello")');
  assert.ok(good.result);
  assert.match(
    drawUi(good.result, EMPTY)
      .lines.map((line) => line.text)
      .join(),
    /Hello/,
  );
  const empty = parseUi('');
  assert.equal(empty.result, null);
  assert.ok(empty.problems.length > 0);
  const unknown = parseUi('root = Nope("x")');
  assert.equal(unknown.result, null);
  assert.ok(unknown.problems.length > 0);
});

test('the $variable of a field and of a dialog is kept beside its value', () => {
  const parsed = parseUi('$name = "Ann"\n$show = true\nroot = Stack([i, m])\ni = Input("name", "who", "text", null, $name)\nm = Modal("Edit", $show, [t])\nt = TextContent("inside")');
  assert.ok(parsed.result);
  const drawn = drawUi(parsed.result, { ...EMPTY, vars: parsed.result.stateDeclarations });
  assert.equal(drawn.fields[0]?.binding, '$name');
  assert.equal(drawn.fields[0].initial, 'Ann');
  assert.deepEqual(drawn.lines.at(-1)?.control, { kind: 'close', variable: '$show' });
});
