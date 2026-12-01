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
import { readdir, rename } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const isWindows = process.platform === "win32";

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
    extraResource: isWindows ? ["bin/ffmpeg.exe"] : ["bin/ffmpeg"],
  },
  rebuildConfig: {},
  makers: [
    // Fixed installer name so README buttons can link to releases/latest/download/.
    new MakerSquirrel({ setupExe: "MUX-Windows-Setup.exe" }),
    // macOS: the zip is what the in-app updater downloads; the dmg is the
    // drag-to-Applications installer for first installs (fixed name for the
    // README button; CI builds on Apple silicon).
    new MakerZIP({}, ["darwin"]),
    new MakerDMG(
      {
        name: "MUX-macOS-arm64",
        format: "ULFO",
        icon: "./public/icon.icns",
        iconSize: 96,
        additionalDMGOptions: {
          window: { size: { width: 540, height: 380 } },
        },
      },
      ["darwin"]
    ),
    new MakerRpm({}),
    new MakerDeb({}),
  ],
  hooks: {
    /**
     * Re-sign the macOS app ad-hoc as the last packaging step. The fuses plugin
     * signs the Electron binary early, then the packager rewrites Info.plist (name,
     * version, URL scheme), which invalidates that signature. Apple silicon refuses
     * to run apps with a broken signature and macOS reports them as "damaged".
     */
    postPackage: async (_config, { platform, outputPaths }) => {
      if (platform !== "darwin") return;
      for (const outputPath of outputPaths) {
        const apps = (await readdir(outputPath)).filter((name) => name.endsWith(".app"));
        for (const app of apps) {
          const appPath = path.join(outputPath, app);
          await execFileAsync("codesign", ["--force", "--deep", "--sign", "-", appPath]);
          await execFileAsync("codesign", ["--verify", "--deep", "--strict", appPath]);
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
        if (result.platform !== "darwin") continue;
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
      [FuseV1Options.EnableCookieEncryption]: true,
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
