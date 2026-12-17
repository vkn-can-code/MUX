// Line Field, pass 2 of 2: draw the frame at the output size.
//
// Per output pixel this is a few texture reads and some arithmetic, whatever
// the size: the analysis pass did the expensive part at the source's own
// resolution.
//   - flat colour: plain bilinear (a sharper filter can't show a difference);
//   - texture and soft shading: Catmull-Rom cubic, untouched;
//   - real edges and ink lines: the cubic's brightness is compared with the
//     local midpoint. Divided by the local steepness, that difference is the
//     distance to the edge in source pixels (a signed distance field), which
//     becomes an edge exactly one output pixel wide at any scale. Each side
//     takes its colour from the image itself (the darkest or brightest read
//     across the edge) at exactly the brightness the contour asks for, so
//     there are no pale fringes, no wrong colours and no ringing.
//
// Entry points: `renderCompute` writes a storage texture (export tool, dirty
// tiles); `renderVertex` + `renderFragment` draw straight into a canvas.

struct RenderParams {
  srcSize: vec2<f32>,
  outSize: vec2<f32>,
  /** First output pixel of this dispatch (whole frame: 0,0). */
  origin: vec2<f32>,
  /** Width of an edge's anti-aliasing, in output pixels (1 = one pixel). */
  softness: f32,
  /** 0 = whole frame; 1 = one workgroup row per tile listed in `tiles`. */
  useTiles: u32,
  /** Output pixels per tile side when useTiles = 1 (a multiple of 8). */
  tileSize: u32,
  _pad0: u32,
  _pad1: u32,
  _pad2: u32,
};

@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var field: texture_2d<f32>;
@group(0) @binding(2) var orient: texture_2d<f32>;
@group(0) @binding(3) var lin: sampler;
@group(0) @binding(4) var<uniform> R: RenderParams;
@group(0) @binding(5) var outTex: texture_storage_2d<rgba8unorm, write>;
@group(0) @binding(6) var<storage, read> tiles: array<u32>;
/** From analyze.wgsl's `focus` pass: sharpest edge nearby, one texel per 8x8 block. */
@group(0) @binding(7) var focusTex: texture_2d<f32>;

const LUMA = vec3<f32>(0.299, 0.587, 0.114);
/**
 * Edges up to this wide (source pixels) are drawn line art, softened only by
 * the studio's upscale and compression: they're redrawn fully crisp. Wider
 * ones are blur drawn on purpose (out-of-focus backgrounds, glow, motion) and
 * only lose this much, so they stay soft instead of becoming hard cut-outs.
 */
const FOCUSED_WIDTH = 3.0;
/**
 * Narrowest contour, in source pixels. At 8K/16K one output pixel is a small
 * fraction of a source pixel; this keeps contours smooth there (still far
 * sharper than one screen pixel) instead of tracing the source's noise.
 */
const MIN_CONTOUR = 0.12;

// Catmull-Rom cubic from 9 bilinear reads (instead of 16 point reads).
fn catmullRom(uv: vec2<f32>) -> vec3<f32> {
  let samplePos = uv * R.srcSize;
  let texPos1 = floor(samplePos - 0.5) + 0.5;
  let f = samplePos - texPos1;
  let w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
  let w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  let w2 = f * (0.5 + f * (2.0 - 1.5 * f));
  let w3 = f * f * (-0.5 + 0.5 * f);
  let w12 = w1 + w2;
  let offset12 = w2 / w12;
  let p0 = (texPos1 - 1.0) / R.srcSize;
  let p3 = (texPos1 + 2.0) / R.srcSize;
  let p12 = (texPos1 + offset12) / R.srcSize;
  var c = vec3<f32>(0.0);
  c += textureSampleLevel(src, lin, vec2<f32>(p0.x, p0.y), 0.0).rgb * w0.x * w0.y;
  c += textureSampleLevel(src, lin, vec2<f32>(p12.x, p0.y), 0.0).rgb * w12.x * w0.y;
  c += textureSampleLevel(src, lin, vec2<f32>(p3.x, p0.y), 0.0).rgb * w3.x * w0.y;
  c += textureSampleLevel(src, lin, vec2<f32>(p0.x, p12.y), 0.0).rgb * w0.x * w12.y;
  c += textureSampleLevel(src, lin, vec2<f32>(p12.x, p12.y), 0.0).rgb * w12.x * w12.y;
  c += textureSampleLevel(src, lin, vec2<f32>(p3.x, p12.y), 0.0).rgb * w3.x * w12.y;
  c += textureSampleLevel(src, lin, vec2<f32>(p0.x, p3.y), 0.0).rgb * w0.x * w3.y;
  c += textureSampleLevel(src, lin, vec2<f32>(p12.x, p3.y), 0.0).rgb * w12.x * w3.y;
  c += textureSampleLevel(src, lin, vec2<f32>(p3.x, p3.y), 0.0).rgb * w3.x * w3.y;
  return c;
}

/** The darker (by luma) of two colours. */
fn darker(a: vec3<f32>, b: vec3<f32>) -> vec3<f32> {
  return select(b, a, dot(a, LUMA) < dot(b, LUMA));
}

/** Colour of the output pixel whose centre is at `outPos` (output pixels). */
fn shade(outPos: vec2<f32>) -> vec3<f32> {
  let uv = outPos / R.outSize;
  let f = textureSampleLevel(field, lin, uv, 0.0);
  let lo = f.x;
  let hi = f.y;
  let contrast = hi - lo;
  // A drawn edge goes from one side's brightness to the other within about
  // 1.5 px; soft shading takes much longer. Only real edges get redrawn.
  // Only where the area is in focus (some crisp edge nearby): blurred
  // backgrounds and soft distant figures keep the plain cubic filter.
  let inFocus = smoothstep(0.45, 0.7, textureSampleLevel(focusTex, lin, uv, 0.0).r);
  let edge = f.w * inFocus;
  if (edge < 0.004) {
    if (hi - lo < 0.02) {
      return textureSampleLevel(src, lin, uv, 0.0).rgb;
    }
    return clamp(catmullRom(uv), vec3<f32>(0.0), vec3<f32>(1.0));
  }
  let c = catmullRom(uv);
  let y = dot(c, LUMA);
  // Signed distance to the edge, in source pixels (positive on the bright side).
  let dist = (y - 0.5 * (lo + hi)) / max(f.z, 1e-3);
  // One output pixel of anti-aliasing (MIN_CONTOUR at very large sizes);
  // wider only for edges blurred on purpose.
  let scale = max(R.outSize.x / R.srcSize.x, R.outSize.y / R.srcSize.y);
  let width = contrast / max(f.z, 1e-3);
  let halfWidth = max(max(0.5 * R.softness / scale, MIN_CONTOUR), 0.5 * (width - FOCUSED_WIDTH));
  let cover = smoothstep(-halfWidth, halfWidth, dist);
  let level = mix(lo, hi, cover);
  // The two sides' own colours: read a pixel either way across the edge
  // (direction from the nearest source pixel, unfiltered).
  let texel = clamp(vec2<i32>(uv * R.srcSize), vec2<i32>(0), vec2<i32>(R.srcSize) - 1);
  let direction = textureLoad(orient, texel, 0).xy * 2.0 - 1.0;
  let across = direction / max(length(direction), 1e-3) / R.srcSize;
  let sideA = textureSampleLevel(src, lin, uv + across, 0.0).rgb;
  let sideB = textureSampleLevel(src, lin, uv - across, 0.0).rgb;
  let darkest = darker(darker(sideA, sideB), c);
  let brightest = select(c, select(sideB, sideA, dot(sideA, LUMA) > dot(sideB, LUMA)),
                         max(dot(sideA, LUMA), dot(sideB, LUMA)) > y);
  let side = mix(darkest, brightest, cover);
  let redrawn = side + (level - dot(side, LUMA));
  return clamp(mix(c, redrawn, edge), vec3<f32>(0.0), vec3<f32>(1.0));
}

@compute @workgroup_size(8, 8)
fn renderCompute(@builtin(global_invocation_id) gid: vec3<u32>,
                 @builtin(workgroup_id) wg: vec3<u32>,
                 @builtin(local_invocation_id) local: vec3<u32>) {
  var px: vec2<u32>;
  if (R.useTiles == 1u) {
    let packed = tiles[wg.x];
    let tile = vec2<u32>(packed & 0xffffu, packed >> 16u);
    let perSide = R.tileSize / 8u;
    let block = vec2<u32>(wg.y % perSide, wg.y / perSide);
    px = tile * R.tileSize + block * 8u + local.xy;
  } else {
    px = gid.xy + vec2<u32>(R.origin);
  }
  if (f32(px.x) >= R.outSize.x || f32(px.y) >= R.outSize.y) {
    return;
  }
  textureStore(outTex, vec2<i32>(px), vec4<f32>(shade(vec2<f32>(px) + 0.5), 1.0));
}

struct VertexOut {
  @builtin(position) position: vec4<f32>,
};

@vertex
fn renderVertex(@builtin(vertex_index) i: u32) -> VertexOut {
  // One triangle that covers the whole target.
  var corners = array<vec2<f32>, 3>(vec2<f32>(-1.0, -3.0), vec2<f32>(3.0, 1.0), vec2<f32>(-1.0, 1.0));
  var out: VertexOut;
  out.position = vec4<f32>(corners[i], 0.0, 1.0);
  return out;
}

@fragment
fn renderFragment(in: VertexOut) -> @location(0) vec4<f32> {
  // position.xy is the pixel centre in target pixels, the same as outPos.
  return vec4<f32>(shade(in.position.xy), 1.0);
}
