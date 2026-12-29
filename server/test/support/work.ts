// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the tests of the Factory, Overview, Activity and Stats views share: how a dialog is answered, and made-up data.
import { afterEach } from 'node:test';
import type { ViewDefinition, ViewTarget } from '../../src/ui/contract';
import type { Answers, FakeLink, FakeLinkOptions } from './fake-link';
import { createFakeLink } from './fake-link';
import { renderView, type Rendered, type RenderOptions } from './render-view';

export interface Shown extends Rendered {
  readonly link: FakeLink;
  /** What the dialog on top asks, or '' with none. */
  readonly asked: () => string;
  /** The notice on screen, or ''. */
  readonly noticed: () => string;
  /** The choices of the pick dialog on top. */
  readonly offered: () => string[];
  /** Answers the dialog on top, whatever draws it. */
  readonly answer: (value: unknown) => Promise<void>;
}

export interface ShowOptions extends RenderOptions {
  readonly link?: FakeLinkOptions;
}

/** What is still on screen: a case that fails does not reach its own destroy, and a view left there holds the run for ever. */
const onScreen = new Set<() => Promise<void>>();
afterEach(async () => {
  for (const destroy of [...onScreen]) await destroy();
});

/** Destroys once, however often it is asked. */
export function held(destroy: () => Promise<void>): () => Promise<void> {
  const once = async (): Promise<void> => {
    if (onScreen.delete(once)) await destroy();
  };
  onScreen.add(once);
  return once;
}

export async function show(views: readonly ViewDefinition[], target: ViewTarget, answers: Answers, { link: linkOptions, ...options }: ShowOptions = {}): Promise<Shown> {
  const [definition] = views;
  if (!definition) throw new Error('No view');
  const link = createFakeLink(answers, linkOptions);
  const screen = await renderView(definition, target, link, { width: 120, height: 40, ...options });
  const top = () => screen.hosts.dialogs.asked.get()[0];
  return {
    ...screen,
    destroy: held(screen.destroy),
    link,
    asked: () => {
      const one = top();
      if (!one) return '';
      return [one.title, 'text' in one ? one.text : '', 'label' in one ? one.label : ''].filter(Boolean).join('\n');
    },
    noticed: () => screen.hosts.dialogs.notice.get()?.text ?? '',
    offered: () => {
      const one = top();
      return one?.kind === 'pick' ? one.choices.map((choice) => choice.id) : [];
    },
    answer: (value) =>
      screen.run(() => {
        const one = top();
        if (!one) throw new Error('Nothing is asked');
        if (one.kind === 'confirm') one.answer(value === true);
        else one.answer(typeof value === 'string' ? value : null);
      }),
  };
}
