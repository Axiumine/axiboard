// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The chat model: the summaries of tools, the diffs of edits and the generated UI blocks.
const { test, describe, it } = require('node:test');
const assert = require('node:assert/strict');

const paths = require('../testing/paths');
const shared = (name) => require(paths.file(`shared/src/chat/${name}`));

const { toolSummary, Transcript } = shared('transcript');
const { groupTools } = shared('chat-groups');
const { homeShort, isFolderPath, localLinkPath, looksLikePath, pathsInText, planOf, planTitle, stripLocation, toolFilePath } = shared('file-refs');
const { commandOf, diffLines } = shared('tool-details');
const { GENUI_ID_PATTERN, genUiIdIn, genUiOf, isShowUiName } = shared('genui');

/** A row of the grouped tools as one word: its tools, or its item with a star while it runs, or its kind. */
const rowShape = (row) => {
  if (row.kind === 'tools') return `tools(${row.items.map((i) => i.id).join(',')})`;
  if (row.kind === 'item') return `${row.item.id}${row.running ? '*' : ''}`;
  return row.kind;
};

// ---- file-refs (moved from the phone's tests) ----
{
  const tool = (id, name, input, result) => ({ kind: 'tool', id, name, summary: id, input, ...(result !== undefined ? { result } : {}) });

  describe('paths in a message', () => {
    it('takes `code` that names a file for a path', () => {
      for (const text of [
        'src/remote/pairing.ts:25-63',
        'client.ts:84',
        'remote-server.js',
        'main.js:1546-1592',
        'package.json',
        'README.md',
        '~/.claude/plans/brave-otter.md',
        './scripts/build.sh',
        '../axiboard/remote-api.js',
        '/Users/me/code/app/index.tsx',
        '.env',
        '.gitignore',
        'Makefile',
        'src/App.tsx#L12-L30',
        '@/components/ChatView.tsx',
        '~/.zshrc',
      ])
        assert.deepEqual([text, looksLikePath(text)], [text, true]);
    });

    it('leaves code, commands, addresses and versions alone', () => {
      for (const text of ['useState', 'pairingLink()', 'safeStorage', '0.0.0.0', 'v1.2.3', '/compact', '/plan', 'ws://${host}:${port}', 'https://example.com/a.md', 'npm run lint', 'origin/main', 'feat/x', 'a//b.ts', '*.md', 'process.env', 'e.g.', '..', '~']) assert.deepEqual([text, looksLikePath(text)], [text, false]);
    });

    it('drops the line a path points at', () => {
      assert.equal(stripLocation('src/a.ts:12'), 'src/a.ts');
      assert.equal(stripLocation('src/a.ts:12-30'), 'src/a.ts');
      assert.equal(stripLocation('src/a.ts:12:5'), 'src/a.ts');
      assert.equal(stripLocation('src/a.ts#L12-L30'), 'src/a.ts');
      assert.equal(stripLocation('src/a.ts'), 'src/a.ts');
    });

    it('opens links to files and leaves web and mail links to the browser', () => {
      assert.equal(localLinkPath('src/components/ChatView.tsx#L12'), 'src/components/ChatView.tsx');
      assert.equal(localLinkPath('file:///Users/me/My%20Plan.md'), '/Users/me/My Plan.md');
      assert.equal(localLinkPath('/Users/me/a.md'), '/Users/me/a.md');
      assert.equal(localLinkPath('https://docs.expo.dev'), null);
      assert.equal(localLinkPath('mailto:a@b.c'), null);
      assert.equal(localLinkPath('#section'), null);
      assert.equal(localLinkPath('guide.md#the-cluster'), 'guide.md');
      assert.equal(localLinkPath('docs/my%20file.md#setup'), 'docs/my file.md');
      assert.equal(localLinkPath('README.md:3'), 'README.md');
      assert.equal(localLinkPath(''), null);
    });

    it('shortens the home folder to ~', () => {
      assert.equal(homeShort('/Users/alice/.claude/plans/x.md'), '~/.claude/plans/x.md');
      assert.equal(homeShort('/home/ana/x.md'), '~/x.md');
      assert.equal(homeShort('/opt/x.md'), '/opt/x.md');
    });
  });

  describe('the file of a tool', () => {
    it('is the file a tool read or changed', () => {
      assert.equal(toolFilePath('Read', { file_path: '/code/a.ts', limit: 20 }), '/code/a.ts');
      assert.equal(toolFilePath('Write', { file_path: '/Users/me/.claude/plans/x.md', content: '# X' }), '/Users/me/.claude/plans/x.md');
      assert.equal(toolFilePath('NotebookEdit', { notebook_path: '/code/n.ipynb' }), '/code/n.ipynb');
      // Codex's arguments come as JSON text.
      assert.equal(toolFilePath('read_file', '{"path":"/code/b.rs"}'), '/code/b.rs');
    });

    it('is none for a search or a command', () => {
      assert.equal(toolFilePath('Grep', { pattern: 'x', path: '/code' }), null);
      assert.equal(toolFilePath('Bash', { command: 'ls' }), null);
      assert.equal(toolFilePath('Read', null), null);
    });
  });

  describe('a folder a tool names', () => {
    it('is spelled with a trailing slash', () => {
      assert.equal(isFolderPath('/code/src/'), true);
      assert.equal(isFolderPath('src\\'), true);
      assert.equal(isFolderPath('/code/src/app.ts'), false);
      assert.equal(isFolderPath('/code/src/app.ts:12'), false);
    });
  });

  describe('the plan of plan mode', () => {
    const plan = '# Axiboard ⇄ mobile via Cloudflare Tunnel\n\n## Context\nToday the phone…';
    const file = '/Users/me/.claude/plans/cloudflare-peppy-wozniak.md';

    it('comes from ExitPlanMode: its text, its file and its title', () => {
      assert.deepEqual(planOf(tool('t', 'ExitPlanMode', { plan, planFilePath: file })), { text: plan, file, title: 'Axiboard ⇄ mobile via Cloudflare Tunnel' });
      assert.deepEqual(planOf(tool('t', 'ExitPlanMode', { plan })), { text: plan, file: null, title: 'Axiboard ⇄ mobile via Cloudflare Tunnel' });
      assert.equal(planOf(tool('t', 'ExitPlanMode', { planFilePath: file }))?.title, 'cloudflare-peppy-wozniak');
    });

    it('is none for an ExitPlanMode without a plan, or another tool', () => {
      assert.equal(planOf(tool('t', 'ExitPlanMode', {})), null);
      assert.equal(planOf(tool('t', 'Write', { file_path: file, content: plan })), null);
      assert.equal(planOf({ kind: 'user', id: 'u', text: plan }), null);
    });

    it('is titled by its first heading, or its first line', () => {
      assert.equal(planTitle('Intro line\n# The heading\n'), 'The heading');
      assert.equal(planTitle('\n\n## Only a subheading\n'), 'Only a subheading');
      assert.equal(planTitle('Plain first line\nmore'), 'Plain first line');
      assert.equal(planTitle(''), '');
    });

    it('stays a row of its own between tool calls, and runs while it waits for an answer', () => {
      const items = [tool('r1', 'Read', { file_path: '/a' }, 'x'), tool('r2', 'Read', { file_path: '/b' }, 'x'), tool('w', 'Write', { file_path: file }, 'ok'), tool('p', 'ExitPlanMode', { plan, planFilePath: file })];
      assert.deepEqual(groupTools(items).map(rowShape), ['tools(r1,r2,w)', 'p*']);
    });
  });

  it('plain text gives the paths it names, the punctuation around them left as text', () => {
    assert.deepEqual(pathsInText('See src/app.ts:12.'), ['See ', { path: 'src/app.ts:12' }, '.']);
    assert.deepEqual(pathsInText('(ChatView.tsx and "file-refs.ts"), done'), ['(', { path: 'ChatView.tsx' }, ' and "', { path: 'file-refs.ts' }, '"), done']);
    assert.deepEqual(pathsInText('No paths: useState, 0.0.0.0, https://example.com/a.md'), ['No paths: useState, 0.0.0.0, https://example.com/a.md']);
    assert.deepEqual(pathsInText('package.json'), [{ path: 'package.json' }]);
    assert.deepEqual(pathsInText(''), []);
  });
}

// ---- tool-details (moved from the phone's tests) ----
{
  test('an Edit shows the old lines as removed and the new ones as added', () => {
    assert.deepEqual(diffLines('Edit', { file_path: '/a.ts', old_string: 'let a = 1;\nlet b;', new_string: 'const a = 1;' }), {
      lines: [
        { sign: '-', text: 'let a = 1;' },
        { sign: '-', text: 'let b;' },
        { sign: '+', text: 'const a = 1;' },
      ],
      more: 0,
    });
    assert.deepEqual(
      diffLines('MultiEdit', {
        edits: [
          { old_string: 'x', new_string: 'y' },
          { old_string: 'p', new_string: 'q' },
        ],
      }).lines.map((l) => l.sign + l.text),
      ['-x', '+y', '-p', '+q'],
    );
  });

  test('a Write shows its content as added, cut short after the limit', () => {
    const content = Array.from({ length: 50 }, (_, i) => `line ${i}`).join('\n');
    const { lines, more } = diffLines('Write', { file_path: '/b.md', content }, 40);
    assert.equal(lines.length, 40);
    assert.deepEqual(lines[0], { sign: '+', text: 'line 0' });
    assert.equal(more, 10);
  });

  test('a Codex patch keeps its own + and - lines', () => {
    const patch = '*** Begin Patch\n*** Update File: a.ts\n@@\n-old\n+new\n context\n*** End Patch';
    assert.deepEqual(diffLines('apply_patch', patch).lines, [
      { sign: '-', text: 'old' },
      { sign: '+', text: 'new' },
    ]);
    assert.deepEqual(diffLines('Read', { file_path: '/a.ts' }), { lines: [], more: 0 });
  });

  test('the command of a shell tool, from Claude or Codex', () => {
    assert.equal(commandOf({ command: 'npm test', description: 'Run' }), 'npm test');
    assert.equal(commandOf('{"cmd":"ls -la","workdir":"/tmp"}'), 'ls -la');
    assert.equal(commandOf({ command: ['bash', '-lc', 'git status'] }), 'git status');
    assert.equal(commandOf(null), '');
  });
}

// ---- genui ----
{
  const entry = (type, content) => ({ type, message: { role: type, content } });
  const call = (name, input, id = 'call_1') => entry('assistant', [{ type: 'tool_use', id, name, input }]);
  const result = (text, isError, id = 'call_1') => entry('user', [{ type: 'tool_result', tool_use_id: id, content: text, ...(isError === undefined ? {} : { is_error: isError }) }]);
  const SHOWN = 'Shown to the user in Axiboard: axiboard-ui://aB3dE5gH7j (Release plan)';
  const input = { title: 'Release plan', ui: 'root = Stack([Text("Hi")])' };
  const itemOf = (entries) => new Transcript().add(entries)[0];

  describe('show_ui names', () => {
    it("matches the axiboard server in each CLI's naming", () => {
      for (const name of [
        'mcp__axiboard__show_ui', // Claude Code
        'axiboard_show_ui', // OpenCode: <server>_<tool>
        'axiboard_app_show_ui', // OpenCode, when the user's configuration already has a server named axiboard
        'show_ui', // Codex, when the rollout keeps the server in a namespace field the mapping drops
      ]) {
        assert.equal(isShowUiName(name), true, name);
        assert.notEqual(genUiOf(itemOf([call(name, input)])), null, name);
      }
    });

    it('matches nothing else', () => {
      for (const name of ['mcp__other__show_ui', 'other_show_ui', 'mcp__axiboard__ui_reference', 'mcp__axiboard__list_sessions', 'axiboard_ui_reference', 'show_ui_now', 'my_show_ui', 'mcp__axiboard__show_ui2', 'Show_UI', 'Bash', 'ExitPlanMode', '', 'tool']) {
        assert.equal(isShowUiName(name), false, name);
        assert.equal(genUiOf(itemOf([call(name, input)])), null, name);
      }
    });

    it('is none for an item that is not a tool call', () => {
      assert.equal(genUiOf({ kind: 'assistant', id: 'a', text: 'show_ui' }), null);
      assert.equal(genUiOf({ kind: 'user', id: 'u', text: 'axiboard-ui://aB3dE5gH7j' }), null);
    });
  });

  describe('genUiOf', () => {
    it('is running while the call has no result', () => {
      assert.deepEqual(genUiOf(itemOf([call('mcp__axiboard__show_ui', input)])), {
        title: 'Release plan',
        source: input.ui,
        id: null,
        error: null,
        running: true,
      });
    });

    it('has the id of the result once the call succeeded, in a later read too', () => {
      const t = new Transcript();
      t.add([call('mcp__axiboard__show_ui', input)]);
      assert.equal(genUiOf(t.items[0]).running, true);
      t.add([result(`${SHOWN}\nIt stays in the chat.`, false)]);
      assert.deepEqual(genUiOf(t.items[0]), { title: 'Release plan', source: input.ui, id: 'aB3dE5gH7j', error: null, running: false });
    });

    it('takes the result of a CLI that sends no is_error as a success', () => {
      assert.equal(genUiOf(itemOf([call('show_ui', input), result(SHOWN)])).id, 'aB3dE5gH7j');
    });

    it('has the text of the result and no id when the call failed', () => {
      const ref = genUiOf(itemOf([call('axiboard_show_ui', input), result('The UI has a syntax error at line 3.', true)]));
      assert.deepEqual(ref, { title: 'Release plan', source: input.ui, id: null, error: 'The UI has a syntax error at line 3.', running: false });
    });

    it('never takes an id from an error, and gives an error with no text one', () => {
      const ref = genUiOf(itemOf([call('mcp__axiboard__show_ui', input), result(SHOWN, true)]));
      assert.equal(ref.id, null);
      assert.equal(ref.error, SHOWN);
      assert.equal(genUiOf(itemOf([call('mcp__axiboard__show_ui', input), result('', true)])).error, 'The tool returned an error.');
    });

    it('is done with no id when the result does not carry one', () => {
      assert.deepEqual(genUiOf(itemOf([call('mcp__axiboard__show_ui', input), result('ok', false)])), {
        title: 'Release plan',
        source: input.ui,
        id: null,
        error: null,
        running: false,
      });
    });

    it('reads the input Codex passes as JSON text', () => {
      const ref = genUiOf(itemOf([call('show_ui', JSON.stringify(input), 'c9'), result(SHOWN, undefined, 'c9')]));
      assert.deepEqual(ref, { title: 'Release plan', source: input.ui, id: 'aB3dE5gH7j', error: null, running: false });
    });

    it('has a title and an empty source when the input lacks them', () => {
      assert.deepEqual(genUiOf(itemOf([call('mcp__axiboard__show_ui', {})])), { title: 'Interactive UI', source: '', id: null, error: null, running: true });
      assert.equal(genUiOf(itemOf([call('mcp__axiboard__show_ui', null)])).title, 'Interactive UI');
    });
  });

  describe('genUiIdIn', () => {
    it('is the first axiboard-ui id of a text', () => {
      assert.equal(genUiIdIn(SHOWN), 'aB3dE5gH7j');
      assert.equal(genUiIdIn('see axiboard-ui://0123456789 and axiboard-ui://zzzzzzzzzz'), '0123456789');
    });

    it('is none without a ten-character id', () => {
      assert.equal(genUiIdIn(''), null);
      assert.equal(genUiIdIn('axiboard-ui://short'), null);
      assert.equal(genUiIdIn('axiboard-ui://'), null);
      assert.equal(genUiIdIn('https://example.com/axiboard-ui'), null);
    });

    it('has a pattern each user builds a RegExp of', () => {
      assert.equal(typeof GENUI_ID_PATTERN, 'string');
      // eslint-disable-next-line security/detect-non-literal-regexp -- the app's own constant: that it compiles to this is what the test is about
      const all = [...'a axiboard-ui://aaaaaaaaaa b axiboard-ui://bbbbbbbbbb'.matchAll(new RegExp(GENUI_ID_PATTERN, 'g'))].map((m) => m[1]);
      assert.deepEqual(all, ['aaaaaaaaaa', 'bbbbbbbbbb']);
    });
  });

  describe('toolSummary of show_ui', () => {
    it('says Interactive UI and the title, in each naming', () => {
      for (const name of ['mcp__axiboard__show_ui', 'axiboard_show_ui', 'show_ui']) {
        assert.equal(toolSummary(name, input), 'Interactive UI: Release plan');
      }
      assert.equal(toolSummary('show_ui', JSON.stringify(input)), 'Interactive UI: Release plan');
      assert.equal(new Transcript().add([call('mcp__axiboard__show_ui', input)])[0].summary, 'Interactive UI: Release plan');
    });

    it('does not change for other tools', () => {
      assert.equal(toolSummary('mcp__other__show_ui', input), 'Release plan');
      assert.equal(toolSummary('Bash', { command: 'ls\nmore' }), 'ls');
    });
  });

  describe('groupTools and show_ui', () => {
    const tool = (id, name, done = true) => ({ kind: 'tool', id, name, summary: id, ...(done ? { result: id === 'u' ? SHOWN : 'ok' } : {}) });

    it('never folds a show_ui call into a group, in any naming', () => {
      for (const name of ['mcp__axiboard__show_ui', 'axiboard_show_ui', 'show_ui']) {
        const items = [tool('r1', 'Read'), tool('r2', 'Read'), tool('u', name), tool('r3', 'Read'), tool('r4', 'Bash')];
        assert.deepEqual(groupTools(items).map(rowShape), ['tools(r1,r2)', 'u', 'tools(r3,r4)'], name);
      }
    });

    it('keeps two show_ui calls in a row as two rows, and a lone call between reads a row of its own', () => {
      const items = [tool('u1', 'mcp__axiboard__show_ui'), tool('u2', 'mcp__axiboard__show_ui')];
      assert.deepEqual(groupTools(items).map(rowShape), ['u1', 'u2']);
      assert.deepEqual(groupTools([tool('r1', 'Read'), tool('u', 'show_ui'), tool('r2', 'Read')]).map(rowShape), ['r1', 'u', 'r2']);
    });

    it('runs while its call has no result, as the latest tool row', () => {
      assert.deepEqual(groupTools([tool('r1', 'Read'), tool('r2', 'Read'), tool('u', 'mcp__axiboard__show_ui', false)]).map(rowShape), ['tools(r1,r2)', 'u*']);
    });

    it('still folds the tools of other servers that are named alike', () => {
      const items = [tool('r1', 'Read'), tool('u', 'mcp__other__show_ui'), tool('r2', 'Read')];
      assert.deepEqual(groupTools(items).map(rowShape), ['tools(r1,u,r2)']);
    });
  });
}
