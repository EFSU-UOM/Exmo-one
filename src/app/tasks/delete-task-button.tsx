"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Trash2, X } from "lucide-react";
import { SubmitButton } from "@/components/submit-button";
import { deleteTask } from "./actions";

type DeleteState = { kind: "idle" | "success" | "error"; message: string };

async function submitDelete(_previous: DeleteState, formData: FormData): Promise<DeleteState> {
  try {
    await deleteTask(formData);
    return { kind: "success", message: "Task deleted." };
  } catch (error) {
    return {
      kind: "error",
      message: error instanceof Error ? error.message : "Task could not be deleted.",
    };
  }
}

export function DeleteTaskButton({
  taskId,
  taskTitle,
}: {
  taskId: string;
  taskTitle: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);

  const [state, formAction, pending] = useActionState<DeleteState, FormData>(
    async (previous, formData) => {
      const result = await submitDelete(previous, formData);
      if (result.kind === "success") {
        setOpen(false);
        router.refresh();
      }
      return result;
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
        aria-label={`Delete task ${taskTitle}`}
        title="Delete task"
        className="inline-flex h-7 items-center gap-1 rounded-full border border-rose-200 bg-white px-2.5 text-xs font-medium text-rose-700 hover:bg-rose-50"
      >
        <Trash2 size={12} /> Delete
      </button>

      <dialog
        ref={dialogRef}
        aria-labelledby={`delete-task-heading-${taskId}`}
        onClose={() => {
          if (!pending) setOpen(false);
        }}
        className="m-auto w-[min(92vw,420px)] overflow-hidden rounded-2xl border border-slate-200 bg-white p-0 shadow-2xl backdrop:bg-slate-950/45"
      >
        <div className="p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-widest text-rose-700">Permanent action</p>
              <h2 id={`delete-task-heading-${taskId}`} className="mt-1 text-lg font-semibold text-slate-950">
                Delete this task?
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
            <span className="font-semibold text-slate-900">{taskTitle}</span>? This cannot be undone.
          </p>

          {state.kind === "error" && state.message && (
            <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-800">
              {state.message}
            </p>
          )}

          <form action={formAction} className="mt-5 flex justify-end gap-2">
            <input type="hidden" name="taskId" value={taskId} />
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
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-rose-700 px-4 text-xs font-medium text-white hover:bg-rose-800 disabled:opacity-50"
            ><span className="inline-flex items-center gap-2 whitespace-nowrap">
              {pending ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <Trash2 size={13} />
              )}
              Delete
              </span>
            </SubmitButton>
          </form>
        </div>
      </dialog>
    </>
  );
}
