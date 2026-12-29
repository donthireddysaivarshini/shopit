"use client";

import { startTransition, useActionState, type FormEvent } from "react";

/**
 * Like useActionState, but typed text stays in the fields after a refused save
 * (React empties a form that uses "action={...}").
 */
export function useKeptForm<State>(action: (state: Awaited<State>, data: FormData) => State | Promise<State>, initial: Awaited<State>, onSent?: (form: HTMLFormElement) => void) {
  const [state, run, pending] = useActionState(action, initial);
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    startTransition(() => run(data));
    onSent?.(form);
  };
  return { state, pending, onSubmit };
}
