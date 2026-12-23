# Family VPN

Run a small VPN for your family from a Windows PC at home. Each person gets one link and one simple Android app. You decide which apps and websites open through it.

- **Server and control panel** (`server/`): starts [Xray](https://github.com/XTLS/Xray-core) (VLESS with REALITY) and serves a local web panel. Plain Node.js without extra packages. One installer sets it all up.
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
- You need a Windows 10 or 11 PC that stays on, and a **public IPv4 address** from your internet provider. If your router's WAN address starts with `100.64` to `100.127`, `10.`, `172.16` to `172.31`, or `192.168.`, you don't have one; ask your provider for it.

## 1. Install the server

1. On the PC, connected to your home network, press **Code → Download ZIP** at the top of this page.
2. Right-click the ZIP file, choose **Extract All**, and open the new folder.
3. Double-click **Install.cmd**. If Windows warns about an unknown publisher, choose **More info → Run anyway**, then allow the permission question.

The installer asks whether you are at home and for your DDNS name, if your router has one. It does the rest: it downloads Node.js and Xray from their official pages and checks them, makes your private keys, opens port 443 on private networks, keeps the PC awake while plugged in (also with the lid closed), and starts the server now and every time Windows starts.

You can delete the downloaded folder afterwards.

## 2. Set up your router

No program can safely do this part for you. The installer shows the exact addresses to use.

1. Reserve a fixed local address for the PC (DHCP reservation).
2. Forward TCP port 443 to that address (port forwarding).
3. Turn on DDNS if your router has it, so your home keeps one name when its address changes. Without it, everyone's link stops working when the address changes. You can type the new name in the panel later, then send everyone their link again.

Then open **Family VPN** on your desktop, choose a password, tick the allowed apps, and add a person.

### Update, stop or remove

- **Update:** download the new version and open **Install.cmd** again. People, links and settings stay. Everyone is disconnected for a moment.
- **Turn off automatic start:** open Task Scheduler and disable the task **Family VPN**.
- **Remove:** open **Uninstall.cmd**. Your people and keys stay in `%LOCALAPPDATA%\FamilyVPN\data` until you delete that folder.
- **Forgot the panel password:** delete `auth.json` in that folder and restart the PC.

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
| Panel says it is off because of the home network | The PC must be on the network where you installed it. New router? Open **Install.cmd** again. |
| Works at home but not outside | Port forwarding, the public IPv4 address, and the DDNS name |
| Works outside but not at home | Some routers can't reach their own public address from inside. Test with mobile data. |
| An app only partly opens | Turn on recent sites for a moment and add the blocked addresses |

## Never publish

`%LOCALAPPDATA%\FamilyVPN\data`, `server/data`, `android/signing`, personal links, or screenshots of the panel. They hold your keys, home address and people's names.

## License

[MIT](LICENSE). Xray-core is a separate project under the Mozilla Public License 2.0. It is downloaded or built from its own source, and the Android app contains it.
