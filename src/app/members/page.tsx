import Link from "next/link";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { ShieldCheck, Users } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { asRows } from "@/lib/supabase/relations";
import { AddMemberForm } from "./add-member-form";
import { CreateMemberAccountForm } from "./create-member-account-form";
import { RoleAssignmentForm } from "./role-assignment-form";
import { RoleRemovalList } from "./role-removal-list";
import { UnitRemovalList } from "./unit-removal-list";
import { MembershipRecordsTable } from "./membership-records-table";
import {
  fetchAssignedRolesPage,
  fetchAssignedUnitsPage,
  fetchMembershipRecordsPage,
} from "./actions";

export const instant = false;

type DirectoryRow = {
  event_edition_id: string;
  organizational_unit_id: string;
  user_id: string;
  full_name: string;
  is_active: boolean;
};
type RoleRecord = { id: string; event_edition_id: string; name: string; description: string; is_system_role: boolean; permissions: unknown };

function hasPermission(membership: { role_assignments?: unknown }, permission: string) {
  return asRows(membership.role_assignments as { roles?: unknown }[] | { roles?: unknown } | null)
    .some((assignment) => asRows(assignment.roles as { permissions?: unknown }[] | { permissions?: unknown } | null)
      .some((role) => Array.isArray(role.permissions) && role.permissions.includes(permission)));
}

export default async function MembersPage() {
  await io();
  const currentTimestamp = new Date().getTime();
  const supabase = await createClient();
  if (!supabase) redirect("/login");
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: ownMembershipRows, error: ownMembershipError } = await supabase.from("memberships")
    .select("id,event_edition_id,organizational_unit_id,user_id,is_active,ends_at,role_assignments(roles(name,permissions))")
    .eq("user_id", user.id).eq("is_active", true);
  const ownMemberships = (ownMembershipRows ?? []).filter((membership) => !membership.ends_at || new Date(membership.ends_at).getTime() > currentTimestamp);
  const eventIds = [...new Set(ownMemberships.map((membership) => membership.event_edition_id))];
  const noEvent = "00000000-0000-0000-0000-000000000000";
  const eventFilter = eventIds.length ? eventIds : [noEvent];

  const [eventResult, unitResult, roleResult, directoryResult, membershipCountResult, initialRolesPage, initialUnitsPage, initialRecordsPage] =
    await Promise.all([
      supabase.from("event_editions").select("id,name,year,is_archived").in("id", eventFilter),
      supabase.from("organizational_units").select("id,event_edition_id,parent_id,name,unit_type,is_active").in("event_edition_id", eventFilter).order("name"),
      supabase.from("roles").select("id,event_edition_id,name,description,is_system_role,permissions").in("event_edition_id", eventFilter).order("name"),
      supabase.rpc("get_member_directory", { search_text: null }),
      supabase.from("memberships").select("id,organizational_unit_id,is_active,ends_at", { count: "exact" }).in("event_edition_id", eventFilter),
      fetchAssignedRolesPage({ page: 1, query: "" }),
      fetchAssignedUnitsPage({ page: 1, query: "" }),
      fetchMembershipRecordsPage({ page: 1, query: "" }),
    ]);

  const events = eventResult.data ?? [];
  const units = unitResult.data ?? [];
  const roles = (roleResult.data ?? []) as RoleRecord[];
  const directory = (directoryResult.data ?? []) as DirectoryRow[];
  const allStatsRows = membershipCountResult.data ?? [];

  const unitById = new Map(units.map((unit) => [unit.id, unit]));
  const eventById = new Map(events.map((event) => [event.id, event]));
  const namesByMember = new Map(directory.map((member) => [`${member.organizational_unit_id}:${member.user_id}`, member.full_name]));

  const isCurrentlyActive = (membership: { is_active: boolean; ends_at: string | null }) =>
    membership.is_active && (!membership.ends_at || new Date(membership.ends_at).getTime() > currentTimestamp);

  const membershipHasPermission = (membership: (typeof ownMemberships)[number], permission: string) =>
    hasPermission(membership, permission);

  function hasUnitPermissionForMe(unitId: string, permission: string) {
    let current = unitById.get(unitId);
    while (current) {
      if (ownMemberships.some((membership) => membership.organizational_unit_id === current?.id
        && membershipHasPermission(membership, permission))) return true;
      current = current.parent_id ? unitById.get(current.parent_id) : undefined;
    }
    return false;
  }

  const executiveMemberships = ownMemberships.filter((membership) => unitById.get(membership.organizational_unit_id)?.unit_type === "executive"
    && eventById.get(membership.event_edition_id)?.is_archived === false);
  const eventMemberManagers = new Set(executiveMemberships.filter((membership) => membershipHasPermission(membership, "members.manage"))
    .map((membership) => membership.event_edition_id));
  const roleManagerEvents = new Set(executiveMemberships.filter((membership) => membershipHasPermission(membership, "roles.manage"))
    .map((membership) => membership.event_edition_id));
  const manageableUnits = units.filter((unit) => unit.is_active && eventById.get(unit.event_edition_id)?.is_archived === false
    && (eventMemberManagers.has(unit.event_edition_id) || hasUnitPermissionForMe(unit.id, "members.manage")));
  const manageableUnitIds = new Set(manageableUnits.map((unit) => unit.id));

  // Fetch only active memberships needed for the "Assign a role" dropdown
  const { data: activeMembershipOptions } = await supabase
    .from("memberships")
    .select("id,event_edition_id,organizational_unit_id,user_id,is_active,ends_at")
    .in("organizational_unit_id", manageableUnitIds.size ? [...manageableUnitIds] : [noEvent])
    .eq("is_active", true)
    .order("created_at", { ascending: false })
    .limit(500);

  const roleNamesByUnitType: Record<string, string[]> = {
    executive: ["Chairperson", "Vice Chairperson", "Executive Officer"],
    committee: ["Committee Head", "Assistant Committee Head", "Executive Committee Representative (ECR)", "Programme Head", "Programme Assistant Head", "Logistics Head", "Logistics Assistant Head", "Committee Member"],
    subcommittee: ["Subcommittee Lead", "Assistant Subcommittee Lead", "Subcommittee Member", "Committee Member"],
    faculty: ["Faculty Coordinator"],
    department: ["Department Coordinator"],
    departmental_oc: ["Departmental Coordinator", "Departmental OC Head", "Departmental OC Member"],
  };
  const unitManagerAssignable: Record<string, string[]> = {
    committee: ["Assistant Committee Head", "Executive Committee Representative (ECR)", "Programme Head", "Programme Assistant Head", "Logistics Head", "Logistics Assistant Head", "Committee Member"],
    subcommittee: ["Subcommittee Lead", "Assistant Subcommittee Lead", "Subcommittee Member"],
    departmental_oc: ["Departmental OC Member"],
  };
  function canAssignRole(unit: (typeof units)[number], role: RoleRecord) {
    if (!(roleNamesByUnitType[unit.unit_type] ?? []).includes(role.name)) return false;
    if (roleManagerEvents.has(unit.event_edition_id)) return true;
    if (!role.is_system_role || !hasUnitPermissionForMe(unit.id, "members.manage")) return false;
    if (unit.unit_type === "subcommittee" && role.name === "Subcommittee Lead") return hasUnitPermissionForMe(unit.id, "members.manage")
      && ownMemberships.some((membership) => membership.organizational_unit_id === unit.parent_id && membershipHasPermission(membership, "members.manage"));
    return (unitManagerAssignable[unit.unit_type] ?? []).includes(role.name);
  }

  const roleAssignmentOptions = (activeMembershipOptions ?? []).filter(isCurrentlyActive).flatMap((membership) => {
    const unit = unitById.get(membership.organizational_unit_id);
    if (!unit) return [];
    const availableRoles = roles.filter((role) => role.event_edition_id === membership.event_edition_id && canAssignRole(unit, role));
    if (!availableRoles.length) return [];
    const event = eventById.get(membership.event_edition_id);
    const eventLabel = event ? `${event.name} '${String(event.year).slice(-2)}` : "Event";
    return [{
      membershipId: membership.id,
      memberLabel: namesByMember.get(`${unit.id}:${membership.user_id}`) ?? `Account ${membership.user_id.slice(0, 8)}`,
      unitLabel: `${eventLabel} / ${unit.name}`,
      unitType: unit.unit_type,
      roles: availableRoles.map((role) => ({ id: role.id, name: role.name, description: role.description })),
    }];
  });

  const createAccountUnits = manageableUnits.map((unit) => {
    const event = eventById.get(unit.event_edition_id);
    const eventLabel = event ? `${event.name} '${String(event.year).slice(-2)}` : "Event";
    return {
      id: unit.id,
      name: `${eventLabel} / ${unit.name} (${unit.unit_type.replaceAll("_", " ")})`,
      roles: roles.filter((role) => role.event_edition_id === unit.event_edition_id && canAssignRole(unit, role))
        .map((role) => ({ id: role.id, name: role.name })),
    };
  });

  const totalMemberships = membershipCountResult.count ?? allStatsRows.length;
  const activeCount = allStatsRows.filter(isCurrentlyActive).length;
  const unitCount = new Set(allStatsRows.map((membership) => membership.organizational_unit_id)).size;

  return <main className="min-h-screen bg-[#f5f7f8] px-5 py-8 sm:px-8"><div className="mx-auto max-w-6xl">
    <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-sm text-slate-500">People &amp; structure / HR</p><h1 className="mt-1 text-2xl font-semibold">Membership management</h1><p className="mt-1 max-w-2xl text-sm text-slate-500">Add accounts to units, assign permitted roles, update membership terms, and keep a clear history when someone leaves.</p></div><Link href="/organization" className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700">View organization structure</Link></div>
    {(ownMembershipError || unitResult.error || roleResult.error) && <p role="status" className="mt-5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Membership data could not fully load. Check the membership and role migrations and your unit permissions.</p>}
    {directoryResult.error && <p role="status" className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Member names and search need the scoped member directory migration. Records are shown by account ID until that migration is applied.</p>}
    <section className="mt-6 grid gap-3 sm:grid-cols-3"><article className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-xs text-slate-500">Visible memberships</p><p className="mt-1 text-2xl font-semibold">{totalMemberships}</p></article><article className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-xs text-slate-500">Currently active</p><p className="mt-1 text-2xl font-semibold">{activeCount}</p></article><article className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-xs text-slate-500">Units represented</p><p className="mt-1 text-2xl font-semibold">{unitCount}</p></article></section>

    <div className="mt-5 grid gap-5 lg:grid-cols-2 lg:items-start">
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex items-center gap-2"><Users size={17} className="text-teal-800"/><h2 className="font-semibold">Create a new member account</h2></div>
        <p className="mt-1 text-xs leading-5 text-slate-500">Create accounts only in units within your hierarchy scope. Choose a role your position is authorized to assign.</p>
        {manageableUnits.length ? <div className="mt-3"><CreateMemberAccountForm units={createAccountUnits}/></div> : <p className="mt-3 rounded-lg bg-slate-50 p-3 text-sm leading-6 text-slate-500">You need the members.manage permission on an active unit to create accounts.</p>}
      </section>

      <div className="grid gap-5">
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center gap-2"><ShieldCheck size={17} className="text-teal-800"/><h2 className="font-semibold">Roles and access</h2></div>
          <p className="mt-1 text-xs leading-5 text-slate-500">Role choices are limited to the selected unit and your authority. Executive role managers can assign leadership roles; unit leads can assign roles allowed for their branch.</p>
          {roleAssignmentOptions.length ? <RoleAssignmentForm options={roleAssignmentOptions}/> : <p className="mt-3 rounded-lg bg-slate-50 p-3 text-xs text-slate-500">There are no role assignments available in your current scope.</p>}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center gap-2"><Users size={17} className="text-teal-800"/><h2 className="font-semibold">Add an existing account to another unit</h2></div>
          <p className="mt-1 text-xs leading-5 text-slate-500">Use this for people who already have an EXMO One login. Their account stays the same; this adds a unit membership.</p>
          {manageableUnits.length ? <div className="mt-3"><AddMemberForm units={manageableUnits.map((unit) => ({ id: unit.id, name: `${eventById.get(unit.event_edition_id)?.name ?? "Event"} '${String(eventById.get(unit.event_edition_id)?.year ?? "").slice(-2)} / ${unit.name} (${unit.unit_type.replaceAll("_", " ")})` }))}/></div> : null}
        </section>
      </div>
    </div>

    <div className="mt-5 grid gap-5 xl:grid-cols-2 xl:items-start">
      <RoleRemovalList
        initialRows={initialRolesPage.rows}
        initialTotal={initialRolesPage.total}
        pageSize={initialRolesPage.pageSize}
      />
      <UnitRemovalList
        initialRows={initialUnitsPage.rows}
        initialTotal={initialUnitsPage.total}
        pageSize={initialUnitsPage.pageSize}
      />
    </div>

    <MembershipRecordsTable
      initialRows={initialRecordsPage.rows}
      initialTotal={initialRecordsPage.total}
      pageSize={initialRecordsPage.pageSize}
    />
  </div></main>;
}
