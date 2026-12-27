// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The settings part of testing/git-graph/markup.tsx (D2b): renderToStaticMarkup
// of the components, under the names the legacy *Html builders had. The drawer
// draws these components as a live React root (views/git-graph/settings/
// settings.ts); the tests that read the HTML of one part keep their assertions
// through these.
import type { ReactNode } from 'react';
import { GitGraphCodeReviewControls } from '../../src/renderer/views/git-graph/settings/CodeReviewControls';
import { CheckboxRow, Field, GlobalPreferences, NumberControl, RepositorySettings, SelectControl, SettingsHeader, TextControl, TextareaControl } from '../../src/renderer/views/git-graph/settings/SettingsPanels';
import type { SelectOption } from '../../src/renderer/views/git-graph/settings/SettingsPanels';
import { gitGraphGlobalPreferencesProps, gitGraphRepositorySettingsProps, gitGraphSettingsHeaderProps } from '../../src/renderer/views/git-graph/settings/settings';
import type { GgRepo, SettingsState } from '../../src/renderer/views/git-graph/settings/settings';
import { staticMarkup } from './static-markup';

type CodeReviewState = Parameters<typeof GitGraphCodeReviewControls>[0]['state'];

/** A labelled field around a control that is already HTML. */
export function gitGraphSettingsField(id: string, label: string, controlHtml: string, hint?: string): string {
  const marker = '\u0001control\u0001';
  return staticMarkup(
    <Field id={id} label={label} hint={hint}>
      {marker as ReactNode}
    </Field>,
  ).replace(marker, () => controlHtml);
}

export function gitGraphSettingsSelect(id: string, options: readonly SelectOption[], selected: string): string {
  return staticMarkup(<SelectControl id={id} options={options} selected={selected} />);
}

export function gitGraphSettingsText(id: string, value?: string | number | null, placeholder?: string): string {
  return staticMarkup(<TextControl id={id} value={value} placeholder={placeholder} />);
}

export function gitGraphSettingsNumber(id: string, value?: unknown, min?: number): string {
  return staticMarkup(<NumberControl id={id} value={value} min={min} />);
}

export function gitGraphSettingsCheckboxRow(id: string, label: string, checked?: boolean): string {
  return staticMarkup(<CheckboxRow id={id} label={label} checked={checked} />);
}

export function gitGraphSettingsTextarea(id: string, value?: string | null, placeholder?: string): string {
  return staticMarkup(<TextareaControl id={id} value={value} placeholder={placeholder} />);
}

export function gitGraphCodeReviewControlsHtml(state: CodeReviewState): string {
  return staticMarkup(<GitGraphCodeReviewControls state={state} />);
}

export function gitGraphSettingsHeaderHtml(state: SettingsState): string {
  const { title, tab } = gitGraphSettingsHeaderProps(state);
  return staticMarkup(<SettingsHeader title={title} tab={tab} />);
}

export function gitGraphRepositorySettingsHtml(_project: unknown, state: SettingsState, repo: GgRepo): string {
  return staticMarkup(<RepositorySettings {...gitGraphRepositorySettingsProps(state, repo)} />);
}

export function gitGraphGlobalPreferencesHtml(state: SettingsState): string {
  const { prefs, advancedJson } = gitGraphGlobalPreferencesProps(state);
  return staticMarkup(<GlobalPreferences prefs={prefs} advancedJson={advancedJson} />);
}
