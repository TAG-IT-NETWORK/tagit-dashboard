import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SwapProductCard } from "../swap-product-card";

let answer: { status: number; body: unknown };
let shown: Record<string, unknown>;
const posts: unknown[] = [];
const onChanged = vi.fn();

beforeEach(() => {
  answer = { status: 200, body: { ok: true, live: true, changed: true, productName: "Bag" } };
  shown = { tokenId: "28" };
  posts.length = 0;
  onChanged.mockReset();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        posts.push(JSON.parse(String(init.body)));
        if (answer.status === 200) shown = { name: "Bag" };
        return Response.json(answer.body, { status: answer.status });
      }
      if (path.endsWith("/templates"))
        return Response.json({
          ok: true,
          templates: [{ id: "tpl_1", name: "Bag", status: "published", version: 1 }],
        });
      return Response.json(shown);
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const show = async (stateCode: number, role: "admin" | "editor" = "admin") => {
  await act(async () => {
    render(
      <SwapProductCard tokenId="28" stateCode={stateCode} role={role} onChanged={onChanged} />,
    );
  });
};
const openButton = () => screen.getByRole("button", { name: "Swap product" }) as HTMLButtonElement;
const goButton = () =>
  screen.getByRole("button", { name: "Swap product on #28" }) as HTMLButtonElement;
const click = async (el: HTMLElement) => act(async () => void fireEvent.click(el));
const fill = async () => {
  await click(openButton());
  fireEvent.change(screen.getByLabelText("New product"), { target: { value: "tpl_1" } });
  fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "reuse a chip" } });
};

describe("SwapProductCard", () => {
  it("swaps a blank item and shows the new product", async () => {
    await show(3);
    expect(screen.getByTestId("current-product").textContent).toBe("No product yet");
    await click(openButton());
    expect(goButton().disabled).toBe(true);
    await click(screen.getByRole("button", { name: "Cancel" }));
    await fill();
    await click(goButton());
    expect(posts).toEqual([{ tokenId: "28", templateId: "tpl_1", reason: "reuse a chip" }]);
    expect(screen.getByTestId("current-product").textContent).toBe("Bag");
    expect(screen.getByRole("status").textContent).toContain("This item now shows Bag");
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it("asks for the owner tick on an owned item before it lets you swap", async () => {
    await show(4);
    await fill();
    expect(goButton().disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox"));
    await click(goButton());
    expect(posts).toEqual([
      { tokenId: "28", templateId: "tpl_1", reason: "reuse a chip", ownerAck: true },
    ]);
  });

  it("is off, with the reason, for a retired or reported item and for non-admins", async () => {
    for (const [state, text] of [
      [6, /retired/],
      [5, /reported/],
      [1, /no chip/],
    ] as const) {
      await show(state);
      expect(openButton().disabled).toBe(true);
      expect(screen.getByText(text)).toBeTruthy();
      cleanup();
    }
    await show(3, "editor");
    expect(openButton().disabled).toBe(true);
    expect(screen.getByText("Only an admin can swap the product.")).toBeTruthy();
  });

  it("keeps the form and shows the server's sentence when the swap is refused", async () => {
    answer = {
      status: 409,
      body: { error: "ITEM_LISTED", message: "This item is for sale. Take it off sale first." },
    };
    await show(3);
    await fill();
    await click(goButton());
    expect(screen.getByRole("status").textContent).toBe(
      "This item is for sale. Take it off sale first.",
    );
    expect(goButton().disabled).toBe(false);
    expect(onChanged).not.toHaveBeenCalled();
  });
});
