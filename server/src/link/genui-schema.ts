// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The components an agent's interface is written with (show_ui), and the order of their arguments: the schema the
// desktop's build makes from OpenUI's library, by which its main process checks a source. One copy, read from there.
import generated from '../../../src/main/genui-guide.generated.json';

export const genUiSchema = generated.schema;
