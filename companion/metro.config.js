// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Metro: Expo's defaults, and the modules shared with the desktop app, which
// live beside this folder (../shared, linked as @axiboard/shared by package.json).
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
// expo-constants, on the web, carries what app.json says inside its own code, and Metro's cache does not know it: without
// this, Axiboard Remote built again on the same computer after a new version shows the one before.
config.cacheVersion = `${config.cacheVersion ?? ''}:${JSON.stringify(require('./app.json'))}`;
config.watchFolders = [...(config.watchFolders || []), path.resolve(__dirname, '..', 'shared')];
// What those modules need once transformed (Babel's runtime helpers) comes from this app's packages.
config.resolver.nodeModulesPaths = [...(config.resolver.nodeModulesPaths || []), path.resolve(__dirname, 'node_modules')];
// What the app's bundle never takes: desktop/ (Axiboard Remote's Electron side, a package of its own), and the
// packages and the builds of the desktop app, one folder up. A module looks for its packages in every folder above
// it, so without this a package missing here would come from the desktop app, in the version that one has.
const inside = (...parts) => new RegExp(`^${path.resolve(__dirname, ...parts).replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')}[\\\\/].*`);
config.resolver.blockList = [config.resolver.blockList || [], inside('desktop'), ...['node_modules', 'out', 'dist'].map((folder) => inside('..', folder))].flat();

// On the web the app runs in Axiboard Remote (desktop/): what has no web version
// gets one of ours (src/shell/shims), which asks the Electron side. The phone's
// bundles never see them. A shim itself gets the module it stands in for.
const SHIMS = path.join(__dirname, 'src', 'shell', 'shims');
const MODULES = {
  'expo-document-picker': 'document-picker.ts',
  'expo-file-system': 'file-system.ts',
  'expo-image-picker': 'image-picker.ts',
  'expo-notifications': 'notifications.ts',
  'expo-secure-store': 'secure-store.ts',
  'expo-sharing': 'sharing.ts',
  'expo-web-browser': 'web-browser.ts',
  'react-native-webview': 'webview.tsx',
};
// Parts of react-native-web, found by where they resolve to: Babel and Metro name them in several ways,
// and Expo puts an empty module of its own in the place of some (\0shim:react-native-web/dist/...).
const PARTS = { Alert: 'alert.ts', Appearance: 'appearance.ts', BackHandler: 'back-handler.ts', Pressable: 'pressable.tsx', Switch: 'switch.tsx' };
const PART = /[\\/:]react-native-web[\\/]dist[\\/](?:cjs[\\/])?exports[\\/](\w+)[\\/]index\.js$/;

// Packages whose main file hands `require` on to a function of its own (UMD): Metro knows a module only by a require it can
// read, so on a phone the app stopped as it started ("Requiring unknown module"). Their form as ES modules has none of that.
const AS_MODULES = { 'jsonc-parser': 'lib/esm/main.js' };

const { resolveRequest } = config.resolver;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  const resolve = resolveRequest ?? context.resolveRequest;
  if (Object.hasOwn(AS_MODULES, moduleName)) return { type: 'sourceFile', filePath: path.join(__dirname, 'node_modules', moduleName, AS_MODULES[moduleName]) };
  const fromShim = context.originModulePath.startsWith(SHIMS + path.sep);
  if (platform !== 'web' || fromShim) return resolve(context, moduleName, platform);
  if (Object.hasOwn(MODULES, moduleName)) return { type: 'sourceFile', filePath: path.join(SHIMS, MODULES[moduleName]) };
  const found = resolve(context, moduleName, platform);
  const part = found.type === 'sourceFile' ? PART.exec(found.filePath)?.[1] : undefined;
  return part && Object.hasOwn(PARTS, part) ? { type: 'sourceFile', filePath: path.join(SHIMS, PARTS[part]) } : found;
};

module.exports = config;
