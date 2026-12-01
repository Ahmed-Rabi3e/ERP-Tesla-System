"use client";

import { startTransition, useActionState, useRef } from "react";
import type { FieldValues, UseFormReturn } from "react-hook-form";
import type { ActionState } from "@/lib/auth/actions";

type ServerAction = (prev: ActionState, formData: FormData) => Promise<ActionState>;

/**
 * Runs React Hook Form (zod) validation in the browser first, then submits the
 * whole <form> element as FormData to the server action. The server action
 * validates again; the client check is only for fast feedback.
 */
export function useValidatedAction<
  T extends FieldValues,
  TContext = unknown,
  TTransformed extends FieldValues = T,
>(form: UseFormReturn<T, TContext, TTransformed>, action: ServerAction) {
  const formRef = useRef<HTMLFormElement>(null);
  const [state, dispatch, pending] = useActionState<ActionState, FormData>(
    action,
    {}
  );

  const onSubmit = form.handleSubmit(() => {
    if (!formRef.current) return;
    const formData = new FormData(formRef.current);
    startTransition(() => dispatch(formData));
  });

  return { formRef, state, pending, onSubmit };
}
