// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The code blocks of the Chat: their head with the language and Copy, the editors' colours, the switch that turns
// the colours off, and what stays as it was around them (selection, find, links).
// Run: npx vitest run src/renderer/views/chat/code-blocks.test.tsx
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { marked } from 'marked';
import { must } from '../../../../testing/must';
import { bindPageVendors } from '../../app/page-vendors';
import { CODE_LANGUAGES, highlightCodeLines } from '../../editor/languages';
import { ChatMarkdown, CodeColoursContext } from './ChatMarkdown';
import { codeFileName, withCodeBlocks } from './code-blocks';
import { createChatFindEngine } from './chat-find';

const openGenUiDialog = vi.fn<(...args: unknown[]) => void>();
vi.mock('../genui/genui-dialog', () => ({ openGenUiDialog: (...args: unknown[]) => openGenUiDialog(...args) }));

const fence = (language: string, code: string) => `\`\`\`${language}\n${code}\n\`\`\``;
const writeClipboard = vi.fn(() => Promise.resolve());
const highlight = vi.fn(highlightCodeLines);

beforeEach(() => {
  Object.assign(window, { api: { writeClipboard } });
  bindPageVendors(() => ({ marked, cmHighlightLines: highlight }));
});
afterEach(() => {
  cleanup();
  bindPageVendors(null);
  vi.clearAllMocks();
  Reflect.deleteProperty(window, 'api');
});

const query = (text: string) => ({ query: text, isRegex: false, matchCase: false, wholeWord: false });
const drawn = (text: string, colours = true) => {
  const view = render(
    <CodeColoursContext.Provider value={colours}>
      <ChatMarkdown text={text} sessionId="s1" />
    </CodeColoursContext.Provider>,
  );
  return view.container;
};
/** Clicks the Copy of the block at `index` and lets the clipboard answer. */
const copy = async (index = 0) => {
  fireEvent.click(must(screen.getAllByRole('button', { name: 'Copy code' })[index]));
  await act(() => Promise.resolve());
};
const code = (container: Element) => must(container.querySelector('pre code'));

describe('a code block of the Chat', () => {
  test('has a head with its language, its code in colour, and a Copy of the code alone', async () => {
    const source = 'const a = "<b>&amp;</b>";\n\n  return a;';
    const container = drawn(`Before\n\n${fence('ts', source)}\n\nAfter`);
    expect(must(container.querySelector('.chat-code-lang')).textContent).toBe('ts');
    expect(code(container).querySelectorAll('span[class]').length).toBeGreaterThan(0);
    expect(code(container).textContent).toBe(`${source}\n`);
    // The code is text: none of its markup became an element.
    expect(container.querySelector('pre b')).toBeNull();
    await copy();
    expect(writeClipboard).toHaveBeenCalledWith(source);
    expect(screen.getByRole('button', { name: 'Copied' }).textContent).toBe('Copied');
  });

  test('each block copies its own text, a block with no language says "code" and stays plain', async () => {
    const container = drawn(`${fence('', 'one')}\n\n- item\n\n  ${fence('nope', 'two').split('\n').join('\n  ')}`);
    expect(Array.from(container.querySelectorAll('.chat-code-lang'), (el) => el.textContent)).toEqual(['code', 'nope']);
    expect(container.querySelector('pre span')).toBeNull();
    await copy(1);
    expect(writeClipboard).toHaveBeenCalledWith('two');
  });

  test('a language written as markup is not one: the head says "code"', () => {
    const html = withCodeBlocks('<pre><code class="language-<img src=x>">a</code></pre>', true);
    expect(html).toContain('<span class="chat-code-lang">code</span>');
  });

  test('tags in code stay as written, those in the prose stay text', () => {
    const container = drawn(`A <b>bold</b> word, \`<i>\` and &lt;\n\n${fence('html', '<p>&lt;</p>')}`);
    expect(code(container).textContent).toBe('<p>&lt;</p>\n');
    expect(container.querySelector('p code')?.textContent).toBe('<i>');
    expect(container.querySelector('p')?.textContent).toBe('A <b>bold</b> word, <i> and <');
    expect(container.querySelector('b, i')).toBeNull();
  });

  test('a bare address with a placeholder in it keeps its brackets in the link', () => {
    const container = drawn('GET http://localhost:3000/users/<id> now');
    const link = must(container.querySelector('a'));
    expect(link.getAttribute('href')).toBe('http://localhost:3000/users/%3Cid%3E');
    expect(link.textContent).toBe('http://localhost:3000/users/<id>');
  });

  test('a place for Copy with no block around it gets none', () => {
    bindPageVendors(() => ({ marked: { parse: () => '<span class="chat-code-copy"></span><p>text</p>' } }));
    drawn('anything');
    expect(screen.queryByRole('button', { name: 'Copy code' })).toBeNull();
  });

  test('a block over the limit stays plain', () => {
    drawn(fence('js', 'let a;\n'.repeat(5000)));
    expect(highlight).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Copy code' })).toBeTruthy();
  });

  test('a language still to be loaded is coloured once it is, and stays plain when it cannot be', async () => {
    const container = drawn(fence('ruby', 'def a; end'));
    expect(container.querySelector('pre span')).toBeNull();
    await vi.waitFor(() => expect(code(container).querySelector('span')).not.toBeNull());
    await copy();
    expect(writeClipboard).toHaveBeenCalledWith('def a; end');
    cleanup();

    highlight.mockImplementation((_code, _file, waits) => {
      waits?.(Promise.resolve(false));
      return null;
    });
    drawn(fence('ruby', 'def b; end'));
    await act(() => Promise.resolve());
    expect(highlight).toHaveBeenCalledTimes(3);
    highlight.mockImplementation(highlightCodeLines);
  });

  test('a message gone before its language loaded is not drawn again', async () => {
    let loaded: (coloured: boolean) => void = () => {};
    highlight.mockImplementationOnce((_code, _file, waits) => {
      waits?.(
        new Promise((done) => {
          loaded = done;
        }),
      );
      return null;
    });
    const view = render(
      <CodeColoursContext.Provider value>
        <ChatMarkdown text={fence('ruby', 'a')} sessionId="s1" />
      </CodeColoursContext.Provider>,
    );
    view.unmount();
    await act(() => {
      loaded(true);
      return Promise.resolve();
    });
    expect(highlight).toHaveBeenCalledTimes(1);
  });

  test('with Syntax highlighting off the code is plain and nothing is parsed; the head and Copy stay', () => {
    const container = drawn(fence('js', 'const a = 1;'), false);
    expect(highlight).not.toHaveBeenCalled();
    expect(container.querySelector('pre span')).toBeNull();
    expect(container.querySelector('.chat-code-lang')?.textContent).toBe('js');
    expect(screen.getByRole('button', { name: 'Copy code' })).toBeTruthy();
  });

  test('stays plain on a page without the editor', () => {
    bindPageVendors(() => ({ marked }));
    const container = drawn(fence('js', 'const a = 1;'));
    expect(container.querySelector('pre span')).toBeNull();
    expect(code(container).textContent).toBe('const a = 1;\n');
  });

  test('a generative UI link in a block still opens it, the block staying plain', () => {
    drawn(fence('js', 'see axiboard-ui://aB3dE6gH9j'));
    fireEvent.click(screen.getByText('axiboard-ui://aB3dE6gH9j'));
    expect(openGenUiDialog).toHaveBeenCalledWith({ id: 'aB3dE6gH9j', sessionId: 's1' });
    expect(highlight).not.toHaveBeenCalled();
  });

  test('drawn again with the same text keeps its nodes, so a selection in it stays', () => {
    const element = <ChatMarkdown text={fence('js', 'const a = 1;')} sessionId="s1" />;
    const view = render(element);
    const before = code(view.container).firstChild;
    view.rerender(<ChatMarkdown text={fence('js', 'const a = 1;')} sessionId="s2" />);
    expect(code(view.container).firstChild).toBe(before);
    expect(screen.getAllByRole('button', { name: 'Copy code' })).toHaveLength(1);
  });

  test('a text that grows draws the block again with one Copy, of what it holds now', async () => {
    const view = render(<ChatMarkdown text={fence('js', 'let a;')} sessionId="s1" />);
    view.rerender(<ChatMarkdown text={fence('js', 'let a;\nlet b;')} sessionId="s1" />);
    await copy();
    expect(writeClipboard).toHaveBeenCalledWith('let a;\nlet b;');
  });

  test('the find of the Chat matches the code across its colours, and not the head', () => {
    const column = document.createElement('div');
    document.body.append(column);
    render(
      <div>
        <CodeColoursContext.Provider value>
          <ChatMarkdown text={fence('js', 'const js = 1;')} sessionId="s1" />
        </CodeColoursContext.Provider>
      </div>,
      { container: column },
    );
    const engine = createChatFindEngine({ column: () => column, scroller: () => null, folds: () => new Map(), open: () => {}, focus: () => {} });
    expect(engine.search(query('const js = 1')).total).toBe(1);
    expect(engine.search(query('js')).total).toBe(1);
    expect(engine.search(query('Copy')).total).toBe(0);
    engine.dispose();
    column.remove();
  });
});

describe('codeFileName', () => {
  test("finds the editors' language of every name and alias of theirs", () => {
    const missed = CODE_LANGUAGES.flatMap((language) =>
      [language.name, ...(language.alias ?? [])].filter((name) => {
        const file = codeFileName(name);
        const ext = file.slice(file.lastIndexOf('.') + 1);
        return !(language.extensions?.includes(ext) || language.filename?.test(file));
      }),
    );
    expect(missed).toEqual([]);
  });
});
