// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Another app of the computer that keeps speech models, made up for the tests: its folders, a file of the catalog and
// Core ML models in them, with nothing inside.
const fs = require('node:fs');
const path = require('node:path');

const PARTS = ['Preprocessor.mlmodelc', 'Encoder.mlmodelc', 'Decoder.mlmodelc', 'JointDecisionv3.mlmodelc'];

/** @param {string} root */
function otherAppIn(root) {
  const app = { name: 'Another app', files: path.join(root, 'files'), coreMl: path.join(root, 'core-ml') };
  fs.mkdirSync(app.files, { recursive: true });
  return {
    app,
    /**
     * A file of this name, with `bytes` in it: a number for that many of nothing, which take no room on the disk.
     * @param {string} name
     * @param {number | Uint8Array} bytes
     */
    putFile: (name, bytes) => {
      const at = path.join(app.files, name);
      fs.writeFileSync(at, typeof bytes === 'number' ? '' : bytes);
      if (typeof bytes === 'number') fs.truncateSync(at, bytes);
      return at;
    },
    /**
     * A Core ML model of 50 bytes, in a folder of this name; `without` one of its parts.
     * @param {string} folder
     * @param {{ without?: string }} [options]
     */
    putModel: (folder, { without = '' } = {}) => {
      const at = path.join(app.coreMl, folder);
      for (const part of PARTS.filter((name) => name !== without)) {
        fs.mkdirSync(path.join(at, part), { recursive: true });
        fs.writeFileSync(path.join(at, part, 'model.mil'), '0123456789');
      }
      fs.writeFileSync(path.join(at, 'parakeet_vocab.json'), '["a","b"] ');
      return at;
    },
  };
}

module.exports = { otherAppIn };
