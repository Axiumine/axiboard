// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Node Knowledge tab's ADR view (adr.tsx) in the cases its golden does not draw: a record that is not text, the
// Markdown without a parser or a sanitizer, the record written in a textarea or in the app's editor, its size against
// the limit, Save and Cancel, and a read that ends after the view has gone.
import DOMPurify from 'dompurify';
import { act, fireEvent } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { KnowledgeAdr, knMarkdownHtml } from './adr';
import * as Overlay from '../../ui/overlay-target';
import { at, knowledgeHarness, renderKnowledgeView, settle } from './knowledge.scenarios';
import { pick, pickOf } from '../../../../testing/dom-query';
import { fieldsOf } from '../../../common/unknown-values';
import { wireProjectPage } from '../../app/wire/project-page';

wireProjectPage();

const h = knowledgeHarness();

afterEach(() => {
  for (const name of ['marked', 'DOMPurify', 'createCodeEditor', 'cmGetText']) Reflect.deleteProperty(window, name);
});

/** The decision record the folder has: what `get` and `outline` answer. */
function record(content: unknown, outline: unknown = { headings: [{ heading: '## Context', level: 2 }] }): void {
  h.answers.knowledgeAdr = (_project, _folder, args) => (fieldsOf(args).mode === 'get' ? { content } : outline);
}

describe('reading the record', () => {
  test('what is not text is an empty record; a record that is empty offers to start one', async () => {
    record(42);
    const view = renderKnowledgeView(KnowledgeAdr);
    expect(view.container.querySelector('.kn-loading')?.textContent).toMatch(/Reading the decision record/);
    await settle();
    expect(view.container.textContent).toContain('No decision record yet');
    expect(view.container.querySelector('[data-kn-act="edit"]')).toBeNull();
  });

  test('a record that has text shows its headings and its Markdown; an error is told as text', async () => {
    record('# Title\n\nSome <b>text</b>.');
    Reflect.set(window, 'marked', { parse: (text: string) => `<p>${text}</p>` });
    Reflect.set(window, 'DOMPurify', { sanitize: (html: string) => html.replace(/<b>|<\/b>/g, '') });
    const view = renderKnowledgeView(KnowledgeAdr);
    await settle();
    expect(view.container.querySelector('.kn-adr-toc-item')?.textContent).toBe('Context');
    expect(view.container.querySelector<HTMLElement>('.kn-adr-toc-item')?.style.paddingLeft).toBe('12px');
    expect(view.container.querySelector('.kn-adr-body')?.textContent).toContain('Some text.');
    expect(view.container.querySelector('.kn-section-title')?.textContent).toContain('Architecture decisions of api');
    view.unmount();

    h.answers.knowledgeAdr = () => ({ error: 'adr is locked' });
    const failed = renderKnowledgeView(KnowledgeAdr, { folder: '/work/web' });
    await settle();
    expect(failed.container.querySelector('.kn-notice-error')?.textContent).toBe('adr is locked');
    expect(failed.container.querySelector('[data-kn-act="edit"]')).toBeNull();
  });

  test('a record without headings has no table of contents; an outline that failed has none either', async () => {
    record('Plain words', { headings: [] });
    const view = renderKnowledgeView(KnowledgeAdr);
    await settle();
    expect(view.container.querySelector('.kn-adr-toc')).toBeNull();
    expect(view.container.querySelector('.kn-adr-body')?.textContent).toContain('Plain words');
    view.unmount();
    record('More words', { error: 'no outline' });
    const second = renderKnowledgeView(KnowledgeAdr, { folder: '/work/web' });
    await settle();
    expect(second.container.querySelector('.kn-adr-toc')).toBeNull();
    expect(second.container.querySelector('.kn-adr-body')).not.toBeNull();
  });

  test('a read that ends after the view went away draws nothing', async () => {
    const answers: (() => void)[] = [];
    h.answers.knowledgeAdr = () =>
      new Promise((resolve) => {
        answers.push(() => {
          resolve({ content: 'text' });
        });
      });
    const view = renderKnowledgeView(KnowledgeAdr);
    view.unmount();
    answers.forEach((done) => {
      done();
    });
    await settle();
    expect(view.props.hostRef.current).toBeNull();
    expect(document.querySelector('.kn-adr')).toBeNull();
  });
});

describe('the Markdown of a record', () => {
  test("is the parser's, cleaned by the sanitizer; without either it is the text, escaped", () => {
    expect(knMarkdownHtml('a <i>b</i>')).toBe('<pre>a &lt;i&gt;b&lt;/i&gt;</pre>');
    expect(knMarkdownHtml(null)).toBe('<pre></pre>');
    expect(knMarkdownHtml(undefined)).toBe('<pre></pre>');
    expect(knMarkdownHtml(0)).toBe('<pre>0</pre>');
    Reflect.set(window, 'marked', { parse: (text: string) => `<p>${text}</p>` });
    expect(knMarkdownHtml(null)).toBe('<pre></pre>');
    Reflect.set(window, 'DOMPurify', { sanitize: (html: string) => `[${html}]` });
    expect(knMarkdownHtml('x')).toBe('[<p>x</p>]');
    expect(knMarkdownHtml(0)).toBe('[<p></p>]');
    Reflect.deleteProperty(window, 'marked');
    expect(knMarkdownHtml('x')).toBe('[<pre>x</pre>]');
  });

  test('a record cannot restyle the app, nor send a form or run a script', () => {
    Reflect.set(window, 'marked', { parse: (text: string) => text });
    Reflect.set(window, 'DOMPurify', DOMPurify);
    const record = '<p>kept</p><style>body { background: url(https://example.invalid/b) }</style><form action="https://example.invalid"><input></form><img src="a.png" onerror="run()">';
    const html = knMarkdownHtml(record);
    expect(html).toContain('<p>kept</p>');
    expect(html).toContain('<img src="a.png">');
    expect(html).not.toMatch(/style|form|example\.invalid|onerror/);
  });
});

describe('writing the record', () => {
  async function opened(content: string) {
    record(content);
    const view = renderKnowledgeView(KnowledgeAdr);
    await settle();
    return view;
  }
  const edit = (c: HTMLElement) => {
    act(() => {
      pick(c, '[data-kn-act="edit"]').click();
    });
  };

  test('Edit opens a textarea with the record, the size is counted, over the limit Save is off, Cancel goes back', async () => {
    const view = await opened('# Hello');
    edit(view.container);
    const area = pickOf(view.container, '[data-kn-field="draft"]', HTMLTextAreaElement);
    expect(area.value).toBe('# Hello');
    expect(view.container.querySelector('[data-kn-bytes]')?.textContent).toBe('7 / 8,000 bytes');
    fireEvent.change(area, { target: { value: 'é'.repeat(4001) } });
    expect(view.container.querySelector('[data-kn-bytes]')?.className).toContain('kn-error-text');
    expect(view.container.querySelector<HTMLButtonElement>('[data-kn-act="save"]')?.disabled).toBe(true);
    fireEvent.change(area, { target: { value: 'short' } });
    expect(view.container.querySelector<HTMLButtonElement>('[data-kn-act="save"]')?.disabled).toBe(false);
    act(() => {
      pick(view.container, '[data-kn-act="cancel"]').click();
    });
    expect(view.container.querySelector('.kn-adr-body')).not.toBeNull();
  });

  test('an empty record is started from the template', async () => {
    const view = await opened('  ');
    act(() => {
      pick(view.container, '[data-kn-act="start"]').click();
    });
    expect(view.container.querySelector<HTMLTextAreaElement>('[data-kn-field="draft"]')?.value).toMatch(/^# Architecture decisions/);
  });

  test('Save sends the text; an error is told and Save stays off; a saved record is read again', async () => {
    const alerts: string[] = [];
    vi.spyOn(Overlay, 'alertOnTarget').mockImplementation((text) => {
      alerts.push(String(text));
    });
    const view = await opened('# Old');
    edit(view.container);
    fireEvent.change(pick(view.container, '[data-kn-field="draft"]'), { target: { value: '# New' } });
    h.answers.knowledgeAdr = (_p, _f, args) => (fieldsOf(args).mode === 'update' ? { error: 'too big' } : { content: '# New' });
    const save = pickOf(view.container, '[data-kn-act="save"]', HTMLButtonElement);
    await act(async () => {
      save.click();
      await Promise.resolve();
    });
    await settle();
    expect(alerts).toEqual(['too big']);
    expect(save.disabled).toBe(true);
    expect(view.container.querySelector('[data-kn-field="draft"]')).not.toBeNull();
    h.answers.knowledgeAdr = (_p, _f, args) => (fieldsOf(args).mode === 'update' ? { ok: true } : { content: '# New' });
    const again = pickOf(view.container, '[data-kn-act="save"]', HTMLButtonElement);
    again.disabled = false;
    await act(async () => {
      again.click();
      await Promise.resolve();
    });
    await settle();
    expect(h.calls.filter((c) => fieldsOf(c[1][2]).mode === 'update').map((c) => c[1][2])).toEqual([
      { mode: 'update', content: '# New' },
      { mode: 'update', content: '# New' },
    ]);
    expect(view.container.querySelector('[data-kn-field="draft"]')).toBeNull();
    expect(view.container.querySelector('.kn-adr-body')).not.toBeNull();
  });

  describe("in the app's editor", () => {
    type Options = { doc: string; language: string; wrap: boolean; onChange: () => void };
    function fakeEditor() {
      const made: { host: HTMLElement; options: Options; focus: ReturnType<typeof vi.fn>; destroy: ReturnType<typeof vi.fn> }[] = [];
      Reflect.set(window, 'createCodeEditor', (host: HTMLElement, options: Options) => {
        const focus = vi.fn();
        const destroy = vi.fn();
        made.push({ host, options, focus, destroy });
        return { focus, destroy };
      });
      return made;
    }

    test('it is made once with the record, takes the focus, and its text is the draft', async () => {
      const made = fakeEditor();
      let text = '# Old';
      Reflect.set(window, 'cmGetText', () => text);
      const view = await opened('# Old');
      edit(view.container);
      expect(made).toHaveLength(1);
      expect(made[0]?.options).toMatchObject({ doc: '# Old', language: 'markdown', wrap: true });
      expect(made[0]?.focus).toHaveBeenCalledTimes(1);
      text = 'x'.repeat(8001);
      act(() => {
        made[0]?.options.onChange();
      });
      expect(view.container.querySelector<HTMLButtonElement>('[data-kn-act="save"]')?.disabled).toBe(true);
      expect(view.container.querySelector('[data-kn-bytes]')?.textContent).toBe('8,001 / 8,000 bytes');
    });

    test('it is destroyed with the page, and Cmd+S is not heard any more', async () => {
      const made = fakeEditor();
      const view = await opened('# Old');
      edit(view.container);
      const host = at(made, 0).host;
      const save = pickOf(view.container, '[data-kn-act="save"]', HTMLButtonElement);
      const clicked = vi.fn();
      save.addEventListener('click', clicked);
      expect(made[0]?.destroy).not.toHaveBeenCalled();
      view.unmount();
      await Promise.resolve();
      expect(made[0]?.destroy).toHaveBeenCalledTimes(1);
      host.dispatchEvent(new Event('cm-save'));
      expect(clicked).not.toHaveBeenCalled();
    });

    test("Cmd+S saves, unless Save is off; without the editor's text the draft is empty; a change after the view went does nothing", async () => {
      const made = fakeEditor();
      const view = await opened('# Old');
      edit(view.container);
      const host = at(made, 0).host;
      const save = pickOf(view.container, '[data-kn-act="save"]', HTMLButtonElement);
      const clicked = vi.fn((e: Event) => {
        e.stopPropagation();
      });
      save.addEventListener('click', clicked);
      host.dispatchEvent(new Event('cm-save'));
      expect(clicked).toHaveBeenCalledTimes(1);
      save.disabled = true;
      host.dispatchEvent(new Event('cm-save'));
      expect(clicked).toHaveBeenCalledTimes(1);
      act(() => {
        made[0]?.options.onChange();
      });
      expect(view.container.querySelector('[data-kn-bytes]')?.textContent).toBe('0 / 8,000 bytes');
      view.unmount();
      expect(() => {
        made[0]?.options.onChange();
      }).not.toThrow();
    });
  });
});
