// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pipelines tab of a merge request's page: its pipelines, and the jobs of one by stage.
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { ctxOf, job, makeCtl, pipeline, setUpWorld, tearDownWorld } from '../../../../../testing/gitlab-mrs-kit';
import type { World } from '../../../../../testing/gitlab-mrs-kit';
import * as controller from './mr-controller';
import { emptyPartOf } from './model';
import type { JobView, PipelineView } from './model';
import { Pipelines, byStage } from './Pipelines';
import { first } from '../../../../../testing/must';

let world: World;
beforeEach(() => {
  world = setUpWorld();
});
afterEach(() => {
  tearDownWorld();
  vi.restoreAllMocks();
});

function draw(pipelines: PipelineView[], jobs: Record<number, JobView[]> = {}, open: number[] = []) {
  const ctx = ctxOf(makeCtl().ctl);
  ctx.detail.pipelines.data = pipelines;
  for (const [id, list] of Object.entries(jobs)) ctx.detail.jobs.set(Number(id), { ...emptyPartOf<JobView[]>(), data: list });
  for (const id of open) ctx.detail.openPipelines.add(id);
  const view = render(<Pipelines ctx={ctx} />);
  return { ...view, ctx };
}

describe('the pipelines', () => {
  test('each has its number, its status in words, its source and when, and a way to GitLab', () => {
    const { container } = draw([pipeline(9), pipeline(8, { status: 'failed', source: '', iid: 0, url: null, updatedAt: null })]);
    const heads = [...container.querySelectorAll('.pr-check-group-head')].map((head) => head.textContent);
    expect(heads[0]).toContain('Pipeline #1009');
    expect(heads[0]).toContain('passed · merge request event');
    expect(heads[1]).toContain('Pipeline #8');
    expect(heads[1]).toContain('failed');
    expect(heads[1]).not.toContain('·');
    expect(container.querySelector('.pr-dot--ok')).not.toBeNull();
    expect(container.querySelector('.pr-dot--fail')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open the pipeline on GitLab' }));
    expect(world.api.openExternal).toHaveBeenCalledWith('https://gitlab.com/p/9');
    expect(container.querySelectorAll('[title="Open the pipeline on GitLab"]')).toHaveLength(1);
  });

  test('a pipeline with a status of its own has the muted dot', () => {
    expect(draw([pipeline(9, { status: 'canceled' })]).container.querySelector('.pr-dot--muted')).not.toBeNull();
  });

  test('none says so; the number of the pipeline names the click that shows its jobs', () => {
    expect(draw([]).container.textContent).toContain('This merge request has no pipelines.');
    const toggle = vi.spyOn(controller, 'togglePipeline').mockImplementation(() => {});
    const { container, ctx } = draw([pipeline(9)]);
    fireEvent.click(first(container, '.pr-check-group-head .pr-link-btn'));
    expect(toggle).toHaveBeenCalledWith(ctx.ctl, 12, 9);
  });
});

describe('the jobs', () => {
  test('are grouped by stage, each with its status, its time and a link', () => {
    const jobs = [job(1), job(2, { stage: 'build', status: 'failed', allowFailure: true, duration: null, url: null }), job(3, { status: 'manual' }), job(4, { status: 'skipped' })];
    const { container } = draw([pipeline(9)], { 9: jobs }, [9]);
    expect([...container.querySelectorAll('.pr-check-group-head span')].map((stage) => stage.textContent).filter((text) => text === 'test' || text === 'build')).toEqual(['test', 'build']);
    const text = [...container.querySelectorAll('.pr-check')].map((check) => check.textContent);
    expect(text[0]).toContain('job-1');
    expect(text[0]).toContain('12 s');
    expect(text[1]).toContain('job-3');
    expect(text.find((line) => line.includes('job-2'))).toContain('failed (allowed to fail)');
    expect(container.querySelector('.pr-check-icon--pass')).not.toBeNull();
    expect(container.querySelector('.pr-check-icon--fail')).not.toBeNull();
    expect(container.querySelector('.pr-check-icon--pending')).not.toBeNull();
    expect(container.querySelector('.pr-check-icon--skipped')).not.toBeNull();
    fireEvent.click(first(container, '.pr-check [type="button"]'));
    expect(world.api.openExternal).toHaveBeenCalledWith('https://gitlab.com/j/1');
  });

  test('a job that failed and may not is not "allowed to fail", and an empty pipeline has none', () => {
    expect(draw([pipeline(9)], { 9: [job(1, { status: 'failed' })] }, [9]).container.textContent).not.toContain('allowed to fail');
    expect(draw([pipeline(9)], { 9: [] }, [9]).container.textContent).toContain('No jobs.');
  });

  test('read, they say so; not read yet, a failure can be tried again', () => {
    const reading = draw([pipeline(9)], {}, [9]);
    expect(reading.container.textContent).toContain('Reading the jobs…');
    const load = vi.spyOn(controller, 'loadJobs').mockResolvedValue(undefined);
    const ctx = ctxOf(makeCtl().ctl);
    ctx.detail.pipelines.data = [pipeline(9)];
    ctx.detail.openPipelines.add(9);
    ctx.detail.jobs.set(9, { ...emptyPartOf<JobView[]>(), error: 'Gone' });
    render(<Pipelines ctx={ctx} />);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(load).toHaveBeenCalledWith(ctx.ctl, 12, 9);
  });
});

describe('the part', () => {
  test('reading and a failure that can be tried again', () => {
    expect(render(<Pipelines ctx={ctxOf(makeCtl().ctl)} />).container.textContent).toContain('Reading pipelines…');
    const load = vi.spyOn(controller, 'loadPart').mockResolvedValue(undefined);
    const ctx = ctxOf(makeCtl().ctl);
    ctx.detail.pipelines.error = 'Gone';
    render(<Pipelines ctx={ctx} />);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(load).toHaveBeenCalledWith(ctx.ctl, 12, 'pipelines');
  });

  test('jobs are grouped by stage in the order they come', () => {
    expect(byStage([job(1), job(2, { stage: 'build' }), job(3)]).map(([stage, list]) => [stage, list.map((item) => item.id)])).toEqual([
      ['test', [1, 3]],
      ['build', [2]],
    ]);
  });
});
