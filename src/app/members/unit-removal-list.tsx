"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Loader2, Search } from "lucide-react";
import { fetchAssignedUnitsPage, removeMembership, type UnitRowDTO } from "./actions";

type State = { kind: "idle" | "success" | "error"; message: string };

async function submitUnitRemoval(_previous: State, formData: FormData): Promise<State> {
  try {
    await removeMembership(formData);
    return { kind: "success", message: "Person removed from the unit." };
  } catch (error) {
    return { kind: "error", message: error instanceof Error ? error.message : "Could not remove from unit." };
  }
}

export function UnitRemovalList({
  initialRows,
  initialTotal,
  pageSize = 5,
}: {
  initialRows: UnitRowDTO[];
  initialTotal: number;
  pageSize?: number;
}) {
  const router = useRouter();
  const [rows, setRows] = useState<UnitRowDTO[]>(initialRows);
  const [total, setTotal] = useState<number>(initialTotal);
  const [page, setPage] = useState<number>(1);
  const [query, setQuery] = useState<string>("");
  const [appliedQuery, setAppliedQuery] = useState<string>("");
  const [loadingPage, startTransition] = useTransition();
  const [loadError, setLoadError] = useState<string>("");

  useEffect(() => {
    if (!appliedQuery && page === 1) {
      setRows(initialRows);
      setTotal(initialTotal);
    }
  }, [initialRows, initialTotal, appliedQuery, page]);

  const [state, formAction, pending] = useActionState<State, FormData>(
    async (prev, formData) => {
      const res = await submitUnitRemoval(prev, formData);
      if (res.kind === "success") {
        router.refresh();
        loadPage(page, appliedQuery);
      }
      return res;
    },
    { kind: "idle", message: "" }
  );

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);

  function loadPage(nextPage: number, nextQuery: string) {
    setLoadError("");
    startTransition(async () => {
      try {
        const result = await fetchAssignedUnitsPage({ page: nextPage, query: nextQuery });
        setRows(result.rows);
        setTotal(result.total);
        setPage(result.page);
        setAppliedQuery(nextQuery);
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : "Failed to load assigned units.");
      }
    });
  }

  function handleSearchSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    loadPage(1, query.trim());
  }

  if (initialTotal === 0 && total === 0 && !appliedQuery) return null;

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold">Manage assigned units</h2>
          <p className="mt-1 text-xs text-slate-500">
            Search and remove a person from an assigned unit ({total} total).
          </p>
        </div>
        <form onSubmit={handleSearchSubmit} className="flex w-full items-center gap-2 sm:w-auto">
          <div className="relative flex-1 sm:w-48">
            <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search member, unit..."
              className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-8 pr-2.5 text-xs outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-100"
            />
          </div>
          <button
            type="submit"
            disabled={loadingPage}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#0c3544] px-3 text-xs font-medium text-white hover:bg-[#155064] disabled:opacity-50"
          >
            {loadingPage ? <Loader2 size={13} className="animate-spin" /> : "Search"}
          </button>
        </form>
      </div>

      {loadError && (
        <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-800">
          {loadError}
        </p>
      )}

      {state.message && (
        <p
          role="status"
          aria-live="polite"
          className={`mt-3 rounded-lg px-3 py-2 text-xs ${
            state.kind === "error" ? "bg-rose-50 text-rose-800" : "bg-emerald-50 text-emerald-800"
          }`}
        >
          {state.message}
        </p>
      )}

      {loadingPage ? (
        <div className="flex items-center justify-center gap-2 py-10 text-xs text-slate-500">
          <Loader2 size={16} className="animate-spin text-teal-700" /> Loading records…
        </div>
      ) : rows.length === 0 ? (
        <p className="mt-4 rounded-lg bg-slate-50 p-6 text-center text-xs text-slate-500">
          {appliedQuery ? `No assigned units match "${appliedQuery}".` : "No assigned units found."}
        </p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[440px] text-left">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wide text-slate-500">
                <th className="pb-3 font-semibold">Member</th>
                <th className="pb-3 font-semibold">Unit / Event</th>
                <th className="pb-3 font-semibold">Status</th>
                <th className="pb-3 text-right font-semibold">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((row) => (
                <tr key={row.membershipId}>
                  <td className="py-3 pr-3 text-sm font-medium text-slate-900">{row.memberLabel}</td>
                  <td className="py-3 pr-3">
                    <p className="text-sm text-slate-700">{row.unitLabel}</p>
                    <p className="mt-0.5 text-[10px] text-slate-400">{row.eventLabel}</p>
                  </td>
                  <td className="py-3 pr-3">
                    <span
                      className={`rounded-full px-2.5 py-1 text-[10px] font-medium ${
                        row.isActive ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-500"
                      }`}
                    >
                      {row.isActive ? "Active" : "Inactive"}
                    </span>
                  </td>
                  <td className="py-3 text-right">
                    <form action={formAction} className="inline-block">
                      <input type="hidden" name="membershipId" value={row.membershipId} />
                      <button
                        type="submit"
                        disabled={pending || loadingPage}
                        className="rounded-md border border-rose-200 bg-white px-2.5 py-1 text-xs font-medium text-rose-800 hover:bg-rose-50 disabled:opacity-50"
                      >
                        {pending ? "Removing…" : "Remove from unit"}
                      </button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {totalPages > 1 && (
        <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs text-slate-600">
          <span>
            Showing {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, total)} of {total} (Page {safePage} of{" "}
            {totalPages})
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1 || loadingPage}
              onClick={() => loadPage(Math.max(1, safePage - 1), appliedQuery)}
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <ChevronLeft size={14} /> Prev
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages || loadingPage}
              onClick={() => loadPage(Math.min(totalPages, safePage + 1), appliedQuery)}
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              Next <ChevronRight size={14} />
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
