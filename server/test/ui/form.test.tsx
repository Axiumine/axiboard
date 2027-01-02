// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A form of text fields, choices and switches, and the text field itself.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useState, type ReactNode } from 'react';
import { Form, type Field, type FormValues } from '../../src/ui/form';
import { linesShown, TextField } from '../../src/ui/text-field';
import { createFakeLink } from '../support/fake-link';
import { createHosts, renderInShell, type Rendered } from '../support/render-view';

const draw = (node: ReactNode): Promise<Rendered> => renderInShell(node, createHosts(createFakeLink(), 'x.y', {}), { width: 60, height: 40 });

const fields: Field[] = [
  { id: 'name', label: 'Name', kind: 'text', value: 'ab', help: 'As people call it' },
  {
    id: 'kind',
    label: 'Kind',
    kind: 'choice',
    value: 'a',
    choices: [
      { id: 'a', title: 'Alpha' },
      { id: 'b', title: 'Beta' },
    ],
  },
  { id: 'on', label: 'Enabled', kind: 'switch', value: false },
  { id: 'key', label: 'Key', kind: 'text', value: '', secret: true },
  { id: 'last', label: 'Last', kind: 'text', value: '', placeholder: 'anything' },
];

test('a form goes from field to field, changes them and is sent from the last', async () => {
  const sent: FormValues[] = [];
  const changed: string[] = [];
  const screen = await draw(<Form fields={fields} focused onSubmit={(values) => sent.push(values)} onChange={(_values, id) => changed.push(id)} />);
  await screen.type('c');
  assert.match(await screen.frame(), /› Name[\s\S]*abc/);
  assert.match(await screen.frame(), /As people call it/);
  await screen.press('return', 'right');
  assert.match(await screen.frame(), /‹ Beta ›/);
  await screen.press('left', 'space');
  assert.match(await screen.frame(), /‹ Beta ›/);
  await screen.press('down', 'space');
  assert.match(await screen.frame(), /\[x] On/);
  await screen.press('left', 'right', 'return');
  assert.match(await screen.frame(), /\[ ] Off/);
  await screen.press('tab');
  await screen.type('s3');
  await screen.paste('cret\n');
  assert.match(await screen.frame(), /••••••▏/);
  await screen.press('backspace', 'return');
  await screen.type('end');
  await screen.press('return');
  assert.deepEqual(sent, [{ name: 'abc', kind: 'b', on: false, key: 's3cre', last: 'end' }]);
  assert.ok(changed.includes('kind') && changed.includes('key'));
  await screen.press('shift+tab', 'up', 'up');
  assert.match(await screen.frame(), /› Kind/);
  await screen.click('Save (ctrl+s)');
  await screen.press('ctrl+s');
  assert.equal(sent.length, 3);
  await screen.click('Enabled');
  assert.match(await screen.frame(), /› Enabled/);
  await screen.destroy();
});

test('a form without a button saves as it changes, and escape leaves one that can be left', async () => {
  let left = 0;
  const screen = await draw(<Form fields={[{ id: 'kind', label: 'Kind', kind: 'choice', value: 'gone', choices: [] }]} focused onCancel={() => (left += 1)} />);
  assert.match(await screen.frame(), /‹ gone ›/);
  assert.doesNotMatch(await screen.frame(), /ctrl\+s/);
  await screen.press('right', 'return', 'escape');
  assert.equal(left, 1);
  await screen.destroy();

  const empty = await draw(<Form fields={[]} focused submitLabel="Create" onSubmit={() => (left += 1)} />);
  await empty.press('ctrl+s');
  assert.equal(left, 2);
  assert.match(await empty.frame(), /Create \(ctrl\+s\)/);
  await empty.destroy();
});

test('the key that sends a form is what it is for: the last to be left out of a short line of keys', async () => {
  const screen = await draw(<Form fields={fields} focused onSubmit={() => undefined} />);
  assert.deepEqual(
    screen
      .hints()
      .filter((hint) => hint.lead)
      .map(({ keys, label }) => `${keys} ${label}`),
    ['ctrl+s save'],
  );
  await screen.destroy();
});

test('a field of many lines keeps enter for a new line', async () => {
  const sent: FormValues[] = [];
  const screen = await draw(
    <Form
      fields={[
        { id: 'text', label: 'Text', kind: 'text', value: '', multiline: true, placeholder: 'Write here' },
        { id: 'next', label: 'Next', kind: 'switch', value: true },
      ]}
      focused
      onSubmit={(values) => sent.push(values)}
    />,
  );
  await screen.type('one');
  await screen.press('return');
  await screen.type('two');
  await screen.press('ctrl+s');
  assert.deepEqual(sent, [{ text: 'one\ntwo', next: true }]);
  await screen.destroy();
});

test('a field of many lines starts short and grows with what is written, to eight lines', () => {
  assert.deepEqual([linesShown(''), linesShown('a\nb\nc'), linesShown('\n'.repeat(20))], [3, 4, 8]);
});

test('a secret is never drawn, ctrl+u clears it, and a field without the keyboard takes nothing', async () => {
  function Probe({ focused }: Readonly<{ focused: boolean }>): ReactNode {
    const [value, setValue] = useState('');
    return (
      <box flexDirection="column">
        <TextField value={value} onChange={setValue} focused={focused} secret />
        <text>{`length ${value.length}`}</text>
      </box>
    );
  }
  const screen = await draw(<Probe focused />);
  await screen.type('pa ss');
  assert.match(await screen.frame(), /•••••▏[\s\S]*length 5/);
  assert.doesNotMatch(await screen.frame(), /pa ss/);
  await screen.press('ctrl+u', 'ctrl+a', 'return');
  assert.match(await screen.frame(), /length 0/);
  await screen.destroy();

  const idle = await draw(<Probe focused={false} />);
  await idle.type('pass');
  await idle.paste('word');
  assert.match(await idle.frame(), /length 0/);
  await idle.destroy();
});
