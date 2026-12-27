// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const fs = require('node:fs');
const path = require('node:path');

// A Modal is a window of its own, but its content is still a child of the ScrollView it is written in, as far as touches go: while a
// field is focused, a ScrollView that does not say keyboardShouldPersistTaps takes the first tap on anything that is not a field,
// hides the keyboard with it, and gives the dialog's button no tap. Held sideways, the dialog then packs itself and the field asks
// for the keyboard again, so a dialog with a field cannot be closed. Every scroller around such a dialog says "handled".

const SRC = path.join(__dirname, '..', '..', 'src');

// What carries a Modal with a text field: the prompts and sheets of the app, and what draws them for another component.
const CARRIERS = ['<TextPrompt', '<RenamePrompt', '<RemoveProjectPrompt', '<CommitSheet', '<RepositoryBlock', '<PlanSection', '<FactoryWordsSheet', '<FactoryEnableSheet', 'useJobWords(', 'useFactoryAsk(', 'useQueueSheet('];

function sources(folder) {
  return fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(folder, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sources(full);
    return entry.name.endsWith('.tsx') ? [full] : [];
  });
}

/** The opening tag that starts at `start`, up to its closing ">" (a ">" inside braces or quotes, an arrow, is not it). */
function openingTag(code, start) {
  let depth = 0;
  let quote = '';
  for (let i = start; i < code.length; i += 1) {
    const char = code[i];
    if (quote) {
      if (char === quote && code[i - 1] !== '\\') quote = '';
    } else if (depth > 0 && (char === '"' || char === "'" || char === '`')) quote = char;
    else if (char === '{') depth += 1;
    else if (char === '}') depth -= 1;
    else if (char === '>' && depth === 0 && code[i - 1] !== '=') return code.slice(start, i);
  }
  return code.slice(start);
}

/** The vertical scrollers of a file: the opening tags of its ScrollViews and FlatLists that are not horizontal. */
function verticalScrollers(code) {
  const tags = [];
  for (const match of code.matchAll(/(?<!\w)<(?:ScrollView|FlatList)\b/g)) {
    const tag = openingTag(code, match.index);
    if (!/\bhorizontal\b/.test(tag)) tags.push(tag);
  }
  return tags;
}

const files = sources(SRC).map((file) => ({ file: path.relative(SRC, file), code: fs.readFileSync(file, 'utf8') }));

describe('the scrollers around a dialog with a text field', () => {
  it('leave a tap on a button to the button while the keyboard is up (keyboardShouldPersistTaps, or props that carry it)', () => {
    const carriers = files.filter(({ code }) => CARRIERS.some((token) => code.includes(token)));
    expect(carriers.length).toBeGreaterThan(10);
    const bare = carriers.flatMap(({ file, code }) =>
      verticalScrollers(code)
        .filter((tag) => !tag.includes('keyboardShouldPersistTaps') && !tag.includes('{...'))
        .map(() => file),
    );
    expect(bare).toEqual([]);
  });

  it('get that from the props the app shares: the tabs of a project (useTabScroll) and the tabs of Settings (SettingsScroll)', () => {
    const source = (name) => files.find(({ file }) => file.endsWith(name)).code;
    expect(fs.readFileSync(path.join(SRC, 'components', 'project', 'useTabScroll.ts'), 'utf8')).toMatch(/keyboardShouldPersistTaps: 'handled'/);
    expect(source(path.join('settings', 'found.tsx'))).toMatch(/keyboardShouldPersistTaps="handled"/);
  });
});
