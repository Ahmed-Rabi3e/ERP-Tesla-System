import type { CategoryNode } from "@/services/product.service";

export type CategoryOption = { id: string; label: string; isActive: boolean };

/** Flattens the two-level tree into "Parent / Child" options, parents first. */
export function toCategoryOptions(tree: CategoryNode[]): CategoryOption[] {
  const options: CategoryOption[] = [];
  for (const root of tree) {
    options.push({ id: root.id, label: root.name, isActive: root.isActive });
    for (const child of root.children) {
      options.push({
        id: child.id,
        label: `${root.name} / ${child.name}`,
        isActive: root.isActive && child.isActive,
      });
    }
  }
  return options;
}
