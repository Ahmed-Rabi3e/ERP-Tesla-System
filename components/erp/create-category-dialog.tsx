"use client";

import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { createCategoryAction } from "@/lib/product/actions";
import {
  createCategorySchema,
  type CreateCategoryInput,
  type CreateCategoryValues,
} from "@/validations/product";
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

type Props = {
  /** Top-level categories that can be chosen as a parent. */
  parents: { id: string; name: string }[];
};

export function CreateCategoryDialog({ parents }: Props) {
  const [open, setOpen] = useState(false);
  const form = useForm<CreateCategoryInput, unknown, CreateCategoryValues>({
    resolver: zodResolver(createCategorySchema),
    defaultValues: { name: "", parentId: "", sortOrder: 0 },
  });
  const { formRef, state, pending, onSubmit } = useValidatedAction(
    form,
    createCategoryAction
  );

  useEffect(() => {
    if (!state.success) return;
    toast.success("Category created");
    form.reset();
    setOpen(false);
  }, [state.nonce, state.success, form]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          New category
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Create category</DialogTitle>
          <DialogDescription>
            Leave the parent empty for a top-level category. Categories can be
            nested one level deep (for example Devices → CBC).
          </DialogDescription>
        </DialogHeader>
        <form ref={formRef} onSubmit={onSubmit} className="space-y-3" noValidate>
          {state.error ? <p className="text-sm text-destructive">{state.error}</p> : null}
          <div className="space-y-1">
            <Label htmlFor="category-name">Name</Label>
            <Input id="category-name" {...form.register("name")} />
            <FieldError message={form.formState.errors.name?.message} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="category-parent">Parent</Label>
            <select
              id="category-parent"
              className="border-input h-9 w-full rounded-md border bg-transparent px-3 text-sm"
              {...form.register("parentId")}
            >
              <option value="">None (top level)</option>
              {parents.map((parent) => (
                <option key={parent.id} value={parent.id}>
                  {parent.name}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="category-sort">Sort order</Label>
            <Input
              id="category-sort"
              type="number"
              min={0}
              {...form.register("sortOrder")}
            />
            <FieldError message={form.formState.errors.sortOrder?.message} />
          </div>
          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Create category"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
