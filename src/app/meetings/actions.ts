"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

async function getMeetingClient() {
  const supabase = await createClient();
  if (!supabase) throw new Error("Supabase is not configured.");
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Sign in is required.");
  return { supabase, user };
}

function meetingPath(meetingId: string) {
  return `/meetings/${meetingId}`;
}

export async function createMeeting(formData: FormData) {
  const parsed = z.object({
    unitId: z.string().uuid(),
    title: z.string().trim().min(3).max(160),
    meetingType: z.enum(["regular", "special", "planning", "review", "other"]),
    meetingAt: z.string().min(1).max(80),
    timezoneName: z.string().trim().min(3).max(80).default("Asia/Colombo"),
    timezoneOffset: z.coerce.number().int().min(-840).max(840).default(0),
    location: z.string().trim().max(240).default(""),
    summary: z.string().trim().max(12000).default(""),
    calendarEventUrl: z.string().trim().max(2000).default("").refine((value) => {
      if (!value) return true;
      try { return new URL(value).hostname === "calendar.google.com"; }
      catch { return false; }
    }, "Use a Google Calendar event URL."),
  }).safeParse({
    unitId: formData.get("unitId"), title: formData.get("title"),
    meetingType: formData.get("meetingType") || "regular", meetingAt: formData.get("meetingAt"),
    timezoneName: formData.get("timezoneName") || "Asia/Colombo", timezoneOffset: formData.get("timezoneOffset") || "0",
    location: formData.get("location") ?? "", summary: formData.get("summary") ?? "",
    calendarEventUrl: formData.get("calendarEventUrl") ?? "",
  });
  if (!parsed.success || Number.isNaN(new Date(`${parsed.data.meetingAt}:00Z`).getTime())) {
    throw new Error("Enter a title and a valid meeting date and time.");
  }
  try { new Intl.DateTimeFormat("en", { timeZone: parsed.data.timezoneName }).format(); }
  catch { throw new Error("The meeting timezone is invalid."); }
  const { supabase, user } = await getMeetingClient();
  const { data: unit } = await supabase.from("organizational_units")
    .select("event_edition_id").eq("id", parsed.data.unitId).maybeSingle();
  if (!unit) throw new Error("You do not have access to that organizational unit.");
  const meetingInput = {
    event_edition_id: unit.event_edition_id,
    organizational_unit_id: parsed.data.unitId,
    title: parsed.data.title,
    meeting_type: parsed.data.meetingType,
    meeting_at: new Date(new Date(`${parsed.data.meetingAt}:00Z`).getTime() + parsed.data.timezoneOffset * 60_000).toISOString(),
    meeting_timezone: parsed.data.timezoneName,
    location: parsed.data.location,
    summary: parsed.data.summary,
    created_by: user.id,
    ...(parsed.data.calendarEventUrl ? { google_calendar_event_url: parsed.data.calendarEventUrl } : {}),
  };
  const { data: meeting, error } = await supabase.from("committee_meetings").insert(meetingInput).select("id").single();
  if (error || !meeting) throw new Error("Meeting could not be saved. Check meeting permission and migration status.");
  revalidatePath("/meetings");
  revalidatePath("/");
  redirect(meetingPath(meeting.id));
}

export async function deleteMeeting(formData: FormData) {
  const parsed = z.object({
    meetingId: z.string().uuid(),
  }).safeParse({
    meetingId: formData.get("meetingId"),
  });
  if (!parsed.success) {
    throw new Error("Invalid meeting ID.");
  }

  const { supabase } = await getMeetingClient();
  const { data, error } = await supabase
    .from("committee_meetings")
    .delete()
    .eq("id", parsed.data.meetingId)
    .select("id")
    .maybeSingle();

  if (error) {
    if (error.code === "42501") {
      throw new Error("You do not have permission to delete this meeting. Check that you manage this committee.");
    }
    throw new Error(error.message || "Meeting could not be deleted.");
  }
  if (!data) {
    throw new Error("Meeting not found or you do not have permission to delete it.");
  }

  revalidatePath("/meetings");
  revalidatePath("/");
  redirect("/meetings");
}

export async function updateMeetingDetails(formData: FormData) {
  const parsed = z.object({
    meetingId: z.string().uuid(),
    title: z.string().trim().min(3).max(160),
    meetingType: z.enum(["regular", "special", "planning", "review", "other"]),
    location: z.string().trim().max(240).default(""),
  }).safeParse({
    meetingId: formData.get("meetingId"),
    title: formData.get("title"),
    meetingType: formData.get("meetingType"),
    location: formData.get("location") ?? "",
  });
  if (!parsed.success) throw new Error("Check the meeting title, type, and location.");
  const { supabase } = await getMeetingClient();
  const { data, error } = await supabase.from("committee_meetings")
    .update({ title: parsed.data.title, meeting_type: parsed.data.meetingType, location: parsed.data.location, updated_at: new Date().toISOString() })
    .eq("id", parsed.data.meetingId).select("id").maybeSingle();
  if (error || !data) throw new Error("Meeting details could not be saved. Check that you manage this committee.");
  revalidatePath(meetingPath(parsed.data.meetingId));
  revalidatePath("/meetings");
}

export async function updateMeetingCalendarLink(formData: FormData) {
  const parsed = z.object({
    meetingId: z.string().uuid(),
    calendarEventUrl: z.string().trim().max(2000).default("").refine((value) => {
      if (!value) return true;
      try { return new URL(value).hostname === "calendar.google.com"; }
      catch { return false; }
    }, "Use a Google Calendar event URL."),
  }).safeParse({ meetingId: formData.get("meetingId"), calendarEventUrl: formData.get("calendarEventUrl") ?? "" });
  if (!parsed.success) throw new Error("Add a valid Google Calendar event link or leave it blank to remove the link.");
  const { supabase } = await getMeetingClient();
  const { data, error } = await supabase.from("committee_meetings")
    .update({ google_calendar_event_url: parsed.data.calendarEventUrl || null, updated_at: new Date().toISOString() })
    .eq("id", parsed.data.meetingId).select("id").maybeSingle();
  if (error || !data) throw new Error("Google Calendar event link could not be saved.");
  revalidatePath(meetingPath(parsed.data.meetingId));
  revalidatePath("/meetings");
}

export async function updateMeetingSummary(formData: FormData) {
  const parsed = z.object({ meetingId: z.string().uuid(), summary: z.string().trim().max(12000) }).safeParse({
    meetingId: formData.get("meetingId"), summary: formData.get("summary") ?? "",
  });
  if (!parsed.success) throw new Error("Check the meeting summary and try again.");
  const { supabase } = await getMeetingClient();
  const { data, error } = await supabase.from("committee_meetings")
    .update({ summary: parsed.data.summary, updated_at: new Date().toISOString() })
    .eq("id", parsed.data.meetingId).select("id").maybeSingle();
  if (error || !data) throw new Error("Meeting summary could not be saved.");
  revalidatePath("/meetings");
  revalidatePath(meetingPath(parsed.data.meetingId));
}

export async function addDiscussionItem(formData: FormData) {
  const parsed = z.object({
    meetingId: z.string().uuid(), topic: z.string().trim().min(2).max(180),
    discussion: z.string().trim().max(6000).default(""), decision: z.string().trim().max(4000).default(""),
  }).safeParse({
    meetingId: formData.get("meetingId"), topic: formData.get("topic"),
    discussion: formData.get("discussion") ?? "", decision: formData.get("decision") ?? "",
  });
  if (!parsed.success) throw new Error("Check the topic and try again.");
  const { supabase } = await getMeetingClient();
  const { data: previous } = await supabase.from("meeting_discussion_items")
    .select("sort_order").eq("meeting_id", parsed.data.meetingId)
    .order("sort_order", { ascending: false }).limit(1).maybeSingle();
  const { error } = await supabase.from("meeting_discussion_items").insert({
    meeting_id: parsed.data.meetingId,
    sort_order: (previous?.sort_order ?? -1) + 1,
    topic: parsed.data.topic,
    discussion: parsed.data.discussion,
    decision: parsed.data.decision,
  });
  if (error) throw new Error("Discussion item could not be saved.");
  revalidatePath(meetingPath(parsed.data.meetingId));
}

export async function addMeetingActionItem(formData: FormData) {
  const parsed = z.object({
    meetingId: z.string().uuid(), title: z.string().trim().min(3).max(180),
    description: z.string().trim().max(4000).default(""),
    membershipId: z.union([z.string().uuid(), z.literal("")]).default(""),
    dueOn: z.union([z.iso.date(), z.literal("")]).default(""),
  }).safeParse({
    meetingId: formData.get("meetingId"), title: formData.get("title"),
    description: formData.get("description") ?? "", membershipId: formData.get("membershipId") ?? "",
    dueOn: formData.get("dueOn") ?? "",
  });
  if (!parsed.success) throw new Error("Check the action item details and try again.");
  const { supabase, user } = await getMeetingClient();
  const { error } = await supabase.from("meeting_action_items").insert({
    meeting_id: parsed.data.meetingId,
    title: parsed.data.title,
    description: parsed.data.description,
    assigned_membership_id: parsed.data.membershipId || null,
    due_on: parsed.data.dueOn || null,
    created_by: user.id,
  });
  if (error) throw new Error("Action item could not be saved. Confirm the assignee belongs to this unit.");
  revalidatePath(meetingPath(parsed.data.meetingId));
  revalidatePath("/meetings");
}

export async function updateMeetingActionStatus(formData: FormData) {
  const parsed = z.object({
    meetingId: z.string().uuid(), actionId: z.string().uuid(),
    status: z.enum(["open", "in_progress", "done", "blocked"]),
  }).safeParse({ meetingId: formData.get("meetingId"), actionId: formData.get("actionId"), status: formData.get("status") });
  if (!parsed.success) throw new Error("Invalid meeting action status.");
  const { supabase } = await getMeetingClient();
  const { data, error } = await supabase.from("meeting_action_items").update({
    status: parsed.data.status,
    completed_at: parsed.data.status === "done" ? new Date().toISOString() : null,
    updated_at: new Date().toISOString(),
  }).eq("id", parsed.data.actionId).eq("meeting_id", parsed.data.meetingId).select("id").maybeSingle();
  if (error || !data) throw new Error("Action item could not be updated.");
  revalidatePath(meetingPath(parsed.data.meetingId));
  revalidatePath("/meetings");
}

export async function addMeetingDriveLink(formData: FormData) {
  const parsed = z.object({
    meetingId: z.string().uuid(), title: z.string().trim().min(2).max(160),
    linkType: z.enum(["agenda", "minutes", "presentation", "folder", "document", "other"]),
    url: z.string().url().max(2000).refine((value) => {
      try { return ["drive.google.com", "docs.google.com"].includes(new URL(value).hostname); }
      catch { return false; }
    }, "Use a Google Drive or Google Docs link."),
    notes: z.string().trim().max(1000).default(""),
  }).safeParse({
    meetingId: formData.get("meetingId"), title: formData.get("title"),
    linkType: formData.get("linkType") || "document", url: formData.get("url"), notes: formData.get("notes") ?? "",
  });
  if (!parsed.success) throw new Error("Add a title and a valid Google Drive or Docs URL.");
  const { supabase, user } = await getMeetingClient();
  const { error } = await supabase.from("meeting_drive_links").insert({
    meeting_id: parsed.data.meetingId,
    title: parsed.data.title,
    link_type: parsed.data.linkType,
    url: parsed.data.url,
    notes: parsed.data.notes,
    added_by: user.id,
  });
  if (error) throw new Error("Google Drive link could not be saved.");
  revalidatePath(meetingPath(parsed.data.meetingId));
}

/* -------------------------------------------------------------------------- */
/* Server-side 5-by-5 Pagination & Search Action                              */
/* -------------------------------------------------------------------------- */

const MEETINGS_PAGE_SIZE = 5;

type MeetingAuditRecord = {
  meeting_id: string;
  organizational_unit_id: string;
  unit_name: string;
  unit_type: string;
  created_by: string | null;
  created_by_name: string | null;
  updated_by: string | null;
  updated_by_name: string | null;
  created_at: string;
  updated_at: string;
};

export type MeetingListItemDTO = {
  id: string;
  title: string;
  meeting_type: string;
  meeting_at: string;
  meeting_timezone: string;
  location: string;
  summary: string;
  organizational_unit_id: string;
  unit_name: string;
  created_by_name: string | null;
  updated_by: string | null;
  updated_by_name: string | null;
  created_at: string | null;
  updated_at: string | null;
  google_calendar_event_url: string | null;
  open_action_count: number;
  done_action_count: number;
};

export async function fetchMeetingsPage(params: {
  page: number;
  query: string;
  unitId?: string;
  meetingType?: string;
  period?: "all" | "upcoming" | "past";
}): Promise<{
  rows: MeetingListItemDTO[];
  total: number;
  page: number;
  pageSize: number;
}> {
  const page = Math.max(1, Math.floor(params.page || 1));
  const term = (params.query || "").trim().replaceAll(",", " ");
  const unitId = params.unitId && params.unitId !== "all" ? params.unitId : null;
  const meetingType = params.meetingType && params.meetingType !== "all" ? params.meetingType : null;
  const period = params.period ?? "all";
  const nowIso = new Date().toISOString();

  const { supabase } = await getMeetingClient();

  let dbQuery = supabase
    .from("committee_meetings")
    .select("id,title,meeting_type,meeting_at,meeting_timezone,location,summary,organizational_unit_id", { count: "exact" });

  if (unitId) dbQuery = dbQuery.eq("organizational_unit_id", unitId);
  if (meetingType) dbQuery = dbQuery.eq("meeting_type", meetingType);
  if (period === "upcoming") dbQuery = dbQuery.gte("meeting_at", nowIso);
  if (period === "past") dbQuery = dbQuery.lt("meeting_at", nowIso);
  if (term) {
    dbQuery = dbQuery.or(`title.ilike.%${term}%,summary.ilike.%${term}%,location.ilike.%${term}%,meeting_type.ilike.%${term}%`);
  }

  dbQuery = dbQuery
    .order("meeting_at", { ascending: period === "upcoming" })
    .order("id", { ascending: false });

  const from = (page - 1) * MEETINGS_PAGE_SIZE;
  const to = from + MEETINGS_PAGE_SIZE - 1;
  const { data: baseMeetings, count, error } = await dbQuery.range(from, to);

  if (error) {
    throw new Error("Could not load meeting reports.");
  }

  const fetched = baseMeetings ?? [];
  const meetingIds = fetched.map((m) => m.id);
  const unitIds = [...new Set(fetched.map((m) => m.organizational_unit_id))];

  const [calendarLinkResult, auditResult, actionResult, unitResult] = meetingIds.length
    ? await Promise.all([
        supabase.from("committee_meetings").select("id,google_calendar_event_url").in("id", meetingIds),
        supabase.rpc("get_committee_meeting_audit", { meeting_ids: meetingIds }),
        supabase.from("meeting_action_items").select("meeting_id,status").in("meeting_id", meetingIds),
        supabase.from("organizational_units").select("id,name").in("id", unitIds),
      ])
    : [
        { data: [], error: null },
        { data: [], error: null },
        { data: [], error: null },
        { data: [], error: null },
      ];

  const calendarLinks = new Map((calendarLinkResult.data ?? []).map((m) => [m.id, m.google_calendar_event_url]));
  const auditByMeetingId = new Map(((auditResult.data ?? []) as MeetingAuditRecord[]).map((r) => [r.meeting_id, r]));
  const unitNameById = new Map((unitResult.data ?? []).map((u) => [u.id, u.name]));
  const actionCounts = new Map<string, { open: number; done: number }>();

  for (const action of actionResult.data ?? []) {
    const counts = actionCounts.get(action.meeting_id) ?? { open: 0, done: 0 };
    if (action.status === "done") counts.done += 1;
    else counts.open += 1;
    actionCounts.set(action.meeting_id, counts);
  }

  const rows: MeetingListItemDTO[] = fetched.map((meeting) => ({
    ...meeting,
    unit_name: auditByMeetingId.get(meeting.id)?.unit_name ?? unitNameById.get(meeting.organizational_unit_id) ?? "Committee",
    created_by_name: auditByMeetingId.get(meeting.id)?.created_by_name ?? null,
    updated_by: auditByMeetingId.get(meeting.id)?.updated_by ?? null,
    updated_by_name: auditByMeetingId.get(meeting.id)?.updated_by_name ?? null,
    created_at: auditByMeetingId.get(meeting.id)?.created_at ?? null,
    updated_at: auditByMeetingId.get(meeting.id)?.updated_at ?? null,
    google_calendar_event_url: calendarLinks.get(meeting.id) ?? null,
    open_action_count: actionCounts.get(meeting.id)?.open ?? 0,
    done_action_count: actionCounts.get(meeting.id)?.done ?? 0,
  }));

  return {
    rows,
    total: count ?? rows.length,
    page,
    pageSize: MEETINGS_PAGE_SIZE,
  };
}
