"use client";

import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import type { z } from "zod";
import { createCustomerAction, updateCustomerAction } from "@/lib/customers/actions";
import { createCustomerSchema, updateCustomerSchema } from "@/validations/customer";
import { CUSTOMER_TYPES, CUSTOMER_TYPE_LABELS } from "@/lib/customers/constants";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { FieldError } from "@/components/erp/field-error";
import { useValidatedAction } from "@/components/erp/use-validated-action";

type Values = {
  id?: string;
  code?: string;
  type: "INDIVIDUAL" | "COMPANY";
  name: string;
  contactPerson: string;
  phone: string;
  altPhone: string;
  email: string;
  address: string;
  city: string;
  taxRegistrationNumber: string;
  commercialRegistrationNumber: string;
  notes: string;
};

const EMPTY: Values = {
  code: "",
  type: "INDIVIDUAL",
  name: "",
  contactPerson: "",
  phone: "",
  altPhone: "",
  email: "",
  address: "",
  city: "",
  taxRegistrationNumber: "",
  commercialRegistrationNumber: "",
  notes: "",
};

const selectClass = "border-input h-9 w-full rounded-md border bg-transparent px-3 text-sm";

function CustomerFormFields({ customer, onDone }: { customer?: Values & { id: string }; onDone: () => void }) {
  const isEdit = !!customer;
  const schema = isEdit ? updateCustomerSchema : createCustomerSchema;
  const form = useForm<Values>({
    resolver: zodResolver(schema as unknown as z.ZodType<Values, Values>),
    defaultValues: customer ?? EMPTY,
  });
  const { formRef, state, pending, onSubmit } = useValidatedAction(
    form,
    isEdit ? updateCustomerAction : createCustomerAction
  );
  const errors = form.formState.errors;
  const type = form.watch("type");

  useEffect(() => {
    if (!state.success) return;
    toast.success(isEdit ? "Customer updated" : "Customer created");
    if (!isEdit) form.reset(EMPTY);
    onDone();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.nonce, state.success]);

  const field = (name: keyof Values, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div className="space-y-1">
      <Label htmlFor={`cust-${name}`}>{label}</Label>
      <Input id={`cust-${name}`} aria-invalid={!!errors[name]} {...props} {...form.register(name)} />
      <FieldError message={errors[name]?.message} />
    </div>
  );

  return (
    <form ref={formRef} onSubmit={onSubmit} className="space-y-4" noValidate>
      {customer ? <input type="hidden" {...form.register("id")} /> : null}
      {state.error ? <p className="text-sm text-destructive">{state.error}</p> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor="cust-type">Type</Label>
          <select id="cust-type" className={selectClass} {...form.register("type")}>
            {CUSTOMER_TYPES.map((t) => (
              <option key={t} value={t}>
                {CUSTOMER_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </div>
        {isEdit ? (
          <div className="space-y-1">
            <Label>Code</Label>
            <Input value={customer.code} disabled readOnly />
          </div>
        ) : (
          field("code", "Code (optional)", { placeholder: "Generated automatically, e.g. CUS-000001" })
        )}
        {field("name", type === "COMPANY" ? "Company name" : "Full name")}
        {type === "COMPANY" ? field("contactPerson", "Contact person") : <input type="hidden" {...form.register("contactPerson")} />}
        {field("phone", "Phone", { inputMode: "tel" })}
        {field("altPhone", "Alternative phone", { inputMode: "tel" })}
        {field("email", "Email", { type: "email" })}
        {field("city", "City")}
      </div>
      {field("address", "Address")}
      <div className="grid gap-4 sm:grid-cols-2">
        {field("taxRegistrationNumber", "Tax registration no.")}
        {field("commercialRegistrationNumber", "Commercial registration no.")}
      </div>
      <div className="space-y-1">
        <Label htmlFor="cust-notes">Notes</Label>
        <textarea id="cust-notes" rows={2} className="border-input w-full rounded-md border bg-transparent px-3 py-2 text-sm" {...form.register("notes")} />
        <FieldError message={errors.notes?.message} />
      </div>
      <Button type="submit" disabled={pending}>
        {pending ? "Saving…" : isEdit ? "Save changes" : "Create customer"}
      </Button>
    </form>
  );
}

export function CustomerDialog({ customer }: { customer?: Values & { id: string } }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant={customer ? "outline" : "default"}>{customer ? "Edit profile" : "New customer"}</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{customer ? `Edit ${customer.name}` : "Create customer"}</DialogTitle>
          <DialogDescription>
            Contact and tax details. Balances change only through ledger entries.
          </DialogDescription>
        </DialogHeader>
        <CustomerFormFields customer={customer} onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}
