import type { PluginTheme } from "@getpaseo/plugin";
import { createContext, useCallback, useContext, useRef, useState } from "react";
import type { Action, Value } from "../shared/core/types";
import type { Tone } from "../shared/logic/values";
import type { QueuedReply } from "./reply-queue";
import { readStorage, writeStorage } from "./web";

export type ImageUrl =
  | { readonly ok: true; readonly url: string }
  | { readonly ok: false; readonly error: string; readonly off?: boolean };

export type TextFile =
  | { readonly ok: true; readonly text: string }
  | { readonly ok: false; readonly error: string };

export interface UiRuntime {
  setValue(name: string, value: Value): void;
  run(actions: readonly Action[]): Promise<void>;
  openFile: ((path: string, line?: number) => boolean | Promise<boolean>) | null;
  loadImage: ((src: string) => Promise<ImageUrl>) | null;
  readText: ((path: string) => Promise<TextFile>) | null;
  loadAudio: ((src: string) => Promise<ImageUrl>) | null;
  playAudio: ((dataUrl: string) => Promise<void>) | null;
  answer: string | null;
  /** The reply being built across this chat's UIs; the next send carries it. */
  queue: readonly QueuedReply[];
  /** Adds, replaces or (null) removes this block's queue entry `id`. */
  setQueued(id: string, text: string | null): void;
  /** The text of this block's queue entry `id`, or null. */
  queued(id: string): string | null;
  superseded: boolean;
  agentId: string | null;
  blockKey: string | null;
  theme: PluginTheme;
  compact: boolean;
  platform: "ios" | "android" | "web";
}

export const UiRuntimeContext = createContext<UiRuntime | null>(null);

export function useUiRuntime(): UiRuntime {
  const runtime = useContext(UiRuntimeContext);
  if (runtime === null) throw new Error("useUiRuntime used outside a rendered UI");
  return runtime;
}

export const CardDepthContext = createContext(0);
export const InTableContext = createContext(false);

export function toneColor(theme: PluginTheme, t: Tone): string {
  switch (t) {
    case "good":
      return theme.colors.statusSuccess;
    case "warn":
      return theme.colors.statusWarning;
    case "bad":
      return theme.colors.statusDanger;
    case "info":
      return theme.colors.accent;
    default:
      return theme.colors.foreground;
  }
}

export function toneMutedColor(theme: PluginTheme, t: Tone): string {
  if (t === "neutral") return theme.colors.foregroundMuted;
  return toneColor(theme, t);
}

export function propsKey(value: unknown): string {
  const json = JSON.stringify(value) ?? "";
  let hash = 0x811c9dc5;
  for (let index = 0; index < json.length; index++) {
    hash ^= json.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

function readStored<T>(key: string, accept: (stored: unknown) => T | null): { value: T } | null {
  const raw = readStorage(key);
  if (raw === null) return null;
  try {
    const value = accept(JSON.parse(raw) as unknown);
    return value === null ? null : { value };
  } catch {
    return null;
  }
}

/**
 * State that follows `initial` until the user changes it. A block stays mounted while its reply
 * streams, so a starting value read once would be the one from a half-written spec (a Calendar's
 * month before its events arrive, a Plan's checks before its later steps). Until `set` is called,
 * the value is whatever `initial` is now; after, it is what the user chose.
 */
export function useSeededState<T>(initial: T): [T, (next: T | ((previous: T) => T)) => void] {
  const [chosen, setChosen] = useState<{ value: T } | null>(null);
  const initialRef = useRef(initial);
  initialRef.current = initial;
  const update = useCallback((next: T | ((previous: T) => T)) => {
    setChosen((previous) => {
      const base = previous === null ? initialRef.current : previous.value;
      return { value: typeof next === "function" ? (next as (prev: T) => T)(base) : next };
    });
  }, []);
  return [chosen === null ? initial : chosen.value, update];
}

/**
 * Like useSeededState, and kept in storage under `id` so the choice survives a reload. The id may
 * change while the reply streams (many include a hash of the props); the stored choice is read
 * again for each id.
 */
export function usePersistedState<T>(
  id: string,
  initial: T,
  accept: (stored: unknown) => T | null,
): [T, (next: T | ((previous: T) => T)) => void] {
  const { blockKey } = useUiRuntime();
  const key = blockKey === null ? `genui:mem:${id}` : `${blockKey}:local:${id}`;
  const [chosen, setChosen] = useState<{ key: string; stored: { value: T } | null }>(() => ({
    key,
    stored: readStored(key, accept),
  }));
  let current = chosen;
  if (chosen.key !== key) {
    current = { key, stored: readStored(key, accept) };
    setChosen(current);
  }
  const initialRef = useRef(initial);
  initialRef.current = initial;

  const update = useCallback(
    (next: T | ((previous: T) => T)) => {
      setChosen((previous) => {
        const base = previous.key === key && previous.stored !== null ? previous.stored.value : initialRef.current;
        const resolved = typeof next === "function" ? (next as (prev: T) => T)(base) : next;
        writeStorage(key, JSON.stringify(resolved));
        return { key, stored: { value: resolved } };
      });
    },
    [key],
  );

  return [current.stored === null ? initial : current.stored.value, update];
}
