// Credentials in the workspace .env. The app can report which secrets are set and write new values,
// but never returns a value to the browser.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, HttpError } from './workspace.mjs';

const ENV_FILE = path.join(ROOT, '.env');
const NAME = /^[A-Z0-9_]{1,80}$/;

const readLines = () => { try { return fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/); } catch { return []; } };
const parse = () => {
  const map = new Map();
  for (const line of readLines()) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) map.set(m[1], m[2]);
  }
  return map;
};

export const envFileExists = () => fs.existsSync(ENV_FILE);

// True when text contains any credential value from .env (used to stop credentials being typed anywhere).
export const containsSecret = (text) => {
  const t = String(text || '');
  if (!t) return false;
  for (const v of parse().values()) if (v && v.length >= 6 && t.includes(v)) return true;
  return false;
};

// For each portal: whether its user and password secrets have values.
export const secretStatus = (project) => {
  const values = parse();
  const prefix = project.secretsPrefix || '';
  return (project.portals || []).map((p) => ({
    portal: p.id,
    name: p.name,
    user: { name: `${prefix}${p.login?.userSecret}`, set: !!values.get(`${prefix}${p.login?.userSecret}`) },
    pass: { name: `${prefix}${p.login?.passSecret}`, set: !!values.get(`${prefix}${p.login?.passSecret}`) },
  }));
};

// Only names that belong to the given project (its prefix) can be written.
export const setSecrets = (project, entries) => {
  const prefix = project.secretsPrefix || '';
  const lines = readLines();
  for (const [name, value] of Object.entries(entries || {})) {
    if (!NAME.test(name) || !name.startsWith(prefix)) throw new HttpError(400, `Not a secret of this project: ${name}`);
    const v = String(value ?? '');
    if (/[\r\n]/.test(v)) throw new HttpError(400, 'Values cannot contain line breaks');
    if (!v) continue;
    const i = lines.findIndex((l) => l.startsWith(`${name}=`));
    if (i >= 0) lines[i] = `${name}=${v}`;
    else {
      while (lines.length && lines[lines.length - 1] === '') lines.pop();
      lines.push(`${name}=${v}`);
    }
  }
  fs.writeFileSync(ENV_FILE, lines.join('\n').replace(/\n*$/, '\n'));
};
