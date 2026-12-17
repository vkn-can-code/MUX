// Line Field, pass 1 of 2: read the source frame at its own size.
//
// Anime is flat colour separated by sharp edges and ink lines, plus soft
// shading that must stay soft. For every source pixel this pass measures the
// local brightness range and how steep its edges are, so the render pass can
// redraw each real edge as a clean contour one output pixel wide, at any
// output size, while leaving gradients alone:
//
//   field.x   darkest luma nearby (5x5)
//   field.y   brightest luma nearby (5x5)
//   field.z   steepest brightness change nearby, in luma per source pixel
//   field.w   how much this is a clean edge to redraw (0 = leave it to the cubic)
//   orient.xy edge direction (cos, sin, mapped to 0..1), orient.z its coherence
//
// The render pass draws the contour where the smoothly interpolated brightness
// crosses the local midpoint: a level set, a signed distance field derived from
// the image itself. Nothing classifies pixels one by one, so lines can't break
// into pieces where neighbours would have disagreed. The heavy work happens
// once per source pixel; a bigger output only costs the render step.
//
// The same file runs in the player (WebGPU) and in the export tool (wgpu).

@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var fieldOut: texture_storage_2d<rgba16float, write>;
@group(0) @binding(2) var orientOut: texture_storage_2d<rgba8unorm, write>;

struct AnalyzeParams {
  /** First source pixel of this dispatch (whole frame: 0,0). */
  origin: vec2<u32>,
  /** 0 = whole frame; 1 = one workgroup row per tile listed in `tiles`. */
  useTiles: u32,
  /** Source pixels per tile side (a multiple of 8). */
  tileSize: u32,
};
@group(0) @binding(3) var<uniform> A: AnalyzeParams;
@group(0) @binding(4) var<storage, read> tiles: array<u32>;

const LUMA = vec3<f32>(0.299, 0.587, 0.114);

fn lumaAt(p: vec2<i32>, size: vec2<i32>) -> f32 {
  return dot(textureLoad(src, clamp(p, vec2<i32>(0), size - 1), 0).rgb, LUMA);
}

fn analyzePixel(p: vec2<i32>, size: vec2<i32>) {
  var l: array<f32, 25>;
  var lo = 2.0;
  var hi = -1.0;
  for (var j = 0; j < 5; j++) {
    for (var i = 0; i < 5; i++) {
      let v = lumaAt(p + vec2<i32>(i - 2, j - 2), size);
      l[j * 5 + i] = v;
      lo = min(lo, v);
      hi = max(hi, v);
    }
  }
  // Steepest Sobel gradient in the inner 3x3, in luma per pixel, and the
  // structure tensor for the edge direction (stable even mid-line, where the
  // gradient itself is near zero).
  var steep = 0.0;
  var jxx = 0.0;
  var jxy = 0.0;
  var jyy = 0.0;
  for (var j = 1; j <= 3; j++) {
    for (var i = 1; i <= 3; i++) {
      let gx = (l[(j - 1) * 5 + i + 1] + 2.0 * l[j * 5 + i + 1] + l[(j + 1) * 5 + i + 1])
             - (l[(j - 1) * 5 + i - 1] + 2.0 * l[j * 5 + i - 1] + l[(j + 1) * 5 + i - 1]);
      let gy = (l[(j + 1) * 5 + i - 1] + 2.0 * l[(j + 1) * 5 + i] + l[(j + 1) * 5 + i + 1])
             - (l[(j - 1) * 5 + i - 1] + 2.0 * l[(j - 1) * 5 + i] + l[(j - 1) * 5 + i + 1]);
      let g = vec2<f32>(gx, gy) * 0.125;
      steep = max(steep, length(g));
      jxx += g.x * g.x;
      jxy += g.x * g.y;
      jyy += g.y * g.y;
    }
  }
  let trace = jxx + jyy;
  let spread = sqrt((jxx - jyy) * (jxx - jyy) + 4.0 * jxy * jxy);
  let coherence = select(0.0, spread / trace, trace > 1e-7);
  let angle = 0.5 * atan2(2.0 * jxy, jxx - jyy);

  // Redraw only clean edges: real contrast (not compression noise), drawn
  // sharp (not soft shading), and running one way. The last test keeps small,
  // busy details (a distant face, lines crossing every way) on the plain cubic
  // filter, where a redrawn contour would wobble.
  let contrast = hi - lo;
  let sharpness = steep * 1.5 / max(contrast, 1e-3);
  let edge = smoothstep(0.04, 0.10, contrast)
           * smoothstep(0.25, 0.55, sharpness)
           * smoothstep(0.45, 0.8, coherence);
  textureStore(fieldOut, p, vec4<f32>(lo, hi, steep, edge));
  textureStore(orientOut, p, vec4<f32>(cos(angle) * 0.5 + 0.5, sin(angle) * 0.5 + 0.5, coherence, 1.0));
}

@compute @workgroup_size(8, 8)
fn analyze(@builtin(global_invocation_id) gid: vec3<u32>,
           @builtin(workgroup_id) wg: vec3<u32>,
           @builtin(local_invocation_id) local: vec3<u32>) {
  let size = vec2<i32>(textureDimensions(src));
  var p: vec2<i32>;
  if (A.useTiles == 1u) {
    // tiles[wg.x] packs the tile's x (low 16 bits) and y (high 16 bits);
    // wg.y picks the 8x8 block inside the tile.
    let packed = tiles[wg.x];
    let tile = vec2<u32>(packed & 0xffffu, packed >> 16u);
    let perSide = A.tileSize / 8u;
    let block = vec2<u32>(wg.y % perSide, wg.y / perSide);
    p = vec2<i32>(tile * A.tileSize + block * 8u + local.xy);
  } else {
    p = vec2<i32>(gid.xy + A.origin);
  }
  if (p.x >= size.x || p.y >= size.y) {
    return;
  }
  analyzePixel(p, size);
}

// Focus map, a second small pass after `analyze`, one texel per 8x8 block: the
// sharpest real edge within about 12 px. Parts of a frame in focus always hold
// some crisp ink; out-of-focus backgrounds and soft distant figures have none.
// The render pass only redraws edges where this says the area is in focus, so
// blur stays blur instead of turning into hard cut-outs.
@group(0) @binding(5) var fieldIn: texture_2d<f32>;
@group(0) @binding(6) var focusOut: texture_storage_2d<rgba16float, write>;

@compute @workgroup_size(8, 8)
fn focus(@builtin(global_invocation_id) gid: vec3<u32>) {
  let blocks = textureDimensions(focusOut);
  if (gid.x >= blocks.x || gid.y >= blocks.y) {
    return;
  }
  let size = vec2<i32>(textureDimensions(fieldIn));
  let origin = vec2<i32>(gid.xy) * 8 - 8;
  var best = 0.0;
  // Every other pixel of a 24x24 window is enough: each field texel already
  // summarises its own 5x5 neighbourhood.
  for (var j = 0; j < 24; j += 2) {
    for (var i = 0; i < 24; i += 2) {
      let f = textureLoad(fieldIn, clamp(origin + vec2<i32>(i, j), vec2<i32>(0), size - 1), 0);
      let contrast = f.y - f.x;
      if (contrast > 0.1) {
        best = max(best, f.z * 1.5 / contrast);
      }
    }
  }
  textureStore(focusOut, vec2<i32>(gid.xy), vec4<f32>(best, 0.0, 0.0, 1.0));
}

