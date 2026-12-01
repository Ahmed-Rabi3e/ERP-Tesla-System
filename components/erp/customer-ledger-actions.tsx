"use client";

import { useActionState, useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { postLedgerEntryAction, reverseLedgerEntryAction } from "@/lib/customers/actions";
import {
  postLedgerEntrySchema,
  type PostLedgerEntryInput,
  type PostLedgerEntryValues,
} from "@/validations/customer";
import type { ActionState } from "@/lib/auth/actions";
import type { ManualPostingKind } from "@/lib/customers/constants";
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

/** A fresh key per form session: retrying the same submission cannot post twice. */
function newKey(): string {
  // randomUUID needs a secure context (https/localhost); getRandomValues works everywhere.
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

const KIND_COPY: Record<ManualPostingKind, { title: string; button: string; help: string }> = {
  OPENING_BALANCE: {
    title: "Opening balance",
    button: "Opening balance",
    help: "The balance carried over from before this system. Debit = the customer owes you; credit = an advance the customer paid.",
  },
  DEBIT_ADJUSTMENT: {
    title: "Debit adjustment",
    button: "Debit",
    help: "Increases what the customer owes (e.g. a charge or correction).",
  },
  CREDIT_ADJUSTMENT: {
    title: "Credit adjustment",
    button: "Credit",
    help: "Decreases what the customer owes (e.g. a discount or correction). The balance may go below zero (customer credit).",
  },
};

const selectClass = "border-input h-9 w-full rounded-md border bg-transparent px-3 text-sm";

function PostEntryDialog({ customerId, kind, currency }: { customerId: string; kind: ManualPostingKind; currency: string }) {
  const [open, setOpen] = useState(false);
  const copy = KIND_COPY[kind];
  const form = useForm<PostLedgerEntryInput, unknown, PostLedgerEntryValues>({
    resolver: zodResolver(postLedgerEntrySchema),
    defaultValues: {
      customerId,
      kind,
      direction: kind === "OPENING_BALANCE" ? "DEBIT" : undefined,
      amount: "",
      description: kind === "OPENING_BALANCE" ? "Opening balance" : "",
      entryDate: "",
      externalReference: "",
      idempotencyKey: newKey(),
    },
  });
  const { formRef, state, pending, onSubmit } = useValidatedAction(form, postLedgerEntryAction);
  const errors = form.formState.errors;

  useEffect(() => {
    if (!state.success) return;
    toast.success(`${copy.title} posted`);
    form.reset({ ...form.getValues(), amount: "", externalReference: "", idempotencyKey: newKey() });
    setOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.nonce, state.success]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          {copy.button}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{copy.title}</DialogTitle>
          <DialogDescription>{copy.help} Posted entries cannot be edited; mistakes are corrected by reversal.</DialogDescription>
        </DialogHeader>
        <form ref={formRef} onSubmit={onSubmit} className="space-y-3" noValidate>
          <input type="hidden" {...form.register("customerId")} />
          <input type="hidden" {...form.register("kind")} />
          <input type="hidden" {...form.register("idempotencyKey")} />
          {state.error ? <p className="text-sm text-destructive">{state.error}</p> : null}
          {kind === "OPENING_BALANCE" ? (
            <div className="space-y-1">
              <Label htmlFor="le-direction">The customer…</Label>
              <select id="le-direction" className={selectClass} {...form.register("direction")}>
                <option value="DEBIT">owes us (debit)</option>
                <option value="CREDIT">has paid in advance (credit)</option>
              </select>
              <FieldError message={errors.direction?.message} />
            </div>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="le-amount">Amount ({currency})</Label>
              <Input id="le-amount" inputMode="decimal" placeholder="1250.50" aria-invalid={!!errors.amount} {...form.register("amount")} />
              <FieldError message={errors.amount?.message} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="le-date">Date (optional)</Label>
              <Input id="le-date" type="date" {...form.register("entryDate")} />
              <FieldError message={errors.entryDate?.message} />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="le-description">Description / reason</Label>
            <Input id="le-description" aria-invalid={!!errors.description} {...form.register("description")} />
            <FieldError message={errors.description?.message} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="le-ref">Reference (optional)</Label>
            <Input id="le-ref" placeholder="Voucher no." {...form.register("externalReference")} />
          </div>
          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending ? "Posting…" : `Post ${copy.title.toLowerCase()}`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function PostEntryButtons({ customerId, currency }: { customerId: string; currency: string }) {
  return (
    <div className="flex flex-wrap gap-2">
      {(["OPENING_BALANCE", "DEBIT_ADJUSTMENT", "CREDIT_ADJUSTMENT"] as const).map((kind) => (
        <PostEntryDialog key={kind} customerId={customerId} kind={kind} currency={currency} />
      ))}
    </div>
  );
}

export function ReverseEntryButton({
  customerId,
  entry,
}: {
  customerId: string;
  entry: { id: string; referenceNumber: string; direction: string; amount: string; currency: string };
}) {
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState(newKey);
  const [state, formAction, pending] = useActionState<ActionState, FormData>(reverseLedgerEntryAction, {});

  useEffect(() => {
    if (!state.success) return;
    toast.success(`${entry.referenceNumber} reversed`);
    setKey(newKey());
    setOpen(false);
  }, [state.nonce, state.success, entry.referenceNumber]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm">
          Reverse
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Reverse {entry.referenceNumber}?</DialogTitle>
          <DialogDescription>
            Posts a {entry.direction === "DEBIT" ? "credit" : "debit"} of {entry.amount} {entry.currency} that
            cancels this entry. The original stays in the ledger. An entry can be reversed only once.
          </DialogDescription>
        </DialogHeader>
        <form action={formAction} className="space-y-3">
          <input type="hidden" name="customerId" value={customerId} />
          <input type="hidden" name="entryId" value={entry.id} />
          <input type="hidden" name="idempotencyKey" value={key} />
          <div className="space-y-1">
            <Label htmlFor={`reason-${entry.id}`}>Reason (required)</Label>
            <Input id={`reason-${entry.id}`} name="reason" required minLength={5} />
          </div>
          {state.error ? <p className="text-sm text-destructive">{state.error}</p> : null}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" variant="destructive" disabled={pending}>
              {pending ? "Reversing…" : "Reverse entry"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
