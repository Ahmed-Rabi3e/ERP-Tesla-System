"use client";

import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { updateUserAction } from "@/lib/auth/actions";
import {
  PERMISSIONS,
  ROLE_PERMISSIONS,
  USER_ROLES,
  type UserRole,
} from "@/lib/auth/permissions";
import { userProfileSchema, type UserProfileInput } from "@/validations/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FieldError } from "@/components/erp/field-error";
import { useValidatedAction } from "@/components/erp/use-validated-action";

type Props = {
  user: {
    id: string;
    name: string;
    email: string;
    role: UserRole;
    extraPermissions: string[];
    deniedPermissions: string[];
  };
  /** False when editing yourself: role and overrides are then read-only. */
  canChangeAccess: boolean;
};

const selectClass =
  "border-input h-9 w-full rounded-md border bg-transparent px-3 text-sm disabled:opacity-60";

export function UserProfileForm({ user, canChangeAccess }: Props) {
  const form = useForm<UserProfileInput>({
    resolver: zodResolver(userProfileSchema),
    defaultValues: { name: user.name, email: user.email, role: user.role },
  });
  const { formRef, state, pending, onSubmit } = useValidatedAction(
    form,
    updateUserAction
  );
  const errors = form.formState.errors;
  const role = form.watch("role");
  const rolePermissions = new Set<string>(ROLE_PERMISSIONS[role] ?? []);

  useEffect(() => {
    if (state.success) toast.success("User updated");
  }, [state.nonce, state.success]);

  const overrideFor = (permission: string) =>
    user.extraPermissions.includes(permission)
      ? "grant"
      : user.deniedPermissions.includes(permission)
        ? "deny"
        : "default";

  return (
    <form ref={formRef} onSubmit={onSubmit} className="space-y-6" noValidate>
      <input type="hidden" name="id" value={user.id} />
      {state.error ? <p className="text-sm text-destructive">{state.error}</p> : null}

      <div className="grid gap-4 md:grid-cols-3">
        <div className="space-y-1">
          <Label htmlFor="name">Name</Label>
          <Input id="name" aria-invalid={!!errors.name} {...form.register("name")} />
          <FieldError message={errors.name?.message} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            type="email"
            aria-invalid={!!errors.email}
            {...form.register("email")}
          />
          <FieldError message={errors.email?.message} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="role">Role</Label>
          {canChangeAccess ? (
            <select id="role" className={selectClass} {...form.register("role")}>
              {USER_ROLES.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
          ) : (
            <>
              {/* Disabled controls are not submitted, so the value travels in a hidden field. */}
              <input type="hidden" {...form.register("role")} />
              <select id="role" className={selectClass} value={user.role} disabled>
                <option value={user.role}>{user.role}</option>
              </select>
            </>
          )}
          <FieldError message={errors.role?.message} />
        </div>
      </div>

      <div>
        <h3 className="text-sm font-semibold">Permission overrides</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          {canChangeAccess
            ? "Grant or deny individual permissions on top of the role. Changes apply on the user's next request."
            : "You cannot change your own role or permissions."}
        </p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {Object.values(PERMISSIONS).map((permission) => {
            const current = overrideFor(permission);
            return (
              <div
                key={permission}
                className="flex items-center justify-between gap-2 rounded-md border px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="truncate font-mono text-xs">{permission}</div>
                  <div className="text-[11px] text-muted-foreground">
                    Role: {rolePermissions.has(permission) ? "allowed" : "not allowed"}
                  </div>
                </div>
                {!canChangeAccess ? (
                  <input type="hidden" name={`perm:${permission}`} value={current} />
                ) : null}
                <select
                  name={`perm:${permission}`}
                  defaultValue={current}
                  disabled={!canChangeAccess}
                  aria-label={`Override for ${permission}`}
                  className="border-input h-8 shrink-0 rounded-md border bg-transparent px-2 text-xs disabled:opacity-60"
                >
                  <option value="default">Role default</option>
                  <option value="grant">Grant</option>
                  <option value="deny">Deny</option>
                </select>
              </div>
            );
          })}
        </div>
      </div>

      <Button type="submit" disabled={pending}>
        {pending ? "Saving…" : "Save changes"}
      </Button>
    </form>
  );
}
