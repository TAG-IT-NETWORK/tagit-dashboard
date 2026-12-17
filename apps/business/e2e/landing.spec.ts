import { test, expect, type Locator } from "@playwright/test";

const plans = [
  { name: "Pilot", price: /\$500\s*(?:\/|per)\s*mo/i },
  { name: "Growth", price: /\$2,000\s*(?:\/|per)\s*mo/i },
  { name: "Enterprise", price: /Custom/i },
];
const success = /you['’]re on the list/i;

async function fillContact(form: Locator) {
  await form.getByRole("textbox", { name: "Your name" }).fill("Jane Doe");
  await form.getByRole("textbox", { name: "Work email" }).fill("jane@example.com");
  await form.getByRole("textbox", { name: "Company" }).fill("Acme Goods Inc.");
}

test.describe("Public Business landing page", () => {
  test("shows the product, pricing and a path to a demo without requiring sign-in", async ({
    page,
  }) => {
    await page.goto("/");

    await expect(page.getByRole("heading", { level: 1 })).toContainText(/One tap back/i);
    await expect(page.locator("#how img")).toHaveCount(3);
    const service = page.locator("#how li").filter({ hasText: "Tap for service" });
    await expect(service.getByText(/No app needed/)).toBeVisible();
    await expect(service.getByText(/integrate our SDK/)).toBeVisible();
    await expect(page.locator("#features").getByRole("heading").first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Request a demo" }).first()).toHaveAttribute(
      "href",
      "#get-started",
    );
    await expect(page.locator('a[href="/signin"]').first()).toBeAttached();
    await expect(page.getByRole("button", { name: /launch app|connect wallet/i })).toHaveCount(0);
    await expect(page.getByText(/pay as you go|first 5 businesses/i)).toHaveCount(0);

    const cards = page.locator("#pricing").getByRole("article");
    await expect(cards).toHaveCount(plans.length);
    for (const { name, price } of plans) {
      const card = cards.filter({ has: page.getByRole("heading", { name }) });
      await expect(card).toBeVisible();
      await expect(card).toContainText(price);
      await expect(card.getByRole("link")).toHaveAttribute("href", "#get-started");
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  });

  test("item services open and return focus to the chosen action", async ({ page }) => {
    await page.goto("/");
    const preview = page.getByRole("region", { name: /interactive example/i });
    const back = preview.getByRole("button", { name: "Back to item" });
    for (const [name, title] of [
      ["Check warranty", "Warranty active"],
      ["Request a repair", "Repair service"],
      ["Start a return", "Return this bag"],
    ]) {
      const action = preview.getByRole("button", { name });
      await action.click();
      await expect(preview.getByText(title)).toBeVisible();
      await expect(back).toBeFocused();
      if (name === "Request a repair") await page.keyboard.press("Escape");
      else await back.click();
      await expect(action).toBeFocused();
    }
  });

  test("each plan opens the demo form with the matching selection", async ({ page }) => {
    await page.goto("/#pricing");
    const form = page.locator("#get-started");
    for (const { name } of plans) {
      const card = page
        .locator("#pricing article")
        .filter({ has: page.getByRole("heading", { name }) });
      await card.getByRole("link").click();
      await expect(page).toHaveURL(/#get-started$/);
      await expect(form.getByRole("combobox", { name: /Plan/i })).toHaveValue(name);
    }
  });

  test("validates the form and posts the visitor's chosen plan with the demo request", async ({
    page,
  }) => {
    // Intercept even the success path so running this suite never creates a lead.
    await page.route("**/api/demo-request", (route) => route.fulfill({ json: { ok: true } }));
    await page.goto("/");

    const form = page.locator("#get-started");
    const submit = form.getByRole("button", { name: "Request a demo" });
    await expect(submit).toBeDisabled();
    await fillContact(form);
    await form.getByRole("combobox", { name: /Plan/i }).selectOption("Growth");
    await expect(submit).toBeEnabled();

    const [request] = await Promise.all([
      page.waitForRequest((r) => r.url().includes("/api/demo-request") && r.method() === "POST"),
      submit.click(),
    ]);
    expect(request.postDataJSON()).toMatchObject({
      name: "Jane Doe",
      email: "jane@example.com",
      company: "Acme Goods Inc.",
      plan: "Growth",
    });
    await expect(form.getByText(success)).toBeVisible();
  });

  test("shows failed requests with an email fallback", async ({ page }) => {
    await page.route("**/api/demo-request", (route) =>
      route.fulfill({ status: 503, json: { ok: false, error: "lead capture not configured" } }),
    );
    await page.goto("/");
    const form = page.locator("#get-started");
    await fillContact(form);
    await form.getByRole("button", { name: "Request a demo" }).click();

    await expect(form.getByRole("alert")).toContainText(/wasn['’]t sent/i);
    await expect(form.getByRole("link", { name: "info@tagit.network" })).toHaveAttribute(
      "href",
      "mailto:info@tagit.network",
    );
    await expect(form.getByText(success)).toBeHidden();
  });

  test("mobile navigation exposes pricing and closes on selection", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/");
    const header = page.getByRole("banner");
    const open = header.getByRole("button", { name: "Open menu" });
    const pricing = header.getByRole("link", { name: "Pricing" });
    await expect(pricing).toBeHidden();
    await open.click();
    await expect(header.getByRole("button", { name: "Close menu" })).toBeVisible();
    await expect(header.getByRole("link", { name: "How it works" })).toBeVisible();
    await expect(header.getByRole("link", { name: "Features" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(pricing).toBeHidden();
    await expect(open).toBeFocused();
    await open.click();
    await pricing.click();
    await expect(page).toHaveURL(/#pricing$/);
    await expect(pricing).toBeHidden();
    await expect(open).toBeVisible();
  });
});
