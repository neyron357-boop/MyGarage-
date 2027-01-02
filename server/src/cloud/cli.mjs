import { createAccounts } from './accounts.mjs';
import { dataDirOf } from './config.mjs';
import { GARAGE_ID, lockDataDir, openControl } from './control.mjs';
import { restoreControl, restoreGarage } from './restore.mjs';

/*
 * The commercial server's command line — for whoever runs it, on its own computer (beside the running server too):
 *
 *   node src/cloud/cli.mjs create-garage --name "Example Auto" --country KZ [--hours 24]   a garage and its owner's one-time code
 *   node src/cloud/cli.mjs owner-code <garage> [--hours 24] [--user <id>] [--new]           a code for its owner: his next phone, or the same
 *                                                                                           one signed in again; --new — for one more owner
 *   node src/cloud/cli.mjs list                                                             the garages
 *   node src/cloud/cli.mjs suspend <garage> | resume <garage>                               only reading | everything again
 *   node src/cloud/cli.mjs journal <garage>                                                 what was done, by ids
 * With the server stopped:
 *   node src/cloud/cli.mjs restore <garage> [--day 2027-01-31]                              its base from a daily copy (the last one)
 *   node src/cloud/cli.mjs restore-control [--day 2027-01-31]                               the control base from a daily copy
 */

const args = process.argv.slice(2);
const option = (name) => {
  const i = args.indexOf(`--${name}`);
  return i < 0 ? undefined : args[i + 1];
};
const say = (s) => process.stdout.write(`${s}\n`);

/** Not beside a running server: it holds the bases open. */
function alone(dataDir, fn) {
  const unlock = lockDataDir(dataDir);
  try {
    return fn();
  } finally {
    unlock();
  }
}

function restoredControl(dataDir) {
  const r = alone(dataDir, () => restoreControl({ dataDir, day: option('day') }));
  say(`the control base: from ${r.copy}, ${r.garages} garages`);
}

function others(dataDir) {
  const control = openControl(dataDir);
  try {
    const accounts = createAccounts({ config: { signup: 'off' }, control, garages: { get() {}, peek() {} } });
    const garageOf = (id) => {
      if (!GARAGE_ID.test(String(id)) || !control.garage(id)) throw new Error('no such garage');
      return id;
    };
    const hours = Number(option('hours') ?? 24);
    if (!(hours > 0 && hours <= 24 * 7)) throw new Error('--hours: up to 168');
    /** Whose next phone it is for; nobody's — one more owner. */
    const ownerOf = (id) => {
      const owners = control.members(id).filter((m) => m.role === 'owner');
      if (args.includes('--new') || !owners.length) return undefined;
      const user = option('user');
      if (user) {
        if (!owners.some((m) => m.id === user)) throw new Error('no such owner here');
        return user;
      }
      if (owners.length > 1) throw new Error(`several owners, say whose code it is: --user ${owners.map((m) => m.id).join(' | ')} (or --new)`);
      return owners[0].id;
    };
    const code = (id) => {
      const user = ownerOf(id);
      const r = accounts.ownerCode(id, hours * 3_600_000, user);
      control.note('owner_code', { garage: id, target: user ?? 'new' });
      say(`garage: ${id}`);
      say(`owner code (once, until ${r.until}): ${r.code.replace(/(\d{4})(?=\d)/g, '$1 ')}`);
    };
    const [command, id] = args;
    if (command === 'create-garage') code(accounts.newGarage({ garageName: option('name'), country: option('country') }));
    else if (command === 'owner-code') code(garageOf(id));
    else if (command === 'restore') {
      const r = alone(dataDir, () => restoreGarage({ dataDir, control, id: garageOf(id), day: option('day') }));
      say(`${id}: from ${r.copy}, ${r.records} records, ${r.files} later files found again`);
    } else if (command === 'list') for (const g of control.garages()) say([g.id, g.state, g.country, g.createdAt.slice(0, 10), g.name].join('  '));
    else if (command === 'suspend' || command === 'resume') {
      const state = command === 'suspend' ? 'suspended' : 'active';
      control.setState(state, garageOf(id));
      control.note(state, { garage: id });
      say(`${id}: ${state}`);
    } else if (command === 'journal') for (const r of control.journal(garageOf(id))) say([r.at, r.act, r.user ?? '-', r.target ?? ''].join('  '));
    else throw new Error('create-garage | owner-code | restore | restore-control | list | suspend | resume | journal');
  } finally {
    control.close();
  }
}

try {
  const dataDir = dataDirOf();
  if (args[0] === 'restore-control') restoredControl(dataDir);
  else others(dataDir);
} catch (e) {
  process.stderr.write(`${e.message}\n`);
  process.exitCode = 1;
}
