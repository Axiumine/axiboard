// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
// pdfium-licenses.js — what is compiled into the PDF engine of the PDF editor (embedpdf.wasm, of
// @embedpdf/engine-runtime-wasm32, inside document-pdf-bundle.js). The package carries its own
// licence alone, so the libraries of the build are listed here: they are the ones in the static
// library of the runtime the package was built from (github.com/embedpdf/runtime, the commit of
// engine-runtime-build.json in embed-pdf-viewer). With another version of @embedpdf/engine, list
// the members of that libembedpdf.a again and read the versions in it.

const fs = require('fs');
const path = require('path');

const NOTE = 'Compiled into the PDF engine (embedpdf.wasm, in document-pdf-bundle.js).';

// name, licence, address, and the file of its text in licenses/pdfium.
const LIBRARIES = [
  ['PDFium', 'BSD-3-Clause AND Apache-2.0', 'https://pdfium.googlesource.com/pdfium', 'pdfium'],
  ['FreeType', 'FTL', 'https://freetype.org', 'freetype'],
  ['libjpeg-turbo', 'IJG AND BSD-3-Clause', 'https://libjpeg-turbo.org', 'libjpeg-turbo'],
  ['libpng', 'libpng-2.0', 'https://github.com/pnggroup/libpng', 'libpng'],
  ['zlib', 'Zlib', 'https://zlib.net', 'zlib'],
  ['Little CMS', 'MIT', 'https://www.littlecms.com', 'little-cms'],
  ['OpenJPEG', 'BSD-2-Clause', 'https://www.openjpeg.org', 'openjpeg'],
  ['Anti-Grain Geometry 2.3', 'LicenseRef-AGG-2.3', 'https://sourceforge.net/projects/agg/', 'agg'],
  ['Abseil', 'Apache-2.0', 'https://abseil.io', 'abseil'],
  ['Highway', 'BSD-3-Clause', 'https://github.com/google/highway', 'highway'],
  ['Skia (path operations)', 'BSD-3-Clause', 'https://skia.org', 'skia'],
  ['ICU', 'Unicode-3.0', 'https://icu.unicode.org', 'icu'],
  ['Emscripten runtime, musl and libc++', 'MIT AND Apache-2.0 WITH LLVM-exception', 'https://emscripten.org', 'emscripten'],
];

const components = () => LIBRARIES.map(([name = '', license = '', url = '', file = '']) => ({ name, license, url, note: NOTE, text: fs.readFileSync(path.join(__dirname, 'licenses', 'pdfium', `${file}.txt`), 'utf8') }));

// Permissive licences of these libraries alone, which third-party-notices.js does not accept from a package.
const exceptions = {
  FreeType: ['FTL'],
  'libjpeg-turbo': ['IJG'],
  libpng: ['libpng-2.0'],
  'Anti-Grain Geometry 2.3': ['LicenseRef-AGG-2.3'],
  ICU: ['Unicode-3.0'],
  'Emscripten runtime, musl and libc++': ['Apache-2.0 WITH LLVM-exception'],
};

module.exports = { components, exceptions };
