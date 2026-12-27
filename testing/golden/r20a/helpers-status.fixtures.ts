// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The scenarios of the hover preview and the status dots, part of helpers.fixtures.ts.

import type { Scenario } from './helpers-types';
import { project, session, hoverable, rectOf, stubPreview, NOW, plainValue, nodeName } from './helpers-world';
import { element } from '../read';
import { need } from '../../need-value';
import type { Json } from './helpers-world';

export const STATUS_SCENARIOS: Record<string, Scenario> = {
  // --- hover preview ---
  'hover-show': {
    results: { getSessionLastMessage: { text: 'Done <fast> & well', truncated: false } },
    async run(d) {
      const p1 = project('p1', d.world);
      const hover = { on: true };
      const row = element(await d.call('buildSessionRow', p1, session(d.world, 's3'), { hoverPreview: true }));
      hoverable(d, row, hover);
      rectOf(row, { left: 40, top: 100, width: 300, height: 30 });
      await d.fire(row, 'mouseenter');
      await d.tick(349);
      d.snap('before the delay', { preview: !!d.document.querySelector('.session-turn-preview') });
      await d.tick(1);
      await d.settle();
      const preview = need(d.document.querySelector('.session-turn-preview'));
      d.snap('shown', { html: d.html(preview) });
      stubPreview(d, { offsetHeight: 80, scrollHeight: 200, clientHeight: 100 });
      await d.fire(row, 'mouseleave');
      d.snap('left', { html: d.html(preview) });
      await d.fire(row, 'mouseenter');
      await d.tick(350);
      await d.settle();
      d.snap('clipped, from the cache', { html: d.html(preview) });
      rectOf(row, { left: 900, top: 700, width: 300, height: 30 });
      await d.fire(row, 'mouseleave');
      await d.fire(row, 'mouseenter');
      await d.tick(350);
      await d.settle();
      d.snap('flipped above, pushed in', { html: d.html(preview) });
      d.world.omit.add('renderJsonlText');
      session(d.world, 's3').eventTime = NOW + 1;
      await d.fire(row, 'mouseleave');
      await d.fire(row, 'mouseenter');
      await d.tick(350);
      await d.settle();
      d.snap('new turn, no jsonl reader', { html: d.html(preview) });
    },
  },
  'hover-guards': {
    results: { getSessionLastMessage: { text: 'Hello' } },
    async run(d) {
      const p1 = project('p1', d.world);
      const hover = { on: true };
      const make = async (id: string): Promise<HTMLElement> => {
        const row = element(await d.call('buildSessionRow', p1, session(d.world, id), { hoverPreview: true }));
        hoverable(d, row, hover);
        return row;
      };
      need(d.world.sessionBusyState).set('s3', true);
      const busy = await make('s3');
      await d.fire(busy, 'mouseenter');
      await d.tick(1000);
      d.snap('a busy session shows nothing', { preview: !!d.document.querySelector('.session-turn-preview') });
      need(d.world.sessionBusyState).set('s3', false);
      const row = await make('s3');
      hover.on = false;
      await d.fire(row, 'mouseenter');
      await d.tick(350);
      await d.settle();
      d.snap('not hovered when the timer fires', { preview: !!d.document.querySelector('.session-turn-preview') });
      hover.on = true;
      await d.fire(row, 'mouseenter');
      await d.fire(row, 'mouseleave');
      await d.tick(1000);
      d.snap('left before the delay');
      await d.fire(row, 'mouseenter');
      await d.click(row);
      await d.tick(1000);
      d.snap('clicked while waiting', { preview: !!d.document.querySelector('.session-turn-preview') });
      await d.call('hideSessionHoverPreview', 'other');
      await d.call('hideSessionHoverPreview');
    },
  },
  'hover-results': {
    async run(d) {
      const p1 = project('p1', d.world);
      const hover = { on: true };
      const cases: Array<[string, unknown]> = [
        ['an error', { error: 'no transcript' }],
        ['no text', { text: '' }],
        ['nothing', undefined],
        ['truncated', { text: 'Long message', truncated: true }],
      ];
      let n = 0;
      for (const [label, result] of cases) {
        const id = need(['s1', 's3', 's4', 's6'][n++], 'session id');
        session(d.world, id).eventTime = NOW + n;
        const row = element(await d.call('buildSessionRow', p1, session(d.world, id), { hoverPreview: true }));
        hoverable(d, row, hover);
        d.world.effects.push({ case: label });
        await d.fire(row, 'mouseenter');
        await d.tick(350);
        await d.settle();
        d.snap(label, { preview: d.document.querySelector('.session-turn-preview') ? d.html(d.document.querySelector('.session-turn-preview')) : null, result: plainValue(result) });
        await d.fire(row, 'mouseleave');
      }
    },
  },
  'hover-api-fails': {
    results: {
      getSessionLastMessage: () => {
        throw new Error('ipc closed');
      },
    },
    async run(d) {
      const p1 = project('p1', d.world);
      const hover = { on: true };
      const row = element(await d.call('buildSessionRow', p1, session(d.world, 's3'), { hoverPreview: true }));
      hoverable(d, row, hover);
      await d.fire(row, 'mouseenter');
      await d.tick(350);
      await d.settle();
      d.snap('the call throws', { preview: !!d.document.querySelector('.session-turn-preview') });
    },
  },
  'hover-bridge': {
    results: { getSessionLastMessage: { text: 'In the sidebar' } },
    async run(d) {
      const p1 = project('p1', d.world);
      const hover = { on: true };
      d.world.sidebarBridge = {
        bringTo: (el: Element, anchor: Element) => {
          d.world.effects.push({ bringTo: [nodeName(el), nodeName(anchor)] });
        },
      };
      const row = element(await d.call('buildSessionRow', p1, session(d.world, 's3'), { hoverPreview: true }));
      hoverable(d, row, hover);
      await d.fire(row, 'mouseenter');
      await d.tick(350);
      await d.settle();
      d.snap('bridge asked to bring the preview', { html: d.html(d.document.querySelector('.session-turn-preview')) });
      d.world.sidebarBridge = null;
      await d.fire(row, 'mouseleave');
      await d.fire(row, 'mouseenter');
      await d.tick(350);
      await d.settle();
      d.snap('no bridge in a project window', {});
    },
  },

  // --- status ---
  'status-session': {
    async run(d) {
      const w = d.world;
      const s = (id: string): Json => ({ sessionId: id });
      const both = async (label: string): Promise<void> => {
        const out: Json = {};
        for (const id of ['s1', 's3', 's4']) out[id] = { state: await d.call('sessionState', s(id)), activity: await d.call('sessionActivity', s(id)) };
        d.snap(label, out);
      };
      await both('idle');
      w.running.add('s3');
      await both('running, not busy');
      need(w.sessionBusyState).set('s3', true);
      await both('busy');
      need(w.sessionBusyState).set('s3', false);
      need(w.sessionSubagentState).set('s3', true);
      await both('subagent');
      need(w.responseReadySessions).add('s4');
      need(w.responseReadySessions).add('s3');
      await both('ready');
      need(w.attentionSessions).add('s3');
      await both('attention');
      w.sessionSubagentState = undefined;
      need(w.attentionSessions).delete('s3');
      await both('without the subagent map');
    },
  },
  'status-group': {
    async run(d) {
      const w = d.world;
      const list = (...ids: string[]): Json[] => ids.map((sessionId) => ({ sessionId }));
      const p1 = project('p1', w);
      d.snap('empty', { state: await d.call('groupState', []) });
      w.running.add('s3');
      need(w.sessionBusyState).set('s3', true);
      need(w.responseReadySessions).add('s4');
      d.snap('working beats unread', { a: await d.call('groupState', list('s4', 's3')), b: await d.call('groupState', list('s3', 's4')), idleOnly: await d.call('groupState', list('s1')), none: await d.call('groupState', list('s2')) });
      need(w.attentionSessions).add('s4');
      d.snap('attention first', { state: await d.call('groupState', list('s3', 's4', 's1')) });
      d.snap('project dot', { project: await d.call('projectDotState', p1), p2: await d.call('projectDotState', project('p2', w)) });
      w.woke.add('p1');
      d.snap('woke', { project: await d.call('projectDotState', p1) });
    },
  },
  'status-dots': {
    async run(d) {
      d.snap('dots', {
        working: await d.call('stateDot', 'running'),
        extra: await d.call('stateDot', 'attention', 'proj-dot--lg'),
        none: await d.call('stateDot', ''),
        woke: await d.call('stateDot', 'woke'),
        unknown: await d.call('stateDot', 'mystery'),
      });
      const dot = d.document.createElement('span');
      dot.className = 'proj-dot idle';
      for (const state of ['running', 'woke', '', 'ready', 'mystery']) {
        await d.call('applyProjectDotState', dot, state);
        d.snap(`apply ${state || '(none)'}`, { html: d.html(dot) });
      }
    },
  },
  'status-header': {
    async run(d) {
      const w = d.world;
      const p1 = project('p1', w);
      const viewer = need(d.document.getElementById('project-viewer'));
      await d.call('updateProjectHeaderStatus', p1);
      d.snap('no header', { html: d.html(viewer) });
      viewer.innerHTML = '<div class="ws-title-line"><span class="ws-title-status"></span></div><button class="ws-tab" data-tab="session"><span class="proj-dot idle"></span></button>';
      await d.call('updateProjectHeaderStatus', p1);
      d.snap('nothing running', { html: d.html(viewer) });
      w.running.add('s3');
      need(w.sessionBusyState).set('s3', true);
      await d.call('updateProjectHeaderStatus', p1);
      d.snap('working', { html: d.html(viewer) });
      need(w.attentionSessions).add('s3');
      await d.call('updateProjectHeaderStatus', p1);
      d.snap('attention', { html: d.html(viewer) });
      w.running.clear();
      need(w.attentionSessions).clear();
      await d.call('updateProjectHeaderStatus', p1);
      d.snap('quiet again', { html: d.html(viewer) });
      viewer.innerHTML = '<div class="ws-title-line"></div>';
      w.running.add('s3');
      await d.call('updateProjectHeaderStatus', p1);
      d.snap('title line only', { html: d.html(viewer) });
    },
  },
  'status-roll-up': {
    async run(d) {
      const w = d.world;
      const body = d.document.createElement('div');
      body.id = 'roll';
      d.document.body.appendChild(body);
      body.insertAdjacentHTML(
        'beforeend',
        `
        <div class="proj-row" data-project-id="p1"><span class="proj-status"><span class="proj-dot idle"></span></span></div>
        <div class="proj-row" data-project-id="p2"><span class="proj-dot"></span></div>
        <div class="proj-row" data-project-id="gone"><span class="proj-dot"></span></div>
        <div class="tcard" data-project-id="p1" data-track-key="general"><div class="tcard-h"><span class="proj-dot"></span></div></div>
        <div class="tcard" data-project-id="p1" data-track-key="t1"><div class="tcard-h"><span class="proj-dot"></span></div></div>
        <div class="tcard" data-project-id="nope" data-track-key="t1"><div class="tcard-h"><span class="proj-dot"></span></div></div>
        <div class="pane-session" data-session-id="s3"><span class="session-status-dot"></span><button class="pane-pin" aria-pressed="false"></button></div>
        <div class="tcard-session" data-session-id="s1"><span class="session-status-dot running"></span></div>
        <div class="pane-session" data-session-id="unknown"><span class="session-status-dot"></span></div>`,
      );
      const shot = (label: string): void => d.snap(label, { html: d.html(body) });
      await d.call('updateProjectStatusDots');
      shot('quiet');
      w.running.add('s3');
      need(w.sessionBusyState).set('s3', true);
      need(w.attentionSessions).add('s1');
      w.woke.add('p2');
      (d.consts.projectsUi as Json).selectedProjectId = 'p1';
      need(d.document.getElementById('project-viewer')).innerHTML = '<div class="ws-title-line"></div>';
      session(w, 's3').starred = 0;
      await d.call('updateProjectStatusDots');
      shot('working, attention, woke');
      (d.consts.projectsUi as Json).snoozedKey = 'p1,p2,p3';
      w.omit.add('refreshSessionsBar');
      await d.call('updateProjectStatusDots');
      d.snap('same snoozed key, no sessions bar');
      w.searchMatchIds = new Set();
      await d.call('updateProjectStatusDots');
      d.snap('searching: the full tree');
    },
  },
};
