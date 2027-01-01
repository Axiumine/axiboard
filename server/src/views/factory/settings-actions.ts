// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the settings do at once, besides saving: the consents, the providers, the OpenRouter key and the check of a folder.
import { consentRows } from '@axiboard/shared/factory-consent-rows';
import { AGREE_LABEL } from '@axiboard/shared/factory-consent-text';
import { FORM_TEXT } from '@axiboard/shared/factory-field-text';
import { pickerView } from '@axiboard/shared/factory-picker-view';
import { consentButton, keyAction, offerChange, providerConsentAction, revokeQuestion } from '@axiboard/shared/factory-providers-view';
import { PROVIDER_CONSENT, KEY_TEXT, OFFER_OPENCODE, type ConsentProvider } from '@axiboard/shared/factory-provider-text';
import type { FullState } from '@axiboard/shared/factory-run-view';
import { preflightView } from '@axiboard/shared/factory-settings-form';
import { PROVIDER_STAGES } from '@axiboard/shared/factory-settings';
import type { ProviderStage } from '@axiboard/shared/factory-types';
import { accepted } from '../../ui/attempt';
import type { Choice } from '../../ui/contract';
import type { Shell } from '../../ui/hooks';
import { pickReviewer } from '../landing/roles';
import { askConsent, projectName, turnOff } from './consents';
import { send } from './send';

export type Asked = Pick<Shell, 'link' | 'dialogs'>;

export interface SettingsAsked {
  readonly projectId: string;
  readonly state: FullState;
  /** Who runs each stage as the form holds it, saved or not. */
  readonly providers: Partial<Record<ProviderStage, string>>;
  /** Writes an OpenRouter model into the draft of a stage. */
  readonly onModel: (stage: ProviderStage, id: string) => void;
}

interface Menu extends Choice {
  readonly run: () => Promise<void>;
}

function consentItems(asked: Asked, { projectId, state }: SettingsAsked): Menu[] {
  return consentRows(state.settings).map((row) => ({
    id: `consent:${row.what}`,
    title: row.label,
    run: async () => {
      if (row.action === 'allow') await askConsent(asked, projectId, row.what);
      else if (await asked.dialogs.confirm({ title: row.label, text: `${row.label}?`, yes: row.label, danger: true })) await send(asked.link, projectId, { op: 'revoke', what: row.what });
    },
  }));
}

async function toggleProvider({ link, dialogs }: Asked, { projectId, state }: SettingsAsked, provider: ConsentProvider): Promise<void> {
  const words = PROVIDER_CONSENT[provider];
  const button = consentButton(provider, state.settings, state.providers);
  const title = `${words.title} — ${await projectName({ link, dialogs }, projectId)}`;
  const text = button.given ? revokeQuestion(provider) : words.points.map((point) => `• ${point}`).join('\n');
  if (await dialogs.confirm({ title, text, yes: button.given ? words.revoke : AGREE_LABEL, danger: true, allows: !button.given })) await send(link, projectId, providerConsentAction(provider, !button.given));
}

function providerItems(asked: Asked, on: SettingsAsked): Menu[] {
  const providers: ConsentProvider[] = on.state.settings.opencodeOffered ? ['codex', 'opencode'] : ['codex'];
  return providers.map((provider) => {
    const button = consentButton(provider, on.state.settings, on.state.providers);
    return { id: `provider:${provider}`, title: button.label, disabled: button.disabled, run: () => toggleProvider(asked, on, provider) };
  });
}

async function offer(asked: Asked, { projectId, state }: SettingsAsked): Promise<void> {
  const change = offerChange(!state.settings.opencodeOffered, state.settings);
  if (change.confirm && !(await asked.dialogs.confirm({ title: OFFER_OPENCODE.label, text: change.confirm, danger: true, allows: true }))) return;
  await send(asked.link, projectId, change.action);
}

async function setKey({ link, dialogs }: Asked, { projectId }: SettingsAsked): Promise<void> {
  const key = await dialogs.prompt({ title: KEY_TEXT.label, label: KEY_TEXT.hint, secret: true });
  if (key?.trim()) await send(link, projectId, keyAction(key));
}

async function forgetKey({ link }: Asked, projectId: string): Promise<void> {
  await send(link, projectId, keyAction(null));
}

async function checkFolder({ link, dialogs }: Asked, { projectId, state }: SettingsAsked): Promise<void> {
  const folders = (state.folders ?? []).map((view) => ({ id: view.path, title: view.path }));
  const folder = await dialogs.pick({ title: FORM_TEXT.checkFolder, choices: folders });
  if (folder === null) return;
  const view = preflightView(accepted(await link.request('factory-preflight', projectId, folder)));
  const text = [...view.items.map((item) => `${item.mark} ${item.text}`), view.note, view.level].filter(Boolean).join('\n');
  await dialogs.confirm({ title: folder, text, yes: 'Close' });
}

async function pickModel({ link, dialogs }: Asked, { providers, onModel }: SettingsAsked): Promise<void> {
  const stages = PROVIDER_STAGES.filter((one) => providers[one] === 'opencode');
  const answer = await dialogs.pick({ title: 'The model of which stage?', choices: stages.map((id) => ({ id, title: id })) });
  const stage = stages.find((one) => one === answer);
  if (stage === undefined) return;
  const models = accepted(await link.request('factory-models', 'openrouter', { refresh: false }));
  const view = pickerView(models, { freeOnly: false, query: '', current: null });
  const choices = view.rows.map((row) => ({ id: row.id, title: row.name, detail: [`${row.input} in`, `${row.output} out`, row.context, row.reason].filter(Boolean).join(' · '), disabled: row.tools === 'no' }));
  const picked = await dialogs.pick({ title: view.copy, choices });
  if (picked !== null) onModel(stage, picked);
}

function menuOf(asked: Asked, on: SettingsAsked): Menu[] {
  const { projectId, state } = on;
  return [
    ...consentItems(asked, on),
    ...providerItems(asked, on),
    { id: 'offer', title: state.settings.opencodeOffered ? 'Stop offering OpenCode' : OFFER_OPENCODE.label, run: () => offer(asked, on) },
    { id: 'key', title: KEY_TEXT.save, run: () => setKey(asked, on) },
    ...(state.providers?.openrouterKey ? [{ id: 'forget-key', title: KEY_TEXT.forget, run: () => forgetKey(asked, projectId) }] : []),
    { id: 'check', title: FORM_TEXT.checkFolder, run: () => checkFolder(asked, on) },
    ...(asked.link.has('set-agent-project-role') ? [{ id: 'reviewers', title: 'Agents added to the reviewers…', run: () => pickReviewer(asked, projectId) }] : []),
    ...(asked.link.has('factory-models') ? [{ id: 'model', title: 'Choose an OpenRouter model', run: () => pickModel(asked, on) }] : []),
    { id: 'off', title: 'Turn the factory off', run: () => turnOff(asked, projectId) },
  ];
}

export async function settingsMenu(asked: Asked, on: SettingsAsked): Promise<void> {
  const menu = menuOf(asked, on);
  const picked = await asked.dialogs.pick({ title: 'Factory', choices: menu });
  await menu.find((item) => item.id === picked)?.run();
}
