// Copies dist/ to deploy/plugins/<name>/ (Workers serve files by full path) and moves its
// _headers to deploy/_headers with every path prefixed. Run after `npm run build`.
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const { name } = JSON.parse(readFileSync('package.json', 'utf8'));
const prefix = `/plugins/${name}`;
const target = `deploy${prefix}`;

rmSync('deploy', { recursive: true, force: true });
cpSync('dist', target, { recursive: true });
if (existsSync(`${target}/_headers`)) {
  writeFileSync('deploy/_headers', readFileSync(`${target}/_headers`, 'utf8').replace(/^\//gm, `${prefix}/`));
  rmSync(`${target}/_headers`);
}
console.log(`staged ${target}`);
