"use client";

import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { changeOwnPasswordAction } from "@/lib/auth/actions";
import {
  changeOwnPasswordSchema,
  type ChangeOwnPasswordInput,
} from "@/validations/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FieldError } from "@/components/erp/field-error";
import { useValidatedAction } from "@/components/erp/use-validated-action";

const fields = [
  { name: "currentPassword", label: "Current password", autoComplete: "current-password" },
  { name: "newPassword", label: "New password", autoComplete: "new-password" },
  { name: "confirmPassword", label: "Confirm new password", autoComplete: "new-password" },
] as const;

export function ChangePasswordForm() {
  const form = useForm<ChangeOwnPasswordInput>({
    resolver: zodResolver(changeOwnPasswordSchema),
    defaultValues: { currentPassword: "", newPassword: "", confirmPassword: "" },
  });
  const { formRef, state, pending, onSubmit } = useValidatedAction(
    form,
    changeOwnPasswordAction
  );

  useEffect(() => {
    if (state.success) {
      toast.success("Password changed. Your other sessions were signed out.");
      form.reset();
    }
  }, [state.nonce, state.success, form]);

  return (
    <form ref={formRef} onSubmit={onSubmit} className="max-w-sm space-y-3" noValidate>
      {state.error ? <p className="text-sm text-destructive">{state.error}</p> : null}
      {fields.map((field) => (
        <div key={field.name} className="space-y-1">
          <Label htmlFor={field.name}>{field.label}</Label>
          <Input
            id={field.name}
            type="password"
            autoComplete={field.autoComplete}
            aria-invalid={!!form.formState.errors[field.name]}
            {...form.register(field.name)}
          />
          <FieldError message={form.formState.errors[field.name]?.message} />
        </div>
      ))}
      <Button type="submit" disabled={pending}>
        {pending ? "Saving…" : "Change password"}
      </Button>
    </form>
  );
}
