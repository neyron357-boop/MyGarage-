// Read only. Run after git fetch origin in an isolated, clean checkout.
import { execFileSync } from 'node:child_process';
const git = (...args) => execFileSync('git', args, {encoding:'utf8', maxBuffer: 16*1024*1024}).trim();
const branch = 'claude/production';
const fail = message => { console.error(message); process.exit(1); };
const valid = /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)neyron357-boop\/MyGarage-(?:\.git)?\/?$/i;
for (const args of [[], ['--push']]) {
  if (!valid.test(git('remote','get-url',...args,'origin'))) fail('Verify origin and its push URL manually.');
}
if (git('branch','--show-current') !== branch) fail('Wrong branch. Work only in an isolated checkout of '+branch);
if (git('status','--porcelain')) fail('Uncommitted changes. Leave this checkout untouched.');
const sha = name => git('rev-parse','--verify',name+'^{commit}');
const target = sha('refs/remotes/origin/'+branch);
if (sha('HEAD') !== target) fail('Candidate differs from remote. Review and reconcile before proceeding.');
const source = sha('refs/remotes/origin/main');
const base = git('merge-base',target,source);
const changed = tip => git('diff','--name-only','--no-renames','-z',base,tip).split('\0').filter(Boolean);
const ours = new Set(changed(target));
const files = changed(source);
console.log(JSON.stringify({branch,target,source,base,pendingCommits:Number(git('rev-list','--count',target+'..'+source)),files,
  reviewBoth:files.filter(f=>ours.has(f)),
  reviewFirst:files.filter(f=>/(^|\/)(\.github|\.claude|\.env|scripts|migrations|AGENTS\.md|CLAUDE\.md|package(-lock)?\.json|settings\.ts|seed\.ts|.*\.swift)/i.test(f))
},null,2));
