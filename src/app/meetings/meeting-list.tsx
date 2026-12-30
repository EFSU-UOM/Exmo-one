"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, FileText, Loader2, MapPin, Search } from "lucide-react";
import { fetchMeetingsPage, type MeetingListItemDTO } from "./actions";

export type MeetingListItem = MeetingListItemDTO;
export type MeetingUnitOption = { id: string; name: string; unit_type: string };

type Props = {
  initialMeetings: MeetingListItem[];
  initialTotal: number;
  pageSize?: number;
  unitOptions: MeetingUnitOption[];
  totalOpenActions: number;
  totalUpcoming: number;
};

export function MeetingList({
  initialMeetings,
  initialTotal,
  pageSize = 5,
  unitOptions,
  totalOpenActions,
  totalUpcoming,
}: Props) {
  const [rows, setRows] = useState<MeetingListItem[]>(initialMeetings);
  const [total, setTotal] = useState<number>(initialTotal);
  const [page, setPage] = useState<number>(1);

  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [unitId, setUnitId] = useState("all");
  const [meetingType, setMeetingType] = useState("all");
  const [period, setPeriod] = useState<"all" | "upcoming" | "past">("all");

  const [loadingPage, startTransition] = useTransition();
  const [loadError, setLoadError] = useState("");
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setNow(Date.now()));
    return () => window.cancelAnimationFrame(frame);
  }, []);

  // Sync with server refreshes when on the default unfiltered page 1
  useEffect(() => {
    if (!appliedSearch && unitId === "all" && meetingType === "all" && period === "all" && page === 1) {
      setRows(initialMeetings);
      setTotal(initialTotal);
    }
  }, [initialMeetings, initialTotal, appliedSearch, unitId, meetingType, period, page]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);

  function loadPage(
    nextPage: number,
    nextQuery: string,
    nextUnitId: string,
    nextType: string,
    nextPeriod: "all" | "upcoming" | "past"
  ) {
    setLoadError("");
    startTransition(async () => {
      try {
        const result = await fetchMeetingsPage({
          page: nextPage,
          query: nextQuery,
          unitId: nextUnitId,
          meetingType: nextType,
          period: nextPeriod,
        });
        setRows(result.rows);
        setTotal(result.total);
        setPage(result.page);
        setAppliedSearch(nextQuery);
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : "Failed to load meeting reports.");
      }
    });
  }

  function handleSearchSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    loadPage(1, search.trim(), unitId, meetingType, period);
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">Committee meeting history</h2>
          <p className="mt-1 text-xs text-slate-500">
            Search reports and check what still needs follow-up ({total} total).
          </p>
        </div>
        <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700">
          {total} matching
        </span>
      </div>

      <div className="mt-4 grid gap-2 sm:grid-cols-3">
        <div className="rounded-lg bg-slate-50 p-3">
          <p className="text-[10px] font-medium uppercase tracking-wide text-slate-500">Total reports</p>
          <p className="mt-1 text-lg font-semibold">{initialTotal}</p>
        </div>
        <div className="rounded-lg bg-slate-50 p-3">
          <p className="text-[10px] font-medium uppercase tracking-wide text-slate-500">Upcoming meetings</p>
          <p className="mt-1 text-lg font-semibold">{totalUpcoming}</p>
        </div>
        <div className="rounded-lg bg-amber-50 p-3">
          <p className="text-[10px] font-medium uppercase tracking-wide text-amber-800">Open follow-ups</p>
          <p className="mt-1 text-lg font-semibold text-amber-950">{totalOpenActions}</p>
        </div>
      </div>

      <form onSubmit={handleSearchSubmit} className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
        <label className="relative block xl:col-span-2">
          <span className="sr-only">Search meetings</span>
          <Search size={15} className="pointer-events-none absolute left-3 top-3 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search title, summary, location, type"
            className="h-10 w-full rounded-lg border border-slate-300 pl-9 pr-3 text-xs outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-100"
          />
        </label>
        <label>
          <span className="sr-only">Committee</span>
          <select
            value={unitId}
            onChange={(event) => {
              const next = event.target.value;
              setUnitId(next);
              loadPage(1, appliedSearch, next, meetingType, period);
            }}
            className="h-10 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs"
          >
            <option value="all">All committees</option>
            {unitOptions.map((unit) => (
              <option key={unit.id} value={unit.id}>
                {unit.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="sr-only">Meeting type</span>
          <select
            value={meetingType}
            onChange={(event) => {
              const next = event.target.value;
              setMeetingType(next);
              loadPage(1, appliedSearch, unitId, next, period);
            }}
            className="h-10 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs"
          >
            <option value="all">All meeting types</option>
            {["regular", "special", "planning", "review", "other"].map((type) => (
              <option key={type} value={type}>
                {type[0].toUpperCase() + type.slice(1)}
              </option>
            ))}
          </select>
        </label>
        <div className="flex gap-2">
          <label className="min-w-0 flex-1">
            <span className="sr-only">Meeting date range</span>
            <select
              value={period}
              onChange={(event) => {
                const next = event.target.value as "all" | "upcoming" | "past";
                setPeriod(next);
                loadPage(1, appliedSearch, unitId, meetingType, next);
              }}
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs"
            >
              <option value="all">All dates</option>
              <option value="upcoming">Upcoming</option>
              <option value="past">Past</option>
            </select>
          </label>
          <button
            type="submit"
            disabled={loadingPage}
            className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[#0c3544] px-3 text-xs font-medium text-white hover:bg-[#155064] disabled:opacity-50"
          >
            {loadingPage ? <Loader2 size={14} className="animate-spin" /> : "Search"}
          </button>
        </div>
      </form>

      {loadError && (
        <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-800">
          {loadError}
        </p>
      )}

      {loadingPage ? (
        <div className="flex items-center justify-center gap-2 py-14 text-sm text-slate-500">
          <Loader2 size={18} className="animate-spin text-teal-700" /> Loading meeting reports…
        </div>
      ) : initialTotal === 0 && total === 0 && !appliedSearch && unitId === "all" && meetingType === "all" && period === "all" ? (
        <div className="grid justify-items-center py-14 text-center">
          <CalendarDays size={30} className="text-slate-300" />
          <p className="mt-3 text-sm font-medium">No meeting reports yet</p>
          <p className="mt-1 max-w-sm text-xs leading-5 text-slate-500">
            Create a report for a committee or subcommittee you manage. Record decisions, owners, and due dates to make follow-up visible.
          </p>
        </div>
      ) : rows.length === 0 ? (
        <p className="mt-5 rounded-lg bg-slate-50 p-5 text-center text-sm text-slate-500">
          No meetings match these filters{appliedSearch ? ` for "${appliedSearch}"` : ""}.
        </p>
      ) : (
        <div className="mt-3 divide-y divide-slate-100">
          {rows.map((meeting) => {
            const date = new Date(meeting.meeting_at);
            const isUpcoming = now !== null && date.getTime() >= now;
            return (
              <article key={meeting.id} className="py-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium capitalize text-teal-800">
                      {meeting.unit_name} · {meeting.meeting_type.replaceAll("_", " ")}
                    </p>
                    <h3 className="mt-1 font-semibold">
                      <Link className="hover:text-teal-800" href={`/meetings/${meeting.id}`}>
                        {meeting.title}
                      </Link>
                    </h3>
                  </div>
                  <time className="text-xs text-slate-500">
                    {new Intl.DateTimeFormat("en", {
                      dateStyle: "medium",
                      timeStyle: "short",
                      timeZone: meeting.meeting_timezone,
                    }).format(date)}
                  </time>
                </div>
                <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-500">
                  <span>
                    Created by <span className="font-medium text-slate-700">{meeting.created_by_name ?? "Member name unavailable"}</span>
                  </span>
                  <span>
                    Last edited by{" "}
                    <span className="font-medium text-slate-700">
                      {meeting.updated_by
                        ? meeting.updated_by_name ?? "Member name unavailable"
                        : meeting.created_at && meeting.updated_at && new Date(meeting.updated_at).getTime() > new Date(meeting.created_at).getTime()
                        ? "Editor not recorded"
                        : "Not edited yet"}
                    </span>
                  </span>
                </p>
                {meeting.summary && <p className="mt-2 line-clamp-2 text-sm leading-6 text-slate-600">{meeting.summary}</p>}
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-500">
                  {meeting.location && (
                    <span className="flex items-center gap-1">
                      <MapPin size={13} />
                      {meeting.location}
                    </span>
                  )}
                  <span className="flex items-center gap-1">
                    <FileText size={13} />
                    {meeting.open_action_count
                      ? `${meeting.open_action_count} open action${meeting.open_action_count === 1 ? "" : "s"}`
                      : "No open actions"}
                    {meeting.done_action_count ? ` · ${meeting.done_action_count} done` : ""}
                  </span>
                  {now !== null && (
                    <span
                      className={`rounded-full px-2 py-1 text-[10px] ${
                        isUpcoming ? "bg-sky-50 text-sky-800" : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {isUpcoming ? "Upcoming" : "Past"}
                    </span>
                  )}
                  {meeting.google_calendar_event_url && (
                    <a
                      href={meeting.google_calendar_event_url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-teal-800 hover:underline"
                    >
                      Open Calendar event
                    </a>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {totalPages > 1 && (
        <nav aria-label="Meeting history pages" className="mt-4 flex items-center justify-between border-t border-slate-100 pt-4 text-xs text-slate-600">
          <span>
            Showing {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, total)} of {total} (Page {safePage} of{" "}
            {totalPages})
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1 || loadingPage}
              onClick={() => loadPage(Math.max(1, safePage - 1), appliedSearch, unitId, meetingType, period)}
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              <ChevronLeft size={14} /> Prev
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages || loadingPage}
              onClick={() => loadPage(Math.min(totalPages, safePage + 1), appliedSearch, unitId, meetingType, period)}
              className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              Next <ChevronRight size={14} />
            </button>
          </div>
        </nav>
      )}
    </section>
  );
}
