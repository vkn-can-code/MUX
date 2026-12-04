import { protocol } from "electron";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";

import { downloadManager } from "@/main/ipc/download/download-manager";

/**
 * Plays downloaded episodes in MUX's own player. `mux-media://download/<id>`
 * serves the file of one finished download, looked up by id: the renderer can't
 * name arbitrary paths, only downloads MUX made. Supports Range requests so
 * seeking works.
 */
export const DOWNLOAD_MEDIA_SCHEME = "mux-media";

/** Must run before the app is ready. */
export function registerDownloadMediaScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: DOWNLOAD_MEDIA_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        stream: true,
        supportFetchAPI: true,
        corsEnabled: true,
      },
    },
  ]);
}

const CORS = { "Access-Control-Allow-Origin": "*" };

export function handleDownloadMediaProtocol(): void {
  protocol.handle(DOWNLOAD_MEDIA_SCHEME, async (request) => {
    const url = new URL(request.url);
    const id = decodeURIComponent(url.pathname.replace(/^\//, ""));
    const item = url.hostname === "download" ? downloadManager.getCompleted(id) : null;
    if (!item) return new Response("Not found", { status: 404, headers: CORS });

    let size: number;
    try {
      size = (await stat(item.savePath)).size;
    } catch {
      return new Response("File missing", { status: 404, headers: CORS });
    }
    const type = item.savePath.toLowerCase().endsWith(".mkv") ? "video/x-matroska" : "video/mp4";
    const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("range") ?? "");
    if (range && size > 0) {
      let start = range[1] ? Number(range[1]) : NaN;
      let end = range[2] ? Number(range[2]) : size - 1;
      if (Number.isNaN(start)) {
        // "bytes=-N": the last N bytes.
        start = Math.max(0, size - end);
        end = size - 1;
      }
      end = Math.min(end, size - 1);
      if (start > end || start >= size) {
        return new Response(null, {
          status: 416,
          headers: { ...CORS, "Content-Range": `bytes */${size}` },
        });
      }
      const stream = createReadStream(item.savePath, { start, end });
      return new Response(Readable.toWeb(stream) as ReadableStream, {
        status: 206,
        headers: {
          ...CORS,
          "Content-Type": type,
          "Accept-Ranges": "bytes",
          "Content-Length": String(end - start + 1),
          "Content-Range": `bytes ${start}-${end}/${size}`,
        },
      });
    }
    return new Response(Readable.toWeb(createReadStream(item.savePath)) as ReadableStream, {
      status: 200,
      headers: {
        ...CORS,
        "Content-Type": type,
        "Accept-Ranges": "bytes",
        "Content-Length": String(size),
      },
    });
  });
}
