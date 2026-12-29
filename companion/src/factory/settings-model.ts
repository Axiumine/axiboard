// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One copy for the phone and for the terminal: shared/src/factory-settings-form.ts.

import { folderEdited } from '@axiboard/shared/factory-settings-form';
import type { FolderDraft, Form } from '@axiboard/shared/factory-settings-draft';
import type { FactorySettings, FolderView } from '@axiboard/shared/factory-types';

export * from '@axiboard/shared/factory-settings-form';

export const editFolder = (form: Form, settings: FactorySettings, folder: string, view: FolderView | undefined, patch: Partial<FolderDraft>): Form => folderEdited(form, settings, { folder, view, patch });
