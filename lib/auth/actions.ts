"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import {
  changeOwnPassword,
  createUser,
  login,
  logout,
  resetUserPassword,
  setUserActive,
  softDeleteUser,
  updateUser,
} from "@/services/auth.service";
import { safeNextPath } from "@/lib/auth/redirect";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { toErrorMessage } from "@/lib/errors";

export type ActionState = {
  error?: string;
  success?: boolean;
  /** Incremented on every successful submit so clients can react to repeats. */
  nonce?: number;
};

const str = (formData: FormData, name: string) =>
  String(formData.get(name) ?? "");

function ok(): ActionState {
  return { success: true, nonce: Date.now() };
}

export async function loginAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  try {
    await login({
      email: str(formData, "email"),
      password: str(formData, "password"),
    });
  } catch (error) {
    return { error: toErrorMessage(error) };
  }

  redirect(safeNextPath(formData.get("next")));
}

export async function logoutAction(): Promise<void> {
  await logout();
  redirect("/login");
}

export async function createUserAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  try {
    await createUser({
      name: str(formData, "name"),
      email: str(formData, "email"),
      password: str(formData, "password"),
      role: str(formData, "role"),
      isActive: formData.get("isActive") !== "false",
    });
    revalidatePath("/users");
    return ok();
  } catch (error) {
    return { error: toErrorMessage(error) };
  }
}

/**
 * Permission overrides are submitted as one field per permission,
 * named `perm:<permission>`, with the value `default`, `grant` or `deny`.
 */
function readOverrides(formData: FormData) {
  const extraPermissions: string[] = [];
  const deniedPermissions: string[] = [];
  for (const permission of Object.values(PERMISSIONS)) {
    const value = formData.get(`perm:${permission}`);
    if (value === "grant") extraPermissions.push(permission);
    if (value === "deny") deniedPermissions.push(permission);
  }
  return { extraPermissions, deniedPermissions };
}

export async function updateUserAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  const id = str(formData, "id");
  try {
    await updateUser({
      id,
      name: str(formData, "name"),
      email: str(formData, "email"),
      role: str(formData, "role"),
      ...readOverrides(formData),
    });
    revalidatePath("/users");
    revalidatePath(`/users/${id}`);
    return ok();
  } catch (error) {
    return { error: toErrorMessage(error) };
  }
}

export async function setUserActiveAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  const id = str(formData, "id");
  try {
    await setUserActive({ id, isActive: str(formData, "isActive") === "true" });
    revalidatePath("/users");
    revalidatePath(`/users/${id}`);
    return ok();
  } catch (error) {
    return { error: toErrorMessage(error) };
  }
}

export async function resetUserPasswordAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  try {
    await resetUserPassword({
      id: str(formData, "id"),
      password: str(formData, "password"),
    });
    return ok();
  } catch (error) {
    return { error: toErrorMessage(error) };
  }
}

export async function deleteUserAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  try {
    await softDeleteUser(str(formData, "id"));
  } catch (error) {
    return { error: toErrorMessage(error) };
  }
  revalidatePath("/users");
  redirect("/users");
}

export async function changeOwnPasswordAction(
  _prev: ActionState,
  formData: FormData
): Promise<ActionState> {
  try {
    await changeOwnPassword({
      currentPassword: str(formData, "currentPassword"),
      newPassword: str(formData, "newPassword"),
      confirmPassword: str(formData, "confirmPassword"),
    });
    return ok();
  } catch (error) {
    return { error: toErrorMessage(error) };
  }
}
