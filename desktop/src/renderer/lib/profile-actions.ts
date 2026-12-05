import { askPin } from "@/renderer/components/pin-prompt";
import type { Profile } from "@/shared/profile-types";

/** Switches to a profile, asking for its PIN first when it has one. */
export async function switchToProfile(profile: Profile): Promise<void> {
  if (!profile.locked) {
    await window.profiles.switchTo(profile.id);
    return;
  }
  // Already unlocked this session: no prompt needed.
  const direct = await window.profiles.switchTo(profile.id);
  if (direct.ok) return;
  await askPin({
    title: `Enter ${profile.name}'s PIN`,
    submit: (pin) => window.profiles.switchTo(profile.id, pin),
  });
}
