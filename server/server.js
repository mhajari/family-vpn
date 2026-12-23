'use strict';
// Family VPN: runs Xray while the laptop is on the home network, and serves a local control panel.
const fs = require('fs');
const path = require('path');
const http = require('http');
const os = require('os');
const crypto = require('crypto');
const { spawn, execFile, execFileSync } = require('child_process');
const presets = require('./presets');
const { appOf, matcher, bare } = require('./names.js');

const DATA = process.env.VPN_DATA || path.join(__dirname, 'data');
const XRAY = path.join(__dirname, 'bin', 'xray.exe');
const PANEL_PORT = Number(process.env.VPN_PANEL_PORT || 8088);
const API_PORT = Number(process.env.VPN_API_PORT || 10085);
const ENROLL_PORT = Number(process.env.VPN_ENROLL_PORT || 8089);
const F = { state: path.join(DATA, 'state.json'), usage: path.join(DATA, 'usage.json'), config: path.join(DATA, 'config.json'), auth: path.join(DATA, 'auth.json'), history: path.join(DATA, 'history.json'), settings: path.join(DATA, 'settings.json') };

fs.mkdirSync(DATA, { recursive: true });
const readJson = (f, d) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : d);
function writeJson(f, v) {
  fs.writeFileSync(f + '.tmp', JSON.stringify(v, null, 2));
  fs.renameSync(f + '.tmp', f);
}

// ---------- settings ----------
// Written by setup-admin.ps1. See settings.example.json.
// With homeGateway and homeMac set, the VPN runs only while this computer is on that network. Leave both empty to run anywhere.
const settings = readJson(F.settings, {});
const HOME = { gateway: settings.homeGateway || '', mac: String(settings.homeMac || '').toLowerCase().replace(/:/g, '-') };
if (!HOME.gateway !== !HOME.mac) {
  console.error('Set both homeGateway and homeMac in data/settings.json, or leave both empty.');
  process.exit(1);
}

// ---------- state ----------
const newList = () => ({ mode: 'list', presets: ['basics'], custom: [] });

function createState() {
  if (!settings.address || !settings.sni) {
    console.error('Run setup-admin.ps1 first, or copy settings.example.json to data/settings.json and fill it in.');
    process.exit(1);
  }
  const out = execFileSync(XRAY, ['x25519'], { encoding: 'utf8', windowsHide: true });
  const priv = /private\s*key:\s*(\S+)/i.exec(out);
  const pub = /(?:public\s*key|password)[^:\n]*:\s*(\S+)/i.exec(out);
  if (!priv || !pub) throw new Error('Could not read the new keys from xray x25519');
  return {
    host: settings.address, port: Number(process.env.VPN_PORT || 443), sni: settings.sni,
    privateKey: priv[1], publicKey: pub[1], shortId: crypto.randomBytes(4).toString('hex'),
    showSites: false, list: newList(), users: [],
  };
}

const state = readJson(F.state, null) || createState();
// Each person has an invite (the link) and, after its first use, one locked device with its own id.
// A person keeps the same chart color for good. Past eight people the color is shared gray (-1).
const freeColor = () => [0, 1, 2, 3, 4, 5, 6, 7].find((c) => !state.users.some((u) => u.color === c)) ?? -1;
for (const u of state.users) if (u.color === undefined) u.color = freeColor();
for (const u of state.users) if (!u.invite) { u.invite = u.uuid; u.uuid = null; u.device = null; }
writeJson(F.state, state);
const usage = readJson(F.usage, {}); // { "2026-12": { userId: bytes } }
// Downloads and uploads by the hour: { hoursSince1970: { userId: [down, up] } }, kept for 92 days
const history = readJson(F.history, { since: Date.now(), hours: {} });
writeJson(F.history, history);
const thisHour = () => Math.floor(Date.now() / 3600e3);
const month = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const used = (id) => (usage[month()] || {})[id] || 0;
const overLimit = (u) => u.limitGB > 0 && used(u.id) >= u.limitGB * 1e9;
const active = () => state.users.filter((u) => u.enabled && !overLimit(u));
const wanted = () => active().map((u) => u.id + u.invite + u.uuid).join();

// ---------- Xray config ----------
function listRules(list, user) {
  if (list.mode === 'all') return [{ user, inboundTag: ['vless'], outboundTag: 'direct' }];
  const chosen = list.presets.map((k) => presets[k]).filter(Boolean);
  const domains = [...new Set([...chosen.flatMap((p) => p.domains), ...list.custom.map((d) => 'domain:' + d)])];
  const ips = [...new Set(chosen.flatMap((p) => p.ips || []))];
  const rules = [];
  if (domains.length) rules.push({ user, domain: domains, outboundTag: 'direct' });
  // Anything else with a site name stops here, so an app's address range can't let other sites through.
  rules.push({ user, domain: ['regexp:.+'], outboundTag: 'block' });
  if (ips.length) rules.push({ user, ip: ips, outboundTag: 'direct' });
  return rules;
}

function buildConfig() {
  const invited = active();
  const users = invited.filter((u) => u.uuid);
  const invites = invited.map((u) => 'invite-' + u.id);
  const shared = users.filter((u) => !u.list).map((u) => u.id);
  const rules = [
    // An invite can only reach the registration page, nothing else.
    ...(invites.length ? [
      { user: invites, domain: ['full:enroll.internal'], port: 80, outboundTag: 'enroll' },
      { user: invites, outboundTag: 'block' },
    ] : []),
    { inboundTag: ['vless'], port: 53, outboundTag: 'dns' },
    { inboundTag: ['vless'], ip: ['geoip:private'], outboundTag: 'block' }, // never reach the home network
    { inboundTag: ['vless'], protocol: ['bittorrent'], outboundTag: 'block' },
    { inboundTag: ['vless'], port: '25,465,587', outboundTag: 'block' },
  ];
  if (shared.length) rules.push(...listRules(state.list, shared));
  for (const u of users.filter((x) => x.list)) rules.push(...listRules(u.list, [u.id]));
  rules.push({ inboundTag: ['vless'], outboundTag: 'block' });
  return {
    log: { access: state.showSites ? '' : 'none', loglevel: state.showSites ? 'info' : 'warning' }, // the names of sites are only in the info log
    api: { tag: 'api', listen: `127.0.0.1:${API_PORT}`, services: ['StatsService'] },
    stats: {},
    policy: { levels: { 0: { statsUserUplink: true, statsUserDownlink: true } } },
    dns: { servers: ['1.1.1.1', '8.8.8.8'], queryStrategy: 'UseIPv4' },
    inbounds: [{
      tag: 'vless', listen: '0.0.0.0', port: state.port, protocol: 'vless',
      settings: { clients: [
        ...users.map((u) => ({ id: u.uuid, email: u.id, flow: 'xtls-rprx-vision' })),
        ...invited.map((u) => ({ id: u.invite, email: 'invite-' + u.id, flow: 'xtls-rprx-vision' })),
      ], decryption: 'none' },
      streamSettings: {
        network: 'raw', security: 'reality',
        realitySettings: {
          target: `${state.sni}:443`, serverNames: [state.sni],
          privateKey: state.privateKey, shortIds: [state.shortId],
        },
      },
      sniffing: { enabled: true, destOverride: ['http', 'tls', 'quic'] },
    }],
    outbounds: [
      { tag: 'direct', protocol: 'freedom', settings: { domainStrategy: 'UseIPv4' } },
      { tag: 'block', protocol: 'blackhole' },
      { tag: 'dns', protocol: 'dns' },
      { tag: 'enroll', protocol: 'freedom', settings: { redirect: `127.0.0.1:${ENROLL_PORT}`, finalRules: [{ action: 'allow' }] } },
    ],
    routing: { domainStrategy: 'IPOnDemand', rules },
  };
}

// ---------- Xray process ----------
let child = null;
let atHome = false;
let misses = 0;
let lastError = '';
let lanIp = '';
let queue = Promise.resolve();
const sites = []; // recent sites, in memory only, only while showSites is on
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

const readLine = matcher(({ id, site, result }) => {
  if (!state.showSites || result === 'dns' || id.startsWith('invite-')) return;
  const user = state.users.find((u) => u.id === id);
  const key = `${id}|${site}|${result}`;
  const old = sites.findIndex((s) => s.key === key);
  const count = old >= 0 ? sites.splice(old, 1)[0].count + 1 : 1;
  sites.unshift({ key, person: user ? user.name : '?', site: bare(site), app: appOf(site), allowed: result === 'direct', count, at: Date.now() });
  sites.length = Math.min(sites.length, 300);
});
function onLine(line) {
  if (!readLine(line) && /failed to start|\[Error\]/i.test(line)) lastError = line.slice(0, 300);
}

async function stopXray() {
  if (!child) return;
  const c = child;
  child = null;
  await new Promise((r) => { c.once('exit', r); c.kill(); });
}

async function startXray() {
  writeJson(F.config, buildConfig());
  lastError = '';
  const c = spawn(XRAY, ['run', '-c', F.config], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  child = c;
  for (const s of [c.stdout, c.stderr]) {
    let buf = '';
    s.on('data', (d) => { buf += d; const l = buf.split(/\r?\n/); buf = l.pop(); l.forEach(onLine); });
  }
  c.on('error', (e) => { lastError = e.message; });
  c.on('exit', (code) => { if (child === c) { child = null; lastError = lastError || `Xray stopped (code ${code})`; } });
  await delay(300);
}

const enqueue = (fn) => (queue = queue.then(fn).catch((e) => { lastError = e.message; console.error(e); }));
const restart = () => enqueue(async () => {
  await collectUsage();
  await stopXray();
  if (atHome && active().length) await startXray();
});

function checkHome() {
  return new Promise((resolve) => {
    const nets = Object.values(os.networkInterfaces()).flat().filter((n) => n.family === 'IPv4');
    const number = (ip) => ip.split('.').reduce((n, part) => n * 256 + Number(part), 0);
    const network = (ip, mask) => (number(ip) & number(mask)) >>> 0;
    const mine = nets.find((n) => !n.internal && (!HOME.gateway || network(n.address, n.netmask) === network(HOME.gateway, n.netmask)));
    lanIp = mine ? mine.address : '';
    if (!mine) return resolve(false);
    if (!HOME.gateway) return resolve(true);
    execFile('arp', ['-a', HOME.gateway], { windowsHide: true }, (e, out) => resolve(!e && out.toLowerCase().includes(HOME.mac)));
  });
}

// ---------- usage ----------
const speed = {};
let lastPoll = Date.now();
function collectUsage() {
  if (!child) { for (const k in speed) delete speed[k]; lastPoll = Date.now(); return Promise.resolve(); }
  return new Promise((resolve) => {
    execFile(XRAY, ['api', 'statsquery', `--server=127.0.0.1:${API_PORT}`, '-pattern', 'user>>>', '-reset'],
      { windowsHide: true, timeout: 5000 }, (e, out) => {
        if (e) return resolve();
        const secs = Math.max((Date.now() - lastPoll) / 1000, 0.5);
        lastPoll = Date.now();
        for (const k in speed) delete speed[k];
        let stat = [];
        try { stat = JSON.parse(out).stat || []; } catch { /* no traffic yet */ }
        const m = (usage[month()] = usage[month()] || {});
        let changed = false;
        for (const s of stat) {
          const [, id, , dir] = s.name.split('>>>');
          const v = Number(s.value || 0);
          if (!v || !state.users.some((u) => u.id === id)) continue;
          changed = true;
          m[id] = (m[id] || 0) + v;
          const h = (history.hours[thisHour()] = history.hours[thisHour()] || {});
          h[id] = h[id] || [0, 0];
          h[id][dir === 'uplink' ? 1 : 0] += v;
          speed[id] = speed[id] || { up: 0, down: 0 };
          speed[id][dir === 'uplink' ? 'up' : 'down'] = v / secs;
        }
        if (changed) {
          for (const k in history.hours) if (Number(k) < thisHour() - 92 * 24) delete history.hours[k];
          writeJson(F.usage, usage);
          writeJson(F.history, history);
        }
        resolve();
      });
  });
}

let runningFor = '';
async function tick() {
  const home = await checkHome();
  misses = home ? 0 : misses + 1;
  if (home) atHome = true; else if (misses >= 2) atHome = false;
  await collectUsage();
  // Restart when someone passes a limit, a new month begins, Xray stopped, or home changed.
  const want = atHome ? wanted() : '';
  if (want !== runningFor || (want && !child)) { runningFor = want; await stopXray(); if (want) await startXray(); }
}

// ---------- panel ----------
const domainRe = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/;
const link = (u) => `vless://${u.invite}@${state.host}:${state.port}?encryption=none&flow=xtls-rprx-vision&security=reality`
  + `&sni=${state.sni}&fp=chrome&pbk=${state.publicKey}&sid=${state.shortId}&type=tcp#${encodeURIComponent('Home-' + u.name)}`;
const bad = (msg) => Object.assign(new Error(msg), { status: 400 });

function cleanDomain(raw) {
  let d = String(raw).trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/[/?#:].*$/, '').replace(/^\*?\./, '').replace(/^www\./, '');
  try { d = new URL('http://' + d).hostname; } catch { /* checked below */ }
  if (!domainRe.test(d) || /^[\d.]+$/.test(d)) throw bad(`"${String(raw).slice(0, 60)}" is not a website address`);
  return d;
}
function cleanList(l) {
  if (!l || !Array.isArray(l.presets) || !Array.isArray(l.custom)) throw bad('Bad list');
  return {
    mode: l.mode === 'all' ? 'all' : 'list',
    presets: l.presets.filter((k) => Object.hasOwn(presets, k)),
    custom: [...new Set(l.custom.map(cleanDomain))].slice(0, 500),
  };
}
const findUser = (id) => state.users.find((u) => u.id === id) || (() => { throw bad('Person not found'); })();
function cleanName(n) {
  const s = String(n || '').trim().slice(0, 40);
  if (!s) throw bad('Type a name');
  return s;
}

const actions = {
  addUser: (b) => { state.users.push({ id: 'u' + crypto.randomBytes(4).toString('hex'), name: cleanName(b.name), invite: crypto.randomUUID(), uuid: null, device: null, color: freeColor(), enabled: true, limitGB: 0, list: null }); },
  setEnabled: (b) => { findUser(b.id).enabled = !!b.enabled; },
  setLimit: (b) => {
    const n = Number(b.limitGB);
    if (!(n >= 0 && n < 1e6)) throw bad('Bad limit');
    findUser(b.id).limitGB = n;
  },
  newLink: (b) => { Object.assign(findUser(b.id), { invite: crypto.randomUUID(), uuid: null, device: null }); },
  deleteUser: (b) => { findUser(b.id);
    state.users = state.users.filter((u) => u.id !== b.id);
    for (const h of Object.values(history.hours)) delete h[b.id];
    writeJson(F.history, history);
  },
  setList: (b) => {
    const list = b.list === null ? null : cleanList(b.list);
    if (b.id) findUser(b.id).list = list; else if (list) state.list = list; else throw bad('Bad list');
  },
  setShowSites: (b) => { state.showSites = !!b.on; sites.length = 0; },
  setHost: (b) => {
    const h = String(b.host || '').trim().toLowerCase();
    if (!domainRe.test(h)) throw bad('That is not a valid address');
    state.host = h;
  },
};

function view() {
  return {
    running: !!child, atHome, lastError, lanIp, host: state.host, port: state.port, showSites: state.showSites,
    list: state.list, presets: Object.entries(presets).map(([id, p]) => ({ id, name: p.name })),
    users: state.users.map((u) => ({
      id: u.id, name: u.name, color: u.color, enabled: u.enabled, limitGB: u.limitGB, list: u.list, link: u.uuid ? null : link(u), device: u.device,
      used: used(u.id), over: overLimit(u), speed: speed[u.id] || { up: 0, down: 0 },
    })),
    sites: sites.map(({ key, ...s }) => s),
  };
}

// ---------- sign-in ----------
// Only a salted hash of the password is stored. To reset a forgotten password, delete data/auth.json.
let auth = readJson(F.auth, null);
const IDLE = 30 * 60 * 1000;
const logins = new Map(); // token -> last use
let fails = 0;
let lockedUntil = 0;
const hash = (pw, salt) => crypto.scryptSync(pw, salt, 32, { N: 32768, maxmem: 64 * 1024 * 1024 });
const tokenOf = (req) => (/(?:^|;\s*)panel=([0-9a-f]{64})/.exec(req.headers.cookie || '') || [])[1];

function signedIn(req) {
  const t = tokenOf(req);
  if (!t || !logins.has(t)) return false;
  if (Date.now() - logins.get(t) > IDLE) { logins.delete(t); return false; }
  // The page refreshes itself, so only real use keeps the sign-in alive.
  if (req.method === 'POST' || req.headers['x-active'] === '1') logins.set(t, Date.now());
  return true;
}
function newLogin(res) {
  const t = crypto.randomBytes(32).toString('hex');
  logins.set(t, Date.now());
  res.setHeader('Set-Cookie', `panel=${t}; HttpOnly; SameSite=Strict; Path=/`);
}
const door = {
  login: (b, req, res) => {
    if (!auth) throw bad('Choose a password first');
    if (Date.now() < lockedUntil) throw Object.assign(new Error('Too many wrong tries. Wait a minute and try again.'), { status: 429 });
    if (!crypto.timingSafeEqual(hash(String(b.password || ''), auth.salt), Buffer.from(auth.hash, 'hex'))) {
      if (++fails >= 5) { fails = 0; lockedUntil = Date.now() + 60000; }
      throw Object.assign(new Error('Wrong password'), { status: 401 });
    }
    fails = 0;
    newLogin(res);
  },
  setPassword: (b, req, res) => {
    if (auth && !signedIn(req)) throw Object.assign(new Error('Sign in first'), { status: 401 });
    const pw = String(b.password || '');
    if (pw.length < 10 || pw.length > 200) throw bad('Use at least 10 characters');
    const salt = crypto.randomBytes(16).toString('hex');
    auth = { salt, hash: hash(pw, salt).toString('hex') };
    writeJson(F.auth, auth);
    logins.clear();
    newLogin(res);
  },
  logout: (b, req) => { logins.delete(tokenOf(req)); },
};

const allowedHosts = new Set([`127.0.0.1:${PANEL_PORT}`, `localhost:${PANEL_PORT}`]);
const server = http.createServer((req, res) => {
  const send = (code, body, type = 'application/json') => {
    res.writeHead(code, {
      'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'",
    });
    res.end(typeof body === 'string' ? body : JSON.stringify(body));
  };
  if (!allowedHosts.has(req.headers.host)) return send(403, { error: 'Forbidden' });
  if (req.method === 'GET' && req.url === '/') return send(200, fs.readFileSync(path.join(__dirname, 'panel.html'), 'utf8'), 'text/html');
  if (req.method === 'GET' && req.url === '/api/state') {
    if (req.headers['x-panel'] !== '1') return send(403, { error: 'Forbidden' });
    if (!signedIn(req)) return send(401, { error: 'Sign in first', needsPassword: !auth });
    return send(200, view());
  }
  if (req.method === 'GET' && req.url === '/api/history') {
    if (req.headers['x-panel'] !== '1' || !signedIn(req)) return send(401, { error: 'Sign in first' });
    return send(200, history);
  }
  const name = req.url.replace('/api/', '');
  // The custom header can't be sent by other websites, so they can't change anything here.
  const isDoor = Object.hasOwn(door, name);
  if (req.method !== 'POST' || !(isDoor || Object.hasOwn(actions, name)) || req.headers['x-panel'] !== '1') return send(404, { error: 'Not found' });
  if (!isDoor && !signedIn(req)) return send(401, { error: 'Sign in first', needsPassword: !auth });
  let body = '';
  req.on('data', (d) => { body += d; if (body.length > 1e5) req.destroy(); });
  req.on('end', async () => {
    try {
      if (isDoor) { door[name](JSON.parse(body || '{}'), req, res); return send(200, { ok: true }); }
      actions[name](JSON.parse(body || '{}'));
      writeJson(F.state, state);
      if (name !== 'setHost') { runningFor = atHome ? wanted() : ''; await restart(); }
      send(200, view());
    } catch (e) { send(e.status || 500, { error: e.message }); }
  });
});

// ---------- registration ----------
// Reached only from inside the VPN with an invite. The first phone to register gets locked in.
const uuidRe = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const enrollServer = http.createServer((req, res) => {
  const send = (code) => { res.writeHead(code, { Connection: 'close' }); res.end(); };
  if (req.method !== 'POST' || req.url !== '/enroll' || req.headers.host !== 'enroll.internal') return send(404);
  let body = '';
  req.on('data', (d) => { body += d; if (body.length > 2000) req.destroy(); });
  req.on('end', () => {
    let b;
    try { b = JSON.parse(body); } catch { return send(400); }
    if (!b || !uuidRe.test(b.invite) || !uuidRe.test(b.device)) return send(400);
    const u = active().find((x) => x.invite === b.invite);
    if (!u) return send(404);
    if (u.uuid) return send(u.uuid === b.device ? 200 : 409); // the same phone may ask again if it missed the answer
    if (state.users.some((x) => x.uuid === b.device || x.invite === b.device)) return send(409);
    u.uuid = b.device;
    u.device = { name: String(b.name || '').replace(/[^\p{L}\p{N} ._()-]/gu, '').trim().slice(0, 40) || 'Phone', at: Date.now() };
    writeJson(F.state, state);
    send(200);
    setTimeout(() => { runningFor = atHome ? wanted() : ''; restart(); }, 700); // let the answer reach the phone first
  });
});
enrollServer.on('error', (e) => { console.error(e.message); process.exit(1); });
enrollServer.listen(ENROLL_PORT, '127.0.0.1');

function killLeftover() {
  // If the panel was closed by force, its Xray may still be running.
  const cmd = `Get-Process xray -ErrorAction SilentlyContinue | Where-Object Path -eq '${XRAY.replace(/'/g, "''")}' | Stop-Process -Force`;
  try { execFileSync('powershell', ['-NoProfile', '-Command', cmd], { windowsHide: true, stdio: 'ignore' }); } catch { /* none */ }
}

server.on('error', (e) => { console.error(e.message); process.exit(1); });
server.listen(PANEL_PORT, '127.0.0.1', () => {
  if (!process.env.VPN_DATA) killLeftover(); // a test copy must not stop the real one
  console.log(`Panel: http://127.0.0.1:${PANEL_PORT}`);
  const loop = () => enqueue(tick).then(() => setTimeout(loop, 5000));
  loop();
});
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => { if (child) child.kill(); process.exit(0); });
process.on('exit', () => { if (child) child.kill(); });

module.exports = { buildConfig };
