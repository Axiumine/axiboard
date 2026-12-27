// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Search view's form: the query with its options, Replace, the files to include and to
// exclude, and the shortcuts of those fields. What acts on the search is given by the view
// (search.tsx), so this module does not import it.
import { present } from '../../../common/present';
import { mountIsland, unmountIsland } from '../../app/mount';
import { PICONS } from '../../ui/icons';
import { FICONS } from '../files-common/icons';
import { PRESERVE_CASE_ICON, SICONS } from './search-icons';
import { FILES_SEARCH_DEBOUNCE_MS, searchOptionsOf } from './search-model';
import type { OptionFlag, SearchState } from './search-model';
import { SearchForm } from './SearchParts';

/** What the form does to the search it fills. */
export interface FormActions {
  /** Keep the form's values for the other folders. */
  remember: () => void;
  run: () => void;
  repaint: () => void;
  /** Draw the view anew. */
  redraw: () => void;
  replaceAll: () => void;
}

export interface FormFields {
  input: HTMLInputElement;
  replaceInput: HTMLInputElement;
}

interface Form extends FormFields {
  container: HTMLElement;
  s: SearchState;
  mac: boolean;
  actions: FormActions;
  /** Search after a pause in the typing, or after `delay`. */
  schedule: (delay?: number) => void;
  setOption: (opt: OptionFlag) => void;
}

const OPTION_FLAGS: readonly OptionFlag[] = ['matchCase', 'wholeWord', 'isRegex', 'preserveCase', 'includeIgnored'];
const OPTION_CODES = new Map<string, OptionFlag>([
  ['KeyC', 'matchCase'],
  ['KeyW', 'wholeWord'],
  ['KeyR', 'isRegex'],
  ['KeyP', 'preserveCase'],
]);

/** Draws of the query form: each one is new elements. */
let searchFormDraws = 0;

function mountForm(container: HTMLElement, s: SearchState, mac: boolean): void {
  const key = (m: string, o: string) => (mac ? m : o);
  // Each draw is new elements (a new key), as the template gave; the summary's and the results' roots go with the old ones.
  for (const el of container.querySelectorAll('.ws-search-summary, .ws-search-results')) unmountIsland(el, { sync: true });
  mountIsland(
    container,
    <SearchForm
      key={++searchFormDraws}
      query={s.query}
      replace={s.replace}
      include={s.include}
      exclude={s.exclude}
      showReplace={s.showReplace}
      showDetails={s.showDetails}
      matchCase={s.matchCase}
      wholeWord={s.wholeWord}
      isRegex={s.isRegex}
      preserveCase={searchOptionsOf(s).preserveCase}
      includeIgnored={s.includeIgnored}
      keys={{ matchCase: key('⌥⌘C', 'Alt+C'), wholeWord: key('⌥⌘W', 'Alt+W'), isRegex: key('⌥⌘R', 'Alt+R'), preserveCase: key('⌥⌘P', 'Alt+P'), replaceAll: key('⌥⌘↩', 'Ctrl+Alt+Enter') }}
      icons={{
        replaceToggle: s.showReplace ? PICONS.chevronDown(12) : PICONS.chevronRight(12),
        matchCase: SICONS.caseSensitive(14),
        wholeWord: SICONS.wholeWord(14),
        isRegex: SICONS.regex(14),
        preserveCase: PRESERVE_CASE_ICON,
        replaceAll: SICONS.replaceAll(14),
        details: FICONS.more(13),
      }}
    />,
    { sync: true },
  );
}

const find = (container: HTMLElement, selector: string): HTMLElement => present(container.querySelector<HTMLElement>(selector), selector);
const inputOf = (container: HTMLElement, selector: string): HTMLInputElement => present(container.querySelector<HTMLInputElement>(selector), selector);

function toggleOption({ container, s, actions, schedule }: Omit<Form, 'setOption'>, opt: OptionFlag): void {
  s[opt] = !s[opt];
  container.querySelectorAll<HTMLElement>(`.ws-search-opt[data-opt="${opt}"]`).forEach((b) => {
    b.classList.toggle('on', s[opt]);
    b.setAttribute('aria-pressed', String(s[opt]));
  });
  actions.remember();
  schedule(0);
}

function toggleReplace({ container, s, actions }: Form): void {
  const show = !s.showReplace;
  s.showReplace = show;
  actions.remember();
  actions.redraw();
  container.querySelector<HTMLElement>(show ? '.ws-replace-input' : '.ws-search-input')?.focus();
}

function toggleDetails({ container, s, actions }: Form): void {
  s.showDetails = !s.showDetails;
  actions.remember();
  actions.redraw();
  if (s.showDetails) container.querySelector<HTMLElement>('.ws-search-include')?.focus();
}

function bindFields({ container, s, actions, input, replaceInput, schedule }: Form): void {
  input.addEventListener('input', () => {
    s.query = input.value;
    actions.remember();
    schedule();
  });
  replaceInput.addEventListener('input', () => {
    s.replace = replaceInput.value;
    actions.remember();
    actions.repaint();
  });
  const fields: [string, 'include' | 'exclude'][] = [
    ['.ws-search-include', 'include'],
    ['.ws-search-exclude', 'exclude'],
  ];
  for (const [cls, field] of fields) {
    const el = inputOf(container, cls);
    el.addEventListener('input', () => {
      s[field] = el.value;
      actions.remember();
      schedule();
    });
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        schedule(0);
      }
    });
  }
}

function bindButtons(form: Form): void {
  const { container, actions, setOption } = form;
  container.querySelectorAll<HTMLElement>('.ws-search-opt[data-opt]').forEach((b) => {
    b.onclick = () => {
      OPTION_FLAGS.filter((flag) => flag === b.dataset.opt).forEach(setOption);
    };
  });
  find(container, '.ws-search-replace-toggle').onclick = () => {
    toggleReplace(form);
  };
  find(container, '.ws-search-details-toggle').onclick = () => {
    toggleDetails(form);
  };
  find(container, '.ws-replace-all').onclick = () => {
    actions.replaceAll();
  };
}

/** The find widget's chords: an option switched, or Replace All. */
function chord({ mac, actions, setOption }: Form, e: KeyboardEvent): boolean {
  const optionKeys = e.altKey && (mac ? e.metaKey : !e.ctrlKey);
  const opt = optionKeys ? OPTION_CODES.get(e.code) : undefined;
  if (opt) {
    e.preventDefault();
    setOption(opt);
    return true;
  }
  if (e.altKey && (mac ? e.metaKey : e.ctrlKey) && e.key === 'Enter') {
    e.preventDefault();
    actions.replaceAll();
    return true;
  }
  return false;
}

/** The find widget's shortcuts, in any of the fields. */
function formKey(form: Form, e: KeyboardEvent): void {
  const { container, input, replaceInput, schedule } = form;
  if (chord(form, e)) return;
  if (e.key === 'Enter' && e.target === input) {
    e.preventDefault();
    schedule(0);
    return;
  }
  if (e.key === 'ArrowDown' && (e.target === input || e.target === replaceInput)) {
    const first = container.querySelector<HTMLElement>('.ws-search-results [tabindex="0"]');
    if (first) {
      e.preventDefault();
      first.focus();
    }
  }
}

/** Mount the form in `container` and wire it to its search. */
export function drawSearchForm(container: HTMLElement, s: SearchState, actions: FormActions): FormFields {
  const mac = window.api.platform === 'darwin';
  mountForm(container, s, mac);
  const fields: FormFields = { input: inputOf(container, '.ws-search-input'), replaceInput: inputOf(container, '.ws-replace-input') };
  const schedule = (delay = FILES_SEARCH_DEBOUNCE_MS): void => {
    clearTimeout(s.timer ?? undefined);
    s.timer = setTimeout(() => {
      actions.run();
    }, delay);
  };
  const base = { ...fields, container, s, mac, actions, schedule };
  const form: Form = {
    ...base,
    setOption: (opt) => {
      toggleOption(base, opt);
    },
  };
  bindFields(form);
  bindButtons(form);
  find(container, '.ws-search-form').addEventListener('keydown', (e) => {
    formKey(form, e);
  });
  return fields;
}
