"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Trash2, X } from "lucide-react";
import { SubmitButton } from "@/components/submit-button";
import { deleteVolunteerProfile, deleteVolunteerShift } from "@/app/event-prep/actions";

type DeleteKind = "volunteer" | "shift";
type DeleteState = { kind: "idle" | "success" | "error"; message: string };

export function DeleteRecordButton({
  id,
  name,
  kind,
}: {
  id: string;
  name: string;
  kind: DeleteKind;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);

  const label = kind === "volunteer" ? "volunteer" : "shift";
  const detailText =
    kind === "volunteer"
      ? "along with their training records, cross-committee assignments, and shift assignments"
      : "along with any volunteer attendance records attached to it";

  const [state, formAction, pending] = useActionState<DeleteState, FormData>(
    async (_previous, formData) => {
      try {
        if (kind === "volunteer") {
          await deleteVolunteerProfile(formData);
        } else {
          await deleteVolunteerShift(formData);
        }
        setOpen(false);
        router.refresh();
        return { kind: "success", message: "" };
      } catch (error) {
        return {
          kind: "error",
          message:
            error instanceof Error
              ? error.message
              : `Could not delete this ${label}.`,
        };
      }
    },
    { kind: "idle", message: "" }
  );

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Delete ${label} ${name}`}
        title={`Delete ${label}`}
        className="inline-flex h-7 items-center gap-1 rounded-full border border-rose-200 bg-white px-2.5 text-xs font-medium text-rose-700 hover:bg-rose-50"
      >
        <Trash2 size={12} /> Delete
      </button>

      <dialog
        ref={dialogRef}
        aria-labelledby={`delete-${kind}-heading-${id}`}
        onClose={() => {
          if (!pending) setOpen(false);
        }}
        className="m-auto w-[min(92vw,420px)] overflow-hidden rounded-2xl border border-slate-200 bg-white p-0 shadow-2xl backdrop:bg-slate-950/45"
      >
        <div className="p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-widest text-rose-700">
                Permanent action
              </p>
              <h2
                id={`delete-${kind}-heading-${id}`}
                className="mt-1 text-lg font-semibold text-slate-950"
              >
                Delete this {label}?
              </h2>
            </div>
            <button
              type="button"
              aria-label="Close delete confirmation"
              onClick={() => setOpen(false)}
              disabled={pending}
              className="grid size-8 shrink-0 place-items-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 disabled:opacity-50"
            >
              <X size={15} />
            </button>
          </div>

          <p className="mt-3 text-sm leading-6 text-slate-600">
            Are you sure you want to permanently delete{" "}
            <span className="font-semibold text-slate-900">{name}</span>{" "}
            {detailText}? This cannot be undone.
          </p>

          {state.kind === "error" && state.message && (
            <p
              role="alert"
              className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-800"
            >
              {state.message}
            </p>
          )}

          <form action={formAction} className="mt-5 flex justify-end gap-2">
            <input type="hidden" name="id" value={id} />
            <button
              type="button"
              onClick={() => setOpen(false)}
              disabled={pending}
              className="h-9 rounded-lg border border-slate-300 bg-white px-4 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Cancel
            </button>
            <SubmitButton
              pendingText="Deleting…"
              className="h-9 shrink-0 rounded-lg bg-rose-700 px-4 text-xs font-medium text-white hover:bg-rose-800 disabled:opacity-50"
            >
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                {pending ? (
                  <Loader2 size={13} className="shrink-0 animate-spin" />
                ) : (
                  <Trash2 size={13} className="shrink-0" />
                )}
                Delete permanently
              </span>
            </SubmitButton>
          </form>
        </div>
      </dialog>
    </>
  );
}
