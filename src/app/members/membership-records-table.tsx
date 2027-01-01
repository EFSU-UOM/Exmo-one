"use client";

import { useEffect, useState, useTransition } from "react";
import { ChevronLeft, ChevronRight, Loader2, Search, ShieldCheck, Users } from "lucide-react";
import { fetchMembershipRecordsPage, type MembershipRecordDTO } from "./actions";
import { MembershipEditForm } from "./membership-edit-form";

const dateFormatter = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" });

export function MembershipRecordsTable({
  initialRows,
  initialTotal,
  pageSize = 5,
}: {
  initialRows: MembershipRecordDTO[];
  initialTotal: number;
  pageSize?: number;
}) {
  const [rows, setRows] = useState<MembershipRecordDTO[]>(initialRows);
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

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);

  function loadPage(nextPage: number, nextQuery: string) {
    setLoadError("");
    startTransition(async () => {
      try {
        const result = await fetchMembershipRecordsPage({ page: nextPage, query: nextQuery });
        setRows(result.rows);
        setTotal(result.total);
        setPage(result.page);
        setAppliedQuery(nextQuery);
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : "Failed to load membership records.");
      }
    });
  }

  function handleSearchSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    loadPage(1, query.trim());
  }

  return (
    <section className="mt-5 rounded-xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold">Membership records</h2>
          <p className="mt-1 text-xs text-slate-500">
            Search people, units, position titles, and roles. Inactive records remain available for audit history ({total} total).
          </p>
        </div>
        <form onSubmit={handleSearchSubmit} className="flex w-full gap-2 sm:w-auto">
          <label className="sr-only" htmlFor="member-search">
            Search memberships
          </label>
          <input
            id="member-search"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search members, units, roles"
            maxLength={100}
            className="h-10 min-w-0 flex-1 rounded-lg border border-slate-300 px-3 text-sm outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-100 sm:w-72"
          />
          <button
            type="submit"
            disabled={loadingPage}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#0c3544] px-3 text-sm font-medium text-white hover:bg-[#155064] disabled:opacity-50"
          >
            {loadingPage ? <Loader2 size={15} className="animate-spin" /> : <Search size={15} />} Search
          </button>
        </form>
      </div>

      {loadError && (
        <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-800">
          {loadError}
        </p>
      )}

      {loadingPage ? (
        <div className="flex items-center justify-center gap-2 py-14 text-sm text-slate-500">
          <Loader2 size={18} className="animate-spin text-teal-700" /> Loading membership records…
        </div>
      ) : rows.length === 0 ? (
        <div className="grid justify-items-center py-14 text-center">
          <Users size={30} className="text-slate-300" />
          <p className="mt-3 text-sm font-medium">No matching memberships</p>
          <p className="mt-1 text-xs text-slate-500">
            {appliedQuery ? `No results for "${appliedQuery}". Try another search.` : "Check your membership permissions."}
          </p>
        </div>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[920px] text-left">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wide text-slate-400">
                <th className="pb-3 font-semibold">Member</th>
                <th className="pb-3 font-semibold">Unit / event</th>
                <th className="pb-3 font-semibold">Roles</th>
                <th className="pb-3 font-semibold">Status</th>
                <th className="pb-3 font-semibold">Term</th>
                <th className="pb-3 font-semibold">Manage</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((row) => (
                <tr key={row.id}>
                  <td className="py-3 pr-3">
                    <p className="text-sm font-medium text-slate-900">{row.memberLabel}</p>
                    {row.title && <p className="mt-0.5 text-xs text-slate-500">{row.title}</p>}
                  </td>
                  <td className="py-3 pr-3">
                    <p className="text-sm text-slate-700">{row.unitLabel}</p>
                    <p className="mt-0.5 text-[10px] text-slate-400">{row.eventLabel}</p>
                  </td>
                  <td className="py-3 pr-3">
                    <div className="flex max-w-56 flex-wrap gap-1">
                      {row.roles.length ? (
                        row.roles.map((role) => (
                          <span key={role} className="rounded-full bg-slate-100 px-2 py-1 text-[10px] text-slate-600">
                            {role}
                          </span>
                        ))
                      ) : (
                        <span className="text-xs text-slate-400">No role assigned</span>
                      )}
                    </div>
                  </td>
                  <td className="py-3 pr-3">
                    <span
                      className={`rounded-full px-2.5 py-1 text-[10px] font-medium ${
                        row.isActive ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-500"
                      }`}
                    >
                      {row.isActive ? "Active" : row.isActiveRaw ? "Term ended" : "Inactive"}
                    </span>
                  </td>
                  <td className="py-3 pr-3 text-xs text-slate-500">
                    {dateFormatter.format(new Date(row.startsAt))}
                    <br />
                    {row.endsAt ? `to ${dateFormatter.format(new Date(row.endsAt))}` : "No end date"}
                  </td>
                  <td className="py-3">
                    {row.canManage ? (
                      <MembershipEditForm
                        membershipId={row.id}
                        title={row.title}
                        isActive={row.isActiveRaw}
                        endsAt={row.endsAt}
                      />
                    ) : (
                      <span className="text-xs text-slate-400">View only</span>
                    )}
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

      <p className="mt-4 flex items-center gap-2 border-t border-slate-100 pt-3 text-[11px] text-slate-400">
        <ShieldCheck size={13} /> Personal contact details are not shown. Ending a membership keeps its reporting and audit history.
      </p>
    </section>
  );
}
