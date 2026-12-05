/// <reference types="@webgpu/types" />
/**
 * Anime4K upscaler on the GPU (WebGPU), drawn to a canvas over the video. All
 * local: the shaders ship inside MUX and run on this computer's graphics card;
 * nothing is sent anywhere. Uses the shader pipelines from anime4k-webgpu (MIT,
 * Anime4K by bloc97) with our own render loop, so it can be stopped and its GPU
 * memory freed. The library (~3.5 MB) loads only the first time it's turned on.
 *
 * sharpen: restore only (CNN, medium) at the video's own resolution: cheap.
 * upscale: Anime4K's preset for the source (A for 1080p, B for 720p, C for
 *          480p and below), upscaled to the size it's shown at.
 * max:     the stronger presets (A+A, B+B, C+A), for capable GPUs.
 */
export type Anime4KMode = "off" | "sharpen" | "upscale" | "max";

/** Set when the speed guard stepped down from a heavier mode this session. */
let stepDownNote: string | null = null;
export function anime4kStepDownNote(): string | null {
  return stepDownNote;
}
export function setAnime4KStepDownNote(note: string | null): void {
  stepDownNote = note;
}

/** What the upscaler is doing, for the menu ("720p → 1440p"). */
export interface Anime4KInfo {
  sourceHeight: number;
  outputHeight: number;
  preset: string;
}

const BLIT_WGSL = `
struct Out { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> Out {
  var p = array<vec2f, 3>(vec2f(-1.0, -3.0), vec2f(3.0, 1.0), vec2f(-1.0, 1.0));
  var o: Out;
  o.pos = vec4f(p[i], 0.0, 1.0);
  o.uv = vec2f((p[i].x + 1.0) * 0.5, 1.0 - (p[i].y + 1.0) * 0.5);
  return o;
}
@group(0) @binding(0) var samp: sampler;
@group(0) @binding(1) var tex: texture_2d<f32>;
@fragment fn fs(in: Out) -> @location(0) vec4f {
  return vec4f(textureSample(tex, samp, in.uv).rgb, 1.0);
}`;

/** Largest output side, so 4K screens don't make the GPU work on 8K frames. */
const MAX_OUTPUT = 3840;

export function isAnime4KSupported(): boolean {
  return typeof navigator !== "undefined" && "gpu" in navigator && !!navigator.gpu;
}

/** Output size: the video's aspect ratio, fitted to the area it's shown in. */
function outputSize(video: HTMLVideoElement, area: DOMRect) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const aspect = video.videoWidth / video.videoHeight;
  let width = area.width * dpr;
  let height = width / aspect;
  if (height > area.height * dpr) {
    height = area.height * dpr;
    width = height * aspect;
  }
  const scale = Math.min(1, MAX_OUTPUT / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/**
 * Starts sharpening `video` into `canvas`. Resolves with a stop function once
 * the first frame can be drawn; rejects if WebGPU isn't available.
 */
export async function startAnime4K(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
  mode: Exclude<Anime4KMode, "off">,
  onLost: () => void,
  onInfo?: (info: Anime4KInfo) => void,
  /** The GPU can't keep up with the video's frame rate in this mode. */
  onSlow?: () => void
): Promise<() => void> {
  if (!isAnime4KSupported()) throw new Error("WebGPU is not available");
  if (video.videoWidth === 0) {
    await new Promise<void>((resolve) =>
      video.addEventListener("loadedmetadata", () => resolve(), { once: true })
    );
  }
  const { CNNM, ModeA, ModeAA, ModeB, ModeBB, ModeC, ModeCA } = await import("anime4k-webgpu");
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
  if (!adapter) throw new Error("No GPU adapter");
  const device = await adapter.requestDevice();
  let stopped = false;
  void device.lost.then(() => {
    if (!stopped) onLost();
  });

  const width = video.videoWidth;
  const height = video.videoHeight;
  const target = outputSize(video, (canvas.parentElement ?? canvas).getBoundingClientRect());
  // Upscaling only helps when the video is shown larger than it is; in a
  // smaller player, restore at the video's own size and let it scale down.
  const roomToGrow = target.height > height * 1.05;
  const scaling = mode !== "sharpen" && roomToGrow;
  canvas.width = scaling ? target.width : width;
  canvas.height = scaling ? target.height : height;

  const context = canvas.getContext("webgpu");
  if (!context) throw new Error("No WebGPU canvas context");
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: "opaque" });

  const input = device.createTexture({
    size: [width, height, 1],
    format: "rgba16float",
    usage:
      GPUTextureUsage.TEXTURE_BINDING |
      GPUTextureUsage.COPY_DST |
      GPUTextureUsage.RENDER_ATTACHMENT,
  });
  // Anime4K's guidance: A for blurry 1080p, B for 720p, C (with denoise) below that.
  const tier = height >= 900 ? "A" : height >= 600 ? "B" : "C";
  const presets = {
    upscale: { A: ModeA, B: ModeB, C: ModeC },
    max: { A: ModeAA, B: ModeBB, C: ModeCA },
  } as const;
  const presetName =
    mode !== "sharpen" && !roomToGrow
      ? "Restore only: the player is smaller than the video"
      : mode === "sharpen"
        ? "Restore"
        : mode === "max"
          ? `Mode ${tier}+${tier === "C" ? "A" : tier}`
          : `Mode ${tier}`;
  const pipeline = scaling
    ? new presets[mode][tier]({
        device,
        inputTexture: input,
        nativeDimensions: { width, height },
        targetDimensions: { width: canvas.width, height: canvas.height },
      })
    : new CNNM({ device, inputTexture: input });
  onInfo?.({ sourceHeight: height, outputHeight: canvas.height, preset: presetName });

  const module = device.createShaderModule({ code: BLIT_WGSL });
  const blit = device.createRenderPipeline({
    layout: "auto",
    vertex: { module, entryPoint: "vs" },
    fragment: { module, entryPoint: "fs", targets: [{ format }] },
    primitive: { topology: "triangle-list" },
  });
  const bindGroup = device.createBindGroup({
    layout: blit.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: device.createSampler({ magFilter: "linear", minFilter: "linear" }) },
      { binding: 1, resource: pipeline.getOutputTexture().createView() },
    ],
  });

  const draw = () => {
    device.queue.copyExternalImageToTexture({ source: video }, { texture: input }, [width, height]);
    const encoder = device.createCommandEncoder();
    pipeline.pass(encoder);
    const passEncoder = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: context.getCurrentTexture().createView(),
          clearValue: { r: 0, g: 0, b: 0, a: 1 },
          loadOp: "clear",
          storeOp: "store",
        },
      ],
    });
    passEncoder.setPipeline(blit);
    passEncoder.setBindGroup(0, bindGroup);
    passEncoder.draw(3);
    passEncoder.end();
    device.queue.submit([encoder.finish()]);
  };

  // Speed guard: time each frame's GPU work (submit until done) against the
  // video's frame interval. If the median of the last 60 frames takes over 85%
  // of the interval, playback would stutter: report it so a lighter mode runs.
  const gpuTimes: number[] = [];
  let busy = false;
  let lastMediaTime = -1;
  let frameInterval = 1 / 24;
  let reportedSlow = false;
  const measure = (startedAt: number) => {
    busy = true;
    void device.queue.onSubmittedWorkDone().then(() => {
      busy = false;
      if (stopped || reportedSlow) return;
      gpuTimes.push((performance.now() - startedAt) / 1000);
      if (gpuTimes.length < 60) return;
      const median = [...gpuTimes].sort((a, b) => a - b)[30] ?? 0;
      gpuTimes.length = 0;
      if (median > frameInterval * 0.85) {
        reportedSlow = true;
        onSlow?.();
      }
    });
  };

  // One pass per new video frame (paused video: none, except after a seek).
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
      try {
        const startedAt = performance.now();
        draw();
        if (!video.paused) measure(startedAt);
      } catch {
        onLost();
        return;
      }
    }
    handle = video.requestVideoFrameCallback(onFrame);
  };
  if (video.readyState >= video.HAVE_CURRENT_DATA) draw();
  handle = video.requestVideoFrameCallback(onFrame);

  return () => {
    stopped = true;
    video.cancelVideoFrameCallback(handle);
    input.destroy();
    device.destroy();
  };
}
