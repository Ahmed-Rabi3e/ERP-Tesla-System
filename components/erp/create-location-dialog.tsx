"use client";

import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { createLocationAction } from "@/lib/inventory/actions";
import {
  createLocationSchema,
  type CreateLocationInput,
  type CreateLocationValues,
} from "@/validations/inventory";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { FieldError } from "@/components/erp/field-error";
import { useValidatedAction } from "@/components/erp/use-validated-action";

type Props = { engineers: { id: string; name: string; email: string }[] };

const selectClass = "border-input h-9 w-full rounded-md border bg-transparent px-3 text-sm";

export function CreateLocationDialog({ engineers }: Props) {
  const [open, setOpen] = useState(false);
  const form = useForm<CreateLocationInput, unknown, CreateLocationValues>({
    resolver: zodResolver(createLocationSchema),
    defaultValues: { code: "", name: "", type: "WAREHOUSE", engineerId: "", notes: "" },
  });
  const { formRef, state, pending, onSubmit } = useValidatedAction(form, createLocationAction);
  const errors = form.formState.errors;
  const type = form.watch("type");

  useEffect(() => {
    if (!state.success) return;
    toast.success("Location created");
    form.reset();
    setOpen(false);
  }, [state.nonce, state.success, form]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>New location</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Create location</DialogTitle>
          <DialogDescription>
            A warehouse, or an engineer&apos;s bag. Stock in a bag is still
            company inventory. The code cannot be changed later.
          </DialogDescription>
        </DialogHeader>
        <form ref={formRef} onSubmit={onSubmit} className="space-y-3" noValidate>
          {state.error ? <p className="text-sm text-destructive">{state.error}</p> : null}
          <div className="space-y-1">
            <Label htmlFor="loc-type">Type</Label>
            <select id="loc-type" className={selectClass} {...form.register("type")}>
              <option value="WAREHOUSE">Warehouse</option>
              <option value="ENGINEER">Engineer bag</option>
            </select>
          </div>
          {type === "ENGINEER" ? (
            <div className="space-y-1">
              <Label htmlFor="loc-engineer">Engineer</Label>
              <select id="loc-engineer" className={selectClass} {...form.register("engineerId")}>
                <option value="">Choose an engineer…</option>
                {engineers.map((engineer) => (
                  <option key={engineer.id} value={engineer.id}>
                    {engineer.name} ({engineer.email})
                  </option>
                ))}
              </select>
              {engineers.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  Every active engineer already has a bag. Create an ENGINEER user first.
                </p>
              ) : null}
              <FieldError message={errors.engineerId?.message} />
            </div>
          ) : (
            <input type="hidden" value="" {...form.register("engineerId")} />
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="loc-code">Code</Label>
              <Input id="loc-code" placeholder={type === "ENGINEER" ? "ENG-AHMED" : "WH-MAIN"} {...form.register("code")} />
              <FieldError message={errors.code?.message} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="loc-name">Name</Label>
              <Input id="loc-name" {...form.register("name")} />
              <FieldError message={errors.name?.message} />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="loc-notes">Notes (optional)</Label>
            <Input id="loc-notes" {...form.register("notes")} />
          </div>
          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Create location"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
