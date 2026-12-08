import { Check, Copy, Send, Users } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import { Button } from "@/renderer/components/ui/button";
import { Input } from "@/renderer/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/renderer/components/ui/popover";
import { cn } from "@/renderer/lib/utils";
import {
  PARTY_REACTIONS,
  type PartyEpisode,
  type PartyMessage,
  isPartyLeader,
  joinParty,
  leaveParty,
  newPartyCode,
  normalizePartyCode,
  onPartyMessage,
  onPartyPeerJoin,
  partyJoinedAt,
  sendParty,
  sendPartyChat,
  sendPartyReaction,
  setPartyChatOpen,
  setPartyElsewhere,
  usePartyState,
} from "@/renderer/lib/watch-party";

const HEARTBEAT_MS = 5000;
/** Seconds off before a heartbeat corrects the position (play/pause/seek: 0.75s). */
const HEARTBEAT_DRIFT = 2;
const ACTION_DRIFT = 0.75;

/** Keeps this player in step with the party while one is joined. */
export function useWatchPartySync(
  videoRef: React.RefObject<HTMLVideoElement>,
  episode: PartyEpisode | null,
  /** Changes when the player swaps its video element (new stream). */
  sourceKey: string
): void {
  const party = usePartyState();
  const episodeRef = useRef(episode);
  episodeRef.current = episode;
  const nameRef = useRef("Friend");
  /** Ignore the video events caused by applying a friend's change. */
  const suppressUntil = useRef(0);

  useEffect(() => {
    void window.profiles.get().then((s) => {
      nameRef.current = s.profiles.find((p) => p.id === s.activeId)?.name ?? "Friend";
    });
  }, []);

  const active = party.code != null;

  useEffect(() => {
    if (!active) return;
    const snapshot = (kind: PartyMessage["kind"]): PartyMessage | null => {
      const video = videoRef.current;
      if (!video) return null;
      return {
        kind,
        name: nameRef.current,
        playing: !video.paused,
        time: video.currentTime,
        episode: episodeRef.current,
        joinedAt: partyJoinedAt(),
      };
    };

    // Local play / pause / seek: tell everyone.
    const video = videoRef.current;
    const onLocal = () => {
      if (Date.now() < suppressUntil.current) return;
      const msg = snapshot("state");
      if (msg) sendParty(msg);
    };
    video?.addEventListener("play", onLocal);
    video?.addEventListener("pause", onLocal);
    video?.addEventListener("seeked", onLocal);

    // Someone joined: say hello with where we are (they follow whoever was first).
    const offJoin = onPartyPeerJoin((peerId) => {
      const msg = snapshot("hello");
      if (msg) sendParty(msg, peerId);
    });

    const offMessage = onPartyMessage((msg) => {
      const v = videoRef.current;
      const mine = episodeRef.current;
      if (msg.episode && mine && msg.episode.key !== mine.key) {
        setPartyElsewhere({ name: msg.name, episode: msg.episode });
        return;
      }
      setPartyElsewhere(null);
      if (!v) return;
      // A hello from someone who joined after us doesn't move us.
      if (msg.kind === "hello" && msg.joinedAt > partyJoinedAt()) return;
      const drift = msg.kind === "heartbeat" ? HEARTBEAT_DRIFT : ACTION_DRIFT;
      // Small allowance for the message's trip when playing.
      const target = msg.time + (msg.playing ? 0.2 : 0);
      suppressUntil.current = Date.now() + 700;
      if (Math.abs(v.currentTime - target) > drift) v.currentTime = target;
      if (msg.playing && v.paused) void v.play().catch(() => undefined);
      if (!msg.playing && !v.paused) v.pause();
    });

    const heartbeat = window.setInterval(() => {
      const v = videoRef.current;
      if (!v || v.paused) return;
      void isPartyLeader().then((leader) => {
        const msg = leader ? snapshot("heartbeat") : null;
        if (msg) sendParty(msg);
      });
    }, HEARTBEAT_MS);

    return () => {
      video?.removeEventListener("play", onLocal);
      video?.removeEventListener("pause", onLocal);
      video?.removeEventListener("seeked", onLocal);
      offJoin();
      offMessage();
      window.clearInterval(heartbeat);
    };
    // The video element is swapped on a new stream: re-attach.
  }, [active, videoRef, sourceKey, episode?.key]);
}

/** This profile's name, as friends see it in the party. */
function useProfileName(): string {
  const [name, setName] = useState("Friend");
  useEffect(() => {
    void window.profiles.get().then((s) => {
      setName(s.profiles.find((p) => p.id === s.activeId)?.name ?? "Friend");
    });
  }, []);
  return name;
}

/** Reactions floating up over the video (everyone's, yours included). */
export function WatchPartyReactions() {
  const party = usePartyState();
  if (!party.code || party.reactions.length === 0) return null;
  return (
    <div aria-hidden className="pointer-events-none absolute bottom-24 right-8 z-30 h-64 w-24">
      {party.reactions.map((r, i) => (
        <span
          key={r.id}
          className="oa-party-float absolute bottom-0 flex flex-col items-center"
          style={{ left: `${(i * 37) % 60}%` }}
        >
          <span className="text-3xl drop-shadow">{r.emoji}</span>
          <span className="rounded bg-black/60 px-1 text-[10px] text-white/80">{r.name}</span>
        </span>
      ))}
    </div>
  );
}

/** Chat log, message box and reaction buttons for an active party. */
function PartyChat() {
  const party = usePartyState();
  const name = useProfileName();
  const [text, setText] = useState("");
  const logRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [party.chat.length]);
  return (
    <div className="space-y-2">
      <div className="flex justify-between">
        {PARTY_REACTIONS.map((emoji) => (
          <button
            key={emoji}
            type="button"
            aria-label={`React ${emoji}`}
            onClick={() => sendPartyReaction(emoji, name)}
            className="rounded-md px-1.5 py-0.5 text-xl transition-transform hover:scale-125 hover:bg-white/10 active:scale-95"
          >
            {emoji}
          </button>
        ))}
      </div>
      <div
        ref={logRef}
        aria-live="polite"
        className="h-36 space-y-1.5 overflow-y-auto rounded-lg border border-white/10 p-2 text-sm"
      >
        {party.chat.length === 0 ? (
          <p className="pt-10 text-center text-xs text-white/40">Messages stay in this party.</p>
        ) : (
          party.chat.map((m) => (
            <p key={m.id} className="break-words leading-snug">
              <span
                className={cn("font-medium", m.mine ? "text-[hsl(var(--volt))]" : "text-white")}
              >
                {m.mine ? "You" : m.name}
              </span>{" "}
              <span className="text-white/80">{m.text}</span>
            </p>
          ))
        )}
      </div>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          sendPartyChat(text, name);
          setText("");
        }}
      >
        <Input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Message"
          maxLength={300}
          aria-label="Message the party"
          className="h-8 border-white/20 bg-transparent text-white placeholder:text-white/40"
        />
        <Button
          type="submit"
          size="sm"
          variant="secondary"
          className="h-8 px-2.5"
          disabled={!text.trim()}
          aria-label="Send"
        >
          <Send className="h-3.5 w-3.5" />
        </Button>
      </form>
    </div>
  );
}

/** "Ana is on Episode 5" with a Follow button, when a friend is elsewhere. */
export function WatchPartyElsewhere() {
  const party = usePartyState();
  const navigate = useNavigate();
  if (!party.code || !party.elsewhere) return null;
  const { name, episode } = party.elsewhere;
  return (
    <div className="pointer-events-auto absolute left-1/2 top-16 z-30 flex -translate-x-1/2 items-center gap-3 rounded-full border border-white/15 bg-black/80 py-1.5 pl-4 pr-1.5 text-sm text-white shadow-lg backdrop-blur">
      <span className="truncate">
        {name} is watching {episode.label}
      </span>
      <Button
        type="button"
        size="sm"
        className="h-7 rounded-full px-3"
        onClick={() => {
          setPartyElsewhere(null);
          void navigate("/watch", { state: episode.state, replace: true });
        }}
      >
        Follow
      </Button>
    </div>
  );
}

/** Player button: start, join or leave a watch party. */
export function WatchPartyButton({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const party = usePartyState();
  const [codeInput, setCodeInput] = useState("");
  const [copied, setCopied] = useState(false);
  const [inputError, setInputError] = useState<string | null>(null);
  const active = party.code != null;
  const friends = party.peers.length;
  useEffect(() => {
    setPartyChatOpen(open);
    return () => setPartyChatOpen(false);
  }, [open]);

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className={cn(
            "relative h-8 w-8 shrink-0 border border-white/25 bg-white/[0.12] p-0 text-white shadow-sm hover:bg-white/[0.18] hover:text-white",
            active && "border-[hsl(var(--volt))]/70 text-[hsl(var(--volt))]"
          )}
          title="Watch together"
          aria-label="Watch together"
        >
          <Users className="h-3.5 w-3.5" />
          {friends > 0 ? (
            <span className="absolute -right-1.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[hsl(var(--volt))] px-1 text-[10px] font-bold text-black">
              {friends + 1}
            </span>
          ) : null}
          {party.unread > 0 ? (
            <span
              aria-label={`${party.unread} new messages`}
              className="absolute -bottom-1 -right-1 h-2.5 w-2.5 rounded-full border border-black bg-red-500"
            />
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="end"
        className="w-80 space-y-4 border-white/15 bg-black/90 text-white"
      >
        <div className="space-y-1">
          <p className="text-sm font-medium">Watch together</p>
          <p className="text-xs leading-relaxed text-white/60">
            Play, pause and seeking stay in sync for everyone in the party. Each person streams the
            episode on their own MUX.
          </p>
        </div>

        {active ? (
          <>
            <div className="flex items-center justify-between gap-3 rounded-lg border border-white/15 px-3 py-2">
              <span className="font-mono text-xl tracking-[0.2em]">{party.code}</span>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 gap-1.5 px-2 text-xs text-white hover:bg-white/15 hover:text-white"
                onClick={() => {
                  void navigator.clipboard.writeText(party.code ?? "").then(() => {
                    setCopied(true);
                    window.setTimeout(() => setCopied(false), 1500);
                  });
                }}
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? "Copied" : "Copy"}
              </Button>
            </div>
            <p className="text-xs text-white/70">
              {friends === 0
                ? "Waiting for friends. Share the code; they enter it under Watch together."
                : `Watching with ${party.peers.map((p) => p.name).join(", ")}.`}
            </p>
            {friends > 0 ? <PartyChat /> : null}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full border-white/20 bg-transparent text-white hover:bg-white/10 hover:text-white"
              onClick={() => void leaveParty()}
            >
              Leave party
            </Button>
          </>
        ) : (
          <>
            <Button
              type="button"
              size="sm"
              className="w-full"
              onClick={() => void joinParty(newPartyCode())}
            >
              Start a party
            </Button>
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const code = normalizePartyCode(codeInput);
                if (!code) {
                  setInputError("Codes are 6 letters and numbers.");
                  return;
                }
                setInputError(null);
                void joinParty(code);
              }}
            >
              <Input
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value)}
                placeholder="Party code"
                maxLength={8}
                className="h-8 border-white/20 bg-transparent font-mono uppercase text-white placeholder:normal-case placeholder:text-white/40"
              />
              <Button type="submit" size="sm" variant="secondary" className="h-8">
                Join
              </Button>
            </form>
            {inputError || party.error ? (
              <p className="text-xs text-red-300">{inputError ?? party.error}</p>
            ) : null}
          </>
        )}

        <p className="text-[11px] leading-relaxed text-white/45">
          Connections are direct between your computers, so people in the party can see your IP
          address, as in any peer-to-peer call.
        </p>
      </PopoverContent>
    </Popover>
  );
}
