# Family VPN

Run a small VPN for your family from a Windows PC at home. Each person gets one link and one simple Android app. You decide which apps and websites open through it.

- **Server and control panel** (`server/`): starts [Xray](https://github.com/XTLS/Xray-core) (VLESS with REALITY) and serves a local web panel. Plain Node.js with no packages to install.
- **Android app** (`android/`): paste a link once, then press Connect. English and Persian, no ads, accounts or tracking.

Instructions for the people who use the app: [English](docs/guide.md), [فارسی](docs/guide.fa.md) · Plan: [docs/ROADMAP.md](docs/ROADMAP.md) · Changes: [CHANGELOG.md](CHANGELOG.md)

## What the panel does

- Add, pause and delete people, and set a monthly limit in GB for each.
- Allow only chosen apps and websites, for everyone or for one person. Everything else is blocked.
- Lock each link to the first phone that uses it. A new phone needs a new link.
- Show downloads per person by hour and day.
- Show recent sites, to find out which addresses an app needs. This is off by default, never saved to disk, and you should tell your family before you turn it on.

The panel opens only on the server computer itself and needs a password. The VPN runs only while that computer is on your home network, and people using it can't reach other devices in your home.

## Before you start

- **Using or running a VPN is restricted in some countries.** Check the law where you and your family live. Traffic leaves from your home connection, so it looks like yours.
- No protocol is certain to get through every network. Try it with one person first.
- You need a Windows 10 or 11 PC that stays on, [Node.js](https://nodejs.org) 22 or newer, and a **public IPv4 address** from your internet provider. If your router's WAN address starts with `100.64` to `100.127`, `10.`, `172.16` to `172.31`, or `192.168.`, you don't have one; ask your provider for it.

## 1. Prepare your router

1. Turn on DDNS, so your home keeps one name when its address changes.
2. Reserve a fixed local address for the server PC.
3. Forward TCP port 443 to that address.

## 2. Set up the server

1. Download this repository to the PC and connect to your home network.
2. Open PowerShell **as administrator** in the `server` folder and run:

   ```powershell
   powershell -ExecutionPolicy Bypass -File .\setup-admin.ps1
   ```

   It asks for your DDNS name and a website to look like, downloads Xray and checks its checksum, opens port 443 on private networks, and keeps the PC awake while plugged in, also with the lid closed.
3. Start the server from a normal window:

   ```powershell
   node server.js
   ```

4. Open <http://127.0.0.1:8088>, choose a password, tick the allowed apps, and add a person.

To start it with Windows, make a task in Task Scheduler that runs `node server.js` in the `server` folder when you log on.

Everything private is stored in `server/data`, which git ignores. The DDNS name can be changed later in the panel. For the other settings, see [settings.example.json](server/settings.example.json). To reset a forgotten panel password, delete `server/data/auth.json` and restart.

## 3. Make the Android app

GitHub builds the app without a signature. You sign it with your own key.

1. Fork this repository, open **Actions**, enable workflows, and run **Build**. Download `family-vpn-unsigned` from the finished run.
2. Unzip it into `android/build-output`.
3. Run `powershell -ExecutionPolicy Bypass -File .\android\sign-app.ps1`. It needs Java, which comes with [Android Studio](https://developer.android.com/studio).

The result is `android/family-vpn.apk`. Your key is in `android/signing`: keep it private and backed up, because updates must be signed with the same key.

## 4. Give it to your family

Send each person the app file, and in the panel press **Copy link** and send them their own link. Links are secrets: anyone who uses a link first gets that place. The app needs Android 7 or newer.

Only this app works with the links. Other VPN apps can't do the first-use registration.

## If it doesn't work

| Problem | Check |
| --- | --- |
| Panel says it is off because of the home network | The PC must be on the network where you ran the setup. New router? Delete `server/data/settings.json` and run the setup again. |
| Works at home but not outside | Port forwarding, the public IPv4 address, and the DDNS name |
| Works outside but not at home | Some routers can't reach their own public address from inside. Test with mobile data. |
| An app only partly opens | Turn on recent sites for a moment and add the blocked addresses |

## Never publish

`server/data`, `android/signing`, personal links, or screenshots of the panel. They hold your keys, home address and people's names.

## License

[MIT](LICENSE). Xray-core is a separate project under the Mozilla Public License 2.0. It is downloaded or built from its own source, and the Android app contains it.
