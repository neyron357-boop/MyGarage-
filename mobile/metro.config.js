const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

/*
 * The app's logic — app/src/{domain,db,services,i18n} — goes in as it is. Its packages are taken from here (one Dexie, one React, one
 * i18next, whatever is or is not installed in app/), and the few modules that need a page have a stand-in of the same shape.
 */
const web = path.resolve(__dirname, '../app/src');
const own = (p) => ({ type: 'sourceFile', filePath: path.join(__dirname, 'src', p) });
const instead = { jpegEncode: 'platform/jpegEncode.ts', demoPhotos: 'platform/demoPhotos.ts' };

const config = getDefaultConfig(__dirname);
config.watchFolders = [web];
config.resolver.resolveRequest = (context, name, platform) => {
  if (!context.originModulePath.startsWith(web + path.sep)) return context.resolveRequest(context, name, platform);
  if (/^(\.\.\/)+pdf\//.test(name) || /^(tesseract\.js|pdfjs-dist)(\/|$)/.test(name)) return own('stubs/later.ts');
  const file = instead[name.replace(/^(\.\/|\.\.\/services\/)/, '')];
  if (file && name.startsWith('.')) return own(file);
  if (name.startsWith('.')) return context.resolveRequest(context, name, platform);
  return context.resolveRequest({ ...context, originModulePath: path.join(__dirname, 'index.ts') }, name, platform);
};

module.exports = config;
