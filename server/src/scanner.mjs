import crypto from 'node:crypto';
import { httpError } from './store.mjs';

/*
 * The garage's LAUNCH X431 scanner (MyGarage Scanner Sync, scanner-android/ in this repository). The tablet pairs like any
 * device (the one-time code on this computer's page, `/api/pair`) and gets its own key; it never syncs records. It sends
 * the diagnostic sessions it read from LAUNCH's own history (read-only, from a verified copy) — only structured values,
 * never a database. Each session becomes one record of the synced table `scanDiags`, written here, so every device of
 * the garage gets it with the usual sync; what a device decides about it (which car, which job) is its own table.
 *
 * Idempotent: a session's id comes from its key (scanner serial · LAUNCH's VID · LAUNCH's time); the same content
 * (its hash) again writes nothing; changed content (codes added later) replaces it. Every session gets its own answer;
 * the tablet moves its cursor only on that answer.
 */

export const DIAG_TABLE = 'scanDiags';
export const SCANNER_TABLE = 'scanners';
const MAX_ITEMS = 50;
const MAX_SYSTEMS = 400;
const MAX_DTCS = 4000;
const KEY = /^[^:\s]{1,64}:\d{1,12}:[^\n]{0,40}$/;
const HASH = /^[0-9a-f]{64}$/;

/** A session's record id: the same key — the same record, whichever tablet or install sent it. */
export const diagId = (key) => 'sd_' + crypto.createHash('sha256').update(String(key)).digest('hex').slice(0, 40);

const str = (v, max = 4000) => (typeof v === 'string' ? v.slice(0, max) : v === null || v === undefined ? null : String(v).slice(0, max));
const int = (v) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.trunc(Number(v)) : null);
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const fields = (src, names, max) => Object.fromEntries(names.map((n) => [n, str(src?.[n], max)]));

/** One session as sent, checked and cut to what is expected; a reason when it cannot be taken. */
export function cleanSession(item) {
  if (!obj(item)) return { error: 'not an object' };
  const key = String(item.key ?? '');
  const hash = String(item.hash ?? '');
  if (!KEY.test(key)) return { error: 'bad key' };
  if (!HASH.test(hash)) return { error: 'bad hash' };
  const vid = int(item.vid);
  if (vid === null || vid < 0) return { error: 'bad vid' };
  const vehicle = obj(item.vehicle);
  if (!vehicle) return { error: 'no vehicle' };
  if (!Array.isArray(item.systems) || item.systems.length > MAX_SYSTEMS) return { error: 'bad systems' };
  if (!Array.isArray(item.dtcs) || item.dtcs.length > MAX_DTCS) return { error: 'bad dtcs' };
  const vin = str(item.vin, 17);
  if (vin !== null && !/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)) return { error: 'bad vin' };
  const at = str(item.startedAt, 40);
  if (at !== null && Number.isNaN(Date.parse(at))) return { error: 'bad startedAt' };
  return {
    data: {
      key,
      hash,
      sn: str(item.sn, 64),
      vid,
      startedRaw: str(item.startedRaw, 40),
      startedAt: at,
      zone: str(item.zone, 60),
      vin,
      vehicle: {
        ...fields(vehicle, ['vehicleUid', 'make', 'model', 'subModel', 'engine', 'year', 'licenseNumber', 'mileage', 'color', 'vin', 'diagSoftVersion', 'vehicleSoftVersion', 'vehicleInformation', 'remark', 'path', 'vehiclePath', 'yearMonth']),
        language: int(vehicle.language),
        quickTest: int(vehicle.quickTest),
        systemScan: int(vehicle.systemScan),
      },
      vinInfo: obj(item.vinInfo)
        ? { id: int(item.vinInfo.id), ...fields(item.vinInfo, ['vin', 'plate', 'packageId', 'model', 'diagnoseModel', 'year', 'displacement', 'trans', 'vender', 'remarkJson', 'carBrand', 'engine', 'cylinders', 'camshaft']) }
        : null,
      systems: item.systems.map((s) => ({ id: int(s?.id), index: int(s?.index), nameId: str(s?.nameId, 80), uid: str(s?.uid, 80), name: str(s?.name, 300) })),
      dtcs: item.dtcs.map((d) => ({
        id: int(d?.id),
        systemId: int(d?.systemId),
        code: str(d?.code, 60),
        description: str(d?.description, 1000),
        status: str(d?.status, 1000),
        at: str(d?.at, 40),
        show: int(d?.show),
        unknownSystem: d?.unknownSystem === true,
      })),
    },
  };
}

export function createScanner({ store, log = () => {}, events }) {
  return {
    /** A batch of sessions: one answer each (`ok` with the hash kept, or why not), all written in one transaction. */
    batch(device, body) {
      const items = body?.items;
      if (!Array.isArray(items) || items.length === 0) throw httpError(400, 'no items');
      if (items.length > MAX_ITEMS) throw httpError(413, `at most ${MAX_ITEMS} sessions at a time`);
      const now = new Date().toISOString();
      const acks = [];
      const changes = [];
      let same = 0;
      for (const item of items) {
        const { data, error } = cleanSession(item);
        if (!data) {
          acks.push({ key: String(item?.key ?? '').slice(0, 120), ok: false, error });
          continue;
        }
        const id = diagId(data.key);
        const have = store.record(DIAG_TABLE, id);
        if (have && have.hash === data.hash) {
          same++;
          acks.push({ key: data.key, hash: data.hash, ok: true, state: 'same', id });
          continue;
        }
        changes.push({
          t: DIAG_TABLE,
          k: id,
          d: { id, ...data, scannerDevice: device.id, scannerName: device.name, receivedAt: now, firstReceivedAt: have?.firstReceivedAt ?? now, updates: (have?.updates ?? -1) + 1 },
        });
        acks.push({ key: data.key, hash: data.hash, ok: true, state: have ? 'updated' : 'stored', id });
      }
      if (changes.length) {
        const rev = store.push(device.id, changes, { server: true });
        events?.changed(rev, null);
        log(`scanner ${device.name}: ${changes.length} diagnostics stored${same ? `, ${same} already here` : ''}`);
      }
      return { ok: true, acks };
    },

    /** How the scanner is doing (shown to every device): written at most every few minutes. */
    heartbeat(device, body) {
      const b = obj(body) ?? {};
      const data = {
        id: device.id,
        name: device.name,
        lastSeenAt: new Date().toISOString(),
        app: str(b.app, 20),
        model: str(b.model, 60),
        android: int(b.android),
        mode: str(b.mode, 20),
        pending: int(b.pending),
        failed: int(b.failed),
        synced: int(b.synced),
        local: int(b.local),
      };
      const rev = store.push(device.id, [{ t: SCANNER_TABLE, k: device.id, d: data }], { server: true });
      events?.changed(rev, null);
      return { ok: true };
    },

    status(device) {
      return { ok: true, device: device.name, deviceId: device.id };
    },
  };
}
