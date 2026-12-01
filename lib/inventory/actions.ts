"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import {
  adjustStock,
  consumeStock,
  receiveStock,
  transferStock,
} from "@/services/inventory.service";
import {
  createLocation,
  deleteLocation,
  setLocationActive,
  updateLocation,
} from "@/services/location.service";
import type { ActionState } from "@/lib/auth/actions";
import { toErrorMessage } from "@/lib/errors";

const str = (formData: FormData, name: string) => String(formData.get(name) ?? "");

function ok(): ActionState {
  return { success: true, nonce: Date.now() };
}

function revalidateInventory() {
  revalidatePath("/inventory", "layout");
  revalidatePath("/dashboard");
}

function movementFields(formData: FormData) {
  return {
    productId: str(formData, "productId"),
    quantity: str(formData, "quantity"),
    serialNumbers: str(formData, "serialNumbers"),
    reason: str(formData, "reason"),
    reference: str(formData, "reference"),
  };
}

export async function receiveStockAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    await receiveStock({
      ...movementFields(formData),
      locationId: str(formData, "locationId"),
      unitCost: str(formData, "unitCost") || undefined,
    });
    revalidateInventory();
    return ok();
  } catch (error) {
    return { error: toErrorMessage(error) };
  }
}

export async function transferStockAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    await transferStock({
      ...movementFields(formData),
      fromLocationId: str(formData, "fromLocationId"),
      toLocationId: str(formData, "toLocationId"),
    });
    revalidateInventory();
    return ok();
  } catch (error) {
    return { error: toErrorMessage(error) };
  }
}

export async function consumeStockAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    await consumeStock({ ...movementFields(formData), locationId: str(formData, "locationId") });
    revalidateInventory();
    return ok();
  } catch (error) {
    return { error: toErrorMessage(error) };
  }
}

export async function adjustStockAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    await adjustStock({
      ...movementFields(formData),
      locationId: str(formData, "locationId"),
      direction: str(formData, "direction"),
    });
    revalidateInventory();
    return ok();
  } catch (error) {
    return { error: toErrorMessage(error) };
  }
}

export async function createLocationAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    await createLocation({
      code: str(formData, "code"),
      name: str(formData, "name"),
      type: str(formData, "type"),
      engineerId: str(formData, "engineerId"),
      notes: str(formData, "notes"),
    });
    revalidateInventory();
    return ok();
  } catch (error) {
    return { error: toErrorMessage(error) };
  }
}

export async function updateLocationAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    await updateLocation({ id: str(formData, "id"), name: str(formData, "name"), notes: str(formData, "notes") });
    revalidateInventory();
    return ok();
  } catch (error) {
    return { error: toErrorMessage(error) };
  }
}

export async function setLocationActiveAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    await setLocationActive({ id: str(formData, "id"), isActive: str(formData, "isActive") === "true" });
    revalidateInventory();
    return ok();
  } catch (error) {
    return { error: toErrorMessage(error) };
  }
}

export async function deleteLocationAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    await deleteLocation(str(formData, "id"));
  } catch (error) {
    return { error: toErrorMessage(error) };
  }
  revalidateInventory();
  redirect("/inventory/locations");
}
