import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";

import { THEME_STORAGE_KEY, ThemeScript } from "../theme-script";
import { ThemeSwitch, isDark } from "../theme-switch";
import { lifecycleTone, tone, toneText } from "../../lib/tone";

/** ADMIN-UX-2: light / dark theme, shared by the brand app and the console. */

let systemDark = false;
const listeners = new Set<() => void>();

beforeEach(() => {
  systemDark = false;
  listeners.clear();
  window.localStorage.clear();
  document.documentElement.className = "";
  document.documentElement.style.colorScheme = "";
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => ({
      get matches() {
        return query.includes("dark") && systemDark;
      },
      media: query,
      addEventListener: (_: string, fn: () => void) => listeners.add(fn),
      removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
    })),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const root = () => document.documentElement;

describe("isDark", () => {
  it("dark is dark, light is light, system follows the device", () => {
    expect(isDark("dark", false)).toBe(true);
    expect(isDark("light", true)).toBe(false);
    expect(isDark("system", true)).toBe(true);
    expect(isDark("system", false)).toBe(false);
  });
});

describe("ThemeSwitch", () => {
  it("offers Light, Dark and System, with System chosen when nothing is saved", async () => {
    render(<ThemeSwitch />);
    const group = screen.getByRole("radiogroup", { name: "Theme" });
    expect(group).toBeInTheDocument();
    expect(screen.getAllByRole("radio").map((r) => r.getAttribute("aria-label"))).toEqual([
      "Light",
      "Dark",
      "System",
    ]);
    expect(await screen.findByRole("radio", { name: "System" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });

  it("Dark turns the page dark and is remembered in this browser", () => {
    render(<ThemeSwitch />);
    fireEvent.click(screen.getByRole("radio", { name: "Dark" }));
    expect(root()).toHaveClass("dark");
    expect(root().style.colorScheme).toBe("dark");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(screen.getByRole("radio", { name: "Dark" })).toHaveAttribute("aria-checked", "true");
  });

  it("Light wins over a dark device", () => {
    systemDark = true;
    render(<ThemeSwitch />);
    fireEvent.click(screen.getByRole("radio", { name: "Light" }));
    expect(root()).not.toHaveClass("dark");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
  });

  it("System forgets the saved choice and follows the device as it changes", () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, "light");
    render(<ThemeSwitch />);
    fireEvent.click(screen.getByRole("radio", { name: "System" }));
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
    expect(root()).not.toHaveClass("dark");

    systemDark = true;
    act(() => listeners.forEach((fn) => fn()));
    expect(root()).toHaveClass("dark");
  });

  it("two switches on one page share the choice, and an explicit choice ignores device changes (Codex, #128)", () => {
    // The console mounts one in the sidebar and one in the phone drawer.
    render(
      <>
        <ThemeSwitch className="first" />
        <ThemeSwitch className="second" />
      </>,
    );
    const [first, second] = screen.getAllByRole("radiogroup", { name: "Theme" });
    fireEvent.click(within(first!).getByRole("radio", { name: "Dark" }));
    expect(within(second!).getByRole("radio", { name: "Dark" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(root()).toHaveClass("dark");
    // No device-setting listener is left behind by either switch.
    expect(listeners.size).toBe(0);
    systemDark = false;
    act(() => listeners.forEach((fn) => fn()));
    expect(root()).toHaveClass("dark");

    // Back to System: exactly one listener, and the page follows the device.
    fireEvent.click(within(second!).getByRole("radio", { name: "System" }));
    expect(listeners.size).toBe(1);
    expect(within(first!).getByRole("radio", { name: "System" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(root()).not.toHaveClass("dark");
  });

  it("a choice made in another tab reaches this page", () => {
    render(<ThemeSwitch />);
    window.localStorage.setItem(THEME_STORAGE_KEY, "dark");
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: THEME_STORAGE_KEY }));
    });
    expect(root()).toHaveClass("dark");
    expect(screen.getByRole("radio", { name: "Dark" })).toHaveAttribute("aria-checked", "true");
  });

  it("shows a saved choice as chosen", async () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, "dark");
    render(<ThemeSwitch />);
    expect(await screen.findByRole("radio", { name: "Dark" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });
});

describe("ThemeScript (runs before the page paints)", () => {
  const runScript = () => {
    const html = renderToStaticMarkup(<ThemeScript />);
    const code = html.replace(/^<script[^>]*>/, "").replace(/<\/script>$/, "");
    new Function(code)();
  };

  it("a saved Dark choice makes the page dark", () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, "dark");
    runScript();
    expect(root()).toHaveClass("dark");
    expect(root().style.colorScheme).toBe("dark");
  });

  it("with nothing saved, it follows the device", () => {
    systemDark = true;
    runScript();
    expect(root()).toHaveClass("dark");
    systemDark = false;
    runScript();
    expect(root()).not.toHaveClass("dark");
  });

  it("a saved Light choice keeps the page light on a dark device", () => {
    systemDark = true;
    window.localStorage.setItem(THEME_STORAGE_KEY, "light");
    runScript();
    expect(root()).not.toHaveClass("dark");
  });

  it("never throws when storage is blocked", () => {
    vi.spyOn(window.localStorage.__proto__, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(() => runScript()).not.toThrow();
  });
});

describe("tone", () => {
  it("reads the theme variables, so charts follow light and dark", () => {
    expect(tone("success")).toBe("hsl(var(--success))");
    expect(tone("info", 0.25)).toBe("hsl(var(--info) / 0.25)");
    expect(toneText("warning")).toBe("hsl(var(--warning-foreground))");
    expect(toneText("muted-foreground")).toBe("hsl(var(--background))");
  });

  it("maps lifecycle states the same way as the state badge", () => {
    expect([0, 1, 2, 3, 4, 5, 6, 99].map(lifecycleTone)).toEqual([
      "muted-foreground",
      "muted-foreground",
      "info",
      "success",
      "highlight",
      "destructive",
      "warning",
      "muted-foreground",
    ]);
  });
});
