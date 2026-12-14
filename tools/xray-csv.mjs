// Writes an Xray import CSV from one or more stories' test-design.json.
//   npm run xray-csv -- projects/<id>/stories/<KEY> [more story folders] [--out file.csv] [--only provided|designed] [--excel]
// One story: <KEY>.csv in that story folder. Several: Xray-Test-Cases.csv in the project folder.
// --only provided = the test cases that came with the story; --only designed = the ones written in test design.
// --excel adds a UTF-8 byte order mark so Excel shows quotes and dashes correctly (Xray needs no BOM).
import fs from 'node:fs';
import path from 'node:path';
import { buildXrayCsv } from './lib/xray-csv.mjs';

const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const value = (f) => (args.includes(f) ? args[args.indexOf(f) + 1] : undefined);
const valued = new Set(['--out', '--only'].filter(flag).map((f) => args.indexOf(f) + 1));
const dirs = args.filter((a, i) => !a.startsWith('--') && !valued.has(i));
const only = value('--only');
if (!dirs.length || (only && !['provided', 'designed'].includes(only))) {
  console.error('Usage: npm run xray-csv -- projects/<id>/stories/<KEY> [...] [--out file.csv] [--only provided|designed] [--excel]');
  process.exit(1);
}

const stories = dirs.map((d) => {
  const file = path.join(d, 'test-design.json');
  if (!fs.existsSync(file)) { console.error(`No test-design.json in ${d}`); process.exit(1); }
  return { key: path.basename(path.resolve(d)), cases: JSON.parse(fs.readFileSync(file, 'utf8')).cases || [] };
});
const { csv, count, problems } = buildXrayCsv(stories, { only });
const suffix = only === 'provided' ? '_Provided' : only === 'designed' ? '_Designed' : '';
const out = value('--out')
  || (stories.length === 1 ? path.join(dirs[0], `${stories[0].key}${suffix}.csv`) : path.join(dirs[0], '..', '..', `Xray-Test-Cases${suffix}.csv`));
fs.writeFileSync(out, (flag('--excel') ? '﻿' : '') + csv, 'utf8');
console.log(`Written: ${out} (${count} test case${count === 1 ? '' : 's'})`);
for (const p of problems) console.log(`  check: ${p}`);
