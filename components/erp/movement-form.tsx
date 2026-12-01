"use client";

import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import type { z } from "zod";
import {
  adjustStockAction,
  consumeStockAction,
  receiveStockAction,
  transferStockAction,
} from "@/lib/inventory/actions";
import {
  adjustStockSchema,
  consumeStockSchema,
  receiveStockSchema,
  transferStockSchema,
} from "@/validations/inventory";
import type { LocationType } from "@/lib/inventory/constants";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FieldError } from "@/components/erp/field-error";
import { useValidatedAction } from "@/components/erp/use-validated-action";

export type MovementKind = "receive" | "transfer" | "consume" | "adjust";

export type MovementOptions = {
  products: { id: string; label: string; isSerialized: boolean }[];
  locations: { id: string; label: string; type: LocationType; isOwnBag: boolean }[];
  canSetCost: boolean;
};

const CONFIG = {
  receive: { schema: receiveStockSchema, action: receiveStockAction, submit: "Receive stock", done: "Stock received" },
  transfer: { schema: transferStockSchema, action: transferStockAction, submit: "Transfer stock", done: "Stock transferred" },
  consume: { schema: consumeStockSchema, action: consumeStockAction, submit: "Record consumption", done: "Consumption recorded" },
  adjust: { schema: adjustStockSchema, action: adjustStockAction, submit: "Post adjustment", done: "Adjustment posted" },
} as const;

type FormValues = {
  productId: string;
  quantity: string | number;
  serialNumbers: string;
  reason: string;
  reference: string;
  locationId?: string;
  fromLocationId?: string;
  toLocationId?: string;
  direction?: "IN" | "OUT";
  unitCost?: string;
};

const selectClass = "border-input h-9 w-full rounded-md border bg-transparent px-3 text-sm";

export function MovementForm({ kind, options }: { kind: MovementKind; options: MovementOptions }) {
  const config = CONFIG[kind];
  const ownBag = options.locations.find((l) => l.isOwnBag);
  const form = useForm<FormValues>({
    // Each kind validates with its own server schema.
    resolver: zodResolver(config.schema as unknown as z.ZodType<FormValues, FormValues>),
    defaultValues: {
      productId: "",
      quantity: "",
      serialNumbers: "",
      reason: "",
      reference: "",
      locationId: kind === "consume" ? (ownBag?.id ?? "") : "",
      fromLocationId: "",
      toLocationId: "",
      direction: "IN",
      unitCost: "",
    },
  });
  const { formRef, state, pending, onSubmit } = useValidatedAction(form, config.action);
  const errors = form.formState.errors;

  const productId = form.watch("productId");
  const fromId = form.watch("fromLocationId");
  const product = options.products.find((p) => p.id === productId);
  const from = options.locations.find((l) => l.id === fromId);

  useEffect(() => {
    if (!state.success) return;
    toast.success(config.done);
    form.reset({ ...form.getValues(), quantity: "", serialNumbers: "", reason: "", reference: "", unitCost: "" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.nonce, state.success]);

  const warehouses = options.locations.filter((l) => l.type === "WAREHOUSE");
  const bags = options.locations.filter((l) => l.type === "ENGINEER");
  const destinations = options.locations.filter(
    (l) => l.id !== fromId && (from?.type !== "ENGINEER" || l.type === "WAREHOUSE")
  );

  const locationSelect = (
    name: "locationId" | "fromLocationId" | "toLocationId",
    label: string,
    choices: MovementOptions["locations"],
    placeholder: string
  ) => (
    <div className="space-y-1">
      <Label htmlFor={`mv-${name}`}>{label}</Label>
      <select id={`mv-${name}`} className={selectClass} aria-invalid={!!errors[name]} {...form.register(name)}>
        <option value="">{placeholder}</option>
        {choices.map((location) => (
          <option key={location.id} value={location.id}>
            {location.label}
            {location.type === "ENGINEER" ? " (engineer bag)" : ""}
          </option>
        ))}
      </select>
      <FieldError message={errors[name]?.message} />
    </div>
  );

  return (
    <form ref={formRef} onSubmit={onSubmit} className="max-w-2xl space-y-4" noValidate>
      {state.error ? (
        <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive" role="alert">
          {state.error}
        </p>
      ) : null}

      <div className="space-y-1">
        <Label htmlFor="mv-product">Product</Label>
        <select id="mv-product" className={selectClass} aria-invalid={!!errors.productId} {...form.register("productId")}>
          <option value="">Choose a product…</option>
          {options.products.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
              {p.isSerialized ? " (serial tracked)" : ""}
            </option>
          ))}
        </select>
        <FieldError message={errors.productId?.message} />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {kind === "receive" && locationSelect("locationId", "Warehouse", warehouses, "Choose a warehouse…")}
        {kind === "transfer" && (
          <>
            {locationSelect("fromLocationId", "From", options.locations, "Choose the source…")}
            {locationSelect("toLocationId", "To", destinations, "Choose the destination…")}
          </>
        )}
        {kind === "consume" && locationSelect("locationId", "Engineer bag", bags, "Choose the bag…")}
        {kind === "adjust" && (
          <>
            {locationSelect("locationId", "Location", options.locations, "Choose a location…")}
            <div className="space-y-1">
              <Label htmlFor="mv-direction">Direction</Label>
              <select id="mv-direction" className={selectClass} {...form.register("direction")}>
                <option value="IN">Increase stock (+)</option>
                <option value="OUT">Decrease stock (−)</option>
              </select>
            </div>
          </>
        )}

        <div className="space-y-1">
          <Label htmlFor="mv-quantity">Quantity</Label>
          <Input id="mv-quantity" inputMode="numeric" aria-invalid={!!errors.quantity} {...form.register("quantity")} />
          <FieldError message={errors.quantity?.message} />
        </div>

        {kind === "receive" && options.canSetCost ? (
          <div className="space-y-1">
            <Label htmlFor="mv-unitCost">Unit cost (optional)</Label>
            <Input id="mv-unitCost" inputMode="decimal" placeholder="Defaults to the product cost" {...form.register("unitCost")} />
            <FieldError message={errors.unitCost?.message} />
          </div>
        ) : null}

        <div className="space-y-1">
          <Label htmlFor="mv-reference">Reference (optional)</Label>
          <Input
            id="mv-reference"
            placeholder={kind === "receive" ? "Delivery note no." : kind === "consume" ? "Job / service no." : ""}
            {...form.register("reference")}
          />
          <FieldError message={errors.reference?.message} />
        </div>
      </div>

      {product?.isSerialized ? (
        <div className="space-y-1">
          <Label htmlFor="mv-serials">Serial numbers (one per line, one per unit)</Label>
          <textarea
            id="mv-serials"
            rows={4}
            className="border-input w-full rounded-md border bg-transparent px-3 py-2 font-mono text-sm"
            aria-invalid={!!errors.serialNumbers}
            {...form.register("serialNumbers")}
          />
          <FieldError message={errors.serialNumbers?.message} />
        </div>
      ) : (
        <input type="hidden" {...form.register("serialNumbers")} />
      )}

      <div className="space-y-1">
        <Label htmlFor="mv-reason">{kind === "adjust" ? "Reason (required)" : "Notes (optional)"}</Label>
        <textarea
          id="mv-reason"
          rows={2}
          className="border-input w-full rounded-md border bg-transparent px-3 py-2 text-sm"
          aria-invalid={!!errors.reason}
          {...form.register("reason")}
        />
        <FieldError message={errors.reason?.message} />
      </div>

      <Button type="submit" disabled={pending}>
        {pending ? "Saving…" : config.submit}
      </Button>
    </form>
  );
}
