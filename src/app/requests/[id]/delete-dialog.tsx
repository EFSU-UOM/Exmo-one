"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Trash2, X } from "lucide-react";
import { SubmitButton } from "@/components/submit-button";
import { deleteCoordinationRequest } from "@/app/coordination/actions";

type DeleteState = { kind: "idle" | "success" | "error"; message: string };

export function DeleteDialog({
  requestId,
  requestTitle,
}: {
  requestId: string;
  requestTitle: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);

  const [state, formAction, pending] = useActionState<DeleteState, FormData>(
    async (_previous, formData) => {
      try {
        await deleteCoordinationRequest(formData);
        setOpen(false);
        router.push("/requests");
        router.refresh();
        return { kind: "success", message: "" };
      } catch (error) {
        return {
          kind: "error",
          message:
            error instanceof Error
              ? error.message
              : "Request could not be deleted.",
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
        className="mt-3 inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-lg border border-rose-200 bg-white px-4 text-sm font-medium text-rose-700 hover:bg-rose-50"
      >
        <Trash2 size={14} className="shrink-0" /> Delete request
      </button>

      <dialog
        ref={dialogRef}
        aria-labelledby={`delete-request-heading-${requestId}`}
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
                id={`delete-request-heading-${requestId}`}
                className="mt-1 text-lg font-semibold text-slate-950"
              >
                Delete this request?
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
            <span className="font-semibold text-slate-900">{requestTitle}</span>{" "}
            along with its comments, approvals, and status history? This cannot
            be undone.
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
            <input type="hidden" name="requestId" value={requestId} />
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
