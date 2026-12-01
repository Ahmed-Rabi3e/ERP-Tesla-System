"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import {
  createCustomer,
  deleteCustomer,
  setCustomerActive,
  setCustomerArchived,
  updateCustomer,
} from "@/services/customer.service";
import { postLedgerEntry, reverseLedgerEntry } from "@/services/customer-ledger.service";
import type { ActionState } from "@/lib/auth/actions";
import { toErrorMessage } from "@/lib/errors";

const str = (formData: FormData, name: string) => String(formData.get(name) ?? "");

function ok(): ActionState {
  return { success: true, nonce: Date.now() };
}

function revalidateCustomer(id?: string) {
  revalidatePath("/customers");
  if (id) revalidatePath(`/customers/${id}`);
}

function profileFields(formData: FormData) {
  return {
    type: str(formData, "type"),
    name: str(formData, "name"),
    contactPerson: str(formData, "contactPerson"),
    phone: str(formData, "phone"),
    altPhone: str(formData, "altPhone"),
    email: str(formData, "email"),
    address: str(formData, "address"),
    city: str(formData, "city"),
    taxRegistrationNumber: str(formData, "taxRegistrationNumber"),
    commercialRegistrationNumber: str(formData, "commercialRegistrationNumber"),
    notes: str(formData, "notes"),
  };
}

export async function createCustomerAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    await createCustomer({ code: str(formData, "code"), ...profileFields(formData) });
    revalidateCustomer();
    return ok();
  } catch (error) {
    return { error: toErrorMessage(error) };
  }
}

export async function updateCustomerAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const id = str(formData, "id");
  try {
    await updateCustomer({ id, ...profileFields(formData) });
    revalidateCustomer(id);
    return ok();
  } catch (error) {
    return { error: toErrorMessage(error) };
  }
}

export async function setCustomerActiveAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const id = str(formData, "id");
  try {
    await setCustomerActive({ id, isActive: str(formData, "isActive") === "true" });
    revalidateCustomer(id);
    return ok();
  } catch (error) {
    return { error: toErrorMessage(error) };
  }
}

export async function setCustomerArchivedAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const id = str(formData, "id");
  try {
    await setCustomerArchived({ id, archived: str(formData, "archived") === "true" });
    revalidateCustomer(id);
    return ok();
  } catch (error) {
    return { error: toErrorMessage(error) };
  }
}

export async function deleteCustomerAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  try {
    await deleteCustomer(str(formData, "id"));
  } catch (error) {
    return { error: toErrorMessage(error) };
  }
  revalidateCustomer();
  redirect("/customers");
}

export async function postLedgerEntryAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const customerId = str(formData, "customerId");
  try {
    await postLedgerEntry({
      customerId,
      kind: str(formData, "kind"),
      direction: str(formData, "direction"),
      amount: str(formData, "amount"),
      description: str(formData, "description"),
      entryDate: str(formData, "entryDate"),
      externalReference: str(formData, "externalReference"),
      idempotencyKey: str(formData, "idempotencyKey"),
    });
    revalidateCustomer(customerId);
    return ok();
  } catch (error) {
    return { error: toErrorMessage(error) };
  }
}

export async function reverseLedgerEntryAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const customerId = str(formData, "customerId");
  try {
    await reverseLedgerEntry({
      entryId: str(formData, "entryId"),
      reason: str(formData, "reason"),
      idempotencyKey: str(formData, "idempotencyKey"),
    });
    revalidateCustomer(customerId);
    return ok();
  } catch (error) {
    return { error: toErrorMessage(error) };
  }
}
