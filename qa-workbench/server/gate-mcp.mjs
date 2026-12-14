// Stdio MCP server started by Claude Code for each test run (never run by hand). It forwards to the
// QA Workbench server:
//   approve   - the --permission-prompt-tool: every browser action passes through the app's gate
//   progress  - "now on test case X" / "finished X" for the live progress list
//   ask_user  - a Needs-you card; blocks until the tester answers in the app
//   save_evidence - mobile runs: copy a saved screenshot or downloaded GIF into the run folder
// Talks to http://127.0.0.1:<port> with the per-run token from the environment.
import http from 'node:http';
import readline from 'node:readline';

const { WORKBENCH_PORT, WORKBENCH_RUN, WORKBENCH_TOKEN } = process.env;

const call = (method, path, body) => new Promise((resolve, reject) => {
  const data = body ? JSON.stringify(body) : '';
  const req = http.request({
    host: '127.0.0.1', port: Number(WORKBENCH_PORT), path, method,
    headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data), 'x-qa-workbench': '1', 'x-run-token': WORKBENCH_TOKEN },
  }, (res) => {
    let buf = '';
    res.on('data', (d) => { buf += d; });
    res.on('end', () => { try { resolve(JSON.parse(buf)); } catch { reject(new Error(`Bad response (${res.statusCode})`)); } });
  });
  req.on('error', reject);
  req.end(data);
});

// Create a gate, then long-poll until the app decides (approvals can wait as long as the tester needs).
const gate = async (kind, payload) => {
  const base = `/api/internal/runs/${encodeURIComponent(WORKBENCH_RUN)}/gates`;
  let r = await call('POST', base, { kind, ...payload });
  while (r.pending) {
    try { r = await call('GET', `${base}/${r.id}`); } catch { await new Promise((res) => setTimeout(res, 1000)); r = { pending: true, id: r.id }; }
  }
  return r;
};

const TOOLS = [
  {
    name: 'approve',
    description: 'Permission check for tool calls (used by the app).',
    inputSchema: { type: 'object', properties: { tool_name: { type: 'string' }, input: { type: 'object' }, tool_use_id: { type: 'string' } }, required: ['tool_name', 'input'] },
  },
  {
    name: 'progress',
    description: 'Tell the tester which test case you are on. Call with status "started" before a case and "finished" (with the result status) right after writing its result to results.json.',
    inputSchema: {
      type: 'object',
      properties: {
        caseId: { type: 'string' },
        status: { type: 'string', enum: ['started', 'finished'] },
        result: { type: 'string', enum: ['Passed', 'Failed', 'Blocked', 'Not Executed'] },
        note: { type: 'string', description: 'One short line, e.g. what was verified or why it failed' },
      },
      required: ['caseId', 'status'],
    },
  },
  {
    name: 'ask_user',
    description: 'Ask the tester a question and wait for the answer. Use when blocked: session expired / login fails, a step is ambiguous, test data is missing, or the app behaves unexpectedly and you need a decision. Offer short options when possible.',
    inputSchema: {
      type: 'object',
      properties: { question: { type: 'string' }, options: { type: 'array', items: { type: 'string' } } },
      required: ['question'],
    },
  },
  {
    name: 'save_evidence',
    description: 'Mobile runs: copy evidence into the run folder. source = the exact "saved to" path from a screenshot/zoom taken with save_to_disk: true, or "<caseId>.gif" for a GIF you exported with gif_creator. name = the file name to keep (e.g. "TC-01-03-saved-shift.jpg"). Returns the path to use in results.json.',
    inputSchema: {
      type: 'object',
      properties: { source: { type: 'string' }, name: { type: 'string' }, caption: { type: 'string' } },
      required: ['source', 'name'],
    },
  },
];

const send = (m) => process.stdout.write(JSON.stringify(m) + '\n');
const text = (id, value) => send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }] } });

readline.createInterface({ input: process.stdin }).on('line', async (line) => {
  let m; try { m = JSON.parse(line); } catch { return; }
  if (m.method === 'initialize') {
    return send({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: m.params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'workbench', version: '1.0.0' } } });
  }
  if (m.method === 'tools/list') return send({ jsonrpc: '2.0', id: m.id, result: { tools: TOOLS } });
  if (m.method === 'tools/call') {
    const { name, arguments: args = {} } = m.params || {};
    try {
      if (name === 'approve') {
        const r = await gate('tool', { tool: args.tool_name, input: args.input || {} });
        return text(m.id, r.allow ? { behavior: 'allow', updatedInput: r.input || args.input } : { behavior: 'deny', message: r.message || 'Denied by the tester.' });
      }
      if (name === 'progress') {
        await call('POST', `/api/internal/runs/${encodeURIComponent(WORKBENCH_RUN)}/progress`, args);
        return text(m.id, 'ok');
      }
      if (name === 'save_evidence') {
        const r = await call('POST', `/api/internal/runs/${encodeURIComponent(WORKBENCH_RUN)}/evidence`, args);
        return text(m.id, r.error ? `Not saved: ${r.error}` : r);
      }
      if (name === 'ask_user') {
        const r = await gate('question', { question: String(args.question || ''), options: Array.isArray(args.options) ? args.options.map(String).slice(0, 6) : [] });
        return text(m.id, `The tester answered: ${r.answer || '(no answer)'}`);
      }
      return send({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: `Unknown tool ${name}` } });
    } catch (e) {
      if (name === 'approve') return text(m.id, { behavior: 'deny', message: `The app could not be reached: ${e.message}` });
      return text(m.id, `The app could not be reached: ${e.message}`);
    }
  }
  if (m.id !== undefined) send({ jsonrpc: '2.0', id: m.id, result: {} });
});
