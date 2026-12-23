'use strict';
// Turns the VPN engine's log into readable "recent sites": the site's name instead of its number, and the app it belongs to.
const net = require('net');

const APPS = [
  ['WhatsApp', /(^|\.)(whatsapp\.(com|net)|wa\.me)$/],
  ['Telegram', /(^|\.)(telegram\.(org|me|dog)|t\.me|telegra\.ph|tdesktop\.com|telesco\.pe|cdn-telegram\.org)$/],
  ['Instagram', /(^|\.)(instagram\.com|cdninstagram\.com|ig\.me)$/],
  ['Facebook / Instagram', /(^|\.)(facebook\.(com|net)|fbcdn\.net|fbsbx\.com|messenger\.com|fb\.com|meta\.com)$/],
  ['YouTube', /(^|\.)(youtube\.com|youtu\.be|ytimg\.com|googlevideo\.com|ggpht\.com|youtube-nocookie\.com)$|^youtubei?\.googleapis\.com$/],
  ['Signal', /(^|\.)(signal\.org|whispersystems\.org)$/],
  ['X (Twitter)', /(^|\.)(x\.com|twitter\.com|twimg\.com|t\.co)$/],
  ['Wikipedia', /(^|\.)(wikipedia|wikimedia)\.org$/],
  ['Netflix', /(^|\.)(netflix\.com|nflxvideo\.net|nflximg\.net|nflxso\.net|nflxext\.com)$/],
  ['Spotify', /(^|\.)(spotify\.com|scdn\.co|spotifycdn\.com)$/],
  ['BBC', /(^|\.)(bbc\.com|bbc\.co\.uk|bbci\.co\.uk)$/],
  ['Gemini', /(^|\.)gemini\.google(\.com)?$|^bard\.google\.com$|^gemini\.gstatic\.com$|^(robinfrontend|proactivebackend)-pa\.googleapis\.com$/],
  ['Phone notifications', /(^|\.)(mtalk\.google\.com|push\.apple\.com)$|^fcm\.googleapis\.com$/],
  ['Phone name lookups', /^(cloudflare-dns\.com|one\.one\.one\.one|dns\.google)$/],
  ['Google', /(^|\.)(google\.[a-z.]+|googleapis\.com|gstatic\.com|googleusercontent\.com|gvt[12]\.com|google-analytics\.com|doubleclick\.net|googlesyndication\.com|googleadservices\.com|googletagmanager\.com|app-measurement\.com|crashlytics\.com)$/],
  ['Samsung', /(^|\.)(samsung\.com|samsungcloud\.com|samsungapps\.com|samsungdm\.com|samsungosp\.com|samsungqbe\.com)$/],
];

// Some apps connect without ever sending a name. Their companies' own address ranges still tell which app it is.
const RANGES = [
  ['Telegram', ['91.108.4.0/22', '91.108.8.0/21', '91.108.16.0/21', '91.108.56.0/22', '149.154.160.0/20', '95.161.64.0/20',
    '2001:67c:4e8::/48', '2001:b28:f23c::/47', '2001:b28:f23f::/48']],
  ['WhatsApp / Facebook', ['157.240.0.0/16', '31.13.24.0/21', '31.13.64.0/18', '57.144.0.0/14', '129.134.0.0/16', '163.70.128.0/17',
    '179.60.192.0/22', '185.60.216.0/22', '102.132.96.0/20', '2a03:2880::/32']],
  ['Phone name lookups', ['1.1.1.1/32', '1.0.0.1/32', '8.8.8.8/32', '8.8.4.4/32']],
].map(([name, list]) => {
  const b = new net.BlockList();
  for (const c of list) { const [a, n] = c.split('/'); b.addSubnet(a, Number(n), a.includes(':') ? 'ipv6' : 'ipv4'); }
  return [name, b];
});

const bare = (h) => h.replace(/^\[|\]$/g, '');
function appOf(host) {
  const h = bare(host).toLowerCase(), v = net.isIP(h);
  const hit = v ? RANGES.find(([, b]) => b.check(h, v === 6 ? 'ipv6' : 'ipv4')) : APPS.find(([, r]) => r.test(h));
  return hit ? hit[0] : '';
}

// The engine writes one line with the person and the address, and separate lines with the name, in any order.
// They are joined by address, port and result. A line whose name never comes is reported with its address.
function matcher(report, wait = 1000) {
  const asked = new Map(); // connection id -> address:port the phone asked for
  const names = new Map(), lines = new Map(); // address:port|result -> waiting names / waiting lines
  const put = (map, k, v) => { if (!map.has(k)) map.set(k, []); map.get(k).push(v); };
  const take = (map, k) => { const l = map.get(k), v = l && l.shift(); if (l && !l.length) map.delete(k); return v; };
  const drop = (map, k, v) => { const l = map.get(k), i = l ? l.indexOf(v) : -1; if (i < 0) return false; l.splice(i, 1); if (!l.length) map.delete(k); return true; };
  const later = (fn) => setTimeout(fn, wait).unref();
  return (text) => {
    let m = /\[(\d+)\] proxy\/vless\/inbound: received request for (\w+:\S+)/.exec(text);
    if (m) {
      const id = m[1];
      asked.set(id, m[2]);
      later(() => asked.delete(id));
      return true;
    }
    m = /\[(\d+)\] app\/dispatcher: taking detour \[(\w+)\] for \[(\w+):(.+):\d+\]/.exec(text);
    if (m) {
      const to = asked.get(m[1]);
      if (!to) return true;
      const k = `${to}|${m[2]}`, name = m[4], line = take(lines, k);
      if (line) report({ ...line, site: name });
      else { const waiting = { name }; put(names, k, waiting); later(() => drop(names, k, waiting)); }
      return true;
    }
    m = /accepted (tcp|udp):(\S+):(\d+) \[[^\]]*?(\w+)\] email: (\S+)/.exec(text);
    if (!m) return false;
    const k = `${m[1]}:${m[2]}:${m[3]}|${m[4]}`, line = { id: m[5], site: m[2], result: m[4] }, known = take(names, k);
    if (known) report({ ...line, site: known.name });
    else { put(lines, k, line); later(() => { if (drop(lines, k, line)) report(line); }); }
    return true;
  };
}

module.exports = { appOf, matcher, bare };
