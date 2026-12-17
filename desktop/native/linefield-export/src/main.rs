//! linefield-export: upscale a video file with MUX's Line Field upscaler.
//!
//! ffmpeg decodes the source into raw RGBA frames, the GPU (wgpu: Metal,
//! Vulkan or DirectX 12) runs the same two WGSL passes as the player, and
//! ffmpeg encodes the result with the platform's hardware encoder, keeping the
//! original audio. Nothing here is real-time, so any output size the GPU allows
//! works, up to 16K.
//!
//! Usage:
//!   linefield-export --input in.mp4 --output out.mp4 --height 2160
//!                    [--ffmpeg path] [--encoder hevc_videotoolbox|libx265|png|...]
//!                    [--quality 65] [--seconds N]
//!
//! Progress goes to stdout, one line per frame: `progress <done> <total>`.
//! Errors go to stderr; the exit code is non-zero on failure.

use std::io::{BufWriter, Read, Write};
use std::path::PathBuf;
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};

use anyhow::{Context, Result, anyhow, bail};
use regex::Regex;
use wgpu::util::DeviceExt;

const ANALYZE_WGSL: &str = include_str!("../../../src/shared/linefield/analyze.wgsl");
const RENDER_WGSL: &str = include_str!("../../../src/shared/linefield/render.wgsl");

/// Anime4K's Restore CNN (VL), the same network the player runs as "Best" AI
/// restore (see shaders/anime4k-restore-vl/LICENSE.md).
const RESTORE_CONVS: [&str; 16] = [
    include_str!("../shaders/anime4k-restore-vl/conv0.wgsl"),
    include_str!("../shaders/anime4k-restore-vl/conv1.wgsl"),
    include_str!("../shaders/anime4k-restore-vl/conv2.wgsl"),
    include_str!("../shaders/anime4k-restore-vl/conv3.wgsl"),
    include_str!("../shaders/anime4k-restore-vl/conv4.wgsl"),
    include_str!("../shaders/anime4k-restore-vl/conv5.wgsl"),
    include_str!("../shaders/anime4k-restore-vl/conv6.wgsl"),
    include_str!("../shaders/anime4k-restore-vl/conv7.wgsl"),
    include_str!("../shaders/anime4k-restore-vl/conv8.wgsl"),
    include_str!("../shaders/anime4k-restore-vl/conv9.wgsl"),
    include_str!("../shaders/anime4k-restore-vl/conv10.wgsl"),
    include_str!("../shaders/anime4k-restore-vl/conv11.wgsl"),
    include_str!("../shaders/anime4k-restore-vl/conv12.wgsl"),
    include_str!("../shaders/anime4k-restore-vl/conv13.wgsl"),
    include_str!("../shaders/anime4k-restore-vl/conv14.wgsl"),
    include_str!("../shaders/anime4k-restore-vl/conv15.wgsl"),
];
const RESTORE_OUTPUT: &str = include_str!("../shaders/anime4k-restore-vl/output.wgsl");
/// The network outputs a correction: restored = source + correction.
const RESTORE_ADD: &str = r#"
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var residual: texture_2d<f32>;
@group(0) @binding(2) var outTex: texture_storage_2d<rgba16float, write>;
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let size = textureDimensions(src);
  if (gid.x >= size.x || gid.y >= size.y) { return; }
  let c = textureLoad(src, gid.xy, 0) + textureLoad(residual, gid.xy, 0);
  textureStore(outTex, gid.xy, vec4<f32>(clamp(c.rgb, vec3<f32>(0.0), vec3<f32>(1.0)), 1.0));
}
"#;

/// HEVC can't encode frames wider than this; larger exports become PNG frames.
const HEVC_MAX_SIDE: u32 = 8192;

struct Args {
    input: PathBuf,
    output: PathBuf,
    height: u32,
    ffmpeg: String,
    encoder: Option<String>,
    quality: u32,
    seconds: Option<f64>,
    /// Run the AI restore (Anime4K Restore VL) before Line Field.
    restore: bool,
}

fn parse_args() -> Result<Args> {
    let mut input = None;
    let mut output = None;
    let mut height = None;
    let mut ffmpeg = "ffmpeg".to_string();
    let mut encoder = None;
    let mut quality = 65;
    let mut seconds = None;
    let mut restore = true;
    let mut it = std::env::args().skip(1);
    while let Some(flag) = it.next() {
        let mut value = || it.next().ok_or_else(|| anyhow!("{flag} needs a value"));
        match flag.as_str() {
            "--input" => input = Some(PathBuf::from(value()?)),
            "--output" => output = Some(PathBuf::from(value()?)),
            "--height" => height = Some(value()?.parse().context("--height")?),
            "--ffmpeg" => ffmpeg = value()?,
            "--encoder" => encoder = Some(value()?),
            "--quality" => quality = value()?.parse().context("--quality")?,
            "--seconds" => seconds = Some(value()?.parse().context("--seconds")?),
            "--restore" => {
                restore = match value()?.as_str() {
                    "on" | "best" => true,
                    "off" => false,
                    other => bail!("--restore takes on or off, not {other}"),
                }
            }
            "--help" | "-h" => {
                println!(
                    "linefield-export --input IN --output OUT --height PX [--ffmpeg PATH] [--encoder NAME] [--quality N] [--seconds N] [--restore on|off]"
                );
                std::process::exit(0);
            }
            other => bail!("unknown option {other}"),
        }
    }
    Ok(Args {
        input: input.ok_or_else(|| anyhow!("--input is required"))?,
        output: output.ok_or_else(|| anyhow!("--output is required"))?,
        height: height.ok_or_else(|| anyhow!("--height is required"))?,
        ffmpeg,
        encoder,
        quality,
        seconds,
        restore,
    })
}

struct SourceInfo {
    width: u32,
    height: u32,
    fps: f64,
    duration: Option<f64>,
}

/// Reads size, frame rate and length from ffmpeg's description of the input.
fn probe(ffmpeg: &str, input: &PathBuf) -> Result<SourceInfo> {
    let out = Command::new(ffmpeg)
        .args(["-hide_banner", "-i"])
        .arg(input)
        .output()
        .with_context(|| format!("couldn't run {ffmpeg}"))?;
    let text = String::from_utf8_lossy(&out.stderr);
    if text.contains("No such file or directory") {
        bail!("the input file doesn't exist");
    }
    let video = Regex::new(r"Stream #\d+:\d+[^\n]*Video:[^\n]*?(\d{2,5})x(\d{2,5})[^\n]*")?;
    let caps = video
        .captures(&text)
        .ok_or_else(|| anyhow!("no video stream in the input"))?;
    let width = caps[1].parse()?;
    let height = caps[2].parse()?;
    let fps = Regex::new(r"(\d+(?:\.\d+)?) fps")?
        .captures(&caps[0])
        .and_then(|c| c[1].parse().ok())
        .unwrap_or(24000.0 / 1001.0);
    let duration = Regex::new(r"Duration: (\d+):(\d+):(\d+(?:\.\d+)?)")?
        .captures(&text)
        .map(|c| {
            c[1].parse::<f64>().unwrap_or(0.0) * 3600.0
                + c[2].parse::<f64>().unwrap_or(0.0) * 60.0
                + c[3].parse::<f64>().unwrap_or(0.0)
        });
    Ok(SourceInfo {
        width,
        height,
        fps,
        duration,
    })
}

fn default_encoder(out_width: u32) -> &'static str {
    if out_width > HEVC_MAX_SIDE {
        "png"
    } else if cfg!(target_os = "macos") {
        "hevc_videotoolbox"
    } else {
        "libx265"
    }
}

fn spawn_decoder(args: &Args) -> Result<(Child, ChildStdout)> {
    let mut cmd = Command::new(&args.ffmpeg);
    cmd.args(["-hide_banner", "-loglevel", "error", "-nostdin", "-i"])
        .arg(&args.input);
    if let Some(seconds) = args.seconds {
        cmd.args(["-t", &seconds.to_string()]);
    }
    cmd.args(["-map", "0:v:0", "-f", "rawvideo", "-pix_fmt", "rgba", "-"]);
    let mut child = cmd
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit())
        .spawn()?;
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| anyhow!("decoder has no stdout"))?;
    Ok((child, stdout))
}

fn spawn_encoder(
    args: &Args,
    encoder: &str,
    w: u32,
    h: u32,
    fps: f64,
) -> Result<(Child, ChildStdin)> {
    let mut cmd = Command::new(&args.ffmpeg);
    cmd.args([
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgba",
    ])
    .args([
        "-s",
        &format!("{w}x{h}"),
        "-r",
        &format!("{fps}"),
        "-i",
        "-",
    ]);
    if encoder == "png" {
        // A numbered PNG per frame in the output folder (no audio).
        std::fs::create_dir_all(&args.output)?;
        cmd.args(["-c:v", "png", "-f", "image2"])
            .arg(args.output.join("frame_%06d.png"));
    } else {
        cmd.arg("-i").arg(&args.input);
        if let Some(seconds) = args.seconds {
            cmd.args(["-t", &seconds.to_string()]);
        }
        cmd.args([
            "-map", "0:v:0", "-map", "1:a?", "-c:a", "copy", "-c:v", encoder,
        ]);
        match encoder {
            "hevc_videotoolbox" => {
                cmd.args([
                    "-q:v",
                    &args.quality.to_string(),
                    "-tag:v",
                    "hvc1",
                    "-pix_fmt",
                    "yuv420p",
                ]);
            }
            "libx265" => {
                cmd.args([
                    "-crf", "18", "-preset", "medium", "-tag:v", "hvc1", "-pix_fmt", "yuv420p",
                ]);
            }
            _ => {
                cmd.args(["-pix_fmt", "yuv420p"]);
            }
        }
        cmd.arg(&args.output);
    }
    let mut child = cmd.stdin(Stdio::piped()).stderr(Stdio::inherit()).spawn()?;
    let stdin = child
        .stdin
        .take()
        .ok_or_else(|| anyhow!("encoder has no stdin"))?;
    Ok((child, stdin))
}

/// Rows of a buffer copied from a texture must be 256-byte aligned.
fn padded_row(width: u32) -> u32 {
    let row = width * 4;
    row.div_ceil(256) * 256
}

struct Gpu {
    device: wgpu::Device,
    queue: wgpu::Queue,
    source: wgpu::Texture,
    output: wgpu::Texture,
    readback: wgpu::Buffer,
    analyze: wgpu::ComputePipeline,
    focus: wgpu::ComputePipeline,
    render: wgpu::ComputePipeline,
    analyze_bind: wgpu::BindGroup,
    focus_bind: wgpu::BindGroup,
    render_bind: wgpu::BindGroup,
    /// Focus map size: one texel per 8x8 source block.
    focus_w: u32,
    focus_h: u32,
    /// AI restore passes (conv layers, output, add), run before Line Field.
    restore_steps: Vec<(wgpu::ComputePipeline, wgpu::BindGroup)>,
    src_w: u32,
    src_h: u32,
    out_w: u32,
    out_h: u32,
}

impl Gpu {
    fn new(src_w: u32, src_h: u32, out_w: u32, out_h: u32, restore: bool) -> Result<Self> {
        let instance = wgpu::Instance::default();
        let adapter = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
            power_preference: wgpu::PowerPreference::HighPerformance,
            ..Default::default()
        }))
        .context("no GPU adapter")?;
        let max_side = adapter.limits().max_texture_dimension_2d;
        if out_w > max_side || out_h > max_side {
            bail!("{out_w}x{out_h} is larger than this GPU allows ({max_side} px per side)");
        }
        let limits = wgpu::Limits {
            max_texture_dimension_2d: max_side,
            max_buffer_size: adapter.limits().max_buffer_size,
            ..wgpu::Limits::default()
        };
        let (device, queue) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor {
            label: Some("linefield-export"),
            required_limits: limits,
            ..Default::default()
        }))
        .context("couldn't open the GPU")?;

        let tex = |label: &str,
                   w: u32,
                   h: u32,
                   format: wgpu::TextureFormat,
                   usage: wgpu::TextureUsages| {
            device.create_texture(&wgpu::TextureDescriptor {
                label: Some(label),
                size: wgpu::Extent3d {
                    width: w,
                    height: h,
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format,
                usage,
                view_formats: &[],
                texture_binding_view_dimension: None,
            })
        };
        let source = tex(
            "source",
            src_w,
            src_h,
            wgpu::TextureFormat::Rgba8Unorm,
            wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        );
        let field = tex(
            "field",
            src_w,
            src_h,
            wgpu::TextureFormat::Rgba16Float,
            wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::TEXTURE_BINDING,
        );
        let orient = tex(
            "orient",
            src_w,
            src_h,
            wgpu::TextureFormat::Rgba8Unorm,
            wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::TEXTURE_BINDING,
        );
        let (focus_w, focus_h) = (src_w.div_ceil(8), src_h.div_ceil(8));
        let focus_map = tex(
            "focus",
            focus_w,
            focus_h,
            wgpu::TextureFormat::Rgba16Float,
            wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::TEXTURE_BINDING,
        );
        let output = tex(
            "output",
            out_w,
            out_h,
            wgpu::TextureFormat::Rgba8Unorm,
            wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::COPY_SRC,
        );
        let readback = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("readback"),
            size: u64::from(padded_row(out_w)) * u64::from(out_h),
            usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            ..Default::default()
        });
        let tiles = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("tiles"),
            contents: &[0u8; 16],
            usage: wgpu::BufferUsages::STORAGE,
        });
        let analyze_params: [u32; 4] = [0, 0, 0, 16];
        let analyze_params = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("analyze params"),
            contents: &analyze_params
                .iter()
                .flat_map(|v| v.to_le_bytes())
                .collect::<Vec<u8>>(),
            usage: wgpu::BufferUsages::UNIFORM,
        });
        // RenderParams: srcSize, outSize, origin (vec2<f32> each), softness f32,
        // useTiles u32, tileSize u32, 3 x pad u32 = 48 bytes.
        let mut render_params = Vec::with_capacity(48);
        for v in [
            src_w as f32,
            src_h as f32,
            out_w as f32,
            out_h as f32,
            0.0,
            0.0,
            1.0,
        ] {
            render_params.extend_from_slice(&v.to_le_bytes());
        }
        for v in [0u32, 16, 0, 0, 0] {
            render_params.extend_from_slice(&v.to_le_bytes());
        }
        let render_params = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("render params"),
            contents: &render_params,
            usage: wgpu::BufferUsages::UNIFORM,
        });

        let compute = |code: &str, entry: &str| {
            let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
                label: Some(entry),
                source: wgpu::ShaderSource::Wgsl(code.into()),
            });
            device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                label: Some(entry),
                layout: None,
                module: &module,
                entry_point: Some(entry),
                compilation_options: Default::default(),
                cache: None,
            })
        };
        let analyze = compute(ANALYZE_WGSL, "analyze");
        let focus = compute(ANALYZE_WGSL, "focus");
        let render = compute(RENDER_WGSL, "renderCompute");
        let view = |t: &wgpu::Texture| t.create_view(&wgpu::TextureViewDescriptor::default());
        let (source_view, field_view, output_view) = (view(&source), view(&field), view(&output));
        let (orient_view, focus_view) = (view(&orient), view(&focus_map));

        // AI restore: 16 conv layers in pairs, an output layer, then source + correction.
        let mut restore_steps = Vec::new();
        let restored_view = if restore {
            let layer = |label: &str| {
                tex(
                    label,
                    src_w,
                    src_h,
                    wgpu::TextureFormat::Rgba16Float,
                    wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::TEXTURE_BINDING,
                )
            };
            let layers: Vec<wgpu::Texture> =
                (0..16).map(|i| layer(&format!("restore {i}"))).collect();
            let views: Vec<wgpu::TextureView> = layers.iter().map(&view).collect();
            let residual = view(&layer("restore correction"));
            let restored = view(&layer("restored"));
            let mut step = |code: &str,
                            entry: &str,
                            inputs: &[&wgpu::TextureView],
                            output: &wgpu::TextureView| {
                let pipeline = compute(code, entry);
                let mut entries: Vec<wgpu::BindGroupEntry> = inputs
                    .iter()
                    .enumerate()
                    .map(|(i, v)| texture(i as u32, v))
                    .collect();
                entries.push(texture(inputs.len() as u32, output));
                let bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
                    label: Some(entry),
                    layout: &pipeline.get_bind_group_layout(0),
                    entries: &entries,
                });
                restore_steps.push((pipeline, bind));
            };
            step(RESTORE_CONVS[0], "computeMain", &[&source_view], &views[0]);
            step(RESTORE_CONVS[1], "computeMain", &[&source_view], &views[1]);
            for e in 1..8 {
                let inputs = [&views[2 * (e - 1)], &views[2 * (e - 1) + 1]];
                step(RESTORE_CONVS[2 * e], "computeMain", &inputs, &views[2 * e]);
                step(
                    RESTORE_CONVS[2 * e + 1],
                    "computeMain",
                    &inputs,
                    &views[2 * e + 1],
                );
            }
            let late: Vec<&wgpu::TextureView> = views[2..16].iter().collect();
            step(RESTORE_OUTPUT, "computeMain", &late, &residual);
            step(RESTORE_ADD, "main", &[&source_view, &residual], &restored);
            Some(restored)
        } else {
            None
        };
        let frame_view = restored_view.as_ref().unwrap_or(&source_view);
        fn texture(binding: u32, v: &wgpu::TextureView) -> wgpu::BindGroupEntry<'_> {
            wgpu::BindGroupEntry {
                binding,
                resource: wgpu::BindingResource::TextureView(v),
            }
        }
        let analyze_bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("analyze"),
            layout: &analyze.get_bind_group_layout(0),
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(frame_view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(&field_view),
                },
                texture(2, &orient_view),
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: analyze_params.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 4,
                    resource: tiles.as_entire_binding(),
                },
            ],
        });
        let focus_bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("focus"),
            layout: &focus.get_bind_group_layout(0),
            entries: &[texture(5, &field_view), texture(6, &focus_view)],
        });
        let render_bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("render"),
            layout: &render.get_bind_group_layout(0),
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(frame_view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(&field_view),
                },
                texture(2, &orient_view),
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: wgpu::BindingResource::Sampler(&sampler),
                },
                wgpu::BindGroupEntry {
                    binding: 4,
                    resource: render_params.as_entire_binding(),
                },
                texture(5, &output_view),
                wgpu::BindGroupEntry {
                    binding: 6,
                    resource: tiles.as_entire_binding(),
                },
                texture(7, &focus_view),
            ],
        });
        Ok(Self {
            device,
            queue,
            source,
            output,
            readback,
            analyze,
            focus,
            render,
            analyze_bind,
            focus_bind,
            render_bind,
            focus_w,
            focus_h,
            restore_steps,
            src_w,
            src_h,
            out_w,
            out_h,
        })
    }

    /// Upscales one RGBA frame; calls `sink` with each output row (no padding).
    fn upscale(&self, frame: &[u8], mut sink: impl FnMut(&[u8]) -> Result<()>) -> Result<()> {
        self.queue.write_texture(
            wgpu::TexelCopyTextureInfo {
                texture: &self.source,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            frame,
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(self.src_w * 4),
                rows_per_image: Some(self.src_h),
            },
            wgpu::Extent3d {
                width: self.src_w,
                height: self.src_h,
                depth_or_array_layers: 1,
            },
        );
        let mut encoder = self.device.create_command_encoder(&Default::default());
        {
            let mut pass = encoder.begin_compute_pass(&Default::default());
            for (pipeline, bind) in &self.restore_steps {
                pass.set_pipeline(pipeline);
                pass.set_bind_group(0, bind, &[]);
                pass.dispatch_workgroups(self.src_w.div_ceil(8), self.src_h.div_ceil(8), 1);
            }
            pass.set_pipeline(&self.analyze);
            pass.set_bind_group(0, &self.analyze_bind, &[]);
            pass.dispatch_workgroups(self.src_w.div_ceil(8), self.src_h.div_ceil(8), 1);
            pass.set_pipeline(&self.focus);
            pass.set_bind_group(0, &self.focus_bind, &[]);
            pass.dispatch_workgroups(self.focus_w.div_ceil(8), self.focus_h.div_ceil(8), 1);
            pass.set_pipeline(&self.render);
            pass.set_bind_group(0, &self.render_bind, &[]);
            pass.dispatch_workgroups(self.out_w.div_ceil(8), self.out_h.div_ceil(8), 1);
        }
        let row = padded_row(self.out_w);
        encoder.copy_texture_to_buffer(
            wgpu::TexelCopyTextureInfo {
                texture: &self.output,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            wgpu::TexelCopyBufferInfo {
                buffer: &self.readback,
                layout: wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(row),
                    rows_per_image: Some(self.out_h),
                },
            },
            wgpu::Extent3d {
                width: self.out_w,
                height: self.out_h,
                depth_or_array_layers: 1,
            },
        );
        self.queue.submit([encoder.finish()]);
        let slice = self.readback.slice(..);
        let (tx, rx) = std::sync::mpsc::channel();
        slice.map_async(wgpu::MapMode::Read, move |r| {
            let _ = tx.send(r);
        });
        self.device.poll(wgpu::PollType::wait_indefinitely())?;
        rx.recv()??;
        {
            let data = slice.get_mapped_range()?;
            let width_bytes = (self.out_w * 4) as usize;
            for y in 0..self.out_h as usize {
                let start = y * row as usize;
                sink(&data[start..start + width_bytes])?;
            }
        }
        self.readback.unmap();
        Ok(())
    }
}

fn run() -> Result<()> {
    let args = parse_args()?;
    let info = probe(&args.ffmpeg, &args.input)?;
    // Output keeps the source's shape; even sizes suit every encoder.
    let out_h = args.height & !1;
    let out_w = ((u64::from(info.width) * u64::from(out_h) / u64::from(info.height)) as u32) & !1;
    let encoder_name = args
        .encoder
        .clone()
        .unwrap_or_else(|| default_encoder(out_w).to_string());
    if encoder_name != "png" && out_w.max(out_h) > HEVC_MAX_SIDE && encoder_name.starts_with("hevc")
    {
        bail!("HEVC can't encode {out_w}x{out_h}; use --encoder png for sizes above 8K");
    }
    let gpu = Gpu::new(info.width, info.height, out_w, out_h, args.restore)?;
    let total = match (args.seconds, info.duration) {
        (Some(s), _) => (s * info.fps).round() as u64,
        (None, Some(d)) => (d * info.fps).round() as u64,
        _ => 0,
    };
    eprintln!(
        "linefield-export: {}x{} -> {}x{} at {:.3} fps, encoder {}",
        info.width, info.height, out_w, out_h, info.fps, encoder_name
    );

    let (mut decoder, mut frames_in) = spawn_decoder(&args)?;
    let (mut encoder, encoder_in) = spawn_encoder(&args, &encoder_name, out_w, out_h, info.fps)?;
    let mut frames_out = BufWriter::with_capacity(8 << 20, encoder_in);
    let mut frame = vec![0u8; (info.width * info.height * 4) as usize];
    let mut done: u64 = 0;
    let stdout = std::io::stdout();
    loop {
        match frames_in.read_exact(&mut frame) {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::UnexpectedEof => break,
            Err(e) => return Err(e.into()),
        }
        gpu.upscale(&frame, |row| frames_out.write_all(row).map_err(Into::into))?;
        done += 1;
        let mut out = stdout.lock();
        writeln!(out, "progress {done} {total}")?;
        out.flush()?;
    }
    frames_out.flush()?;
    drop(frames_out);
    let decoded = decoder.wait()?;
    let encoded = encoder.wait()?;
    if !decoded.success() {
        bail!("ffmpeg couldn't read the input");
    }
    if !encoded.success() {
        bail!("ffmpeg couldn't write the output");
    }
    if done == 0 {
        bail!("the input had no video frames");
    }
    Ok(())
}

fn main() {
    if let Err(err) = run() {
        eprintln!("linefield-export: {err:#}");
        std::process::exit(1);
    }
}
