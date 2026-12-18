"use server";

import { redirect } from "next/navigation";

import { SIGN_IN_PATH } from "@/lib/access";
import { loadBrand } from "@/lib/brand-request";
import {
  bodyForCreate,
  bodyForEdit,
  canEditProducts,
  canPublishProducts,
  FIELD_LABELS,
  listWords,
  parseProductForm,
  parseProductId,
  photoProblem,
  withHeroPhoto,
  type ProductField,
  type ProductValues,
  type SaveFailure,
} from "@/lib/brand-product-form";
import {
  createBrandProduct,
  getBrandProduct,
  publishBrandProduct,
  updateBrandProduct,
  uploadBrandPhoto,
} from "@/lib/brand-services";

/**
 * The writes of the brand app (TAP-T17, brand editing). SERVER ONLY.
 *
 * Every action, before anything else:
 *   1. reads the session on the server. No brand session → sign in.
 *   2. checks the role. Saving needs an Editor, publishing a Manager. The
 *      buttons are hidden for others too, but this is the check that counts:
 *      an action can be called without its button.
 *   3. takes the brand from the session and nothing else. The product id
 *      comes from the form, and tagit-services answers "not found" for an id
 *      of another brand.
 *
 * Next refuses a server action posted from another site.
 */

export interface ProductFormState {
  values: ProductValues;
  errors: Partial<Record<ProductField | "photo", string>>;
  /** A problem that is not about one field. */
  problem: string | null;
}

export interface PublishState {
  problem: string | null;
}

const NOT_ALLOWED = "Your account can view products but not change them.";
const BRAND_NOT_LOADED =
  "Your brand's details could not be loaded just now. Nothing was saved. Try again in a moment.";
const NOT_SAVED = "That could not be saved just now. Nothing was changed. Try again in a moment.";

function saveProblem(values: ProductValues, failure: SaveFailure): ProductFormState {
  const errors: ProductFormState["errors"] = {};
  switch (failure.reason) {
    case "archived":
      return { values, errors, problem: "This product was archived and can no longer be edited." };
    case "conflict":
      return { values, errors, problem: "The product changed. Refresh the page to see it." };
    case "unavailable":
      return { values, errors, problem: NOT_SAVED };
    case "validation":
      for (const field of failure.fields) {
        const label = field === "sku" ? FIELD_LABELS.sku : FIELD_LABELS[field].toLowerCase();
        errors[field] = "Check the " + label + ".";
      }
      return {
        values,
        errors,
        problem: failure.fields.length
          ? "Check the marked fields and save again."
          : "Check the product details and save again.",
      };
  }
}

/** A real, non-empty file from the form, or null. */
function chosenPhoto(value: FormDataEntryValue | null): File | null {
  return value instanceof File && value.size > 0 ? value : null;
}

export async function saveProduct(
  _previous: ProductFormState,
  formData: FormData,
): Promise<ProductFormState> {
  const brand = await loadBrand();
  if (brand === null) redirect(SIGN_IN_PATH);
  const { session, profile } = brand;

  const form = parseProductForm((field) => formData.get(field));
  if (!canEditProducts(session.role)) {
    return { values: form.values, errors: {}, problem: NOT_ALLOWED };
  }
  if (!form.ok) return { values: form.values, errors: form.errors, problem: null };

  const photo = chosenPhoto(formData.get("photo"));
  if (photo !== null) {
    const problem = photoProblem(photo);
    if (problem !== null) return { values: form.values, errors: { photo: problem }, problem: null };
  }

  // An id in the form means "edit this one"; none means "a new product".
  const rawId = formData.get("productId");
  const editing = rawId !== null && rawId !== "";
  const productId = editing ? parseProductId(rawId) : null;
  // The product must be this brand's and still editable BEFORE a photo is stored.
  const current = productId !== null ? await getBrandProduct(session, productId) : null;
  if (editing && (current === null || current.state === "archived")) {
    return { values: form.values, errors: {}, problem: "This product cannot be edited." };
  }
  // A new product is saved under the brand's real name. When the brand's
  // record could not be read just now there is only a stand-in to show, and
  // that must not be stored as the name.
  if (current === null && !profile.nameKnown) {
    return { values: form.values, errors: {}, problem: BRAND_NOT_LOADED };
  }

  let photoUrl: string | null = null;
  if (photo !== null) {
    photoUrl = await uploadBrandPhoto(session, photo);
    if (photoUrl === null) {
      return {
        values: form.values,
        errors: { photo: "That image could not be stored. Try another one." },
        problem: null,
      };
    }
  }

  let savedId: string;
  if (current !== null) {
    const saved = await updateBrandProduct(session, current.id, {
      ...bodyForEdit(form.body, form.values, current, profile.nameKnown ? profile.name : null),
      // Sent only when the photo changed; every other stored row is kept.
      ...(photoUrl !== null ? { attributes: withHeroPhoto(current.attributes, photoUrl) } : {}),
    });
    if (!saved.ok) return saveProblem(form.values, saved);
    savedId = current.id;
  } else {
    const createBody = bodyForCreate(form.body, profile.name);
    const created = await createBrandProduct(session, createBody);
    if (!created.ok) return saveProblem(form.values, created);
    const createdId = created.id;
    if (photoUrl !== null) {
      const withPhoto = await updateBrandProduct(session, createdId, {
        ...createBody,
        attributes: withHeroPhoto([], photoUrl),
      });
      // The product exists; only its photo did not attach. Say so on its page.
      if (!withPhoto.ok) redirect(`/products/${createdId}?saved=no-photo`);
    }
    savedId = createdId;
  }
  redirect(`/products/${savedId}?saved=1`);
}

export async function publishProduct(
  _previous: PublishState,
  formData: FormData,
): Promise<PublishState> {
  const brand = await loadBrand();
  if (brand === null) redirect(SIGN_IN_PATH);
  const { session } = brand;

  if (!canPublishProducts(session.role)) {
    return { problem: "Only a Manager of your brand can publish a product." };
  }
  const productId = parseProductId(formData.get("productId"));
  const current = productId !== null ? await getBrandProduct(session, productId) : null;
  if (current === null || current.state === "archived") {
    return { problem: "This product cannot be published." };
  }
  if (current.missing.length > 0) {
    return { problem: `Before publishing, add: ${listWords(current.missing)}.` };
  }
  if (!(await publishBrandProduct(session, current.id))) {
    return { problem: "That could not be published just now. Try again in a moment." };
  }
  redirect(`/products/${current.id}?saved=published`);
}
