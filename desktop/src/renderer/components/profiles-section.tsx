import { Check, Lock, LockOpen, Pencil, Plus, Trash2, X } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";

import { askPin } from "@/renderer/components/pin-prompt";
import { ProfileAvatar } from "@/renderer/components/profile-switcher";
import { Button } from "@/renderer/components/ui/button";
import { Input } from "@/renderer/components/ui/input";
import { Switch } from "@/renderer/components/ui/switch";
import { useProfiles } from "@/renderer/hooks/use-profiles";
import { switchToProfile } from "@/renderer/lib/profile-actions";
import type { Profile } from "@/shared/profile-types";

const MAX_PROFILES = 8;

/** Choose a PIN, then type it again; saved once both match. */
async function choosePin(profile: Profile): Promise<void> {
  let first = "";
  const chosen = await askPin({
    title: `Choose a PIN for ${profile.name}`,
    description: "4 digits. MUX asks for it when opening or switching to this profile.",
    submit: (pin) => {
      first = pin;
      return Promise.resolve({ ok: true });
    },
  });
  if (!chosen) return;
  await askPin({
    title: "Type the PIN again",
    submit: (pin) =>
      pin === first
        ? window.profiles.setPin(profile.id, pin)
        : Promise.resolve({ ok: false, reason: "mismatch" }),
  });
}

/** Settings › Profiles: separate history, follows and accounts per person. */
export function ProfilesSection() {
  const { state, active: activeProfile, create, rename, refresh } = useProfiles();
  // A kids profile can't change PINs, kids mode, or other profiles.
  const manageable = !activeProfile?.kids;
  const [newName, setNewName] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const sectionRef = useRef<HTMLElement | null>(null);

  // Opened from the sidebar's "Manage profiles".
  useEffect(() => {
    if (window.location.hash.endsWith("#profiles")) {
      sectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [state]);

  if (!state) return null;

  const submitNew = async () => {
    const name = newName.trim();
    if (!name) return;
    await create(name);
    setNewName("");
  };

  return (
    <section
      id="profiles"
      ref={sectionRef}
      className="rounded-xl border border-border p-5 flex flex-col gap-4"
    >
      <div className="space-y-1 min-w-0">
        <h2 className="text-sm font-medium">Profiles</h2>
        <p className="text-sm text-muted-foreground">
          Each profile has its own watch history, followed shows and AniList / MyAnimeList accounts.
          Settings and downloads are shared. A PIN keeps others out of a profile; a kids profile
          hides adult and Ecchi titles.
        </p>
      </div>

      <ul className="flex flex-col gap-2">
        {state.profiles.map((p) => {
          const active = p.id === state.activeId;
          const editing = editingId === p.id;
          return (
            <li
              key={p.id}
              className="flex items-center gap-3 rounded-lg border border-border px-3 py-2"
            >
              <ProfileAvatar profile={p} />
              {editing ? (
                <form
                  className="flex flex-1 items-center gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void rename(p.id, editName).then(() => setEditingId(null));
                  }}
                >
                  <Input
                    autoFocus
                    value={editName}
                    maxLength={32}
                    onChange={(e) => setEditName(e.target.value)}
                    className="h-8"
                  />
                  <Button
                    type="submit"
                    size="sm"
                    variant="ghost"
                    className="h-8 w-8 p-0"
                    aria-label="Save"
                  >
                    <Check className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-8 w-8 p-0"
                    aria-label="Cancel"
                    onClick={() => setEditingId(null)}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </form>
              ) : (
                <>
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5 truncate text-sm font-medium">
                      {p.name}
                      {p.locked ? (
                        <Lock className="h-3 w-3 text-muted-foreground" aria-label="Has a PIN" />
                      ) : null}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {[active ? "In use" : null, p.kids ? "Kids" : null]
                        .filter(Boolean)
                        .join(", ")}
                    </p>
                  </div>
                  {manageable && p.id !== "default" ? (
                    <label className="flex items-center gap-2 text-xs text-muted-foreground">
                      Kids
                      <Switch
                        checked={p.kids === true}
                        onCheckedChange={(on) => {
                          void window.profiles.setKids(p.id, on).then(refresh);
                        }}
                        aria-label={`Kids profile: ${p.name}`}
                      />
                    </label>
                  ) : null}
                  {manageable ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-8 gap-1.5"
                      onClick={() => {
                        const done = p.locked
                          ? askPin({
                              title: `Enter ${p.name}'s PIN to remove it`,
                              submit: (pin) => window.profiles.setPin(p.id, null, pin),
                            })
                          : choosePin(p);
                        void Promise.resolve(done).then(refresh);
                      }}
                    >
                      {p.locked ? (
                        <LockOpen className="h-3.5 w-3.5" />
                      ) : (
                        <Lock className="h-3.5 w-3.5" />
                      )}
                      {p.locked ? "Remove PIN" : "Set PIN"}
                    </Button>
                  ) : null}
                  {!active ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8"
                      onClick={() => void switchToProfile(p)}
                    >
                      Switch
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-8 w-8 p-0"
                    aria-label={`Rename ${p.name}`}
                    onClick={() => {
                      setEditingId(p.id);
                      setEditName(p.name);
                    }}
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                  {manageable && p.id !== "default" ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-8 w-8 p-0 text-destructive hover:text-destructive"
                      aria-label={`Delete ${p.name}`}
                      onClick={() => {
                        if (
                          window.confirm(
                            `Delete the profile "${p.name}"? Its watch history, followed shows and linked accounts are removed from this device.`
                          )
                        ) {
                          void (async () => {
                            const result = await window.profiles.remove(p.id);
                            if (!result.ok && p.locked) {
                              await askPin({
                                title: `Enter ${p.name}'s PIN to delete it`,
                                submit: (pin) => window.profiles.remove(p.id, pin),
                              });
                            }
                            await refresh();
                          })();
                        }
                      }}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  ) : null}
                </>
              )}
            </li>
          );
        })}
      </ul>

      {!manageable ? (
        <p className="text-xs text-muted-foreground">
          PINs, kids mode and other profiles can be changed from a grown-up profile.
        </p>
      ) : null}

      {manageable && state.profiles.length < MAX_PROFILES ? (
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void submitNew();
          }}
        >
          <Input
            value={newName}
            maxLength={32}
            placeholder="New profile name"
            onChange={(e) => setNewName(e.target.value)}
            className="h-9"
          />
          <Button type="submit" size="sm" disabled={!newName.trim()} className="h-9 gap-1.5">
            <Plus className="h-4 w-4" />
            Add
          </Button>
        </form>
      ) : null}
    </section>
  );
}
