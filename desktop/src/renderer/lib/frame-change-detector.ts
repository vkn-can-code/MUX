/// <reference types="@webgpu/types" />
/**
 * Frame reuse: tells whether a new video frame differs from the last one the
 * upscaler drew. Anime holds most drawings for two or three frames over still
 * backgrounds, so many frames are repeats, and redrawing them costs GPU time
 * for nothing.
 *
 * The comparison runs on the GPU in 16x16 tiles. A frame counts as changed
 * when any tile's average brightness difference passes a small threshold,
 * which catches a moving mouth or blinking eye but not compression noise.
 * Comparing with the last *drawn* frame (not the previous one) means slow
 * changes add up until they're redrawn instead of slipping past forever.
 */

const DIFF_WGSL = /* wgsl */ `
@group(0) @binding(0) var current: texture_2d<f32>;
@group(0) @binding(1) var drawn: texture_2d<f32>;
@group(0) @binding(2) var<storage, read_write> largest: atomic<u32>;

var<workgroup> tileSum: atomic<u32>;

@compute @workgroup_size(16, 16)
fn diff(@builtin(global_invocation_id) gid: vec3<u32>,
        @builtin(local_invocation_index) li: u32) {
  if (li == 0u) {
    atomicStore(&tileSum, 0u);
  }
  workgroupBarrier();
  let size = textureDimensions(current);
  if (gid.x < size.x && gid.y < size.y) {
    let d = abs(textureLoad(current, gid.xy, 0).rgb - textureLoad(drawn, gid.xy, 0).rgb);
    atomicAdd(&tileSum, u32(dot(d, vec3<f32>(0.299, 0.587, 0.114)) * 1000.0));
  }
  workgroupBarrier();
  if (li == 0u) {
    // Mean difference of this tile, in thousandths of full brightness.
    atomicMax(&largest, atomicLoad(&tileSum) / 256u);
  }
}
`;

/**
 * A tile whose average brightness moved by more than this (thousandths, so 4%)
 * has changed. Measured on real episodes: a new drawing moves some tile by
 * 300-800, while a held drawing still differs by 7-32 from compression noise.
 * Slow changes (fades) add up against the last drawn frame until they pass it.
 */
const CHANGE_THRESHOLD = 40;

export class FrameChangeDetector {
  private readonly drawn: GPUTexture;
  private readonly largest: GPUBuffer;
  private readonly readback: GPUBuffer;
  private readonly pipeline: GPUComputePipeline;
  private readonly bindGroup: GPUBindGroup;
  private haveDrawn = false;

  /** `source` must allow COPY_SRC and TEXTURE_BINDING. */
  constructor(
    private readonly device: GPUDevice,
    private readonly source: GPUTexture
  ) {
    this.drawn = device.createTexture({
      size: [source.width, source.height],
      format: source.format,
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    this.largest = device.createBuffer({
      size: 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    });
    this.readback = device.createBuffer({
      size: 4,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });
    this.pipeline = device.createComputePipeline({
      layout: "auto",
      compute: { module: device.createShaderModule({ code: DIFF_WGSL }), entryPoint: "diff" },
    });
    this.bindGroup = device.createBindGroup({
      layout: this.pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: source.createView() },
        { binding: 1, resource: this.drawn.createView() },
        { binding: 2, resource: { buffer: this.largest } },
      ],
    });
  }

  /** Whether the frame now in `source` differs from the last one drawn. */
  async hasChanged(): Promise<boolean> {
    if (!this.haveDrawn) return true;
    this.device.queue.writeBuffer(this.largest, 0, new Uint32Array([0]));
    const encoder = this.device.createCommandEncoder();
    const pass = encoder.beginComputePass();
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.bindGroup);
    pass.dispatchWorkgroups(Math.ceil(this.source.width / 16), Math.ceil(this.source.height / 16));
    pass.end();
    encoder.copyBufferToBuffer(this.largest, 0, this.readback, 0, 4);
    this.device.queue.submit([encoder.finish()]);
    await this.readback.mapAsync(GPUMapMode.READ);
    const value = new Uint32Array(this.readback.getMappedRange())[0] ?? 0;
    this.readback.unmap();
    return value > CHANGE_THRESHOLD;
  }

  /** Records the frame in `source` as drawn (add to the encoder that draws it). */
  markDrawn(encoder: GPUCommandEncoder): void {
    encoder.copyTextureToTexture({ texture: this.source }, { texture: this.drawn }, [
      this.source.width,
      this.source.height,
    ]);
    this.haveDrawn = true;
  }

  destroy(): void {
    this.drawn.destroy();
    this.largest.destroy();
    this.readback.destroy();
  }
}
