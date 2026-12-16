import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

let commit;
try {
  commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
} catch {
  commit = process.env.WORKERS_CI_COMMIT_SHA || process.env.GITHUB_SHA || '';
}
if (/^[0-9a-f]{40}$/.test(commit)) writeFileSync('dist/deploy-commit.txt', commit + '\n');
