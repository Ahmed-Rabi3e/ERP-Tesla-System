"use client";

import { useActionState, useEffect } from "react";
import { toast } from "sonner";
import {
  deleteCustomerAction,
  setCustomerActiveAction,
  setCustomerArchivedAction,
} from "@/lib/customers/actions";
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

type Props = {
  customer: { id: string; name: string; isActive: boolean; isArchived: boolean; hasLedgerEntries: boolean };
};

function useToast(state: ActionState, message: string) {
  useEffect(() => {
    if (state.success) toast.success(message);
  }, [state.nonce, state.success, message]);
}

export function CustomerStatusActions({ customer }: Props) {
  const [activeState, activeAction, toggling] = useActionState<ActionState, FormData>(setCustomerActiveAction, {});
  const [archiveState, archiveAction, archiving] = useActionState<ActionState, FormData>(setCustomerArchivedAction, {});
  const [deleteState, deleteAction, deleting] = useActionState<ActionState, FormData>(deleteCustomerAction, {});
  useToast(activeState, "Status updated");
  useToast(archiveState, customer.isArchived ? "Customer archived" : "Customer unarchived");

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {!customer.isArchived ? (
          <form action={activeAction}>
            <input type="hidden" name="id" value={customer.id} />
            <input type="hidden" name="isActive" value={customer.isActive ? "false" : "true"} />
            <Button type="submit" variant="outline" disabled={toggling}>
              {customer.isActive ? "Deactivate" : "Activate"}
            </Button>
          </form>
        ) : null}
        <form action={archiveAction}>
          <input type="hidden" name="id" value={customer.id} />
          <input type="hidden" name="archived" value={customer.isArchived ? "false" : "true"} />
          <Button type="submit" variant="outline" disabled={archiving}>
            {customer.isArchived ? "Unarchive" : "Archive"}
          </Button>
        </form>
        {!customer.hasLedgerEntries ? (
          <Dialog>
            <DialogTrigger asChild>
              <Button variant="destructive">Delete</Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Delete {customer.name}?</DialogTitle>
                <DialogDescription>
                  Only for customers created by mistake. A customer with ledger entries can
                  only be archived; financial history is never deleted.
                </DialogDescription>
              </DialogHeader>
              <form action={deleteAction} className="space-y-3">
                <input type="hidden" name="id" value={customer.id} />
                {deleteState.error ? <p className="text-sm text-destructive">{deleteState.error}</p> : null}
                <DialogFooter>
                  <DialogClose asChild>
                    <Button type="button" variant="ghost">
                      Cancel
                    </Button>
                  </DialogClose>
                  <Button type="submit" variant="destructive" disabled={deleting}>
                    {deleting ? "Deleting…" : "Delete"}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        ) : null}
      </div>
      {activeState.error ? <p className="text-sm text-destructive">{activeState.error}</p> : null}
      {archiveState.error ? <p className="text-sm text-destructive">{archiveState.error}</p> : null}
      <p className="text-xs text-muted-foreground">
        Archiving requires a balance of exactly 0.00 and makes the customer read-only; its history stays available.
      </p>
    </div>
  );
}
