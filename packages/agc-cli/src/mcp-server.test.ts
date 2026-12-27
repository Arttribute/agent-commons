import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handle, tools } from './mcp-server.js';

const list = tools(process.cwd());
const ask = (method: string, params?: unknown, id: number | undefined = 1) => handle({ jsonrpc: '2.0', id, method, params }, list, '1.2.3') as Promise<any>;

test('agrees on a version the client knows', async () => {
  assert.equal((await ask('initialize', { protocolVersion: '2025-03-26' })).result.protocolVersion, '2025-03-26');
  assert.equal((await ask('initialize', { protocolVersion: '1999-01-01' })).result.protocolVersion, '2025-11-25');
});
test('stays quiet for notifications', async () => {
  assert.equal(await handle({ jsonrpc: '2.0', method: 'notifications/initialized' }, list, '1'), undefined);
});
test('every tool describes itself and its input', async () => {
  const { tools: shown } = (await ask('tools/list')).result;
  assert.equal(new Set(shown.map((tool: any) => tool.name)).size, shown.length);
  for (const tool of shown) {
    assert.match(tool.name, /^[a-z_]{3,40}$/);
    assert.ok(tool.description.length > 20, tool.name);
    for (const name of tool.inputSchema.required ?? []) assert.ok(tool.inputSchema.properties[name], `${tool.name} ${name}`);
  }
  // Creating a key must never be waved through as harmless.
  assert.equal(shown.find((tool: any) => tool.name === 'create_api_key').annotations.readOnlyHint, false);
});
test('a bad call is an answer the agent can act on', async () => {
  const missing = (await ask('tools/call', { name: 'read_doc', arguments: {} })).result;
  assert.deepEqual([missing.isError, missing.content[0].text], [true, 'path is required.']);
  const outside = (await ask('tools/call', { name: 'read_doc', arguments: { path: '../../etc/passwd' } })).result;
  assert.equal(outside.isError, true);
  assert.equal((await ask('tools/call', { name: 'nope' })).error.code, -32602);
  assert.equal((await ask('nope')).error.code, -32601);
});
