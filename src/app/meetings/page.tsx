import Link from "next/link";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { asRows } from "@/lib/supabase/relations";
import { MeetingList, type MeetingUnitOption } from "./meeting-list";
import { CreateMeetingDialog } from "./create-meeting-dialog";
import { fetchMeetingsPage } from "./actions";

export const instant = false;

function hasPermission(membership: { role_assignments?: unknown }, permission: string) {
  return asRows(membership.role_assignments as { roles?: unknown }[] | { roles?: unknown } | null)
    .some((assignment) => asRows(assignment.roles as { permissions?: unknown }[] | { permissions?: unknown } | null)
      .some((role) => Array.isArray(role.permissions) && role.permissions.includes(permission)));
}

function isDescendantOf(unitId: string, managerIds: Set<string>, parentById: Map<string, string | null>) {
  const visited = new Set<string>();
  let current: string | null | undefined = unitId;
  while (current && !visited.has(current)) {
    if (managerIds.has(current)) return true;
    visited.add(current);
    current = parentById.get(current);
  }
  return false;
}

export default async function MeetingsPage() {
  await io();
  const supabase = await createClient();
  if (!supabase) redirect("/login");
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: memberships, error: membershipError } = await supabase.from("memberships")
    .select("id,event_edition_id,organizational_unit_id,user_id,is_active,ends_at,role_assignments(roles(name,permissions)),organizational_units(unit_type)")
    .eq("user_id", user.id).eq("is_active", true);
  const now = new Date().getTime();
  const nowIso = new Date(now).toISOString();
  const activeMemberships = (memberships ?? []).filter((membership) => !membership.ends_at || new Date(membership.ends_at).getTime() > now);
  const eventIds = [...new Set(activeMemberships.map((membership) => membership.event_edition_id))];
  const managerUnitIds = new Set(activeMemberships.filter((membership) => hasPermission(membership, "meetings.manage"))
    .map((membership) => membership.organizational_unit_id));
  const executiveManagerEventIds = new Set(activeMemberships.filter((membership) =>
    hasPermission(membership, "meetings.manage") && asRows(membership.organizational_units)
      .some((unit) => unit.unit_type === "executive")
  ).map((membership) => membership.event_edition_id));

  const [unitResult, initialMeetingsPage, upcomingCountResult, openActionsResult, calendarCheckResult] = await Promise.all([
    eventIds.length
      ? supabase.from("organizational_units").select("id,event_edition_id,name,unit_type,parent_id,is_active").in("event_edition_id", eventIds).eq("is_active", true).order("name")
      : Promise.resolve({ data: [], error: null }),
    fetchMeetingsPage({ page: 1, query: "" }),
    supabase.from("committee_meetings").select("id", { count: "exact", head: true }).gte("meeting_at", nowIso),
    supabase.from("meeting_action_items").select("id", { count: "exact", head: true }).neq("status", "done"),
    supabase.from("committee_meetings").select("google_calendar_event_url").limit(1),
  ]);

  const units = unitResult.data ?? [];
  const parentById = new Map(units.map((unit) => [unit.id, unit.parent_id]));
  const manageableUnits = units.filter((unit) => executiveManagerEventIds.has(unit.event_edition_id)
    || isDescendantOf(unit.id, managerUnitIds, parentById));

  const calendarLinksReady = !calendarCheckResult.error;
  const canManageMeetings = manageableUnits.length > 0;
  const unitOptions: MeetingUnitOption[] = units.map((unit) => ({
    id: unit.id,
    name: unit.name,
    unit_type: unit.unit_type,
  }));
  const createMeetingUnits = manageableUnits.map((unit) => ({ id: unit.id, name: unit.name, unit_type: unit.unit_type }));

  return <main className="min-h-screen bg-[#f5f7f8] px-5 py-8 sm:px-8">
    <div className="mx-auto max-w-6xl">
      <Link href="/" className="text-sm text-teal-800">← Dashboard</Link>
      <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
        <div><p className="text-sm text-slate-500">Coordination / Committees</p><h1 className="mt-1 text-2xl font-semibold">Meetings &amp; reports</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">Keep summaries, decisions, owners, and due dates together so every committee can follow through.</p></div>
        {canManageMeetings && <CreateMeetingDialog units={createMeetingUnits} calendarLinksReady={calendarLinksReady}/>}
      </div>

      {(membershipError || unitResult.error) && <div role="status" className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Your committee scope could not load. Check that your active membership and meeting permissions are set up.</div>}
      {(!calendarLinksReady || openActionsResult.error) && <div role="status" className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Some meeting report features are not available yet. Apply the latest meeting audit and Google Workspace migrations in Supabase.</div>}
      <div className="mt-6">
        <MeetingList
          initialMeetings={initialMeetingsPage.rows}
          initialTotal={initialMeetingsPage.total}
          pageSize={initialMeetingsPage.pageSize}
          unitOptions={unitOptions}
          totalUpcoming={upcomingCountResult.count ?? 0}
          totalOpenActions={openActionsResult.count ?? 0}
        />
      </div>
    </div>
  </main>;
}
