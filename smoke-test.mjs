import { spawn } from 'node:child_process';

const child = spawn(process.execPath, ['dist/index.js'], {
  stdio: ['pipe', 'pipe', 'inherit'],
  env: { ...process.env, CLOCKIFY_API_KEY: 'smoke-test-key' },
});

let buffer = '';
const responses = [];
child.stdout.on('data', (chunk) => {
  buffer += chunk.toString();
  let idx;
  while ((idx = buffer.indexOf('\n')) !== -1) {
    const line = buffer.slice(0, idx).trim();
    buffer = buffer.slice(idx + 1);
    if (line) responses.push(JSON.parse(line));
  }
});

function send(msg) {
  child.stdin.write(JSON.stringify(msg) + '\n');
}

send({
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: {
    protocolVersion: '2024-11-05',
    capabilities: {},
    clientInfo: { name: 'smoke-test', version: '1.0.0' },
  },
});

setTimeout(() => {
  send({ jsonrpc: '2.0', method: 'notifications/initialized' });
  send({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
}, 300);

setTimeout(() => {
  const toolsResponse = responses.find((r) => r.id === 2);
  if (!toolsResponse) {
    console.error('FAIL: no tools/list response. Got:', JSON.stringify(responses));
    process.exit(1);
  }
  const names = toolsResponse.result.tools.map((t) => t.name);
  console.log('Tools:', names.join(', '));
  const expected = [
    'get_current_user',
    'list_users',
    'list_user_groups',
    'list_clients',
    'upsert_client',
    'delete_client',
    'list_projects',
    'upsert_project',
    'delete_project',
    'list_tags',
    'upsert_tag',
    'delete_tag',
    'list_tasks',
    'upsert_task',
    'delete_task',
    'log_time',
    'get_time_entry',
    'update_time_entry',
    'list_time_entries',
    'delete_time_entry',
  ];
  const missing = expected.filter((n) => !names.includes(n));
  if (missing.length) {
    console.error('FAIL: missing tools:', missing.join(', '));
    process.exit(1);
  }
  console.log(`PASS: all ${expected.length} tools registered`);
  child.kill();
  process.exit(0);
}, 1200);
