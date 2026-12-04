<img src="./desktop/public/icon.svg" width="112" alt="MUX app icon"/>

# MUX

![GitHub Release](https://img.shields.io/github/v/release/vkn-can-code/MUX?include_prereleases&label=release)
![Total downloads](https://img.shields.io/github/downloads/vkn-can-code/MUX/total?label=total%20downloads&color=D4FF3A&labelColor=1C1C1C)
![Platforms](https://img.shields.io/badge/platforms-Windows%20%7C%20macOS-1C1C1C)

MUX is a fast, modern anime desktop app for Windows and macOS: browse what's airing, pick up where you left off, and keep episodes for offline viewing.

[Download](#download) · [Features](#features) · [Updates](#updates) · [Build from source](#build-from-source) · [Credits](#credits)

## Features

- **Home**: seasonal highlights, continue watching, what's airing today, new episodes, and the season's top 10
- **Schedule**: the week's airing times in your local time, with an "only shows I'm watching" filter
- **Player**: skip intro, outro, and recap (automatic if you like), autoplay the next episode, keyboard shortcuts, and switching between stream sources if one fails
- **Downloads**: pick sub or dub and quality, download one episode or a whole selection, and browse your library by title
- **Offline mode**: a battery-saving mode that shows only your downloads when you have no connection
- **Notifications**: follow airing shows and get notified when a new episode is out, optionally including your AniList Watching list
- **AniList**: sync your lists and watch progress
- **Player settings**: subtitle size, colour, background and timing; speed and volume remembered per show; choose when an episode counts as watched
- **Storage manager**: see how much space downloads use and auto-delete episodes you've watched
- **Profiles**: separate history, followed shows and AniList / MyAnimeList accounts for each person
- **In-app updates**: new versions download, verify their signature and install from inside the app

## Download

<p>
  <a href="https://github.com/vkn-can-code/MUX/releases/latest/download/MUX-Windows-Setup.exe"><img alt="Download for Windows" height="40" src="https://img.shields.io/badge/-Download_for_Windows-D4FF3A?style=for-the-badge&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCI%2BPHBhdGggZmlsbD0iIzBBMEEwQSIgZD0iTTIgNC41IDEwLjUgMy4zdjguMkgyem05LjUtMS4zTDIyIDEuOHY5LjdIMTEuNXpNMiAxMi41aDguNXY4LjJMMiAxOS41em05LjUgMEgyMnY5LjdsLTEwLjUtMS40eiIvPjwvc3ZnPg%3D%3D&logoColor=0A0A0A"></a>
  &nbsp;
  <a href="https://github.com/vkn-can-code/MUX/releases/latest/download/MUX-macOS-arm64.dmg"><img alt="Download for macOS" height="40" src="https://img.shields.io/badge/-Download_for_macOS-D4FF3A?style=for-the-badge&logo=apple&logoColor=0A0A0A"></a>
</p>

Downloads of the latest version:

<p>
  <img alt="Windows downloads, latest version" src="https://img.shields.io/github/downloads/vkn-can-code/MUX/latest/MUX-Windows-Setup.exe?label=Windows&color=1C1C1C&labelColor=0A0A0A&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCI%2BPHBhdGggZmlsbD0iI0Y1RjVGMCIgZD0iTTIgNC41IDEwLjUgMy4zdjguMkgyem05LjUtMS4zTDIyIDEuOHY5LjdIMTEuNXpNMiAxMi41aDguNXY4LjJMMiAxOS41em05LjUgMEgyMnY5LjdsLTEwLjUtMS40eiIvPjwvc3ZnPg%3D%3D">
  <img alt="macOS downloads, latest version" src="https://img.shields.io/github/downloads/vkn-can-code/MUX/latest/MUX-macOS-arm64.dmg?label=macOS&color=1C1C1C&labelColor=0A0A0A&logo=apple&logoColor=F5F5F0">
</p>

| | File | Works on |
| --- | --- | --- |
| **Windows** | `MUX-Windows-Setup.exe` | Windows 10 and 11, 64-bit (Intel/AMD) |
| **Windows ARM** | [`MUX-Windows-arm64-Setup.exe`](https://github.com/vkn-can-code/MUX/releases/latest/download/MUX-Windows-arm64-Setup.exe) | Windows 11 on ARM (Snapdragon) |
| **macOS** | `MUX-macOS-arm64.dmg` | Macs with Apple silicon (M1 and later) |
| **macOS Intel** | [`MUX-macOS-x64.dmg`](https://github.com/vkn-can-code/MUX/releases/latest/download/MUX-macOS-x64.dmg) | Intel Macs |

Older versions are on the [Releases](https://github.com/vkn-can-code/MUX/releases) page.

### Install on Windows

1. Click **Download for Windows** and open `MUX-Windows-Setup.exe`.
2. If Windows shows **"Windows protected your PC"**, click **More info**, then **Run anyway**. This appears because MUX isn't code-signed yet.
3. MUX installs and opens on its own, and adds itself to the Start menu.

### Install on macOS

1. Click **Download for macOS** and open `MUX-macOS-arm64.dmg`.
2. Drag **MUX** onto the **Applications** folder in the window that opens.
3. Open **MUX** from Applications.
4. The first time, macOS says it can't verify MUX, because the app isn't signed with a paid Apple Developer ID yet. Click **Done**, open **System Settings → Privacy & Security**, scroll down, and click **Open Anyway** next to MUX. Confirm with your password.

You only do step 4 once. Updates installed from inside MUX don't ask again.

<details>
<summary><strong>Troubleshooting</strong></summary>

**macOS: "MUX is damaged and can't be opened."** Version 1.0.0 had a signing bug on Mac; download the latest version instead. To fix a copy you already installed, run this once in Terminal, then open MUX:

```bash
xattr -cr /Applications/MUX.app && codesign --force --deep --sign - /Applications/MUX.app
```

**macOS: no "Open Anyway" button.** Run `xattr -cr /Applications/MUX.app` in Terminal, then open MUX.

**macOS on an Intel Mac.** Download `MUX-macOS-x64.dmg` from the table above (from version 1.1.0).

**Windows: the installer closes and nothing happens.** MUX installs to your user folder and opens when it's done; look for MUX in the Start menu.

</details>

## Updates

MUX checks GitHub for a new version every time it opens, every hour while it stays open, and when you switch back to it. When one is available, a card offers **Download and install**; after the download, **Restart to update** relaunches on the new version. You can also check from **Settings → App version**.

On macOS, keep MUX in your Applications folder so it can update itself.

Updates are signed. Each release file comes with a `.sig` signature made with a key only the MUX maintainer holds. MUX checks it before installing and refuses an update that's unsigned or altered.

## Build from source

Requirements: **Node.js 22 LTS** (Node 26 currently breaks Electron's packaging tools) and npm.

```bash
cd desktop
npm install
npm start          # run in development
npm run make       # build installers for your current OS into desktop/out/make
```

With npm 11, install scripts are blocked by default. If `npm start` says Electron failed to install, run `node node_modules/electron/install.js` once.

### Releasing

1. Bump `version` in `desktop/package.json`, commit, and push a tag:

   ```bash
   git tag v1.0.1 && git push origin v1.0.1
   ```

2. GitHub Actions builds Windows (x64 and ARM) and macOS (Apple silicon and Intel), signs the update files with the `MUX_UPDATE_SIGNING_KEY` secret, and publishes them to a **prerelease**.
3. Check the release, then mark it **Set as the latest release**. Installed apps only update to the latest (non-prerelease) release.

## Credits

MUX is built on [Openanime](https://github.com/wuon/openanime) by wuon, whose provider approach builds on [ani-cli](https://github.com/pystardust/ani-cli). Metadata and schedules come from [AniList](https://anilist.co), and skip timestamps from [AniSkip](https://aniskip.com).

MUX doesn't host any video. Episodes are streamed from third-party sources.

## License

[GPL-3.0](./LICENSE.txt). As a derivative of Openanime, MUX is released under the same license.
