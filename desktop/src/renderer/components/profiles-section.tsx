import { Check, Pencil, Plus, Trash2, X } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";

import { ProfileAvatar } from "@/renderer/components/profile-switcher";
import { Button } from "@/renderer/components/ui/button";
import { Input } from "@/renderer/components/ui/input";
import { useProfiles } from "@/renderer/hooks/use-profiles";

const MAX_PROFILES = 8;

/** Settings › Profiles: separate history, follows and accounts per person. */
export function ProfilesSection() {
  const { state, create, rename, remove, switchTo } = useProfiles();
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
          Settings and downloads are shared.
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
                    <p className="truncate text-sm font-medium">{p.name}</p>
                    {active ? <p className="text-xs text-muted-foreground">In use</p> : null}
                  </div>
                  {!active ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8"
                      onClick={() => void switchTo(p.id)}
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
                  {p.id !== "default" ? (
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
                          void remove(p.id);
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

      {state.profiles.length < MAX_PROFILES ? (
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
