export interface Profile {
  id: string;
  name: string;
  /** Avatar colour (CSS colour). */
  color: string;
  createdAt: number;
}

export interface ProfilesState {
  profiles: Profile[];
  activeId: string;
}

export interface ProfilesContext {
  get: () => Promise<ProfilesState>;
  create: (name: string, color?: string) => Promise<ProfilesState>;
  rename: (id: string, name: string) => Promise<ProfilesState>;
  remove: (id: string) => Promise<ProfilesState>;
  /** Switches profile and reloads the window. */
  switchTo: (id: string) => Promise<void>;
}
