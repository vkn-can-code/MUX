import { spawn } from "child_process";

/** Everything the export tool needs for one job. */
export interface ExportRequest {
  /** The linefield-export binary. */
  binary: string;
  ffmpeg: string;
  input: string;
  /** An .mp4 file, or a folder for PNG frames. */
  output: string;
  /** Output height in pixels (the width follows the video's shape). */
  height: number;
  /** ffmpeg encoder; the tool picks one for the platform when omitted. */
  encoder?: string;
}

export class ExportCancelledError extends Error {
  constructor() {
    super("Upscale cancelled");
    this.name = "ExportCancelledError";
  }
}

/**
 * Runs the export tool. `onProgress` gets frames done and the expected total
 * (from its `progress <done> <total>` lines). No Electron imports, so it can be
 * tested with plain Node.
 */
export function runExport(
  request: ExportRequest,
  onProgress: (done: number, total: number) => void
): { finished: Promise<void>; cancel: () => void } {
  const args = [
    "--input",
    request.input,
    "--output",
    request.output,
    "--height",
    String(request.height),
    "--ffmpeg",
    request.ffmpeg,
  ];
  if (request.encoder) args.push("--encoder", request.encoder);
  const child = spawn(request.binary, args, { stdio: ["ignore", "pipe", "pipe"] });
  let cancelled = false;
  let stderrTail = "";
  let pending = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => {
    pending += chunk;
    const lines = pending.split("\n");
    pending = lines.pop() ?? "";
    for (const line of lines) {
      const match = /^progress (\d+) (\d+)$/.exec(line.trim());
      if (match) onProgress(Number(match[1]), Number(match[2]));
    }
  });
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk: string) => {
    stderrTail = (stderrTail + chunk).slice(-2000);
  });
  const finished = new Promise<void>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code) => {
      if (cancelled) reject(new ExportCancelledError());
      else if (code === 0) resolve();
      else {
        const message = stderrTail
          .trim()
          .split("\n")
          .pop()
          ?.replace(/^linefield-export: /, "");
        reject(new Error(message || `The upscaler stopped (exit code ${String(code)})`));
      }
    });
  });
  return {
    finished,
    cancel: () => {
      cancelled = true;
      child.kill("SIGTERM");
    },
  };
}
