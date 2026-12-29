/*
 * What the garage's server takes of these rules (server/src/gen/parts.mjs, made by `npm run owner:server`): the same code decides on both
 * sides — the server is the one that keeps, the app only shows and asks.
 */
export { applyEvent, buyStops, decideAdd, decideLine, decideManager, decideMechanic, foldPart, issuesOf, knownPct, openNeeds, PartError, sealText, specMark, statusOf, STATEMENT, untouched, validConf, oemSeal, vinSeal, lastGot, lastOrder, gotPn, DISPUTE_CAUSES } from './state';
export { guideQuestions, forbiddenWord } from './guide';
export { cleanSpec, nameWith, wordsOf, vinKey } from './spec';
export { PART_LANGS } from './types';
export { partWord } from './words';
export { hintsFor, partCounts, statsOf } from './history';
export { causesOf, compareRows, missingOf, disputable } from './dispute';
export { carOfJob, seeLine } from './line';
export { mechanicsOf } from '../crew';
