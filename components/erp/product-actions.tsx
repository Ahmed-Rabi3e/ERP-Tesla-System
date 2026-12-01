"use client";

import { useActionState, useEffect, useState } from "react";
import { toast } from "sonner";
import { deleteProductAction, setProductActiveAction } from "@/lib/product/actions";
import type { ActionState } from "@/lib/auth/actions";
import { Button } from "@/components/ui/button";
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

type Props = { product: { id: string; name: string; isActive: boolean } };

function ActiveToggle({ product }: Props) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    setProductActiveAction,
    {}
  );
  useEffect(() => {
    if (state.success) toast.success("Status updated");
  }, [state.nonce, state.success]);

  return (
    <form action={formAction} className="flex items-center gap-2">
      <input type="hidden" name="id" value={product.id} />
      <input type="hidden" name="isActive" value={product.isActive ? "false" : "true"} />
      <Button type="submit" variant="outline" disabled={pending}>
        {pending ? "Saving…" : product.isActive ? "Deactivate" : "Activate"}
      </Button>
      {state.error ? <p className="text-sm text-destructive">{state.error}</p> : null}
    </form>
  );
}

function DeleteProduct({ product }: Props) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    deleteProductAction,
    {}
  );

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="destructive">Delete</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete {product.name}?</DialogTitle>
          <DialogDescription>
            The product is hidden from the catalog. The record and its audit
            history are kept, and its SKU can be reused.
          </DialogDescription>
        </DialogHeader>
        <form action={formAction} className="space-y-3">
          <input type="hidden" name="id" value={product.id} />
          {state.error ? <p className="text-sm text-destructive">{state.error}</p> : null}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="ghost">
                Cancel
              </Button>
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

export function ProductActions({ product }: Props) {
  return (
    <div className="flex flex-wrap items-start gap-2">
      <ActiveToggle product={product} />
      <DeleteProduct product={product} />
    </div>
  );
}
