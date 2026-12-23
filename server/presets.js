'use strict';
// Apps and sites that can be ticked in the panel.
// domains: Xray domain rules. ips: only for apps that also connect without a site name.
module.exports = {
  basics: {
    name: 'Phone basics (notifications, connection check)',
    domains: ['domain:mtalk.google.com', 'full:fcm.googleapis.com', 'full:firebaseinstallations.googleapis.com',
      'full:connectivitycheck.gstatic.com', 'full:www.gstatic.com', 'full:clients3.google.com',
      'domain:push.apple.com', 'full:captive.apple.com',
      'full:cp.cloudflare.com', 'full:cloudflare-dns.com', 'full:one.one.one.one', 'full:dns.google'],
    ips: ['1.1.1.1', '1.0.0.1', '8.8.8.8', '8.8.4.4'], // name lookups used by VPN apps
  },
  whatsapp: { name: 'WhatsApp', domains: ['geosite:whatsapp'], ips: ['geoip:facebook'] },
  telegram: { name: 'Telegram', domains: ['geosite:telegram'], ips: ['geoip:telegram'] },
  signal: { name: 'Signal', domains: ['geosite:signal'] },
  instagram: {
    name: 'Instagram',
    domains: ['geosite:instagram', 'domain:fbcdn.net', 'full:graph.facebook.com', 'full:b-graph.facebook.com'],
  },
  facebook: { name: 'Facebook and Messenger', domains: ['geosite:facebook', 'geosite:messenger'], ips: ['geoip:facebook'] },
  youtube: {
    name: 'YouTube',
    domains: ['geosite:youtube', 'full:youtubei.googleapis.com', 'full:youtube.googleapis.com',
      'full:accounts.google.com', 'full:oauth2.googleapis.com', 'full:play.googleapis.com',
      'full:fonts.googleapis.com', 'full:fonts.gstatic.com'],
  },
  google: { name: 'Google (Search, Gmail, Maps, Drive, Play Store, also opens YouTube)', domains: ['geosite:google'] },
  // From Google's own Gemini firewall list, without its YouTube and advertising addresses.
  // www.google.com is on that list, and it also opens Google Search.
  gemini: {
    name: 'Gemini (also opens Google Search)',
    domains: ['domain:gemini.google.com', 'domain:gemini.google', 'full:bard.google.com', 'full:gemini.gstatic.com',
      'full:www.google.com', 'full:accounts.google.com', 'full:apis.google.com', 'full:ogs.google.com', 'full:play.google.com',
      'full:csp.withgoogle.com', 'domain:clients6.google.com', 'domain:usercontent.google.com', 'full:lh3.google.com',
      'full:lh3.googleusercontent.com', 'full:lh5.googleusercontent.com',
      'full:www.gstatic.com', 'full:ssl.gstatic.com', 'full:fonts.gstatic.com', 'full:maps.gstatic.com',
      'full:encrypted-tbn0.gstatic.com', 'full:encrypted-tbn1.gstatic.com', 'full:encrypted-tbn2.gstatic.com', 'full:encrypted-tbn3.gstatic.com',
      'full:www.googleapis.com', 'full:oauth2.googleapis.com', 'full:fonts.googleapis.com', 'full:maps.googleapis.com',
      'full:content-push.googleapis.com', 'full:jnn-pa.googleapis.com', 'full:geller-pa.googleapis.com',
      'full:robinfrontend-pa.googleapis.com', 'full:proactivebackend-pa.googleapis.com'],
  },
  meet: {
    name: 'Google Meet',
    domains: ['full:meet.google.com', 'full:accounts.google.com', 'full:meetings.googleapis.com', 'full:apis.google.com',
      'full:oauth2.googleapis.com', 'full:ssl.gstatic.com', 'full:fonts.gstatic.com', 'domain:turns.goog'],
    ips: ['74.125.250.0/24', '142.250.82.0/24'],
  },
  x: { name: 'X (Twitter)', domains: ['geosite:twitter'] },
  wikipedia: { name: 'Wikipedia', domains: ['geosite:wikimedia'] },
  bbc: { name: 'BBC (and BBC Persian)', domains: ['geosite:bbc'] },
  spotify: { name: 'Spotify', domains: ['geosite:spotify'] },
  netflix: { name: 'Netflix', domains: ['geosite:netflix'] },
};
