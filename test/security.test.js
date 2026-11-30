import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { Workspace } from '../src/tools.js';
import { defaultConfig } from '../src/config.js';
import { createServer } from '../src/server.js';
import { createMockEngine } from '../src/model.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'forge-sec-'));

test('워크스페이스 밖 경로는 거부된다', () => {
  const dir = tmp();
  const ws = new Workspace(dir);
  assert.throws(() => ws.resolve('../outside.txt'), /차단/);
  assert.throws(() => ws.resolve('/etc/passwd'), /차단/);
  assert.doesNotThrow(() => ws.resolve('sub/dir/file.js'));
});

function request(port, { path: p = '/', method = 'GET', headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: p, method, headers }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

async function startServer() {
  const dir = tmp();
  const cfg = defaultConfig({ workspace: dir, port: 0 });
  const engine = await createMockEngine([]);
  const token = 'test-token-1234567890';
  const { server } = createServer({ cfg, token, engine });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  return { server, port, token };
}

test('토큰 없이는 API 가 401', async () => {
  const { server, port } = await startServer();
  try {
    const res = await request(port, { path: '/api/state' });
    assert.equal(res.status, 401);
  } finally { server.close(); }
});

test('토큰이 있으면 state 를 준다', async () => {
  const { server, port, token } = await startServer();
  try {
    const res = await request(port, { path: '/api/state', headers: { authorization: `Bearer ${token}` } });
    assert.equal(res.status, 200);
    const body = JSON.parse(res.body);
    assert.ok(body.workspace);
  } finally { server.close(); }
});

test('잘못된 Host 헤더는 403 (DNS rebinding 차단)', async () => {
  const { server, port, token } = await startServer();
  try {
    const res = await request(port, { path: '/api/state', headers: { host: 'evil.example.com', authorization: `Bearer ${token}` } });
    assert.equal(res.status, 403);
  } finally { server.close(); }
});

test('루트 페이지는 토큰 없으면 잠금 화면(401)', async () => {
  const { server, port } = await startServer();
  try {
    const res = await request(port, { path: '/' });
    assert.equal(res.status, 401);
    assert.match(res.body, /토큰/);
  } finally { server.close(); }
});

test('토큰이 있으면 루트에 HttpOnly 쿠키와 함께 UI 를 준다', async () => {
  const { server, port, token } = await startServer();
  try {
    const res = await request(port, { path: `/?token=${token}` });
    assert.equal(res.status, 200);
    assert.match(String(res.headers['set-cookie']), /HttpOnly/);
    assert.match(res.body, /FORGE/);
  } finally { server.close(); }
});
