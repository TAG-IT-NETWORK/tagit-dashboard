"use client";

import { useActionState } from "react";

import { setChatConfirm, type ConfirmSwitchState } from "@/app/(brand)/settings/actions";

/** The Settings switch for confirming Ask TAG IT's drafts from the chat. */
export function ConfirmSwitch({ on }: { on: boolean }) {
  const [state, action, pending] = useActionState(setChatConfirm, {
    on,
    problem: null,
  } satisfies ConfirmSwitchState);
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="on" value={state.on ? "off" : "on"} />
      <button
        type="submit"
        role="switch"
        aria-checked={state.on}
        aria-label="Confirm changes from the chat"
        disabled={pending}
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-60 ${
          state.on ? "bg-brand" : "bg-muted ring-1 ring-inset ring-border"
        }`}
      >
        <span
          className={`h-4 w-4 rounded-full bg-plate shadow transition-transform ${
            state.on ? "translate-x-[18px]" : "translate-x-0.5"
          }`}
        />
      </button>
      {state.problem ? (
        <p role="alert" className="text-xs text-destructive">
          {state.problem}
        </p>
      ) : null}
    </form>
  );
}
