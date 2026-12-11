import type Anthropic from "@anthropic-ai/sdk";

import { hasRole } from "@/lib/rbac";

import {
  BRAND_NAME_MAX,
  checkBrandInput,
  checkProductInput,
  type Draft,
  DraftProblem,
  FIELD_MAX,
  PRODUCT_NAME_MAX,
} from "./draft";
import type { AssistantReads, Staff } from "./server";

/**
 * The console's Ask TAG IT tools (ADMIN-AI-1). SERVER ONLY.
 *
 * Two reads and two drafts, and nothing that writes. Which tools a person is
 * offered follows what the console's forms allow them today:
 *
 *   list_brands, draft_brand      platform admins (the Add a brand form)
 *   list_products, draft_product  operators and above, while creating for a
 *                                 brand (the New product dialog; with no
 *                                 brand chosen a new product has no brand)
 *
 * Each tool checks again when it runs that it was offered to this person, so
 * a call to a tool not in the list is refused, not run. A draft goes to the
 * brand staff are creating for, read from the session; no tool takes a brand.
 */

type Tool = Anthropic.Beta.Messages.BetaTool;

export interface ToolOutcome {
  /** What the model reads back, as JSON text. */
  content: string;
  isError: boolean;
  /** One line for the panel, like "Checked the brand list". */
  step: string;
  draft: Draft | null;
}

const object = (properties: Record<string, unknown>, required: string[] = []) => ({
  type: "object" as const,
  properties,
  required,
  additionalProperties: false,
});
const text = (description: string, maxLength: number) => ({
  type: "string",
  description,
  maxLength,
});

const LIST_BRANDS: Tool = {
  name: "list_brands",
  description:
    "Every brand that has a record: its ID and name. Use it to check whether a brand already exists before drafting one.",
  input_schema: object({}),
};

const DRAFT_BRAND: Tool = {
  name: "draft_brand",
  description:
    "Draft a new brand for staff to check and add: its name and its brand ID, nothing else. The ID is permanent: 2 to 63 characters, lowercase letters, digits and hyphens, starting with a letter or digit, not used by another brand. Shows a card under your answer; creates nothing.",
  input_schema: object(
    {
      name: text("The brand's name as the brand writes it.", BRAND_NAME_MAX),
      id: text("The permanent brand ID, like aurora-skin.", 63),
    },
    ["name", "id"],
  ),
};

const LIST_PRODUCTS: Tool = {
  name: "list_products",
  description:
    "The products of the brand staff are creating for: each one's name and status (draft, published, archived). Use it to avoid drafting a product the brand already has.",
  input_schema: object({}),
};

const DRAFT_PRODUCT: Tool = {
  name: "draft_product",
  description:
    "Draft a new product for the brand staff are creating for, and only that brand: its name and, when known, the brand name shown on it, model, SKU, category, origin and a short description. Shows a card under your answer; creates nothing.",
  input_schema: object(
    {
      name: text("The product's name.", PRODUCT_NAME_MAX),
      brand: text("The brand name shown on the product.", FIELD_MAX.brand),
      model: text("The model, if the source gives one.", FIELD_MAX.model),
      sku: text("The SKU, if the source gives one.", FIELD_MAX.sku),
      category: text("The category, like cosmetics, watches or apparel.", FIELD_MAX.category),
      origin: text("Where it is made, like South Korea.", FIELD_MAX.origin),
      description: text(
        "A short description for shoppers, from the source, in plain English.",
        FIELD_MAX.description,
      ),
    },
    ["name"],
  ),
};

/** The tools offered to this person now. Empty for viewers and for operators not creating for a brand. */
export function toolsFor(staff: Staff): Tool[] {
  const tools: Tool[] = [];
  if (staff.platformAdmin) tools.push(LIST_BRANDS, DRAFT_BRAND);
  if (hasRole(staff.role, "operator") && staff.actingBrand !== null) {
    tools.push(LIST_PRODUCTS, DRAFT_PRODUCT);
  }
  // Inputs stream as they are written; every one is checked in runTool.
  return tools.map((tool) => ({ ...tool, eager_input_streaming: true }));
}

const MAX_LISTED = 200;
const clip = (value: string, max: number) =>
  value.length > max ? `${value.slice(0, max - 1)}…` : value;

function ok(step: string, body: unknown, draft: Draft | null = null): ToolOutcome {
  return { content: JSON.stringify(body), isError: false, step, draft };
}
function fail(step: string, error: string): ToolOutcome {
  return { content: JSON.stringify({ error }), isError: true, step, draft: null };
}

const UNREADABLE = "That could not be read just now. Say so, and suggest trying again shortly.";

async function draftBrand(staff: Staff, input: unknown, reads: AssistantReads) {
  const draft = checkBrandInput(input);
  const brands = await reads.listBrands(staff);
  if (brands === null) {
    return fail(
      "Tried to check the brand ID",
      "Could not check whether that brand ID is free, so nothing was drafted. Say so, and suggest trying again shortly.",
    );
  }
  const taken = brands.find((brand) => brand.id === draft.id);
  if (taken) {
    return fail(
      "Checked the brand ID",
      `The brand ID "${draft.id}" is already used by the brand "${clip(taken.name, 60)}". Suggest another ID, or say the brand may already exist.`,
    );
  }
  return ok(
    `Drafted the brand ${clip(draft.name, 40)}`,
    {
      drafted: true,
      brand: { name: draft.name, id: draft.id },
      nothingCreatedYet:
        "This is a draft card under your answer. Nothing is created until a platform admin fills the Add a brand form from it, checks it and presses Add. The brand ID can never be changed after that.",
    },
    draft,
  );
}

function draftProduct(staff: Staff, input: unknown) {
  // toolsFor offers this tool only while creating for a brand.
  const draft = checkProductInput(input, staff.actingBrand!);
  return ok(
    `Drafted the product ${clip(draft.name, 40)}`,
    {
      drafted: true,
      forBrand: draft.forBrand,
      product: { name: draft.name, ...draft.details },
      nothingCreatedYet:
        "This is a draft card under your answer. Nothing is created until staff fill the New product form from it, press Create draft, check the details and press Save. Prices, photos and publishing are done in the product editor.",
    },
    draft,
  );
}

/**
 * Run one tool for this person. Never throws: a bad input, a tool not
 * offered to them, or a failed read comes back as an error result the model
 * can explain.
 */
export async function runTool(
  staff: Staff,
  name: string,
  rawInput: unknown,
  reads: AssistantReads,
): Promise<ToolOutcome> {
  if (!toolsFor(staff).some((tool) => tool.name === name)) {
    return fail("Tried a tool", `The tool ${clip(name, 60)} is not available to this person now.`);
  }
  try {
    switch (name) {
      case "list_brands": {
        const brands = await reads.listBrands(staff);
        if (brands === null) return fail("Tried to read the brand list", UNREADABLE);
        return ok("Checked the brand list", {
          brands: brands.slice(0, MAX_LISTED),
          ...(brands.length > MAX_LISTED ? { more: brands.length - MAX_LISTED } : {}),
        });
      }
      case "draft_brand":
        return await draftBrand(staff, rawInput, reads);
      case "list_products": {
        const products = await reads.listProducts(staff);
        if (products === null) return fail("Tried to read the products", UNREADABLE);
        return ok(`Checked the products of ${staff.actingBrand}`, {
          brand: staff.actingBrand,
          products: products.slice(0, MAX_LISTED),
          ...(products.length > MAX_LISTED ? { more: products.length - MAX_LISTED } : {}),
        });
      }
      case "draft_product":
        return draftProduct(staff, rawInput);
      default:
        return fail("Tried a tool", `There is no tool named ${clip(name, 60)}.`);
    }
  } catch (err) {
    if (err instanceof DraftProblem) return fail("Checked a draft", err.message);
    return fail("Tried a lookup", UNREADABLE);
  }
}
