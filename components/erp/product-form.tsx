"use client";

import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { createProductAction, updateProductAction } from "@/lib/product/actions";
import { PRODUCT_TYPES, PRODUCT_TYPE_LABELS } from "@/lib/product/constants";
import {
  productInputSchema,
  type ProductFormValues,
  type ProductInput,
} from "@/validations/product";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FieldError } from "@/components/erp/field-error";
import { useValidatedAction } from "@/components/erp/use-validated-action";

import type { CategoryOption } from "@/lib/product/category-options";

export type { CategoryOption };

type Props = {
  categories: CategoryOption[];
  /** When given, the form edits this product; otherwise it creates one. */
  product?: ProductFormValues & { id: string };
  /** Hide the cost field for users without inventory:valuation (server ignores it too). */
  showCost?: boolean;
  onSuccess?: () => void;
};

const selectClass =
  "border-input h-9 w-full rounded-md border bg-transparent px-3 text-sm";

const EMPTY: ProductFormValues = {
  sku: "",
  name: "",
  description: "",
  type: "SPARE_PART",
  categoryId: "",
  brand: "",
  model: "",
  unit: "pcs",
  listPrice: "",
  costPrice: "0",
  currency: "EGP",
  isSerialized: false,
};

export function ProductForm({ categories, product, showCost = true, onSuccess }: Props) {
  const isEdit = !!product;
  const form = useForm<ProductFormValues, unknown, ProductInput>({
    resolver: zodResolver(productInputSchema),
    defaultValues: product ?? EMPTY,
  });
  const { formRef, state, pending, onSubmit } = useValidatedAction(
    form,
    isEdit ? updateProductAction : createProductAction
  );
  const errors = form.formState.errors;

  useEffect(() => {
    if (!state.success) return;
    toast.success(isEdit ? "Product updated" : "Product created");
    if (!isEdit) form.reset(EMPTY);
    onSuccess?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.nonce, state.success]);

  const text = (
    name: "sku" | "name" | "brand" | "model" | "unit" | "currency",
    label: string,
    extra: React.InputHTMLAttributes<HTMLInputElement> = {}
  ) => (
    <div className="space-y-1">
      <Label htmlFor={`product-${name}`}>{label}</Label>
      <Input
        id={`product-${name}`}
        aria-invalid={!!errors[name]}
        {...extra}
        {...form.register(name)}
      />
      <FieldError message={errors[name]?.message} />
    </div>
  );

  return (
    <form ref={formRef} onSubmit={onSubmit} className="space-y-4" noValidate>
      {product ? <input type="hidden" name="id" value={product.id} /> : null}
      {state.error ? <p className="text-sm text-destructive">{state.error}</p> : null}

      <div className="grid gap-4 sm:grid-cols-2">
        {text("sku", "SKU", { autoCapitalize: "characters", placeholder: "CBC-PRO-X2000" })}
        {text("name", "Name")}

        <div className="space-y-1">
          <Label htmlFor="product-type">Type</Label>
          <select id="product-type" className={selectClass} {...form.register("type")}>
            {PRODUCT_TYPES.map((type) => (
              <option key={type} value={type}>
                {PRODUCT_TYPE_LABELS[type]}
              </option>
            ))}
          </select>
          <FieldError message={errors.type?.message} />
        </div>

        <div className="space-y-1">
          <Label htmlFor="product-category">Category</Label>
          <select
            id="product-category"
            className={selectClass}
            aria-invalid={!!errors.categoryId}
            {...form.register("categoryId")}
          >
            <option value="">Choose a category…</option>
            {categories.map((category) => (
              <option
                key={category.id}
                value={category.id}
                disabled={!category.isActive && category.id !== product?.categoryId}
              >
                {category.label}
                {category.isActive ? "" : " (inactive)"}
              </option>
            ))}
          </select>
          <FieldError message={errors.categoryId?.message} />
        </div>

        {text("brand", "Brand")}
        {text("model", "Model")}

        <div className="space-y-1">
          <Label htmlFor="product-listPrice">List price</Label>
          <Input
            id="product-listPrice"
            inputMode="decimal"
            placeholder="0.00"
            aria-invalid={!!errors.listPrice}
            {...form.register("listPrice")}
          />
          <FieldError message={errors.listPrice?.message} />
        </div>
        {showCost ? (
        <div className="space-y-1">
          <Label htmlFor="product-costPrice">Cost price</Label>
          <Input
            id="product-costPrice"
            inputMode="decimal"
            placeholder="0.00"
            aria-invalid={!!errors.costPrice}
            {...form.register("costPrice")}
          />
          <FieldError message={errors.costPrice?.message} />
        </div>
        ) : (
          <input type="hidden" {...form.register("costPrice")} />
        )}

        {text("currency", "Currency", { maxLength: 3 })}
        {text("unit", "Unit")}
      </div>

      <div className="space-y-1">
        <Label htmlFor="product-description">Description</Label>
        <textarea
          id="product-description"
          rows={3}
          className="border-input w-full rounded-md border bg-transparent px-3 py-2 text-sm"
          {...form.register("description")}
        />
        <FieldError message={errors.description?.message} />
      </div>

      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="size-4" {...form.register("isSerialized")} />
        Tracked by serial number
      </label>

      <Button type="submit" disabled={pending}>
        {pending ? "Saving…" : isEdit ? "Save changes" : "Create product"}
      </Button>
    </form>
  );
}
