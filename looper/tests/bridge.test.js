import test from 'node:test'; import assert from 'node:assert/strict'; import {spawn} from 'node:child_process'; import fs from 'node:fs'; import net from 'node:net'; import os from 'node:os'; import path from 'node:path';
const wait = ms => new Promise(r => setTimeout(r, ms));
test('bridge relays CSV and Open Connect shots, refuses other sites', async () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'lb')), 'LastShot.CSV'), H = 'Club,Ball Speed,Launch Angle,Side Angle,Total Spin,Carry,Offline\n'; fs.writeFileSync(f, H + '7 Iron,110,17,1 L,6200,144,2 R\n');
  const p = spawn(process.execPath, [new URL('../bridge/looper-bridge.mjs', import.meta.url).pathname, '--port', '18787', '--csv', f, '--openconnect', '19210']);
  try { await wait(900); const got = [], ws = new WebSocket('ws://localhost:18787'); ws.onmessage = e => got.push(JSON.parse(e.data).shot); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    await wait(400); assert.equal(got.length, 0); fs.writeFileSync(f, H + '7 Iron,111,17,1 L,6200,147,3 L\n'); await wait(700); assert.equal(got.length, 1); assert.equal(got[0].offline, -3);
    const c = net.connect(19210); let back = ''; c.on('data', d => back += d); const msg = JSON.stringify({DeviceID:'x', Units:'Yards', BallData:{Speed:120, VLA:16, HLA:1, TotalSpin:6500, SpinAxis:2}, ShotDataOptions:{ContainsBallData:true}}); c.write(msg.slice(0, 40)); await wait(50); c.write(msg.slice(40)); await wait(300); assert.equal(got.length, 2); assert.ok(got[1].est && got[1].carry > 120); assert.match(back, /200/); c.end(); ws.close();
    const r = await new Promise(r => { const s = net.connect(18787, 'localhost', () => s.write('GET / HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: abc\r\nOrigin: https://evil.example\r\n\r\n')); s.on('data', d => r(String(d))); }); assert.match(r, /403/);
  } finally { p.kill(); }
});
