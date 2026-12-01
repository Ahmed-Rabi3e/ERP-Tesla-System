"use client";

import { useActionState, useEffect } from "react";
import { toast } from "sonner";
import {
  deleteLocationAction,
  setLocationActiveAction,
  updateLocationAction,
} from "@/lib/inventory/actions";
import type { ActionState } from "@/lib/auth/actions";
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

type Props = {
  location: { id: string; code: string; name: string; notes: string; isActive: boolean };
};

function useToastOnSuccess(state: ActionState, message: string) {
  useEffect(() => {
    if (state.success) toast.success(message);
  }, [state.nonce, state.success, message]);
}

export function LocationActions({ location }: Props) {
  const [editState, editAction, editing] = useActionState<ActionState, FormData>(updateLocationAction, {});
  const [activeState, activeAction, toggling] = useActionState<ActionState, FormData>(setLocationActiveAction, {});
  const [deleteState, deleteAction, deleting] = useActionState<ActionState, FormData>(deleteLocationAction, {});
  useToastOnSuccess(editState, "Location updated");
  useToastOnSuccess(activeState, "Status updated");

  return (
    <div className="space-y-4">
      <form action={editAction} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <input type="hidden" name="id" value={location.id} />
        <div className="space-y-1">
          <Label htmlFor="loc-edit-name">Name</Label>
          <Input id="loc-edit-name" name="name" defaultValue={location.name} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="loc-edit-notes">Notes</Label>
          <Input id="loc-edit-notes" name="notes" defaultValue={location.notes} />
        </div>
        <Button type="submit" variant="outline" disabled={editing}>
          {editing ? "Saving…" : "Save"}
        </Button>
      </form>
      {editState.error ? <p className="text-sm text-destructive">{editState.error}</p> : null}

      <div className="flex flex-wrap items-start gap-2">
        <form action={activeAction}>
          <input type="hidden" name="id" value={location.id} />
          <input type="hidden" name="isActive" value={location.isActive ? "false" : "true"} />
          <Button type="submit" variant="outline" disabled={toggling}>
            {toggling ? "Saving…" : location.isActive ? "Deactivate" : "Activate"}
          </Button>
        </form>

        <Dialog>
          <DialogTrigger asChild>
            <Button variant="destructive">Delete</Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Delete {location.code}?</DialogTitle>
              <DialogDescription>
                Only a location that never held stock can be deleted. Locations
                with history are kept and can be deactivated instead.
              </DialogDescription>
            </DialogHeader>
            <form action={deleteAction} className="space-y-3">
              <input type="hidden" name="id" value={location.id} />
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
      </div>
      {activeState.error ? <p className="text-sm text-destructive">{activeState.error}</p> : null}
    </div>
  );
}
