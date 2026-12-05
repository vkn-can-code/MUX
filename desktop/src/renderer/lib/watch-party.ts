import { useSyncExternalStore } from "react";

/**
 * Watch party: friends' copies of MUX keep play, pause, position and episode in
 * sync, peer to peer (WebRTC). The apps find each other through public Nostr
 * relays (Trystero), so there's no MUX server. The room code is also the
 * password that encrypts the connection setup, so relays only see a hashed
 * room id. Video is never sent: everyone streams the episode themselves.
 */

export interface PartyEpisode {
  /** Same key on every copy for the same show, episode and sub/dub. */
  key: string;
  label: string;
  /** Navigation state for /watch, so others can follow to this episode. */
  state: { episode: PartyEpisodeData; providerOverride?: string };
}

export interface PartyEpisodeData {
  id: string;
  providerId: string;
  title: { english?: string; romanji?: string; native?: string };
  thumbnail: string | null;
  index: number;
  mode: "sub" | "dub";
}

/** Sync message. `time` in seconds. */
export interface PartyMessage {
  kind: "state" | "heartbeat" | "hello";
  name: string;
  playing: boolean;
  time: number;
  episode: PartyEpisode | null;
  /** When the sender joined (ms): newcomers take the state of whoever was there first. */
  joinedAt: number;
}

export interface PartyPeer {
  id: string;
  name: string;
}

/** Reactions anyone can send (peers can only pick from these). */
export const PARTY_REACTIONS = ["😂", "😮", "😭", "🔥", "❤️", "👏"] as const;
export type PartyReaction = (typeof PARTY_REACTIONS)[number];

export interface PartyChatMessage {
  id: string;
  name: string;
  text: string;
  /** Sent by this copy. */
  mine: boolean;
  at: number;
}

export interface PartyFloatingReaction {
  id: string;
  emoji: PartyReaction;
  name: string;
}

export interface PartyState {
  code: string | null;
  /** Last 100 chat messages, oldest first. */
  chat: PartyChatMessage[];
  /** Chat messages from others since the party panel was last open. */
  unread: number;
  /** Reactions currently floating over the video. */
  reactions: PartyFloatingReaction[];
  status: "idle" | "connecting" | "connected";
  peers: PartyPeer[];
  /** Someone else is on a different episode (offer to follow). */
  elsewhere: { name: string; episode: PartyEpisode } | null;
  error: string | null;
}

const APP_ID = "mux-watch-party-v1";
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

type Room = Awaited<ReturnType<typeof openRoom>>;
let room: Room | null = null;
const EMPTY: PartyState = {
  code: null,
  status: "idle",
  peers: [],
  elsewhere: null,
  error: null,
  chat: [],
  unread: 0,
  reactions: [],
};
let state: PartyState = EMPTY;
let chatOpen = false;
const listeners = new Set<() => void>();
const messageHandlers = new Set<(msg: PartyMessage, from: string) => void>();
const joinHandlers = new Set<(peerId: string) => void>();

function setState(patch: Partial<PartyState>) {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

export function newPartyCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
}

export function normalizePartyCode(input: string): string | null {
  const code = input.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return code.length === 6 && [...code].every((c) => CODE_ALPHABET.includes(c)) ? code : null;
}

/** Accepts only well-formed messages from peers (their data is untrusted). */
function parseMessage(data: unknown): PartyMessage | null {
  if (!data || typeof data !== "object") return null;
  const m = data as Record<string, unknown>;
  if (m.kind !== "state" && m.kind !== "heartbeat" && m.kind !== "hello") return null;
  if (typeof m.playing !== "boolean" || typeof m.time !== "number" || !Number.isFinite(m.time))
    return null;
  const name = typeof m.name === "string" ? m.name.slice(0, 32) : "Friend";
  let episode: PartyEpisode | null = null;
  const e = m.episode as Record<string, unknown> | null | undefined;
  const ep = (e?.state as Record<string, unknown> | undefined)?.episode as
    | Record<string, unknown>
    | undefined;
  if (
    e &&
    typeof e.key === "string" &&
    typeof e.label === "string" &&
    ep &&
    typeof ep.id === "string" &&
    typeof ep.providerId === "string" &&
    typeof ep.index === "number" &&
    (ep.mode === "sub" || ep.mode === "dub")
  ) {
    const title = (ep.title ?? {}) as Record<string, unknown>;
    const override = (e.state as Record<string, unknown>).providerOverride;
    episode = {
      key: e.key.slice(0, 200),
      label: e.label.slice(0, 120),
      state: {
        episode: {
          id: ep.id,
          providerId: ep.providerId,
          index: ep.index,
          mode: ep.mode,
          thumbnail: typeof ep.thumbnail === "string" ? ep.thumbnail : null,
          title: {
            english: typeof title.english === "string" ? title.english : undefined,
            romanji: typeof title.romanji === "string" ? title.romanji : undefined,
            native: typeof title.native === "string" ? title.native : undefined,
          },
        },
        providerOverride: typeof override === "string" ? override : undefined,
      },
    };
  }
  const joinedAt = typeof m.joinedAt === "number" && Number.isFinite(m.joinedAt) ? m.joinedAt : 0;
  return { kind: m.kind, name, playing: m.playing, time: Math.max(0, m.time), episode, joinedAt };
}

async function openRoom(code: string) {
  const { joinRoom } = await import("trystero");
  const r = joinRoom({ appId: APP_ID, password: code }, code);
  const [action] = [r.makeAction<PartyMessage>("sync")];
  const social = r.makeAction<{ type: "chat" | "react"; name: string; text: string }>("social");
  return { r, action, social };
}

let joinedAt = 0;
/** When this copy joined the current room. */
export function partyJoinedAt(): number {
  return joinedAt;
}

export async function joinParty(code: string): Promise<void> {
  await leaveParty();
  joinedAt = Date.now();
  setState({ ...EMPTY, code, status: "connecting" });
  try {
    const opened = await openRoom(code);
    if (state.code !== code) {
      void opened.r.leave();
      return;
    }
    room = opened;
    opened.r.onPeerJoin(({ peerId }) => {
      setState({
        status: "connected",
        peers: [...state.peers.filter((p) => p.id !== peerId), { id: peerId, name: "Friend" }],
      });
      for (const handler of joinHandlers) handler(peerId);
    });
    opened.r.onPeerLeave(({ peerId }) => {
      const peers = state.peers.filter((p) => p.id !== peerId);
      setState({ peers, status: peers.length > 0 ? "connected" : "connecting" });
    });
    opened.social.onMessage((data, { peerId }) => {
      if (!data || typeof data !== "object") return;
      const d = data as Record<string, unknown>;
      const name =
        typeof d.name === "string" && d.name.trim() ? d.name.slice(0, 32) : peerName(peerId);
      if (d.type === "chat" && typeof d.text === "string" && d.text.trim()) {
        addChat({ name, text: d.text.trim().slice(0, 300), mine: false });
      } else if (
        d.type === "react" &&
        typeof d.text === "string" &&
        (PARTY_REACTIONS as readonly string[]).includes(d.text)
      ) {
        floatReaction(d.text as PartyReaction, name);
      }
    });
    opened.action.onMessage((data, { peerId }) => {
      const msg = parseMessage(data);
      if (!msg) return;
      if (state.peers.some((p) => p.id === peerId && p.name !== msg.name)) {
        setState({
          peers: state.peers.map((p) => (p.id === peerId ? { ...p, name: msg.name } : p)),
        });
      }
      for (const handler of messageHandlers) handler(msg, peerId);
    });
  } catch {
    setState({ status: "idle", code: null, error: "Couldn't start the watch party." });
  }
}

export async function leaveParty(): Promise<void> {
  const current = room;
  room = null;
  setState(EMPTY);
  await current?.r.leave().catch(() => undefined);
}

function peerName(peerId: string): string {
  return state.peers.find((p) => p.id === peerId)?.name ?? "Friend";
}

let localId = 0;
function addChat(msg: Omit<PartyChatMessage, "id" | "at">) {
  const entry = { ...msg, id: `${Date.now()}-${localId++}`, at: Date.now() };
  setState({
    chat: [...state.chat, entry].slice(-100),
    unread: msg.mine || chatOpen ? state.unread : state.unread + 1,
  });
}

function floatReaction(emoji: PartyReaction, name: string) {
  // At most 12 on screen, so a flood can't cover the video.
  const item = { id: `${Date.now()}-${localId++}`, emoji, name };
  setState({ reactions: [...state.reactions, item].slice(-12) });
  window.setTimeout(() => {
    setState({ reactions: state.reactions.filter((r) => r.id !== item.id) });
  }, 2600);
}

/** Sends a chat line to everyone in the party. */
export function sendPartyChat(text: string, name: string): void {
  const clean = text.trim().slice(0, 300);
  if (!clean || !room) return;
  addChat({ name, text: clean, mine: true });
  void room.social.send({ type: "chat", name, text: clean }).catch(() => undefined);
}

/** Sends a reaction; it floats over everyone's video, yours included. */
export function sendPartyReaction(emoji: PartyReaction, name: string): void {
  if (!room) return;
  floatReaction(emoji, name);
  void room.social.send({ type: "react", name, text: emoji }).catch(() => undefined);
}

/** The party panel is open: its chat counts as read. */
export function setPartyChatOpen(open: boolean): void {
  chatOpen = open;
  if (open && state.unread > 0) setState({ unread: 0 });
}

export function sendParty(msg: PartyMessage, target?: string): void {
  void room?.action.send(msg, target ? { target } : undefined).catch(() => undefined);
}

export function onPartyMessage(handler: (msg: PartyMessage, from: string) => void): () => void {
  messageHandlers.add(handler);
  return () => messageHandlers.delete(handler);
}

export function onPartyPeerJoin(handler: (peerId: string) => void): () => void {
  joinHandlers.add(handler);
  return () => joinHandlers.delete(handler);
}

export function setPartyElsewhere(elsewhere: PartyState["elsewhere"]): void {
  setState({ elsewhere });
}

/** Lowest id in the room sends the drift-correcting heartbeat. */
export async function isPartyLeader(): Promise<boolean> {
  if (!room) return false;
  const self = await room.r.getSelf();
  return state.peers.every((p) => self.peerId < p.id);
}

export function usePartyState(): PartyState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state
  );
}
