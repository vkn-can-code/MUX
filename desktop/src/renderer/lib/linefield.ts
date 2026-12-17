/// <reference types="@webgpu/types" />

/**
 * Line Field upscaler: MUX's own, built for anime and for low GPU use.
 *
 * Pass 1 runs once per source pixel and measures each edge (brightness range,
 * steepness, direction). Pass 2 runs once per output pixel and redraws real
 * edges as contours exactly one output pixel wide, from a signed distance
 * field derived from the image, so lines stay sharp and smooth at any size.
 * Because the expensive work happens at the video's own resolution, 4K, 8K
 * and 16K output differ only in the cheap second pass (about 1.4 ms, 2.8 ms
 * and 8 ms per frame on an M4 Pro; see the WGSL files for details).
 *
 * Before that, an optional AI restore (Anime4K's Restore network by bloc97,
 * MIT, from anime4k-webgpu) cleans compression damage and blur and thins the
 * ink lines.
 * It also runs at the video's own size, so its cost doesn't grow with the
 * output either: the learned improvement plus Line Field's sharp edges, at
 * a fixed price.
 *
 * The shaders live in src/shared/linefield and are also used by the export
 * tool (native/linefield-export), so the player and exports look the same.
 */
import analyzeWgsl from "@/shared/linefield/analyze.wgsl?raw";
import renderWgsl from "@/shared/linefield/render.wgsl?raw";

import { FrameChangeDetector } from "./frame-change-detector";
import type { UpscalerInfo } from "./upscaler";

/** Output size: the screen's own pixels, or a forced size for supersampling and captures. */
export type UpscaleOutput = "auto" | "8k" | "16k";

/** Long side of each forced output. */
const FORCED_LONG_SIDE: Record<Exclude<UpscaleOutput, "auto">, number> = {
  "8k": 7680,
  "16k": 15360,
};

/** Redraw at least this often even if frames look unchanged (bounds any staleness). */
const MAX_REUSED_FRAMES = 6;

let maxSideQuery: Promise<number> | null = null;

/** The largest texture side this GPU allows (16384 on Apple silicon), or 0 without WebGPU. */
export function lineFieldMaxSide(): Promise<number> {
  maxSideQuery ??= (async () => {
    const adapter = await navigator.gpu?.requestAdapter({ powerPreference: "high-performance" });
    return adapter?.limits.maxTextureDimension2D ?? 0;
  })().catch(() => 0);
  return maxSideQuery;
}

/** Whether a forced output fits this GPU. */
export function forcedOutputFits(output: Exclude<UpscaleOutput, "auto">, maxSide: number) {
  return FORCED_LONG_SIDE[output] <= maxSide;
}

/** `w` x `h` scaled to fit inside `boxW` x `boxH`, keeping the aspect ratio. */
function fitInside(w: number, h: number, boxW: number, boxH: number) {
  const scale = Math.min(boxW / w, boxH / h);
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

export interface LineFieldOptions {
  output: UpscaleOutput;
  /** AI restore first: Anime4K's large (best) or medium (fast) network, or none. */
  restore: "best" | "fast" | "off";
  /** Skip redrawing frames that didn't change (see FrameChangeDetector). */
  reuse: boolean;
}

export interface LineFieldCallbacks {
  onLost: () => void;
  onInfo?: (info: UpscalerInfo) => void;
  /** Too slow for the video's frame rate: the caller steps down. */
  onSlow?: () => void;
  /** Keeping up, but using a large share of each frame: worth suggesting frame reuse. */
  onBusy?: () => void;
}

/**
 * Starts upscaling `video` into `canvas`. Resolves with a stop function once
 * the first frame can be drawn; rejects if WebGPU isn't available.
 */
export async function startLineField(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
  options: LineFieldOptions,
  callbacks: LineFieldCallbacks
): Promise<() => void> {
  if (!navigator.gpu) throw new Error("WebGPU is not available");
  if (video.videoWidth === 0) {
    await new Promise<void>((resolve) =>
      video.addEventListener("loadedmetadata", () => resolve(), { once: true })
    );
  }
  const forced = options.output !== "auto";
  // Forced 8K/16K needs the fast GPU; the light Auto mode lets the system choose.
  const adapter = await navigator.gpu.requestAdapter(
    forced ? { powerPreference: "high-performance" } : undefined
  );
  if (!adapter) throw new Error("No GPU adapter");
  const maxSide = adapter.limits.maxTextureDimension2D;
  const device = await adapter.requestDevice({
    requiredLimits: { maxTextureDimension2D: maxSide },
  });
  let stopped = false;
  void device.lost.then(() => {
    if (!stopped) callbacks.onLost();
  });

  const width = video.videoWidth;
  const height = video.videoHeight;
  let out: { width: number; height: number };
  if (options.output !== "auto") {
    const side = Math.min(FORCED_LONG_SIDE[options.output], maxSide);
    out = fitInside(width, height, side, side);
  } else {
    // The screen's own pixels for the player's area; never below the video's
    // size (the compositor shrinks better than sampling can).
    const area = (canvas.parentElement ?? canvas).getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const shown = fitInside(width, height, area.width * dpr, area.height * dpr);
    out =
      shown.height > height
        ? fitInside(width, height, Math.min(shown.width, maxSide), Math.min(shown.height, maxSide))
        : { width, height };
  }
  canvas.width = out.width;
  canvas.height = out.height;

  const context = canvas.getContext("webgpu");
  if (!context) throw new Error("No WebGPU canvas context");
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: "opaque" });

  // The restore network works in 16-bit float; Line Field alone is fine with 8-bit.
  const source = device.createTexture({
    size: [width, height],
    format: options.restore === "off" ? "rgba8unorm" : "rgba16float",
    usage:
      GPUTextureUsage.TEXTURE_BINDING |
      GPUTextureUsage.COPY_DST |
      GPUTextureUsage.COPY_SRC |
      GPUTextureUsage.RENDER_ATTACHMENT,
  });
  // AI restore at the video's size; Line Field then reads its output.
  let restore: { pass(encoder: GPUCommandEncoder): void; getOutputTexture(): GPUTexture } | null =
    null;
  if (options.restore !== "off") {
    const { CNNM, CNNVL } = await import("anime4k-webgpu");
    restore =
      options.restore === "best"
        ? new CNNVL({ device, inputTexture: source })
        : new CNNM({ device, inputTexture: source });
  }
  const frame = restore?.getOutputTexture() ?? source;
  const field = device.createTexture({
    size: [width, height],
    format: "rgba16float",
    usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
  });
  const orient = device.createTexture({
    size: [width, height],
    format: "rgba8unorm",
    usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
  });
  // Focus map: one texel per 8x8 source block.
  const focusWidth = Math.ceil(width / 8);
  const focusHeight = Math.ceil(height / 8);
  const focus = device.createTexture({
    size: [focusWidth, focusHeight],
    format: "rgba16float",
    usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
  });
  const sampler = device.createSampler({
    magFilter: "linear",
    minFilter: "linear",
    addressModeU: "clamp-to-edge",
    addressModeV: "clamp-to-edge",
  });
  // Whole-frame dispatches; the tile list is unused but must be bound.
  const tiles = device.createBuffer({ size: 16, usage: GPUBufferUsage.STORAGE });
  const analyzeParams = device.createBuffer({
    size: 16,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(analyzeParams, 0, new Uint32Array([0, 0, 0, 16]));
  const renderParams = device.createBuffer({
    size: 48,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const params = new ArrayBuffer(48);
  new Float32Array(params, 0, 7).set([width, height, out.width, out.height, 0, 0, 1]);
  new Uint32Array(params, 28, 2).set([0, 16]);
  device.queue.writeBuffer(renderParams, 0, params);

  const analyzeModule = device.createShaderModule({ code: analyzeWgsl });
  const analyzePipeline = device.createComputePipeline({
    layout: "auto",
    compute: { module: analyzeModule, entryPoint: "analyze" },
  });
  const focusPipeline = device.createComputePipeline({
    layout: "auto",
    compute: { module: analyzeModule, entryPoint: "focus" },
  });
  const renderModule = device.createShaderModule({ code: renderWgsl });
  const renderPipeline = device.createRenderPipeline({
    layout: "auto",
    vertex: { module: renderModule, entryPoint: "renderVertex" },
    fragment: { module: renderModule, entryPoint: "renderFragment", targets: [{ format }] },
    primitive: { topology: "triangle-list" },
  });
  const analyzeBind = device.createBindGroup({
    layout: analyzePipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: frame.createView() },
      { binding: 1, resource: field.createView() },
      { binding: 2, resource: orient.createView() },
      { binding: 3, resource: { buffer: analyzeParams } },
      { binding: 4, resource: { buffer: tiles } },
    ],
  });
  const focusBind = device.createBindGroup({
    layout: focusPipeline.getBindGroupLayout(0),
    entries: [
      { binding: 5, resource: field.createView() },
      { binding: 6, resource: focus.createView() },
    ],
  });
  const renderBind = device.createBindGroup({
    layout: renderPipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: frame.createView() },
      { binding: 1, resource: field.createView() },
      { binding: 2, resource: orient.createView() },
      { binding: 3, resource: sampler },
      { binding: 4, resource: { buffer: renderParams } },
      { binding: 7, resource: focus.createView() },
    ],
  });
  const detector = options.reuse ? new FrameChangeDetector(device, source) : null;

  callbacks.onInfo?.({
    sourceHeight: height,
    outputHeight: out.height,
    preset: [
      "Line Field",
      options.restore === "best"
        ? "AI restore"
        : options.restore === "fast"
          ? "fast AI restore"
          : null,
      forced ? `forced ${options.output.toUpperCase()}` : null,
    ]
      .filter(Boolean)
      .join(", "),
  });

  /** Draws the frame already copied into `source`. */
  const draw = () => {
    const encoder = device.createCommandEncoder();
    restore?.pass(encoder);
    const pass = encoder.beginComputePass();
    pass.setPipeline(analyzePipeline);
    pass.setBindGroup(0, analyzeBind);
    pass.dispatchWorkgroups(Math.ceil(width / 8), Math.ceil(height / 8));
    pass.setPipeline(focusPipeline);
    pass.setBindGroup(0, focusBind);
    pass.dispatchWorkgroups(Math.ceil(focusWidth / 8), Math.ceil(focusHeight / 8));
    pass.end();
    const target = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: context.getCurrentTexture().createView(),
          clearValue: { r: 0, g: 0, b: 0, a: 1 },
          loadOp: "clear",
          storeOp: "store",
        },
      ],
    });
    target.setPipeline(renderPipeline);
    target.setBindGroup(0, renderBind);
    target.draw(3);
    target.end();
    detector?.markDrawn(encoder);
    device.queue.submit([encoder.finish()]);
  };

  // Speed guard: median GPU time over 60 frames against the
  // video's frame interval. Over 85%: too slow. Over 40%: busy enough that
  // frame reuse is worth suggesting.
  const gpuTimes: number[] = [];
  let lastMediaTime = -1;
  let frameInterval = 1 / 24;
  let reportedSlow = false;
  let reportedBusy = false;
  const measure = (startedAt: number) => {
    void device.queue.onSubmittedWorkDone().then(() => {
      if (stopped || reportedSlow) return;
      gpuTimes.push((performance.now() - startedAt) / 1000);
      if (gpuTimes.length < 60) return;
      const median = [...gpuTimes].sort((a, b) => a - b)[30] ?? 0;
      gpuTimes.length = 0;
      if (median > frameInterval * 0.85) {
        reportedSlow = true;
        callbacks.onSlow?.();
      } else if (median > frameInterval * 0.4 && !reportedBusy && !options.reuse) {
        reportedBusy = true;
        callbacks.onBusy?.();
      }
    });
  };

  let busy = false;
  let reused = 0;
  let handle = 0;
  const onFrame = (_now: number, meta: VideoFrameCallbackMetadata) => {
    if (stopped) return;
    if (lastMediaTime >= 0 && !video.paused) {
      const delta = meta.mediaTime - lastMediaTime;
      if (delta > 0.005 && delta < 0.2) frameInterval = frameInterval * 0.9 + delta * 0.1;
    }
    lastMediaTime = meta.mediaTime;
    // Previous frame still on the GPU: skip this one rather than queue up lag.
    if (!busy) {
      busy = true;
      void (async () => {
        try {
          const startedAt = performance.now();
          device.queue.copyExternalImageToTexture({ source: video }, { texture: source }, [
            width,
            height,
          ]);
          const changed = detector ? await detector.hasChanged() : true;
          if (stopped) return;
          if (!changed && reused < MAX_REUSED_FRAMES) {
            reused += 1;
            return;
          }
          reused = 0;
          draw();
          if (!video.paused) measure(startedAt);
        } catch {
          if (!stopped) callbacks.onLost();
        } finally {
          busy = false;
        }
      })();
    }
    handle = video.requestVideoFrameCallback(onFrame);
  };
  if (video.readyState >= video.HAVE_CURRENT_DATA) {
    device.queue.copyExternalImageToTexture({ source: video }, { texture: source }, [
      width,
      height,
    ]);
    draw();
  }
  handle = video.requestVideoFrameCallback(onFrame);

  return () => {
    stopped = true;
    video.cancelVideoFrameCallback(handle);
    detector?.destroy();
    source.destroy();
    field.destroy();
    orient.destroy();
    focus.destroy();
    device.destroy();
  };
}
