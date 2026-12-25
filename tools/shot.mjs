// Headless test runner. Only one render runs at a time across all agents (file lock), because there are 2 CPU cores and no GPU.
//   node tools/shot.mjs tests/foo.html out-name [--w 960 --h 540] [--wait 'window.READY'] [--eval 'await window.frame(1)' ...] [--mobile] [--timeout 120]
// Takes shots/<out-name>-0.jpg after --wait turns true, then runs each --eval in order and takes -1, -2, ...
// Prefer pages that render ONLY when told (window.frame()), never a free-running loop: software rendering is slow.
import { chromium } from 'playwright';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { execSync } from 'node:child_process';
const root = path.resolve(import.meta.dirname, '..'), a = process.argv.slice(2), page0 = a[0], out = a[1] ?? 'shot';
const opt = (k, d) => { const i = a.indexOf('--' + k); return i < 0 ? d : a[i + 1]; };
const evals = a.flatMap((x, i) => x === '--eval' ? [a[i + 1]] : []), mobile = a.includes('--mobile');
const w = +opt('w', mobile ? 780 : 960), h = +opt('h', mobile ? 360 : 540), timeout = +opt('timeout', 150) * 1000;
const lock = '/tmp/devgarh-render.lock'; const t0 = Date.now();
for (;;) { try { fs.mkdirSync(lock); fs.writeFileSync(lock + '/pid', String(process.pid)); break; } catch {
  try { const p = +fs.readFileSync(lock + '/pid', 'utf8'); try { process.kill(p, 0); } catch { fs.rmSync(lock, { recursive: true, force: true }); continue; } } catch {}
  if (Date.now() - t0 > 9 * 60e3) { console.error('render lock busy for 9 min'); process.exit(2); } await new Promise(r => setTimeout(r, 700 + Math.random() * 600)); } }
const release = () => { try { if (fs.readFileSync(lock + '/pid', 'utf8') === String(process.pid)) fs.rmSync(lock, { recursive: true, force: true }); } catch {} };
process.on('exit', release); process.on('SIGTERM', () => process.exit(1)); process.on('SIGINT', () => process.exit(1));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.mp3': 'audio/mpeg', '.svg': 'image/svg+xml' };
const srv = http.createServer((q, s) => { const p = path.join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname)); const t = types[path.extname(p)];
  if (!p.startsWith(root) || !t || !fs.existsSync(p)) { s.writeHead(t ? 404 : 415); return s.end(); } s.writeHead(200, { 'content-type': t }); fs.createReadStream(p).pipe(s); }).listen(0, '127.0.0.1');
await new Promise(r => srv.once('listening', r));
const b = await chromium.launch({ executablePath: fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--mute-audio'] });
const c = await b.newContext({ viewport: { width: w, height: h }, hasTouch: mobile, isMobile: mobile, deviceScaleFactor: 1 }); const pg = await c.newPage();
pg.on('console', m => { if (['error', 'warning'].includes(m.type()) && !/GPU stall|swiftshader|GL Driver/i.test(m.text())) console.log(`[${m.type()}]`, m.text().slice(0, 400)); else if (m.text().startsWith('>')) console.log(m.text().slice(0, 1500)); });
pg.on('pageerror', e => console.log('[pageerror]', (e.stack || String(e)).slice(0, 700)));
await c.route(/cdn\.jsdelivr\.net\/npm\/three@[^/]+\//, r => { const p = path.join(root, 'node_modules/three', new URL(r.request().url()).pathname.replace(/^\/npm\/three@[^/]+/, '')); fs.existsSync(p) ? r.fulfill({ path: p, contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' } }) : r.fulfill({ status: 404 }); });
let code = 0; fs.mkdirSync(root + '/shots', { recursive: true });
const snap = async n => { const f = `${root}/shots/${out}-${n}.jpg`; await pg.screenshot({ path: f, type: 'jpeg', quality: 88, timeout }); console.log('shot', f); };
try { await pg.goto(`http://127.0.0.1:${srv.address().port}/${page0}`, { timeout });
  await pg.waitForFunction(opt('wait', 'window.READY===true'), null, { timeout, polling: 200 }); if (!a.includes('--no-first')) await snap(0);
  for (const [i, e] of evals.entries()) { const r = await pg.evaluate(`(async()=>{${e}})()`); if (r !== undefined) console.log(`eval ${i + 1}:`, typeof r === 'string' ? r : JSON.stringify(r)); if (!e.includes('/*noshot*/')) await snap(i + 1); }
} catch (e) { console.log('[runner]', String(e).slice(0, 600)); code = 1; try { await snap('fail'); } catch {} }
await b.close(); srv.close(); release(); process.exit(code);
