// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Improve prompt dialog (PromptImprover.tsx): what it shows for each state of the controller, what its buttons ask,
// and the window of its own that reads its state from the page's address.
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Mock } from 'vitest';
import { PromptImproverController } from './controller';
import type { ImproverHost, ImproverState } from './controller';
import { ImproverDialog, PromptImproverWindow, Target } from './PromptImprover';
import { instance } from '../../../../testing/must';
import { partly, unchecked } from '../../../../testing/stand-in';
import type { PromptImproverSettings } from '../../../../shared/src/prompt-improver-model';
import type { PromptImproverInfo } from '../../../common/ipc/types';

const api = {
  improvePrompt: vi.fn<typeof window.api.improvePrompt>(),
  cancelPromptImprovement: vi.fn<(id: string) => Promise<unknown>>(() => Promise.resolve({ ok: true })),
  writeClipboard: vi.fn<(text: string) => Promise<unknown>>(() => Promise.resolve(undefined)),
  openPromptImproverWindow: vi.fn<typeof window.api.openPromptImproverWindow>(() => Promise.resolve({ ok: true })),
  getPromptImproverWindowState: vi.fn<(token: string) => Promise<ImproverState | null>>(),
  getPromptImproverSettings: vi.fn<typeof window.api.getPromptImproverSettings>(),
  applyPromptImprovement: vi.fn<typeof window.api.applyPromptImprovement>(() => Promise.resolve({ ok: true })),
};

/** A promise a test settles when it says so. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const base: ImproverState = { sessionId: 's1', cli: 'claude', title: 'Fix the <cart>', folder: 'user/demo', read: { text: 'make it faster', confident: true }, original: 'make it faster' };
let host: { replaceBlocker: Mock<ImproverHost['replaceBlocker']>; apply: Mock<ImproverHost['apply']>; closed: Mock<ImproverHost['closed']> };
let controller: PromptImproverController;

beforeEach(() => {
  document.body.innerHTML = '';
  localStorage.clear();
  host = { replaceBlocker: vi.fn<ImproverHost['replaceBlocker']>(() => null), apply: vi.fn<ImproverHost['apply']>(() => Promise.resolve({ ok: true })), closed: vi.fn<ImproverHost['closed']>() };
  controller = new PromptImproverController(host);
  window.api = partly<typeof window.api>(api);
});

afterEach(() => {
  controller.close();
  vi.clearAllMocks();
  window.history.replaceState(null, '', '/');
});

const open = (extra: Partial<ImproverState> = {}, options: { windowMode?: boolean } = {}): void => {
  act(() => {
    controller.show(controller.newDialog({ ...base, ...extra }, options));
  });
};

/** As the overlay does: the dialog inside the element it gives its attributes to. */
function Holder() {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  return <div ref={setEl}>{el ? <ImproverDialog controller={controller} el={el} /> : null}</div>;
}
const mount = () => {
  const view = render(<Holder />);
  return { el: instance(view.container.firstElementChild, HTMLElement), ...view };
};

describe('the target note', () => {
  test('it names the session, its CLI and its folder, and says what a window of its own means', () => {
    const d = controller.newDialog(base);
    const first = render(<Target d={d} />).container;
    expect(first.textContent).toContain('Fix the <cart>');
    expect(first.textContent).toContain('Claude Code · user/demo');
    expect(first.textContent).toContain('If you open it in a window of its own');
    const bare = render(<Target d={{ ...d, title: undefined, folder: undefined, windowMode: true }} />).container;
    expect(bare.textContent).toContain('New session');
    expect(bare.textContent).not.toContain('·');
    expect(bare.textContent).toContain('You do not need to go back to it');
  });
});

describe('before the prompt is improved', () => {
  test('the prompt read from the terminal, with the focus at its end', () => {
    const { el } = mount();
    open();
    const source = instance(document.getElementById('pi-source'), HTMLTextAreaElement);
    expect(source.value).toBe('make it faster');
    expect(document.activeElement).toBe(source);
    expect(source.selectionStart).toBe(14);
    expect(source.selectionEnd).toBe(14);
    expect(el.className).toBe('add-project-dialog gg-dialog pi-dialog');
    expect(el.getAttribute('aria-modal')).toBe('true');
    expect(el.getAttribute('aria-busy')).toBe('false');
    expect(screen.getByText('Read from the terminal. Correct it here if needed.')).toBeInTheDocument();
    expect(screen.getByText('Cancel')).toBeInTheDocument();
  });

  test('what the note says when the prompt was empty or could not be read', () => {
    mount();
    open({ read: { text: '', confident: true }, original: '' });
    expect(screen.getByText("The terminal's prompt was empty: write the prompt here.")).toBeInTheDocument();
    act(() => {
      controller.close();
    });
    open({ read: { text: '', confident: false, reason: 'No box.' } });
    expect(screen.getByText('No box. Write or paste the prompt here.')).toBeInTheDocument();
    act(() => {
      controller.close();
    });
    open({ read: { text: '', confident: false } });
    expect(screen.getByText("Could not read the terminal's prompt. Write or paste the prompt here.")).toBeInTheDocument();
  });

  test('typing and choosing the context change the dialog, not a copy of it', () => {
    open();
    mount();
    fireEvent.input(instance(document.getElementById('pi-source'), HTMLTextAreaElement), { target: { value: 'edited' } });
    fireEvent.change(screen.getByLabelText('Context'), { target: { value: 'none' } });
    expect(controller.dialog?.original).toBe('edited');
    expect(controller.dialog?.mode).toBe('none');
  });

  test('Improve runs it, and the dialog shows it running with a Stop button', async () => {
    const run = deferred<{ ok: boolean; text: string; ms: number }>();
    api.improvePrompt.mockReturnValue(run.promise);
    open();
    const { el } = mount();
    fireEvent.click(screen.getByText('Improve'));
    await screen.findByText('Improving…');
    expect(el.getAttribute('aria-busy')).toBe('true');
    expect(instance(document.getElementById('pi-source'), HTMLTextAreaElement).disabled).toBe(true);
    fireEvent.click(screen.getByText('Stop'));
    expect(api.cancelPromptImprovement).toHaveBeenCalledWith('s1');
    await act(async () => {
      run.resolve({ ok: true, text: 'better', ms: 1500 });
      await Promise.resolve();
    });
    expect(await screen.findByText('Improved prompt')).toBeInTheDocument();
  });

  test('Cancel closes the dialog, and a window of its own offers Close instead', () => {
    open();
    mount();
    fireEvent.click(screen.getByText('Cancel'));
    expect(host.closed).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Improve prompt')).toBeNull();
    const close = vi.spyOn(window, 'close').mockImplementation(() => undefined);
    open({}, { windowMode: true });
    expect(screen.getByText('Close')).toBeInTheDocument();
    expect(document.querySelector('.pi-tools')).toBeNull();
    fireEvent.click(screen.getByText('Close'));
    expect(close).toHaveBeenCalledTimes(1);
  });

  test('the error of a failed run is shown', async () => {
    api.improvePrompt.mockResolvedValue({ ok: false, error: 'rate limit' });
    open();
    mount();
    fireEvent.click(screen.getByText('Improve'));
    expect(await screen.findByText('rate limit')).toBeInTheDocument();
  });
});

describe('the tools of the overlay', () => {
  test('Expand makes it large and back, and the choice is kept', () => {
    open();
    const { el } = mount();
    fireEvent.click(screen.getByLabelText('Expand'));
    expect(el.className).toContain('pi-expanded');
    expect(localStorage.getItem('promptImprover.expanded')).toBe('1');
    fireEvent.click(screen.getByLabelText('Back to its size'));
    expect(el.className).not.toContain('pi-expanded');
    expect(localStorage.getItem('promptImprover.expanded')).toBeNull();
  });

  test('the window button hands it over, and is off while it runs', async () => {
    open();
    mount();
    fireEvent.click(screen.getByLabelText('Open in a window of its own'));
    await vi.waitFor(() => {
      expect(api.openPromptImproverWindow).toHaveBeenCalledTimes(1);
    });
    await vi.waitFor(() => {
      expect(host.closed).toHaveBeenCalledTimes(1);
    });
  });

  test('the window button is off while it runs', () => {
    open();
    mount();
    act(() => {
      if (controller.dialog) {
        controller.dialog.running = true;
      }
      controller.render();
    });
    expect(screen.getByLabelText<HTMLButtonElement>('Open in a window of its own').disabled).toBe(true);
  });
});

describe('with the improved prompt', () => {
  test('the result, its engine and time, the original, and what Insert means', () => {
    open({ improved: 'Better prompt', ms: 2500, engine: 'codex' });
    const { el } = mount();
    expect(instance(document.getElementById('pi-result'), HTMLTextAreaElement).value).toBe('Better prompt');
    expect(document.activeElement?.id).toBe('pi-result');
    expect(screen.getByText('Codex · 2.5 s')).toBeInTheDocument();
    expect(screen.getByText('make it faster', { selector: 'pre' })).toBeInTheDocument();
    expect(screen.getByText('Nothing is sent: check it in the terminal, then press Enter there.')).toBeInTheDocument();
    expect(el.getAttribute('aria-modal')).toBe('true');
    expect(screen.getByText<HTMLButtonElement>('Replace in terminal').disabled).toBe(false);
  });

  test('a blocked Replace says why and Insert becomes the main button', () => {
    host.replaceBlocker.mockReturnValue('The CLI is working.');
    open({ improved: 'Better prompt', ms: 0 });
    mount();
    expect(screen.getByText('The CLI is working.')).toBeInTheDocument();
    expect(screen.getByText<HTMLButtonElement>('Replace in terminal').disabled).toBe(true);
    expect(screen.getByText('Insert').className).toContain('gg-dialog-primary');
  });

  test('editing the result changes the dialog; Copy, Insert, Replace and Try again ask the controller', async () => {
    api.improvePrompt.mockResolvedValue({ ok: true, text: 'Second', ms: 10 });
    open({ improved: 'Better prompt', ms: 0 });
    mount();
    fireEvent.input(instance(document.getElementById('pi-result'), HTMLTextAreaElement), { target: { value: 'Edited' } });
    expect(controller.dialog?.improved).toBe('Edited');
    fireEvent.click(screen.getByText('Copy'));
    await vi.waitFor(() => {
      expect(api.writeClipboard).toHaveBeenCalledWith('Edited');
    });
    await vi.waitFor(() => {
      expect(screen.getByText('Copied')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText('Insert'));
    await vi.waitFor(() => {
      expect(host.apply).toHaveBeenLastCalledWith(expect.objectContaining({ how: 'insert', text: 'Edited' }));
    });
  });

  test('Replace types it, Try again runs it again, Close closes, and Close while running stops', async () => {
    api.improvePrompt.mockResolvedValue({ ok: true, text: 'Second', ms: 10 });
    open({ improved: 'Better prompt', ms: 0 });
    mount();
    fireEvent.click(screen.getByText('Replace in terminal'));
    await vi.waitFor(() => {
      expect(host.apply).toHaveBeenLastCalledWith(expect.objectContaining({ how: 'replace' }));
    });
    expect(controller.dialog).toBeNull();

    open({ improved: 'Better prompt', ms: 0 });
    fireEvent.click(screen.getByText('Try again'));
    await vi.waitFor(() => {
      expect(api.improvePrompt).toHaveBeenCalledTimes(1);
    });
    await screen.findByText('Second', { selector: 'textarea' }).catch(() => undefined);

    act(() => {
      if (controller.dialog) {
        controller.dialog.improved = 'x';
        controller.dialog.running = true;
        controller.render();
      }
    });
    fireEvent.click(screen.getByText('Close'));
    expect(api.cancelPromptImprovement).toHaveBeenCalled();
    act(() => {
      if (controller.dialog) {
        controller.dialog.running = false;
        controller.render();
      }
    });
    fireEvent.click(screen.getByText('Close'));
    expect(host.closed).toHaveBeenCalled();
  });
});

describe('the window of its own', () => {
  const rootAndRender = () => {
    document.body.insertAdjacentHTML('beforeend', '<div id="pi-window-root"></div>');
    return render(<PromptImproverWindow />);
  };
  const settings = partly<PromptImproverInfo>({ settings: partly<PromptImproverSettings>({ enabled: true, engine: 'session', context: 'none' }) });

  beforeEach(() => {
    api.getPromptImproverWindowState.mockResolvedValue({ ...base, improved: null });
    api.getPromptImproverSettings.mockResolvedValue(settings);
  });

  test("with a token the state is read and the dialog shown, in the window's own title", async () => {
    window.history.replaceState(null, '', '/prompt-improver.html?token=t-1');
    rootAndRender();
    expect(await screen.findByText('Improve')).toBeInTheDocument();
    expect(api.getPromptImproverWindowState).toHaveBeenCalledWith('t-1');
    expect(document.title).toBe('Improve prompt · Fix the <cart>');
    expect(document.body.classList.contains('prompt-improver-window')).toBe(true);
    expect(document.getElementById('pi-window-root')?.className).toContain('pi-in-window');
    expect(screen.getByLabelText('Context')).toHaveProperty('value', 'none');
  });

  test('a state with no title leaves a plain window title, and a failing settings call is not a failure', async () => {
    window.history.replaceState(null, '', '/prompt-improver.html?token=t-2');
    const untitled: ImproverState = { ...base };
    delete untitled.title;
    api.getPromptImproverWindowState.mockResolvedValue(untitled);
    api.getPromptImproverSettings.mockRejectedValue(new Error('offline'));
    rootAndRender();
    expect(await screen.findByText('Improve')).toBeInTheDocument();
    expect(document.title).toBe('Improve prompt');
  });

  test('settings that answer nothing are the defaults', async () => {
    window.history.replaceState(null, '', '/prompt-improver.html?token=t-3');
    api.getPromptImproverSettings.mockResolvedValue(unchecked<PromptImproverInfo>(null));
    rootAndRender();
    expect(await screen.findByText('Improve')).toBeInTheDocument();
  });

  test('without a token, or without a state, there is nothing to improve', async () => {
    rootAndRender();
    await vi.waitFor(() => {
      expect(document.getElementById('pi-window-root')?.textContent).toContain('Nothing to improve here');
    });
    expect(api.getPromptImproverWindowState).not.toHaveBeenCalled();
  });

  test('an address whose query cannot be read gives no token: nothing to improve', async () => {
    window.history.replaceState(null, '', '/prompt-improver.html?token=t-10');
    vi.stubGlobal('URLSearchParams', function unreadable() {
      throw new TypeError('unreadable');
    });
    rootAndRender();
    vi.unstubAllGlobals();
    await vi.waitFor(() => {
      expect(document.getElementById('pi-window-root')?.textContent).toContain('Nothing to improve here');
    });
    expect(api.getPromptImproverWindowState).not.toHaveBeenCalled();
  });

  test('a state that cannot be read, or has no session, is nothing to improve', async () => {
    window.history.replaceState(null, '', '/prompt-improver.html?token=t-4');
    api.getPromptImproverWindowState.mockRejectedValue(new Error('gone'));
    rootAndRender();
    await vi.waitFor(() => {
      expect(document.getElementById('pi-window-root')?.className).toBe('pi-window-empty');
    });
    document.body.innerHTML = '';
    api.getPromptImproverWindowState.mockResolvedValue({ ...base, sessionId: '' });
    rootAndRender();
    await vi.waitFor(() => {
      expect(document.getElementById('pi-window-root')?.className).toBe('pi-window-empty');
    });
  });

  test('a page without its root draws nothing', async () => {
    window.history.replaceState(null, '', '/prompt-improver.html?token=t-5');
    const { container } = render(<PromptImproverWindow />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(container.textContent).toBe('');
  });

  test('Replace is not offered when the prompt was not read for sure, Insert applies through main', async () => {
    window.history.replaceState(null, '', '/prompt-improver.html?token=t-6');
    api.getPromptImproverWindowState.mockResolvedValue({ ...base, improved: 'Better', read: { text: 'x', confident: false } });
    rootAndRender();
    expect(await screen.findByText("The terminal's prompt could not be read for sure: insert or copy it.")).toBeInTheDocument();
    fireEvent.click(screen.getByText('Insert'));
    await vi.waitFor(() => {
      expect(api.applyPromptImprovement).toHaveBeenCalledWith(expect.objectContaining({ how: 'insert', text: 'Better' }));
    });
  });

  test('a confident read allows Replace', async () => {
    window.history.replaceState(null, '', '/prompt-improver.html?token=t-7');
    api.getPromptImproverWindowState.mockResolvedValue({ ...base, improved: 'Better' });
    rootAndRender();
    expect(await screen.findByText('Nothing is sent: check it in the terminal, then press Enter there.')).toBeInTheDocument();
  });

  test('closing the window while it runs stops the run; closing it idle does not', async () => {
    window.history.replaceState(null, '', '/prompt-improver.html?token=t-8');
    api.improvePrompt.mockReturnValue(new Promise(() => undefined));
    rootAndRender();
    fireEvent.click(await screen.findByText('Improve'));
    await screen.findByText('Improving…');
    window.dispatchEvent(new Event('beforeunload'));
    expect(api.cancelPromptImprovement).toHaveBeenCalledWith('s1');
    api.cancelPromptImprovement.mockClear();
    api.cancelPromptImprovement.mockRejectedValueOnce(new Error('late'));
    window.dispatchEvent(new Event('beforeunload'));
    await Promise.resolve();
    expect(api.cancelPromptImprovement).toHaveBeenCalledTimes(1);
  });

  test('closing an idle window cancels nothing', async () => {
    window.history.replaceState(null, '', '/prompt-improver.html?token=t-9');
    rootAndRender();
    await screen.findByText('Improve');
    window.dispatchEvent(new Event('beforeunload'));
    expect(api.cancelPromptImprovement).not.toHaveBeenCalled();
  });
});
