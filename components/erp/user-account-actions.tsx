"use client";

import { useActionState, useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { z } from "zod";
import {
  deleteUserAction,
  resetUserPasswordAction,
  setUserActiveAction,
  type ActionState,
} from "@/lib/auth/actions";
import { passwordSchema } from "@/validations/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { FieldError } from "@/components/erp/field-error";
import { useValidatedAction } from "@/components/erp/use-validated-action";

type Props = {
  user: { id: string; name: string; isActive: boolean };
  isSelf: boolean;
};

function StatusToggle({ user }: { user: Props["user"] }) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    setUserActiveAction,
    {}
  );

  useEffect(() => {
    if (state.success) {
      toast.success("Status updated");
      setOpen(false);
    }
  }, [state.nonce, state.success]);

  const disabling = user.isActive;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">{disabling ? "Disable user" : "Enable user"}</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{disabling ? "Disable" : "Enable"} {user.name}?</DialogTitle>
          <DialogDescription>
            {disabling
              ? "The user is signed out everywhere immediately and cannot sign in until re-enabled."
              : "The user will be able to sign in again."}
          </DialogDescription>
        </DialogHeader>
        <form action={formAction} className="space-y-3">
          <input type="hidden" name="id" value={user.id} />
          <input type="hidden" name="isActive" value={disabling ? "false" : "true"} />
          {state.error ? <p className="text-sm text-destructive">{state.error}</p> : null}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost">Cancel</Button>
            </DialogClose>
            <Button type="submit" variant={disabling ? "destructive" : "default"} disabled={pending}>
              {pending ? "Saving…" : disabling ? "Disable" : "Enable"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const resetFormSchema = z.object({ password: passwordSchema });

function ResetPasswordDialog({ user }: { user: Props["user"] }) {
  const [open, setOpen] = useState(false);
  const form = useForm<z.infer<typeof resetFormSchema>>({
    resolver: zodResolver(resetFormSchema),
    defaultValues: { password: "" },
  });
  const { formRef, state, pending, onSubmit } = useValidatedAction(
    form,
    resetUserPasswordAction
  );

  useEffect(() => {
    if (state.success) {
      toast.success("Password reset. The user has been signed out everywhere.");
      form.reset();
      setOpen(false);
    }
  }, [state.nonce, state.success, form]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">Reset password</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Reset password for {user.name}</DialogTitle>
          <DialogDescription>
            Set a temporary password and share it securely. All of the user&apos;s
            sessions are signed out.
          </DialogDescription>
        </DialogHeader>
        <form ref={formRef} onSubmit={onSubmit} className="space-y-3" noValidate>
          <input type="hidden" name="id" value={user.id} />
          {state.error ? <p className="text-sm text-destructive">{state.error}</p> : null}
          <div className="space-y-1">
            <Label htmlFor="reset-password">New password</Label>
            <Input
              id="reset-password"
              type="password"
              autoComplete="new-password"
              {...form.register("password")}
            />
            <FieldError message={form.formState.errors.password?.message} />
          </div>
          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Reset password"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeleteUserDialog({ user }: { user: Props["user"] }) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    deleteUserAction,
    {}
  );

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="destructive">Delete user</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete {user.name}?</DialogTitle>
          <DialogDescription>
            The account is deactivated and hidden from the user list. The record
            and its audit history are kept, and the email can be reused.
          </DialogDescription>
        </DialogHeader>
        <form action={formAction} className="space-y-3">
          <input type="hidden" name="id" value={user.id} />
          {state.error ? <p className="text-sm text-destructive">{state.error}</p> : null}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost">Cancel</Button>
            </DialogClose>
            <Button type="submit" variant="destructive" disabled={pending}>
              {pending ? "Deleting…" : "Delete"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function UserAccountActions({ user, isSelf }: Props) {
  if (isSelf) {
    return (
      <p className="text-sm text-muted-foreground">
        You cannot disable, delete, or reset the password of your own account here.
        Use the Account page to change your password.
      </p>
    );
  }
  return (
    <div className="flex flex-wrap gap-2">
      <StatusToggle user={user} />
      <ResetPasswordDialog user={user} />
      <DeleteUserDialog user={user} />
    </div>
  );
}
