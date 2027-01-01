"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { Loader2, Trash2, X } from "lucide-react";
import { deleteMeeting } from "../actions";

type DeleteState = { kind: "idle" | "error"; message: string };

async function submitDelete(_previous: DeleteState, formData: FormData): Promise<DeleteState> {
  try {
    await deleteMeeting(formData);
    return { kind: "idle", message: "" };
  } catch (error) {
    // Next.js redirect() throws a special error that must be re-thrown
    if (
      error &&
      typeof error === "object" &&
      "digest" in error &&
      typeof (error as { digest?: unknown }).digest === "string" &&
      (error as { digest: string }).digest.startsWith("NEXT_REDIRECT")
    ) {
      throw error;
    }
    return {
      kind: "error",
      message: error instanceof Error ? error.message : "Meeting could not be deleted.",
    };
  }
}

export function DeleteMeetingButton({
  meetingId,
  meetingTitle,
}: {
  meetingId: string;
  meetingTitle: string;
}) {
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [state, formAction, pending] = useActionState<DeleteState, FormData>(submitDelete, {
    kind: "idle",
    message: "",
  });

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
        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 text-xs font-medium text-rose-800 hover:bg-rose-50"
      >
        <Trash2 size={14} /> Delete meeting
      </button>

      <dialog
        ref={dialogRef}
        aria-labelledby="delete-meeting-heading"
        onClose={() => setOpen(false)}
        className="m-auto w-[min(92vw,440px)] overflow-hidden rounded-2xl border border-slate-200 bg-white p-0 shadow-2xl backdrop:bg-slate-950/45"
      >
        <div className="p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-widest text-rose-700">Permanent action</p>
              <h2 id="delete-meeting-heading" className="mt-1 text-lg font-semibold text-slate-950">
                Delete this meeting report?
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
            This will permanently delete <span className="font-semibold text-slate-900">{meetingTitle}</span> along with its
            discussion topics, action items, and Drive links. This cannot be undone.
          </p>

          {state.kind === "error" && state.message && (
            <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-800">
              {state.message}
            </p>
          )}

          <form action={formAction} className="mt-5 flex justify-end gap-2">
            <input type="hidden" name="meetingId" value={meetingId} />
            <button
              type="button"
              onClick={() => setOpen(false)}
              disabled={pending}
              className="h-9 rounded-lg border border-slate-300 bg-white px-4 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={pending}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-rose-700 px-4 text-xs font-medium text-white hover:bg-rose-800 disabled:opacity-50"
            >
              {pending ? (
                <>
                  <Loader2 size={13} className="animate-spin" /> Deleting…
                </>
              ) : (
                <>
                  <Trash2 size={13} /> Delete permanently
                </>
              )}
            </button>
          </form>
        </div>
      </dialog>
    </>
  );
}
