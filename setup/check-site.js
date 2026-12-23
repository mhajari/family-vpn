'use strict';
// Can the VPN look like this website? It needs TLS 1.3, X25519 and HTTP/2. Exit code 0 means yes.
const tls = require('tls');
const host = process.argv[2];
const end = (ok) => process.exit(ok ? 0 : 1);
const s = tls.connect({ host, port: 443, servername: host, minVersion: 'TLSv1.3', ecdhCurve: 'X25519', ALPNProtocols: ['h2'] },
  () => end(s.alpnProtocol === 'h2'));
s.on('error', () => end(false));
setTimeout(() => end(false), 10000);
