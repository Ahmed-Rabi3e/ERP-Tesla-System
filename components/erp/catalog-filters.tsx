import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PRODUCT_TYPES, PRODUCT_TYPE_LABELS } from "@/lib/product/constants";
import type { CategoryOption } from "@/components/erp/product-form";

type Props = {
  categories: CategoryOption[];
  values: { search?: string; category?: string; type?: string; status?: string };
};

const selectClass =
  "border-input h-9 rounded-md border bg-transparent px-3 text-sm";

/** Plain GET form: filters live in the URL, so results are shareable. */
export function CatalogFilters({ categories, values }: Props) {
  return (
    <form action="/catalog" className="mb-4 flex flex-wrap items-center gap-2">
      <Input
        name="search"
        defaultValue={values.search}
        placeholder="Search SKU, name, brand, model"
        aria-label="Search products"
        className="w-full sm:w-72"
      />
      <select
        name="category"
        defaultValue={values.category ?? ""}
        aria-label="Category"
        className={selectClass}
      >
        <option value="">All categories</option>
        {categories.map((category) => (
          <option key={category.id} value={category.id}>
            {category.label}
          </option>
        ))}
      </select>
      <select name="type" defaultValue={values.type ?? ""} aria-label="Type" className={selectClass}>
        <option value="">All types</option>
        {PRODUCT_TYPES.map((type) => (
          <option key={type} value={type}>
            {PRODUCT_TYPE_LABELS[type]}
          </option>
        ))}
      </select>
      <select
        name="status"
        defaultValue={values.status ?? "all"}
        aria-label="Status"
        className={selectClass}
      >
        <option value="all">Any status</option>
        <option value="active">Active</option>
        <option value="inactive">Inactive</option>
      </select>
      <Button type="submit" variant="outline">
        Apply
      </Button>
      <Button asChild variant="ghost">
        <Link href="/catalog">Reset</Link>
      </Button>
    </form>
  );
}
