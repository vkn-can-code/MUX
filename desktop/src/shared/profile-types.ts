export interface Profile {
  id: string;
  name: string;
  /** Avatar colour (CSS colour). */
  color: string;
  createdAt: number;
  /** Has a PIN (asked when switching to it and when the app opens on it). */
  locked?: boolean;
  /** Kids profile: hides Ecchi titles, and can't change PINs or kids settings. */
  kids?: boolean;
}

/** Why a PIN action failed: wrong PIN, too many tries, or not allowed here. */
export type ProfileActionResult =
  | { ok: true }
  | { ok: false; reason: "pin" | "wait" | "denied" | "mismatch"; retryAfterMs?: number };

export interface ProfilesState {
  profiles: Profile[];
  activeId: string;
  /** The active profile has a PIN that hasn't been entered since MUX opened. */
  activeLocked: boolean;
}

export interface ProfilesContext {
  get: () => Promise<ProfilesState>;
  create: (name: string, color?: string) => Promise<ProfilesState>;
  rename: (id: string, name: string) => Promise<ProfilesState>;
  /** A locked profile needs its PIN to be deleted. */
  remove: (id: string, pin?: string) => Promise<ProfileActionResult>;
  /** Switches profile and reloads the window. A locked profile needs its PIN. */
  switchTo: (id: string, pin?: string) => Promise<ProfileActionResult>;
  /** Unlocks the active profile at launch. */
  unlock: (pin: string) => Promise<ProfileActionResult>;
  /** Sets (4 digits) or removes (null) a PIN; changing an existing one needs it. */
  setPin: (id: string, pin: string | null, currentPin?: string) => Promise<ProfileActionResult>;
  setKids: (id: string, kids: boolean) => Promise<ProfileActionResult>;
}
