/* «Владелец, клиент, документы»: node cap-extra.cjs begin|money|bills|month | client | clientpc | docs [names…] */
const [, , what, ...rest] = process.argv;
const run = { begin: './cap-extra-owner.cjs', money: './cap-extra-owner.cjs', ops: './cap-extra-owner.cjs', bills: './cap-extra-owner.cjs', month: './cap-extra-owner.cjs', client: './cap-extra-client.cjs', docs: './cap-extra-docs.cjs' }[what];
if (!run) throw new Error('part?');
require(run)(what, rest).catch((e) => { console.error(e); process.exit(1); });
