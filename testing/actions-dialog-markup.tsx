// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The "Run workflow" form's field builders the legacy dialog wrote as strings
// (actDispatchFieldHtml, actDispatchFieldsHtml): the production components
// drawn as static markup, for test/actions-view.test.js (which assigns them
// onto its context under the same names). Boolean attributes come out as the
// legacy markup had them (`checked`, `selected`, not `checked=""`).
import { renderToStaticMarkup } from 'react-dom/server';
import { DispatchField, DispatchFields } from '../src/renderer/views/actions/tab/dialogs';
import type { DispatchField as DispatchFieldSpec, DispatchForm } from '../src/renderer/views/actions/tab/types';

const legacyBooleans = (html: string): string => html.replace(/ (checked|selected|hidden|readonly)=""/g, ' $1');

export const actDispatchFieldHtml = (field: DispatchFieldSpec, environments: string[] = []): string =>
  legacyBooleans(renderToStaticMarkup(<DispatchField field={field} environments={environments} />));

export const actDispatchFieldsHtml = (form: DispatchForm | null): string =>
  legacyBooleans(renderToStaticMarkup(<DispatchFields form={form} />));
