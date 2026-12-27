#!/usr/bin/env node
// Looper bridge: relays launch monitor shots to the Looper app over a WebSocket. Node 18+, no installs.
//   node looper-bridge.mjs --csv "C:\path\to\FSX 2020\System\LastShot.CSV"   (FSX 2020 with "Write Shots CSV" on)
//   node looper-bridge.mjs --openconnect                                     (tools that send GSPro Open Connect messages to port 921)
//   node looper-bridge.mjs --demo                                            (fake shots, to test the link)
import http from 'node:http'; import net from 'node:net'; import fs from 'node:fs'; import crypto from 'node:crypto'; import os from 'node:os';
import {parseLaunchCSV, fromOpenConnect, fillFlight} from '../launch.js';
const A = process.argv.slice(2), opt = n => { const i = A.indexOf('--' + n); return i < 0 ? null : A[i+1] && !A[i+1].startsWith('--') ? A[i+1] : true; };
const PORT = +(opt('port') || 8787), OC = opt('openconnect'), clients = new Set(), ALLOW = [/^https:\/\/tryyentaai\.github\.io$/, /^looper:\/\//, /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/];
const frame = s => { const b = Buffer.from(s), n = b.length, h = n < 126 ? Buffer.from([0x81, n]) : Buffer.from([0x81, 126, n >> 8, n & 255]); return Buffer.concat([h, b]); };
let count = 0; export const send = shot => { count++; console.log(`shot ${count}: carry ${shot.carry ?? '-'} offline ${shot.offline ?? '-'} ball ${shot.ball ?? '-'}`); const f = frame(JSON.stringify({type:'shot', shot})); for (const c of clients) c.write(f); };
const srv = http.createServer((q, r) => { r.writeHead(200, {'content-type':'text/plain'}); r.end(`Looper bridge is running. ${clients.size} app connected, ${count} shots relayed.\n`); });
srv.on('upgrade', (q, sock) => { const o = q.headers.origin; if (o && !ALLOW.some(a => a.test(o))) { sock.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; } const k = q.headers['sec-websocket-key']; if (!k) return sock.destroy();
  sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${crypto.createHash('sha1').update(k + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')}\r\n\r\n`);
  clients.add(sock); console.log('Looper connected'); sock.on('data', d => { if ((d[0] & 15) === 8) sock.end(); }); const bye = () => clients.delete(sock); sock.on('close', bye); sock.on('error', bye); });
srv.on('error', e => { console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is in use. Try --port 8788` : e.message); process.exit(1); });
srv.listen(PORT, () => { console.log(`Looper bridge ready. In Looper, Setup, Bridge address:\n  this computer: ws://localhost:${PORT}`); for (const i of Object.values(os.networkInterfaces()).flat()) if (i.family === 'IPv4' && !i.internal) console.log(`  iPhone app on the same Wi-Fi: ws://${i.address}:${PORT}`); });
const csv = opt('csv');
if (typeof csv === 'string') { let seen = null, last = ''; const key = s => JSON.stringify(s);
  const read = first => { let t; try { t = fs.readFileSync(csv, 'utf8'); } catch (e) { if (first) console.log('Waiting for', csv); seen ??= 0; return; } if (t === last) return; const {shots} = parseLaunchCSV(t); if (!shots.length) return; const single = shots.length === 1; const prev = last ? parseLaunchCSV(last).shots : []; last = t;
    if (first) { seen = shots.length; return; } const fresh = single && prev.length <= 1 ? (key(shots[0]) !== key(prev[0] ?? null) ? shots : []) : shots.slice(shots.length >= seen ? seen : 0); seen = shots.length; fresh.forEach(s => send(fillFlight(s))); };
  read(true); setInterval(() => read(false), 300); console.log('Watching', csv); }
if (OC) net.createServer(s => { let buf = ''; console.log('Launch monitor software connected'); s.on('error', () => {}); s.on('data', d => { buf += d; let depth = 0, st = -1, str = false, esc = false, end = 0; for (let i = 0; i < buf.length; i++) { const c = buf[i]; if (str) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') str = false; continue; } if (c === '"') str = true; else if (c === '{') { if (!depth++) st = i; } else if (c === '}' && depth && !--depth) { end = i + 1; let j; try { j = JSON.parse(buf.slice(st, end)); } catch { continue; } const m = fromOpenConnect(j); if (m) send(m); s.write(JSON.stringify({Code:200, Message:'Shot received successfully'}) + '\n'); } } buf = buf.slice(end); if (buf.length > 1e5) buf = ''; }); }).on('error', e => console.error('Open Connect port:', e.message)).listen(+(OC === true ? 921 : OC), () => console.log('Listening for Open Connect shots on port', OC === true ? 921 : OC));
if (opt('demo')) setInterval(() => { const r = () => Math.random() - .5; send(fillFlight({ball: 112 + r()*8, launch: 17 + r()*3, side: r()*5, spin: 6200 + r()*900, axis: r()*12})); }, 12000);
