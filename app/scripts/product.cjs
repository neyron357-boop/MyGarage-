/*
 * The product's name for what is not the app's own code: the pages' html, the manifests, the owner's worker (vite.config.ts,
 * scripts/site.cjs). One place — product.json; here its words are put where a file says %PRODUCT_NAME% and the like.
 */
const product = require('../product.json');

const ownerName = `${product.name} ${product.ownerAppWord}`;
const WORDS = { PRODUCT_NAME: product.name, PRODUCT_SHORT: product.shortName, PRODUCT_DEVELOPER: product.developer, OWNER_NAME: ownerName };
const html = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
/** Inside a string of JSON or of a script. */
const json = (s) => JSON.stringify(s).slice(1, -1).replace(/'/g, '\\u0027');
const put = (text, esc, words = {}) => Object.entries({ ...WORDS, ...words }).reduce((t, [k, v]) => t.replaceAll(`%${k}%`, esc(v)), text);

/** Pages beside the app, asked with a query or without: its service worker leaves them alone (a worker tries the path with its query). */
const NOT_THE_APP = [/\/(owner|mechanic)\//, /\/(car|mechanic)\.html(\?|$)/];

module.exports = { product, NOT_THE_APP, ownerName, fillHtml: (text, words) => put(text, html, words), fillJson: (text, words) => put(text, json, words) };
