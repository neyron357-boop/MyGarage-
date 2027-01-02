import crypto from 'node:crypto';
import { API } from './config.mjs';
import { sha } from './control.mjs';
import { createLimiter, wideOf } from './limits.mjs';
import { createPasswords } from './passwords.mjs';
import { isRole, mayChangeRole, mayCutDevice, mayInvite, mayRemove, maySeeMembers } from './policy.mjs';

/*
 * People and their devices: a garage made, signed in to, people asked in and let go (`/api/account/*`, docs/production/server.md — the
 * contract the iOS app and the web app are written by). A device's key is made here and is the only thing its garage is known by.
 *
 * Every answer has `api`; a refusal — `code` (a word for a program) and `error` (for a person's log). What could tell a stranger that a
 * login or a garage exists is answered the same whether it does or not.
 */

const MIN = 60_000;
const CODE_TTL = 15 * MIN;
const OPEN_INVITES = 50;
/** A login tried from everywhere at once: what is left to each network that has not signed in to it before. */
const FEW = 3;
/** The same garage asked for once more this soon — the answer to the first was lost on the way. */
const SAME_GARAGE = 24 * 60 * MIN;

export function refuse(status, code, error = code, more = {}) {
  return Object.assign(new Error(error), { status, body: { ok: false, api: API, code, error, ...more } });
}

const line = (v, max) => (typeof v === 'string' ? v.normalize('NFC').replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
/** A login as it is compared: an address or a name without spaces, whatever the case. */
export function loginOf(v) {
  const s = typeof v === 'string' ? v.normalize('NFKC').trim().toLowerCase() : '';
  return /^[\p{L}\p{N}][\p{L}\p{N}._%+@-]{2,119}$/u.test(s) ? s : '';
}
const regions = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
export function countryOf(v) {
  const s = typeof v === 'string' ? v.trim().toUpperCase() : '';
  return /^[A-Z]{2}$/.test(s) && s !== 'ZZ' && regions.of(s) ? s : '';
}
/** A one-time code: digits alone, as a phone's keyboard gives them. */
export function newCode(digits = 12) {
  let s = '';
  while (s.length < digits) s += crypto.randomInt(0, 10);
  return s;
}
const codeOf = (v) => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(/[\s-]/g, '') : '');
const installOf = (v) => (typeof v === 'string' && /^[A-Za-z0-9-]{8,80}$/.test(v) ? v : undefined);

export function createAccounts({ config, control, garages, log = () => {}, now = () => Date.now(), passwords = createPasswords(), limits = {} }) {
  const limit = (o) => createLimiter({ now, ...o });
  const L = {
    /** Passwords tried: from one address and from its larger network, for one login from it (the right one begins the count anew), for one login from everywhere. */
    address: limit({ max: 50, windowMs: 15 * MIN, ...limits.address }),
    wide: limit({ max: 300, windowMs: 15 * MIN, ...limits.wide }),
    pair: limit({ max: 10, windowMs: 15 * MIN, ...limits.pair }),
    login: limit({ max: 100, windowMs: 15 * MIN, ...limits.login }),
    /** Wrong codes from one address. */
    codes: limit({ max: 10, windowMs: 10 * MIN, ...limits.codes }),
    signup: limit({ max: 5, windowMs: 60 * MIN, ...limits.signup }),
    signupAll: limit({ max: 200, windowMs: 60 * MIN, ...limits.signupAll }),
  };
  const hold = (...pairs) => {
    const wait = Math.max(0, ...pairs.map(([l, k]) => l.wait(k)));
    if (wait) throw refuse(429, 'too_many', 'too many tries, wait', { wait });
  };

  function passwordOk(v, login) {
    if (typeof v !== 'string' || v.length < 8 || v.length > 200) throw refuse(400, 'weak_password', 'a password is 8 to 200 characters');
    if (/^(.)\1+$/u.test(v) || v.toLowerCase() === login) throw refuse(400, 'weak_password', 'this password is too easy');
    return v;
  }
  function credentials(b) {
    const login = loginOf(b.login);
    if (!login) throw refuse(400, 'bad_login', 'a login is 3 to 120 letters, digits or . _ % + @ -');
    return { login, password: passwordOk(b.password, login) };
  }

  /** The person of a login and a password, or the same refusal for a login that is not there. */
  async function signIn(b, who) {
    const login = loginOf(b.login);
    const print = sha(login || 'none');
    const wide = wideOf(who);
    const pair = `${wide} ${print}`;
    const keys = [[L.address, who], [L.wide, wide], [L.pair, pair]];
    hold(...keys);
    const user = login ? control.userByLogin(login) : undefined;
    // Many wrong ones from everywhere never shut the login itself: its own phones go on as they did, a new place has a few tries.
    const wait = L.login.wait(print);
    if (wait && L.pair.count(pair) >= FEW && !(user && control.knownInstall(user.id, installOf(b.install)))) throw refuse(429, 'too_many', 'too many tries, wait', { wait });
    // (counted before the answer: many at once are no way round)
    for (const [l, k] of [...keys, [L.login, print]]) l.hit(k);
    const given = typeof b.password === 'string' && b.password.length <= 200 ? b.password : '';
    if (!(await passwords.verify(given, user?.pass))) throw refuse(401, 'wrong_login', 'wrong login or password');
    L.pair.clear(pair);
    return user;
  }
  /** Asked in the same breath as he is let in: the password may have been changed while this one was being counted. */
  function sure(user) {
    if (control.user(user.id)?.pass !== user.pass) throw refuse(401, 'wrong_login', 'wrong login or password');
  }

  /** The person a garage is made or joined by: a new login, or one that is there already — by its password. */
  async function personOf(b, who) {
    const { login, password } = credentials(b);
    if (control.userByLogin(login)) {
      try {
        return { user: await signIn(b, who) };
      } catch (e) {
        throw e.body?.code === 'wrong_login' ? refuse(409, 'login_taken', 'this login is taken') : e;
      }
    }
    const name = line(b.name, 80);
    if (!name) throw refuse(400, 'bad_name', 'a person’s name');
    return { login, name, pass: await passwords.hash(password) };
  }
  /** …written down (inside a transaction: the login may have been taken while the password was counted). */
  function keepPerson(p) {
    if (p.user) {
      sure(p.user);
      return p.user.id;
    }
    if (control.userByLogin(p.login)) throw refuse(409, 'login_taken', 'this login is taken');
    return control.addUser(p);
  }

  /* ---------- Devices ---------- */

  function cutDevice(garage, id) {
    control.revokeDevice(id);
    try {
      garages.peek(garage)?.cut(id);
    } catch (e) {
      // (it is cut off already: the front asks the control base; the garage's own list is put right when it is opened)
      log(`cut: ${e.message}`);
    }
  }

  /**
   * A device of a person's in a garage: its key, and all that `/api/pair` has always answered. The same app again — the same device
   * (`rejoined`); the same app under another person or another role is another device, and the one before is cut off.
   */
  function issue({ garage, user, role, name, install }) {
    const g = garages.get(garage);
    const app = installOf(install);
    const mine = app && sha(`${garage} ${app}`);
    if (mine) for (const d of control.devicesByInstall(garage, mine)) if (d.user !== user || d.role !== role) cutDevice(garage, d.id);
    const d = g.store.addDevice(line(name, 80) || 'device', app && sha(`${garage} ${user} ${role} ${app}`));
    try {
      control.tx(() => {
        for (const old of d.was) control.revokeDevice(old);
        control.addDevice({ id: d.id, tokenHash: sha(d.token), garage, user, role, install: mine });
        control.note('device_added', { garage, user, target: d.id });
      });
    } catch (e) {
      g.cut(d.id);
      throw e;
    }
    for (const old of d.was) g.cut(old);
    const { store } = g.viewOf(role, user);
    return { token: d.token, deviceId: d.id, mediaKey: store.mediaKey(d.id), rejoined: d.rejoined, main: store.mainDevice(), role, ...store.counts() };
  }

  /* ---------- Codes ---------- */

  function invited(raw, who) {
    hold([L.codes, who]);
    const code = codeOf(raw);
    const row = /^\d{10,20}$/.test(code) ? control.invite(sha(code)) : undefined;
    if (!row) {
      L.codes.hit(who);
      throw refuse(403, 'wrong_code', 'wrong or expired code');
    }
    return row;
  }
  const spend = (row) => {
    if (!control.useInvite(row.hash)) throw refuse(403, 'wrong_code', 'wrong or expired code');
  };
  const active = (garage) => {
    if (control.garage(garage)?.state !== 'active') throw refuse(403, 'suspended', 'the garage is suspended');
  };

  function makeCode({ garage, kind, user, role, name, by, ttl = CODE_TTL, digits = 12 }) {
    const code = newCode(digits);
    const until = now() + ttl;
    control.addInvite({ hash: sha(code), kind, garage, user, role, name, by, until });
    // (`minutes` — to be said: the phone's own clock and time zone may be any)
    return { code, until: new Date(until).toISOString(), minutes: Math.round(ttl / MIN) };
  }

  const userView = (id) => {
    const u = control.user(id);
    return { id: u.id, name: u.name, ...(u.login ? { login: u.login } : {}) };
  };
  const garageView = (id) => {
    const { id: _id, name, country, state } = control.garage(id);
    return { id, name, country, state };
  };
  const me = (a) => ({ user: userView(a.user), garage: garageView(a.garage), role: a.role, device: a.device });
  const entered = (d, garage, user) => ({ ...d, user: userView(user), garage: garageView(garage) });

  /** A garage and its first owner, all of it or nothing. */
  function makeGarage({ name, country, person }) {
    const made = control.tx(() => {
      const garage = control.addGarage(name, country);
      const user = person ? keepPerson(person) : undefined;
      if (user) control.addMember(garage, user, 'owner');
      control.note('garage_made', { garage, user });
      return { garage, user };
    });
    if (!person) return made;
    try {
      garages.get(made.garage);
    } catch (e) {
      control.tx(() => {
        control.dropGarage(made.garage);
        if (!person.user) control.dropUser(made.user);
      });
      throw e;
    }
    return made;
  }

  /** The garage he has just made by these very words: asked again, it is not made twice. */
  function sameGarage(user, { name, country }) {
    sure(user);
    const g = control.garagesOf(user.id).find((x) => x.role === 'owner' && x.state === 'active' && x.name === name && x.country === country && now() - Date.parse(control.garage(x.id).createdAt) < SAME_GARAGE);
    return g && { garage: g.id, user: user.id };
  }

  const garageWords = (b) => {
    const name = line(b.garageName, 120);
    const country = countryOf(b.country);
    if (!name) throw refuse(400, 'bad_garage', 'the garage’s name');
    if (!country) throw refuse(400, 'bad_country', 'a country by its two letters (ISO 3166-1)');
    return { name, country };
  };

  /** What a role or a membership changed of a person leaves: no key and no code of before. */
  function cutPerson(garage, user) {
    control.dropInvites(garage, user);
    for (const d of control.devicesOf(garage)) if (d.user === user) cutDevice(garage, d.id);
  }

  const open = {
    /** A garage of one's own, its first owner and this device. */
    async register(b, { who }) {
      if (config.signup !== 'open') throw refuse(403, 'signup_off', 'new garages are not taken here');
      const from = wideOf(who);
      hold([L.signup, from], [L.signupAll, 'all']);
      const words = garageWords(b);
      // (counted before the password is: it is the costly part)
      L.signup.hit(from);
      L.signupAll.hit('all');
      const person = await personOf(b, who);
      const had = person.user && sameGarage(person.user, words);
      const { garage, user } = had ?? makeGarage({ ...words, person });
      if (!had) log(`a garage made: ${garage.slice(0, 9)}`);
      // (`made: false` — the one he made a moment ago: what is in it stays, the app sends nothing starter over it)
      return { ...entered(issue({ garage, user, role: 'owner', name: b.device, install: b.install }), garage, user), made: !had };
    },

    async login(b, { who }) {
      const user = await signIn(b, who);
      sure(user);
      const list = control.garagesOf(user.id);
      if (!list.length) throw refuse(403, 'no_garage', 'no garage');
      const wanted = b.garage === undefined || b.garage === null ? (list.length === 1 ? list[0] : undefined) : list.find((g) => g.id === b.garage);
      if (!wanted) {
        // (a garage that is not his, or is not at all — the same word)
        if (b.garage !== undefined && b.garage !== null) throw refuse(403, 'no_garage', 'no such garage of yours');
        return { choose: list.map((g) => ({ id: g.id, name: g.name, role: g.role })) };
      }
      return entered(issue({ garage: wanted.id, user: user.id, role: wanted.role, name: b.device, install: b.install }), wanted.id, user.id);
    },

    /** What a code is for, before it is used: a new person of this garage — he gives his name and a login (`join`) — or one more device of somebody's. */
    async code(b, { who }) {
      const row = invited(b.code, who);
      return { kind: row.kind, ...(row.kind === 'member' ? { role: row.role } : {}), garage: control.garage(row.garage_id).name };
    },

    /** Asked in by a code: with a login of one's own, a new one or the one he has in another garage. */
    async join(b, { who }) {
      const row = invited(b.code, who);
      if (row.kind !== 'member') throw refuse(403, 'wrong_code', 'wrong or expired code');
      active(row.garage_id);
      garages.get(row.garage_id);
      const person = await personOf(b, who);
      const user = control.tx(() => {
        active(row.garage_id);
        const id = keepPerson(person);
        if (control.roleOf(row.garage_id, id)) throw refuse(409, 'already_member', 'in this garage already');
        spend(row);
        control.addMember(row.garage_id, id, row.role);
        control.note('member_joined', { garage: row.garage_id, user: id, target: row.role });
        return id;
      });
      return entered(issue({ garage: row.garage_id, user, role: row.role, name: b.device, install: b.install }), row.garage_id, user);
    },
  };

  const mine = {
    me: { method: 'GET', run: (_b, a) => ({ ...me(a), garages: control.garagesOf(a.user).map((g) => ({ id: g.id, name: g.name, role: g.role })) }) },

    members: {
      method: 'GET',
      run(_b, a) {
        if (!maySeeMembers(a.role)) throw refuse(403, 'forbidden');
        const count = new Map();
        for (const d of control.devicesOf(a.garage)) count.set(d.user, (count.get(d.user) ?? 0) + 1);
        return { members: control.members(a.garage).map((m) => ({ id: m.id, name: m.name, role: m.role, since: m.since, devices: count.get(m.id) ?? 0, ...(m.id === a.user ? { you: true } : {}), ...(a.role === 'owner' && m.login ? { login: m.login } : {}) })) };
      },
    },

    /** A one-time code for a new person of this role. */
    invite: {
      writes: true,
      run(b, a) {
        if (!isRole(b.role)) throw refuse(400, 'bad_role', 'owner, admin or mechanic');
        if (!mayInvite(a.role, b.role)) throw refuse(403, 'forbidden');
        if (control.openInvites(a.garage) >= OPEN_INVITES) throw refuse(429, 'too_many', 'too many codes wait to be used', { wait: 900 });
        const r = makeCode({ garage: a.garage, kind: 'member', role: b.role, name: line(b.name, 80) || null, by: a.user });
        control.note('invited', { garage: a.garage, user: a.user, target: b.role });
        return { ...r, role: b.role };
      },
    },

    /** A one-time code for one more device of his own. */
    'device-code': {
      writes: true,
      run(_b, a) {
        // (one at a time: the code made before is worth nothing)
        control.dropDeviceCodes(a.garage, a.user);
        return makeCode({ garage: a.garage, kind: 'device', user: a.user, by: a.user });
      },
    },

    /** Another role: his devices are cut off and sign in anew — what a device holds always answers to its role. */
    'members/role': {
      writes: true,
      run(b, a) {
        if (!mayChangeRole(a.role)) throw refuse(403, 'forbidden');
        if (!isRole(b.role)) throw refuse(400, 'bad_role', 'owner, admin or mechanic');
        const user = String(b.user ?? '');
        const changed = control.tx(() => {
          const was = control.roleOf(a.garage, user);
          if (!was) throw refuse(404, 'no_member', 'no such person here');
          if (was === b.role) return false;
          if (was === 'owner' && control.owners(a.garage) < 2) throw refuse(409, 'last_owner', 'the garage’s last owner');
          control.setRole(a.garage, user, b.role);
          control.note('role_changed', { garage: a.garage, user: a.user, target: `${user} ${was}>${b.role}` });
          return true;
        });
        if (changed) cutPerson(a.garage, user);
        return { user, role: b.role, changed };
      },
    },

    /** A person let go (or leaving): every device of his is cut off at once. */
    'members/revoke': {
      run(b, a) {
        const user = String(b.user ?? '');
        control.tx(() => {
          const role = control.roleOf(a.garage, user);
          // (whom he may not see, he is not told of)
          if (!role || (!maySeeMembers(a.role) && user !== a.user)) throw refuse(404, 'no_member', 'no such person here');
          if (!mayRemove(a.role, role, user === a.user)) throw refuse(403, 'forbidden');
          if (role === 'owner' && control.owners(a.garage) < 2) throw refuse(409, 'last_owner', 'the garage’s last owner');
          control.dropMember(a.garage, user);
          control.note('member_revoked', { garage: a.garage, user: a.user, target: user });
        });
        cutPerson(a.garage, user);
        return { user };
      },
    },

    devices: {
      method: 'GET',
      run(_b, a) {
        const names = new Map(garages.get(a.garage).store.devices().map((d) => [d.id, d]));
        return {
          devices: control
            .devicesOf(a.garage)
            .filter((d) => mayCutDevice(a.role, d.role, d.user === a.user))
            .map((d) => ({ id: d.id, user: d.user, name: names.get(d.id)?.name ?? '', since: d.since, lastSeen: names.get(d.id)?.last_seen ?? null, ...(d.id === a.device.id ? { this: true } : {}) })),
        };
      },
    },

    'devices/revoke': {
      run(b, a) {
        const d = control.device(String(b.device ?? ''));
        if (!d || d.garage !== a.garage || !mayCutDevice(a.role, d.role, d.user === a.user)) throw refuse(404, 'no_device', 'no such device');
        cutDevice(a.garage, d.id);
        control.note('device_revoked', { garage: a.garage, user: a.user, target: d.id });
        return { device: d.id };
      },
    },

    /**
     * The password changed: every other device of the person is cut off, in every garage of his. One who came by a code and has no login
     * yet gives himself one here (`login`, `password`).
     */
    password: {
      async run(b, a, { who, still }) {
        const user = control.user(a.user);
        if (user.login) {
          const key = `${who} ${a.user}`;
          hold([L.pair, key]);
          L.pair.hit(key);
          const fresh = passwordOk(b.password, user.login);
          if (!(await passwords.verify(typeof b.old === 'string' ? b.old : '', user.pass))) throw refuse(403, 'wrong_password', 'the old password is wrong');
          L.pair.clear(key);
          const pass = await passwords.hash(fresh);
          // (let go, cut off or changed by another device of his while it was counted)
          still();
          if (control.user(a.user).pass !== user.pass) throw refuse(403, 'wrong_password', 'the old password is wrong');
          control.setPass(pass, user.id);
        } else {
          const { login, password } = credentials(b);
          const pass = await passwords.hash(password);
          still();
          control.tx(() => {
            if (control.userByLogin(login)) throw refuse(409, 'login_taken', 'this login is taken');
            if (!control.setLogin(login, pass, user.id)) throw refuse(409, 'has_login', 'there is a login already');
          });
        }
        control.note('password_changed', { garage: a.garage, user: a.user });
        for (const g of control.garagesOf(a.user)) control.dropInvites(g.id, a.user);
        for (const d of control.devicesOfUser(a.user)) if (d.id !== a.device.id) cutDevice(d.garage, d.id);
        return {};
      },
    },

    logout: {
      run(_b, a) {
        cutDevice(a.garage, a.device.id);
        return {};
      },
    },
  };

  return {
    /** Signed in by nothing yet. */
    open,
    /** By a device's key. */
    mine,

    /**
     * A device by a one-time code alone, as the app has always been connected (`/api/pair`): one more device of the person who made the
     * code, or a new person of the code's role — with no login until he makes himself one (`password`).
     */
    pair(b, { who }) {
      const row = invited(b.code, who);
      const garage = row.garage_id;
      if (row.kind === 'member') active(garage);
      garages.get(garage);
      const { user, role } = control.tx(() => {
        spend(row);
        if (row.kind === 'device') {
          const has = control.roleOf(garage, row.user_id);
          if (!has) throw refuse(403, 'wrong_code', 'wrong or expired code');
          return { user: row.user_id, role: has };
        }
        const id = control.addUser({ name: row.name || line(b.name, 80) || row.role });
        control.addMember(garage, id, row.role);
        control.note('member_joined', { garage, user: id, target: row.role });
        return { user: id, role: row.role };
      });
      return issue({ garage, user, role, name: b.name, install: b.install });
    },

    cutDevice,
    /** For the command line (cli.mjs): a garage with no owner yet, and a code for him. */
    newGarage(b) {
      return makeGarage(garageWords(b)).garage;
    },
    /** …for one more owner; `user` — an owner there is already: one more device of his, or the same one signed in again. */
    ownerCode: (garage, ttl, user) => makeCode({ garage, ...(user ? { kind: 'device', user } : { kind: 'member', role: 'owner' }), ttl, digits: 16 }),
  };
}
