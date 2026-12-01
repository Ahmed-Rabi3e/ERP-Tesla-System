"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import {
  createCategory,
  createProduct,
  setProductActive,
  softDeleteProduct,
  updateProduct,
} from "@/services/product.service";
import type { ActionState } from "@/lib/auth/actions";
import { toErrorMessage } from "@/lib/errors";

const str = (formData: FormData, name: string) =>
  String(formData.get(name) ?? "");

function ok(): ActionState {
  return { success: true, nonce: Date.now() };
}

function productFields(formData: FormData) {
  return {
    sku: str(formData, "sku"),
    name: str(formData, "name"),
    description: str(formData, "description"),
    type: str(formData, "type"),
    categoryId: str(formData, "categoryId"),
    brand: str(formData, "brand"),
    model: str(formData, "model"),
    unit: str(formData, "unit") || undefined,
    listPrice: str(formData, "listPrice"),
    costPrice: str(formData, "costPrice") || undefined,
    currency: str(formData, "currency") || undefined,
    // Checkbox: present ("on"/"true") when checked, absent otherwise.
    isSerialized: ["on", "true"].includes(str(formData, "isSerialized")),
  };
}

export async function createProductAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  try {
    await createProduct(productFields(formData));
    revalidatePath("/catalog");
    return ok();
  } catch (error) {
    return { error: toErrorMessage(error) };
  }
}

export async function updateProductAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  const id = str(formData, "id");
  try {
    await updateProduct({ id, ...productFields(formData) });
    revalidatePath("/catalog");
    revalidatePath(`/catalog/${id}`);
    return ok();
  } catch (error) {
    return { error: toErrorMessage(error) };
  }
}

export async function setProductActiveAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  const id = str(formData, "id");
  try {
    await setProductActive({ id, isActive: str(formData, "isActive") === "true" });
    revalidatePath("/catalog");
    revalidatePath(`/catalog/${id}`);
    return ok();
  } catch (error) {
    return { error: toErrorMessage(error) };
  }
}

export async function deleteProductAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  try {
    await softDeleteProduct(str(formData, "id"));
  } catch (error) {
    return { error: toErrorMessage(error) };
  }
  revalidatePath("/catalog");
  redirect("/catalog");
}

export async function createCategoryAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  try {
    await createCategory({
      name: str(formData, "name"),
      parentId: str(formData, "parentId"),
      sortOrder: str(formData, "sortOrder") || 0,
    });
    revalidatePath("/catalog");
    return ok();
  } catch (error) {
    return { error: toErrorMessage(error) };
  }
}
