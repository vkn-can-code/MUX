#!/usr/bin/env node

/**
 * Builds the Line Field export tool (native/linefield-export, Rust) for each
 * target arch and puts it in desktop/bin/, where Electron Forge picks it up
 * like ffmpeg:
 *   bin/linefield-export(.exe)            the first (or only) arch
 *   bin/linefield-export-darwin-<arch>    one per arch for multi-arch Mac builds
 *
 * Needs Rust (rustup). Arches come from MUX_TARGET_ARCH ("arm64,x64") or this
 * machine's arch.
 */
import { execFileSync } from "node:child_process";
import { copyFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const manifest = path.join(root, "native", "linefield-export", "Cargo.toml");
const bin = path.join(root, "bin");

/** @type {Record<string, string | undefined>} */
const TRIPLES = {
  "darwin-arm64": "aarch64-apple-darwin",
  "darwin-x64": "x86_64-apple-darwin",
  "win32-x64": "x86_64-pc-windows-msvc",
  "win32-arm64": "aarch64-pc-windows-msvc",
  "linux-x64": "x86_64-unknown-linux-gnu",
  "linux-arm64": "aarch64-unknown-linux-gnu",
};

const archs = (process.env.MUX_TARGET_ARCH || process.arch).split(",").map((a) => a.trim());
const exe = process.platform === "win32" ? ".exe" : "";
await mkdir(bin, { recursive: true });

for (const [i, arch] of archs.entries()) {
  const triple = TRIPLES[`${process.platform}-${arch}`];
  if (!triple) throw new Error(`No Rust target for ${process.platform}-${arch}.`);
  try {
    execFileSync("rustup", ["target", "add", triple], { stdio: "inherit" });
  } catch {
    // No rustup (a system Rust): cargo reports a missing target itself.
  }
  execFileSync(
    "cargo",
    ["build", "--release", "--locked", "--manifest-path", manifest, "--target", triple],
    {
      stdio: "inherit",
      // Windows: link the C runtime in, so exports don't need the Visual C++
      // runtime installed (VCRUNTIME140.dll is missing on a clean Windows).
      env:
        process.platform === "win32"
          ? { ...process.env, RUSTFLAGS: "-C target-feature=+crt-static" }
          : process.env,
    }
  );
  const built = path.join(
    root,
    "native",
    "linefield-export",
    "target",
    triple,
    "release",
    `linefield-export${exe}`
  );
  if (i === 0) await copyFile(built, path.join(bin, `linefield-export${exe}`));
  if (process.platform === "darwin") {
    await copyFile(built, path.join(bin, `linefield-export-darwin-${arch}`));
  }
  console.log(`[linefield-export] ${process.platform}-${arch}: ${built}`);
}
