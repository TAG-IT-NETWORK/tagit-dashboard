"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Monitor, Moon, Sun } from "lucide-react";

import { cn } from "../lib/utils";
import { THEME_STORAGE_KEY, type ThemeChoice } from "./theme-script";

/**
 * Light / dark theme (ADMIN-UX-2), part 2 of 2: Light, Dark or System. The
 * choice is kept in this browser only (localStorage); System follows the
 * device setting and changes with it.
 */

const CHOICES: Array<{ value: ThemeChoice; label: string; Icon: typeof Sun }> = [
  { value: "light", label: "Light", Icon: Sun },
  { value: "dark", label: "Dark", Icon: Moon },
  { value: "system", label: "System", Icon: Monitor },
];

/** Whether a choice means dark, given the device setting. */
export function isDark(choice: ThemeChoice, systemDark: boolean): boolean {
  return choice === "dark" || (choice === "system" && systemDark);
}

export function readThemeChoice(): ThemeChoice {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    return saved === "light" || saved === "dark" ? saved : "system";
  } catch {
    return "system";
  }
}

function systemPrefersDark(): boolean {
  return typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-color-scheme: dark)").matches
    : false;
}

export function applyTheme(choice: ThemeChoice): void {
  const dark = isDark(choice, systemPrefersDark());
  const root = document.documentElement;
  root.classList.toggle("dark", dark);
  root.style.colorScheme = dark ? "dark" : "light";
}

/*
 * One choice per page, shared by every ThemeSwitch on it (the console has one
 * in the sidebar and one in the phone drawer): a small store, so all switches
 * show the same choice, and only one device-setting listener exists, active
 * only while the choice is System (Codex review on #128).
 */
let current: ThemeChoice = "system";
const subscribers = new Set<() => void>();
let stopFollowingDevice: (() => void) | null = null;

function followDevice() {
  stopFollowingDevice?.();
  stopFollowingDevice = null;
  if (current !== "system" || typeof window.matchMedia !== "function") return;
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const onChange = () => applyTheme("system");
  media.addEventListener?.("change", onChange);
  stopFollowingDevice = () => media.removeEventListener?.("change", onChange);
}

function notify() {
  subscribers.forEach((fn) => fn());
}

// A choice made in another tab of this site.
function onStorage(event: StorageEvent) {
  if (event.key !== null && event.key !== THEME_STORAGE_KEY) return;
  current = readThemeChoice();
  applyTheme(current);
  followDevice();
  notify();
}

function subscribe(fn: () => void): () => void {
  if (subscribers.size === 0) {
    // First switch on the page: start from what this browser has saved.
    current = readThemeChoice();
    followDevice();
    window.addEventListener("storage", onStorage);
  }
  subscribers.add(fn);
  return () => {
    subscribers.delete(fn);
    if (subscribers.size === 0) {
      stopFollowingDevice?.();
      stopFollowingDevice = null;
      window.removeEventListener("storage", onStorage);
    }
  };
}

export function setThemeChoice(next: ThemeChoice): void {
  current = next;
  try {
    if (next === "system") window.localStorage.removeItem(THEME_STORAGE_KEY);
    else window.localStorage.setItem(THEME_STORAGE_KEY, next);
  } catch {
    /* private mode: the choice lasts for this page only */
  }
  applyTheme(next);
  followDevice();
  notify();
}

export function ThemeSwitch({ className }: { className?: string }) {
  // Unknown on the server (it cannot see the saved choice): nothing is shown
  // as chosen until the page is running.
  const [mounted, setMounted] = useState(false);
  const choice = useSyncExternalStore(
    subscribe,
    () => current,
    () => current,
  );
  useEffect(() => setMounted(true), []);
  const shown: ThemeChoice | null = mounted ? choice : null;
  const pick = setThemeChoice;

  return (
    <div
      role="radiogroup"
      aria-label="Theme"
      data-theme-switch
      className={cn(
        "inline-flex items-center gap-0.5 rounded-lg border bg-background p-0.5",
        className,
      )}
    >
      {CHOICES.map(({ value, label, Icon }) => {
        const selected = shown === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={label}
            title={label}
            onClick={() => pick(value)}
            className={cn(
              "inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              selected && "bg-accent text-foreground shadow-sm",
            )}
          >
            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}
