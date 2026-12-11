"use client";

import { useEffect, useRef } from "react";

import type { BrandDraft, ProductDraft } from "./draft";

/**
 * Hands a draft from the Ask TAG IT chat to a form on screen (ADMIN-AI-1).
 *
 * In memory, in this browser tab only: nothing is stored and nothing is sent.
 * A form takes a draft once and it is then gone, so a reload or another form
 * never fills from it again. Filling only sets fields; the form's own button
 * still does the sending, with exactly the body it sends today.
 *
 * Three places take a draft:
 *   "brand"            the Add a brand form on /brands
 *   "product-name"     the New product dialog on /catalog
 *   "product-details"  the Details tab of the product just created from it
 */

interface Slots {
  brand: BrandDraft;
  "product-name": ProductDraft;
  "product-details": ProductDraft;
}
export type FillSlot = keyof Slots;

interface Pending {
  slot: FillSlot;
  draft: BrandDraft | ProductDraft;
  /** For "product-details": the product the details belong to. */
  templateId?: string;
}

let pending: Pending | null = null;
const listeners = new Set<() => void>();

/** Leave a draft for a form to take. A newer draft replaces an older one. */
export function offerDraft<S extends FillSlot>(
  slot: S,
  draft: Slots[S],
  templateId?: string,
): void {
  pending = { slot, draft, ...(templateId !== undefined ? { templateId } : {}) };
  listeners.forEach((listener) => listener());
}

/** The waiting draft for this slot (and product), taken so nothing fills twice; or null. */
export function takeDraft<S extends FillSlot>(slot: S, templateId?: string): Slots[S] | null {
  if (pending === null || pending.slot !== slot) return null;
  if (slot === "product-details" && pending.templateId !== templateId) return null;
  const draft = pending.draft as Slots[S];
  pending = null;
  return draft;
}

/**
 * Which brand the console is creating for right now, read fresh from the
 * server (a GET); undefined when it could not be read. A product draft is
 * for one brand, so it is checked when filling and again when creating.
 */
export async function actingBrandNow(): Promise<string | null | undefined> {
  try {
    const res = await fetch("/api/brand-proxy/acting", { cache: "no-store" });
    const body = (await res.json().catch(() => null)) as { ok?: unknown; acting?: unknown } | null;
    if (!res.ok || body?.ok !== true) return undefined;
    return typeof body.acting === "string" ? body.acting : null;
  } catch {
    return undefined;
  }
}

/** For tests. */
export function clearDrafts(): void {
  pending = null;
}

/**
 * Calls `onDraft` with a draft left for this slot: one waiting when the form
 * appears, or one offered while it is on screen.
 */
export function useDraftFor<S extends FillSlot>(
  slot: S,
  onDraft: (draft: Slots[S]) => void,
  templateId?: string,
): void {
  const latest = useRef(onDraft);
  latest.current = onDraft;
  useEffect(() => {
    const check = () => {
      const draft = takeDraft(slot, templateId);
      if (draft !== null) latest.current(draft);
    };
    check();
    listeners.add(check);
    return () => {
      listeners.delete(check);
    };
  }, [slot, templateId]);
}
