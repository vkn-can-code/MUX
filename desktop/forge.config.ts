import { MakerDeb } from "@electron-forge/maker-deb";
import { MakerDMG } from "@electron-forge/maker-dmg";
import { MakerRpm } from "@electron-forge/maker-rpm";
import { MakerSquirrel } from "@electron-forge/maker-squirrel";
import { MakerZIP } from "@electron-forge/maker-zip";
import { FusesPlugin } from "@electron-forge/plugin-fuses";
import { VitePlugin } from "@electron-forge/plugin-vite";
import type { ForgeConfig } from "@electron-forge/shared-types";
import { FuseV1Options, FuseVersion } from "@electron/fuses";
import { execFile } from "node:child_process";
import { createHash, createPrivateKey, createPublicKey, sign, verify } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { copyFile, readFile, readdir, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

// Packaging on Node 25+ stops silently while unzipping Electron (no error, no
// output folder). CI uses Node 22; fail loudly instead of producing nothing.
const nodeMajor = Number(process.versions.node.split(".")[0]);
// Only packaging is affected: `npm start` works on newer Node.
const isPackagingCommand = /(^|[\s/-])(package|make|publish)(\.js)?(\s|$)/.test(
  process.argv.join(" ")
);
if (nodeMajor >= 25 && isPackagingCommand) {
  throw new Error(
    `Node ${process.versions.node} can't package MUX (Electron's unzip step stops silently). Use Node 22, as in CI (see desktop/.nvmrc).`
  );
}
const isWindows = process.platform === "win32";

/**
 * Update signing. The private Ed25519 key comes from MUX_UPDATE_SIGNING_KEY (PEM,
 * a GitHub Actions secret). Every installer/update file X gets X.sig: base64 of
 * the signature over X's SHA-256 digest (checked by src/main/update-signature.ts).
 * CI refuses to build without the key, so no unsigned release goes out (the app
 * would refuse to install it).
 */
async function signFile(filePath: string, keyPem: string): Promise<string> {
  const signature = sign(null, await sha256File(filePath), createPrivateKey(keyPem));
  const sigPath = `${filePath}.sig`;
  await writeFile(sigPath, signature.toString("base64") + "\n", "utf8");
  return sigPath;
}

async function sha256File(filePath: string): Promise<Buffer> {
  const hash = createHash("sha256");
  await pipeline(createReadStream(filePath), hash);
  return hash.digest();
}

/**
 * Release check: every published file's signature must verify against the public
 * key built into the app (src/main/update-signature.ts). A mismatched signing
 * secret would otherwise ship updates that every installed copy refuses.
 */
async function verifyReleaseSignatures(artifacts: string[]): Promise<void> {
  const source = await readFile(path.resolve("src/main/update-signature.ts"), "utf8");
  const pem = /-----BEGIN PUBLIC KEY-----[\s\S]+?-----END PUBLIC KEY-----/.exec(source)?.[0];
  if (!pem) throw new Error("[verify] public key not found in src/main/update-signature.ts");
  const publicKey = createPublicKey(pem);
  for (const artifact of artifacts) {
    if (artifact.endsWith(".sig")) continue;
    const signature = Buffer.from((await readFile(`${artifact}.sig`, "utf8")).trim(), "base64");
    if (!verify(null, await sha256File(artifact), publicKey, signature)) {
      throw new Error(`[verify] ${path.basename(artifact)}: signature doesn't match the app's key`);
    }
  }
  console.log(
    `[verify] ${artifacts.filter((a) => !a.endsWith(".sig")).length} files signed and verified`
  );
}

const config: ForgeConfig = {
  packagerConfig: {
    asar: true,
    icon: "./public/icon",
    protocols: [
      {
        name: "MUX",
        schemes: ["openanime"],
      },
    ],
    // Must match `package.json` `name` — MakerDeb looks up the binary by that name.
    // If this differs (e.g. "openanime"), the .deb step fails on Linux CI.
    executableName: "Openanime",
    // Own bundle identifier (otherwise Electron's default, com.github.Electron).
    appBundleId: "com.vkn-can-code.mux",
    /**
     * Ship ffmpeg alongside the app so the main process can execute it from a
     * packaged build. The binary is downloaded into bin/ by scripts/download-ffmpeg.mjs
     * (npm install / package) — it is not committed.
     */
    extraResource: [
      isWindows ? "bin/ffmpeg.exe" : "bin/ffmpeg",
      // The Line Field export tool (Rust), built by scripts/build-linefield-export.mjs.
      // Optional locally (needs Rust): without it, upscaled exports are unavailable.
      ...[isWindows ? "bin/linefield-export.exe" : "bin/linefield-export"].filter((file) =>
        existsSync(file)
      ),
    ],
  },
  rebuildConfig: {},
  makers: [
    // Fixed installer name so README buttons can link to releases/latest/download/.
    // x64 keeps its original name (old releases and README links use it).
    new MakerSquirrel((arch) => ({
      setupExe: arch === "arm64" ? "MUX-Windows-arm64-Setup.exe" : "MUX-Windows-Setup.exe",
    })),
    // macOS: the zip is what the in-app updater downloads; the dmg is the
    // drag-to-Applications installer for first installs (fixed name for the
    // README button; CI builds on Apple silicon).
    new MakerZIP({}, ["darwin"]),
    new MakerDMG(
      (arch) => ({
        name: `MUX-macOS-${arch}`,
        format: "ULFO",
        icon: "./public/icon.icns",
        iconSize: 96,
        additionalDMGOptions: {
          window: { size: { width: 540, height: 380 } },
        },
      }),
      ["darwin"]
    ),
    new MakerRpm({}),
    new MakerDeb({}),
  ],
  hooks: {
    /**
     * Re-sign the macOS app as the last packaging step (MUX's certificate in CI,
     * ad hoc locally). The fuses plugin
     * signs the Electron binary early, then the packager rewrites Info.plist (name,
     * version, URL scheme), which invalidates that signature. Apple silicon refuses
     * to run apps with a broken signature and macOS reports them as "damaged".
     */
    postPackage: async (_config, { platform, arch, outputPaths }) => {
      if (platform !== "darwin") return;
      const multiArch = (process.env.MUX_TARGET_ARCH ?? "").includes(",");
      for (const outputPath of outputPaths) {
        // In a multi-arch build Forge passes the whole list ("arm64,x64") as
        // `arch`, so take each app's arch from its folder (out/MUX-darwin-x64).
        const outArch = /-darwin-(arm64|x64|universal)$/.exec(outputPath)?.[1] ?? arch;
        // Multi-arch builds download one ffmpeg per arch; extraResource copied
        // the first, so put the matching one in place.
        const archFfmpeg = path.resolve("bin", `ffmpeg-darwin-${outArch}`);
        const hasArchFfmpeg = await stat(archFfmpeg).then(
          () => true,
          () => false
        );
        if (multiArch && !hasArchFfmpeg) {
          throw new Error(`Missing ${archFfmpeg} for a multi-arch build.`);
        }
        const apps = (await readdir(outputPath)).filter((name) => name.endsWith(".app"));
        for (const app of apps) {
          const appPath = path.join(outputPath, app);
          const bundledFfmpeg = path.join(appPath, "Contents", "Resources", "ffmpeg");
          if (hasArchFfmpeg) await copyFile(archFfmpeg, bundledFfmpeg);
          // A wrong-arch ffmpeg breaks downloads on that Mac: fail the build instead.
          const expected = outArch === "x64" ? "x86_64" : outArch;
          const { stdout: ffArchs } = await execFileAsync("lipo", ["-archs", bundledFfmpeg]);
          if (!ffArchs.trim().split(/\s+/).includes(expected)) {
            throw new Error(`${app} (${outArch}) bundles a ${ffArchs.trim()} ffmpeg.`);
          }
          console.log(`[ffmpeg] ${app} (${outArch}): ${ffArchs.trim()}`);
          // Same for the Line Field export tool, when it was built.
          const archExport = path.resolve("bin", `linefield-export-darwin-${outArch}`);
          const bundledExport = path.join(appPath, "Contents", "Resources", "linefield-export");
          if (existsSync(archExport)) {
            await copyFile(archExport, bundledExport);
            const { stdout: exportArchs } = await execFileAsync("lipo", ["-archs", bundledExport]);
            if (!exportArchs.trim().split(/\s+/).includes(expected)) {
              throw new Error(
                `${app} (${outArch}) bundles a ${exportArchs.trim()} linefield-export.`
              );
            }
          }
          // MUX's own certificate in CI (stable identity: the Keychain remembers
          // "Always Allow" across updates); ad hoc for local builds.
          const identity = process.env.MUX_MAC_SIGN_IDENTITY?.trim();
          if (!identity && process.env.GITHUB_ACTIONS) {
            throw new Error("MUX_MAC_SIGN_IDENTITY is not set: refusing an ad-hoc signed release.");
          }
          const keychain = process.env.MUX_MAC_SIGN_KEYCHAIN?.trim();
          await execFileAsync("codesign", [
            "--force",
            "--deep",
            "--sign",
            identity || "-",
            ...(keychain ? ["--keychain", keychain] : []),
            appPath,
          ]);
          await execFileAsync("codesign", ["--verify", "--deep", "--strict", appPath]);
          if (identity) {
            // The designated requirement is printed on stdout.
            const { stdout } = await execFileAsync("codesign", ["-dr", "-", appPath]);
            console.log(`[sign] ${app} (${outArch}): ${stdout.trim().split("\n").pop() ?? ""}`);
          }
        }
      }
    },
    /**
     * Give the macOS zip a fixed name (MUX-macOS-darwin-<arch>.zip) for the same
     * stable download link. Keeps "darwin-<arch>" and ".zip": the in-app updater
     * finds the Mac asset by those.
     */
    postMake: async (_config, results) => {
      for (const result of results) {
        if (result.platform === "darwin") {
          result.artifacts = await Promise.all(
            result.artifacts.map(async (artifact) => {
              if (!artifact.endsWith(".zip")) return artifact;
              const renamed = path.join(
                path.dirname(artifact),
                `MUX-macOS-darwin-${result.arch}.zip`
              );
              await rename(artifact, renamed);
              return renamed;
            })
          );
        }
        /**
         * Windows ARM: Squirrel names its files like the x64 build (RELEASES,
         * Openanime-<v>-full.nupkg), which would collide in the GitHub release.
         * Upload them as RELEASES-arm64 and MUX-Windows-arm64-<v>-full.nupkg; the
         * in-app updater downloads them and restores the names Squirrel expects.
         * RELEASES-arm64 keeps its content, so it still names the original nupkg.
         */
        if (result.platform === "win32" && result.arch === "arm64") {
          const version = String((result.packageJSON as { version?: string }).version);
          result.artifacts = await Promise.all(
            result.artifacts.map(async (artifact) => {
              const base = path.basename(artifact);
              let next: string | null = null;
              if (base === "RELEASES") next = "RELEASES-arm64";
              else if (base.endsWith("-full.nupkg"))
                next = `MUX-Windows-arm64-${version}-full.nupkg`;
              if (!next) return artifact;
              const renamed = path.join(path.dirname(artifact), next);
              await rename(artifact, renamed);
              return renamed;
            })
          );
        }
      }

      // Sign every file that gets published.
      const keyPem = process.env.MUX_UPDATE_SIGNING_KEY?.trim();
      if (!keyPem) {
        if (process.env.GITHUB_ACTIONS) {
          throw new Error("MUX_UPDATE_SIGNING_KEY is not set: refusing to build unsigned updates.");
        }
        console.warn("[sign] MUX_UPDATE_SIGNING_KEY not set: local build is unsigned.");
        return results;
      }
      for (const result of results) {
        const sigs: string[] = [];
        for (const artifact of result.artifacts) {
          if (artifact.endsWith(".sig")) continue;
          sigs.push(await signFile(artifact, keyPem));
        }
        result.artifacts.push(...sigs);
        await verifyReleaseSignatures(result.artifacts);
      }
      return results;
    },
  },
  plugins: [
    new VitePlugin({
      // `build` can specify multiple entry builds, which can be Main process, Preload scripts, Worker process, etc.
      // If you are familiar with Vite configuration, it will look really familiar.
      build: [
        {
          // `entry` is just an alias for `build.lib.entry` in the corresponding file of `config`.
          entry: "src/main/main.ts",
          config: "vite.main.config.ts",
        },
        {
          entry: "src/main/preload.ts",
          config: "vite.preload.config.ts",
        },
      ],
      renderer: [
        {
          name: "main_window",
          config: "vite.renderer.config.ts",
        },
      ],
    }),
    // Fuses are used to enable/disable various Electron functionality
    // at package time, before code signing the application
    new FusesPlugin({
      version: FuseVersion.V1,
      [FuseV1Options.RunAsNode]: false,
      // Not on Mac: without an Apple Team ID, Keychain access is tied to each
      // build, so every update would ask for the login password (see secret-store.ts).
      [FuseV1Options.EnableCookieEncryption]: process.platform !== "darwin",
      [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
      [FuseV1Options.EnableNodeCliInspectArguments]: false,
      [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
      [FuseV1Options.OnlyLoadAppFromAsar]: true,
    }),
  ],
  publishers: [
    {
      name: "@electron-forge/publisher-github",
      config: {
        repository: {
          owner: "vkn-can-code",
          name: "MUX",
        },
        prerelease: true,
      },
    },
  ],
};

export default config;
