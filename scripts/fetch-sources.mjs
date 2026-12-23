// Clones the MEDUSA repositories listed in sources.json into sources/.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const list = JSON.parse(readFileSync(new URL('sources.json', root), 'utf8'));
const folder = new URL('sources/', root);
rmSync(folder, { recursive: true, force: true });
mkdirSync(folder);

for (const [name, { url, ref }] of Object.entries(list)) {
  const path = fileURLToPath(new URL(name, folder));
  execFileSync('git', ['clone', '--quiet', '--depth', '1', '--branch', ref, url, path], { stdio: 'inherit' });
  const commit = execFileSync('git', ['-C', path, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
  console.log(`${name}: ${ref} at ${commit}`);
}
