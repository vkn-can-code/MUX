# MUX for Android: plan

Status: proposal, not started. Written December 2026.

## Goal

An Android app with the same core as the desktop app (browse, search, watch, downloads, AniList and MAL sync, profiles), installed from GitHub releases as a signed APK that Google Play Protect accepts without warnings.

iOS is out of scope for now: the App Store will not accept an app that streams from third-party anime sites, and installing outside the store means AltStore-style re-signing every 7 days or an EU-only alternative marketplace. Revisit once Android ships.

## Why not the Play Store

Google Play's policies on copyrighted content and on apps that stream from unlicensed sources make a rejection or a later takedown very likely, and a takedown can suspend the developer account that also signs the APK. Distribution stays on GitHub releases (the same place as desktop), optionally listed in Obtainium so people get updates.

## Play Protect and developer verification

Google now links every Android app to a verified developer through the app's package name and signing key, and certified devices check that link at install time:

- Since September 30, 2026, enforcement covers Brazil, Indonesia, Singapore and Thailand. It expands to all certified devices in 2027.
- Developers register in the Android Developer Console, which needs no Play Store listing.
- Users can still install unregistered apps through an "advanced" flow with extra warnings. A registered, well-behaved app avoids that path entirely.

Sources: [Android Developers Blog](https://android-developers.googleblog.com/2026/03/android-developer-verification-rolling-out-to-all-developers.html), [Android Authority timeline](https://www.androidauthority.com/android-sideloading-changes-timeline-3679204/). Check the blog before starting; Google has changed dates before.

### Steps

1. **Package name.** `com.vkncancode.mux`. Android package names cannot contain hyphens, so the desktop bundle id `com.vkn-can-code.mux` can't be reused. The name is permanent once registered.
2. **Release key (free).** Android doesn't use paid certificates: an APK is signed with a self-signed key made locally, and Android only checks that every update carries the same key. Generate one RSA 4096 key with `keytool`, valid for 30 years, kept beside the desktop keys in `~/.mux-signing/` with an offline backup. It never goes in the repository; CI gets it as a base64 secret, like the desktop signing key. Losing this key means no installed copy can ever update again.
3. **Register.** Create an Android Developer Console account under the maintainer's verified identity (government ID). This is a registration of who owns the key, not a certificate purchase; check the console's current terms for any fee before signing up. Register the package name and the key's SHA-256 certificate fingerprint, and complete the key-ownership check Google asks for (signing a small APK it provides).
4. **Signing scheme.** Sign with `apksigner` using APK Signature Scheme v2 and v3. v3 allows a key rotation later (a signed lineage) without breaking updates.
5. **Behave like a trusted app.** Play Protect's scanner flags patterns, so the app must avoid them:
   - Target the current Android SDK (API 36) and keep up each year.
   - No code downloaded at runtime: all provider code ships inside the APK. A provider fix means a new release, not a remote script.
   - The fewest permissions: `INTERNET`, `FOREGROUND_SERVICE` plus `FOREGROUND_SERVICE_DATA_SYNC` for downloads, and `POST_NOTIFICATIONS`. No storage, contacts or accessibility permissions.
   - In-app updates: open the release page and let Android's installer take over. Avoid `REQUEST_INSTALL_PACKAGES`, which draws extra scrutiny. Obtainium covers automatic updates.
   - No obfuscation beyond R8's normal shrinking, so a reviewer can read the code.
6. **Check every build.** CI runs `apksigner verify --print-certs` and fails unless the certificate fingerprint matches the registered one. CI also writes a `.sig` file for each APK with the existing update-signing key, as desktop releases already do.
7. **If Play Protect flags it anyway**, submit the APK through Google's Play Protect appeal form for false positives, with the GitHub source link.

## Architecture

The desktop app splits into an Electron main process (Node: provider scraping, request headers, a local stream proxy, ffmpeg, downloads, secure storage) and a React renderer. Android has no Node, so:

- **UI: Capacitor + the existing React renderer.** Most screens carry over. Layouts need a touch pass: bottom navigation instead of the sidebar, larger tap targets, and the player bar from 1.3.1.
- **Shared core package.** Move provider logic, AniList/MAL clients, skip times and the history and profile rules from `desktop/src/main` into `packages/core`. It holds plain TypeScript with no Electron or Node imports. Network access goes through a small interface: Electron implements it with Node `fetch`, Android with Capacitor's native HTTP, which sends any headers and isn't bound by browser CORS.
- **Hidden-browser scraping** (HiAnime, AniDB and FlixCloud use a hidden `BrowserWindow` today) becomes an off-screen Android `WebView` behind the same interface.
- **Playback: Media3 ExoPlayer** through a native Capacitor plugin. It plays HLS and MP4 with per-request headers (Referer, Origin), which replaces the desktop stream proxy. It also handles subtitles (WebVTT), quality switching, picture-in-picture (the mobile mini player) and background audio.
- **No ffmpeg.** Media3 plays and downloads the HLS streams directly; the transcoding that desktop needs for some sources is checked per provider and dropped where possible.
- **Downloads: Media3 `DownloadManager`** in a foreground service, saved to app storage, shown in the same Downloads screen.
- **Secrets:** AniList and MAL tokens in the Android Keystore (`EncryptedSharedPreferences`), the equivalent of desktop's `secret-store.ts`.
- **Kept from desktop:** profiles with PIN and kids mode, watch party (WebRTC works in the WebView, and Trystero is unchanged), AniList resume across devices, skip intro and outro.
- **Upscaler:** off on mobile at first. WebGPU on Android WebView is limited and drains battery. A later option is a GLSL pass on ExoPlayer's video surface.

## Milestones

1. **Core extraction (desktop only).** Move shared logic into `packages/core` and switch desktop to it with no visible change, then ship a desktop release to prove it.
2. **Android shell.** Capacitor project in `mobile/`: browse, search, show pages, AniList login.
3. **Playback.** ExoPlayer plugin, one provider end to end (HiAnime), then the rest. Skip times, subtitles, history.
4. **Signing and registration.** Key, Developer Console registration, CI build that signs, verifies the fingerprint and publishes `MUX-Android.apk` with its `.sig` to the GitHub release.
5. **Downloads, profiles, watch party.**
6. **Beta.** Test on a few real devices (including one in an enforcement region if possible, or with the verification test flag), then a public release.

## Decisions needed from the maintainer

- Creating the Android Developer Console account: it requires the maintainer's own identity documents. Nobody else can do this step. No certificate needs to be bought; the signing key is self-made.
- The package name above, since it can never change.
- Whether to support Android TV (D-pad navigation) in the first release or later.
