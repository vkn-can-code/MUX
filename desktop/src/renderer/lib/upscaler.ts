/// <reference types="@webgpu/types" />

/**
 * Shared bits of the player's upscaler. The upscaler itself is MUX's Line
 * Field (lib/linefield.ts): it runs on this computer's graphics card through
 * WebGPU and draws to a canvas over the video. Nothing is sent anywhere.
 */
export type UpscalerMode = "off" | "linefield";

/** Set when the speed guard stepped a setting down this session. */
let stepDownNote: string | null = null;
export function upscalerStepDownNote(): string | null {
  return stepDownNote;
}
export function setUpscalerStepDownNote(note: string | null): void {
  stepDownNote = note;
}

/** What the upscaler is doing, for the menu ("720p → 1440p"). */
export interface UpscalerInfo {
  sourceHeight: number;
  outputHeight: number;
  preset: string;
}

/** The upscaler needs WebGPU. */
export function isUpscalerSupported(): boolean {
  return typeof navigator !== "undefined" && "gpu" in navigator && !!navigator.gpu;
}
