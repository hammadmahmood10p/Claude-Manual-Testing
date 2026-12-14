// Wording check for generated story files: nothing produced for the team may mention Claude/AI/bots.
import fs from 'node:fs';
import path from 'node:path';

const BANNED = [/\bclaude\b/i, /\banthropic\b/i, /\bAI\b/, /\bA\.I\.\b/, /\bchat ?gpt\b/i, /\bbot\b/i, /\bautomation\b/i, /\bLLM\b/];
const FILES = ['story.md', 'test-design.json', 'bugs.md'];

export function findBanned(text) {
  const hits = new Set();
  for (const re of BANNED) { const m = String(text).match(re); if (m) hits.add(m[0]); }
  return [...hits];
}

// Returns e.g. ['test-design.json: "AI"'] for each story file that contains a banned word.
export function scanBannedWords(storyDir) {
  const out = [];
  for (const f of FILES) {
    let text = '';
    try { text = fs.readFileSync(path.join(storyDir, f), 'utf8'); } catch { continue; }
    text = text.replace(/<!--[\s\S]*?-->/g, '');
    const hits = findBanned(text);
    if (hits.length) out.push(`${f} mentions ${hits.map((h) => `“${h}”`).join(', ')}`);
  }
  return out;
}
