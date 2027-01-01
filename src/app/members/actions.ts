"use server";

import { revalidatePath } from "next/cache";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { asRows } from "@/lib/supabase/relations";

async function getMembershipClient() {
  const supabase = await createClient();
  if (!supabase) throw new Error("Supabase is not configured.");
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Sign in is required.");
  return { supabase, user };
}

function revalidateMembershipViews() {
  for (const path of ["/members", "/organization", "/departments", "/"]) revalidatePath(path);
}

export async function addMember(formData: FormData) {
  const input = z.object({
    unitId: z.string().uuid(),
    email: z.string().trim().email().max(320),
    title: z.string().trim().max(120).default(""),
  }).safeParse({
    unitId: formData.get("unitId"),
    email: formData.get("email"),
    title: formData.get("title") ?? "",
  });
  if (!input.success) throw new Error("Enter the existing EXMO account email, position title, and unit.");
  const { supabase } = await getMembershipClient();
  const { error } = await supabase.rpc("add_member_by_email", {
    target_unit: input.data.unitId,
    target_email: input.data.email,
    target_title: input.data.title || null,
  });
  if (error?.code === "PGRST202") throw new Error("The member assignment migration is missing from Supabase.");
  if (error?.code === "42501") throw new Error("You do not have permission to add members to this unit.");
  if (error?.code === "P0002") throw new Error("No confirmed active EXMO account uses that email, or the unit is unavailable.");
  if (error?.code === "23505") throw new Error("This account already has a membership in that unit.");
  if (error) throw new Error("Membership was not added. Check the email and your unit permission, then try again.");
  revalidateMembershipViews();
}

function membershipFailure(error: { code?: string; message?: string } | null) {
  if (error?.code === "42501") return "You do not have permission to add this member or assign this role in that unit.";
  if (error?.code === "P0002") return "The unit is unavailable, or no confirmed account uses that email.";
  if (error?.code === "23505") return "This account already has a membership in that unit.";
  if (error?.code === "PGRST202") return "The membership provisioning migration is missing from Supabase.";
  return "Membership was not added. Check the unit and your permissions, then try again.";
}

export async function createMemberAccount(formData: FormData) {
  const input = z.object({
    fullName: z.string().trim().min(2).max(160),
    email: z.string().trim().email().max(320).transform((email) => email.toLowerCase()),
    unitId: z.string().uuid(),
    title: z.string().trim().max(120).default(""),
    roleSelection: z.string().default(""),
  }).safeParse({
    fullName: formData.get("fullName"),
    email: formData.get("email"),
    unitId: formData.get("unitId"),
    title: formData.get("title") ?? "",
    roleSelection: formData.get("roleSelection") ?? "",
  });
  if (!input.success) throw new Error("Check the member name, email, unit, role, and title.");

  const { supabase, user: actor } = await getMembershipClient();
  const { data: canManage, error: scopeError } = await supabase.rpc("can_manage_member_unit", { target_unit: input.data.unitId });
  if (scopeError?.code === "PGRST202") throw new Error("The account provisioning migration is missing from Supabase.");
  if (scopeError || canManage !== true) throw new Error("You can create accounts only for your unit and its managed descendants.");

  let roleId: string | null = null;
  if (input.data.roleSelection) {
    const [selectedUnitId, selectedRoleId, ...extra] = input.data.roleSelection.split(":");
    if (extra.length || selectedUnitId !== input.data.unitId || !z.string().uuid().safeParse(selectedRoleId).success) {
      throw new Error("Choose a role that is available for the selected unit.");
    }
    roleId = selectedRoleId;
  }

  const admin = createAdminClient();
  const temporaryPassword = `Exmo!7${randomBytes(32).toString("base64url")}`;
  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email: input.data.email,
    password: temporaryPassword,
    email_confirm: true,
    user_metadata: { full_name: input.data.fullName },
    app_metadata: { must_change_password: true, exmo_provisioned: true },
  });
  if (createError || !created.user) {
    if (createError?.code === "email_exists" || createError?.status === 422) {
      throw new Error("An account already uses this email. Use the add-existing-account form instead.");
    }
    throw new Error("The account could not be created. Check the Supabase server key and Auth settings.");
  }

  try {
    const { data: membershipId, error: membershipError } = await supabase.rpc("add_member_by_email", {
      target_unit: input.data.unitId,
      target_email: input.data.email,
      target_title: input.data.title || null,
    });
    if (membershipError) throw new Error(membershipFailure(membershipError));

    if (roleId) {
      if (!membershipId) throw new Error("Membership was not returned by Supabase. The account will be removed for safety.");
      const { error: roleError } = await supabase.from("role_assignments").insert({
        membership_id: membershipId,
        role_id: roleId,
        assigned_by: actor.id,
      });
      if (roleError) throw new Error(membershipFailure(roleError));
    }
  } catch (error) {
    const { error: cleanupError } = await admin.auth.admin.deleteUser(created.user.id);
    if (cleanupError) {
      throw new Error("Account creation reached Supabase, but membership setup failed and automatic cleanup did not finish. Ask the EXMO administrator to remove the unassigned account.");
    }
    throw error instanceof Error ? error : new Error("Membership setup failed; the new account was removed.");
  }

  revalidateMembershipViews();
  return {
    kind: "success" as const,
    message: "Account and membership created. Share this temporary password privately; it will not be emailed.",
    email: input.data.email,
    temporaryPassword,
  };
}

export async function assignRole(formData: FormData) {
  const input = z.object({ membershipId: z.string().uuid(), roleId: z.string().uuid() }).safeParse({
    membershipId: formData.get("membershipId"), roleId: formData.get("roleId"),
  });
  if (!input.success) throw new Error("Choose a membership and an available role.");
  const { supabase, user } = await getMembershipClient();
  const { error } = await supabase.from("role_assignments").insert({
    membership_id: input.data.membershipId,
    role_id: input.data.roleId,
    assigned_by: user.id,
  });
  if (error?.code === "42501") throw new Error("This role is outside your authority or does not match the selected unit.");
  if (error?.code === "23505") throw new Error("This membership already has that role.");
  if (error) throw new Error("Role was not assigned. Check membership and role permissions, then try again.");
  revalidateMembershipViews();
}

export async function removeRole(formData: FormData) {
  const input = z.object({ membershipId: z.string().uuid(), roleId: z.string().uuid() }).safeParse({
    membershipId: formData.get("membershipId"), roleId: formData.get("roleId"),
  });
  if (!input.success) throw new Error("Choose a valid membership role to remove.");
  const { supabase } = await getMembershipClient();
  const { data, error } = await supabase.from("role_assignments").delete()
    .eq("membership_id", input.data.membershipId).eq("role_id", input.data.roleId)
    .select("membership_id").maybeSingle();
  if (error?.code === "42501") throw new Error("You do not have permission to remove this role.");
  if (error) throw new Error("Role could not be removed. Check the role management migration status.");
  if (!data) throw new Error("Role was not removed. It may already be gone or outside your unit scope.");
  revalidateMembershipViews();
}

export async function removeMembership(formData: FormData) {
  const input = z.object({ membershipId: z.string().uuid() }).safeParse({
    membershipId: formData.get("membershipId"),
  });
  if (!input.success) throw new Error("Choose a valid unit membership to remove.");
  const { supabase } = await getMembershipClient();
  const { data, error } = await supabase
    .from("memberships")
    .delete()
    .eq("id", input.data.membershipId)
    .select("id")
    .maybeSingle();

  if (error?.code === "42501") throw new Error("You do not have permission to remove this person from the unit.");
  if (error?.code === "23503") throw new Error("Cannot delete this membership because it is linked to existing tasks, meetings, or records. Set it to Inactive instead.");
  if (error) throw new Error("Membership could not be removed. Check your permissions and try again.");
  if (!data) throw new Error("Membership was not found or is outside your unit scope.");
  revalidateMembershipViews();
}

export async function updateMembership(formData: FormData) {
  const input = z.object({
    membershipId: z.string().uuid(),
    title: z.string().trim().max(120).default(""),
    isActive: z.enum(["true", "false"]),
    endsOn: z.union([z.iso.date(), z.literal("")]).default(""),
  }).safeParse({
    membershipId: formData.get("membershipId"),
    title: formData.get("title") ?? "",
    isActive: formData.get("isActive"),
    endsOn: formData.get("endsOn") ?? "",
  });
  if (!input.success) throw new Error("Check the membership title, status, and end date.");
  const { supabase } = await getMembershipClient();
  const { data: existing, error: lookupError } = await supabase.from("memberships")
    .select("id,starts_at").eq("id", input.data.membershipId).maybeSingle();
  if (lookupError || !existing) throw new Error("Membership not found or outside your management scope.");
  const endsAt = input.data.endsOn ? new Date(`${input.data.endsOn}T23:59:59.999Z`) : null;
  if (endsAt && (Number.isNaN(endsAt.getTime()) || endsAt.getTime() <= new Date(existing.starts_at).getTime())) {
    throw new Error("The end date must be after the membership start date.");
  }
  const { data, error } = await supabase.from("memberships").update({
    title: input.data.title || null,
    is_active: input.data.isActive === "true",
    ends_at: endsAt?.toISOString() ?? null,
  }).eq("id", input.data.membershipId).select("id").maybeSingle();
  if (error?.code === "42501") throw new Error("You do not have permission to update this membership.");
  if (error || !data) throw new Error("Membership changes were not saved. Check that you manage this unit.");
  revalidateMembershipViews();
}

/* -------------------------------------------------------------------------- */
/* Server-side 5-by-5 Pagination & Search Actions                             */
/* -------------------------------------------------------------------------- */

const PAGE_SIZE = 5;

const ROLE_NAMES_BY_UNIT_TYPE: Record<string, string[]> = {
  executive: ["Chairperson", "Vice Chairperson", "Executive Officer"],
  committee: ["Committee Head", "Assistant Committee Head", "Executive Committee Representative (ECR)", "Programme Head", "Programme Assistant Head", "Logistics Head", "Logistics Assistant Head", "Committee Member"],
  subcommittee: ["Subcommittee Lead", "Assistant Subcommittee Lead", "Subcommittee Member", "Committee Member"],
  faculty: ["Faculty Coordinator"],
  department: ["Department Coordinator"],
  departmental_oc: ["Departmental Coordinator", "Departmental OC Head", "Departmental OC Member"],
};

const UNIT_MANAGER_ASSIGNABLE: Record<string, string[]> = {
  committee: ["Assistant Committee Head", "Executive Committee Representative (ECR)", "Programme Head", "Programme Assistant Head", "Logistics Head", "Logistics Assistant Head", "Committee Member"],
  subcommittee: ["Subcommittee Lead", "Assistant Subcommittee Lead", "Subcommittee Member"],
  departmental_oc: ["Departmental OC Member"],
};

type RoleRecord = {
  id: string;
  event_edition_id: string;
  name: string;
  description: string;
  is_system_role: boolean;
  permissions: unknown;
};

type DirectoryRow = {
  event_edition_id: string;
  organizational_unit_id: string;
  user_id: string;
  full_name: string;
  is_active: boolean;
};

function hasPermission(membership: { role_assignments?: unknown }, permission: string) {
  return asRows(membership.role_assignments as { roles?: unknown }[] | { roles?: unknown } | null)
    .some((assignment) =>
      asRows(assignment.roles as { permissions?: unknown }[] | { permissions?: unknown } | null)
        .some((role) => Array.isArray(role.permissions) && role.permissions.includes(permission))
    );
}

async function getMemberTableScope() {
  const { supabase, user } = await getMembershipClient();
  const currentTimestamp = Date.now();

  const { data: ownMembershipRows } = await supabase
    .from("memberships")
    .select("id,event_edition_id,organizational_unit_id,user_id,is_active,ends_at,role_assignments(roles(name,permissions))")
    .eq("user_id", user.id)
    .eq("is_active", true);

  const ownMemberships = (ownMembershipRows ?? []).filter(
    (membership) => !membership.ends_at || new Date(membership.ends_at).getTime() > currentTimestamp
  );
  const eventIds = [...new Set(ownMemberships.map((membership) => membership.event_edition_id))];
  const eventFilter = eventIds.length ? eventIds : ["00000000-0000-0000-0000-000000000000"];

  const [eventResult, unitResult, roleResult, directoryResult] = await Promise.all([
    supabase.from("event_editions").select("id,name,year,is_archived").in("id", eventFilter),
    supabase.from("organizational_units").select("id,event_edition_id,parent_id,name,unit_type,is_active").in("event_edition_id", eventFilter).order("name"),
    supabase.from("roles").select("id,event_edition_id,name,description,is_system_role,permissions").in("event_edition_id", eventFilter).order("name"),
    supabase.rpc("get_member_directory", { search_text: null }),
  ]);

  const events = eventResult.data ?? [];
  const units = unitResult.data ?? [];
  const roles = (roleResult.data ?? []) as RoleRecord[];
  const directory = (directoryResult.data ?? []) as DirectoryRow[];

  const unitById = new Map(units.map((unit) => [unit.id, unit]));
  const eventById = new Map(events.map((event) => [event.id, event]));
  const roleById = new Map(roles.map((role) => [role.id, role]));
  const namesByMember = new Map(
    directory.map((member) => [`${member.organizational_unit_id}:${member.user_id}`, member.full_name])
  );

  function hasUnitPermissionForMe(unitId: string, permission: string) {
    let current = unitById.get(unitId);
    while (current) {
      if (ownMemberships.some((m) => m.organizational_unit_id === current?.id && hasPermission(m, permission))) {
        return true;
      }
      current = current.parent_id ? unitById.get(current.parent_id) : undefined;
    }
    return false;
  }

  const executiveMemberships = ownMemberships.filter(
    (membership) =>
      unitById.get(membership.organizational_unit_id)?.unit_type === "executive" &&
      eventById.get(membership.event_edition_id)?.is_archived === false
  );
  const eventMemberManagers = new Set(
    executiveMemberships.filter((m) => hasPermission(m, "members.manage")).map((m) => m.event_edition_id)
  );
  const roleManagerEvents = new Set(
    executiveMemberships.filter((m) => hasPermission(m, "roles.manage")).map((m) => m.event_edition_id)
  );

  const manageableUnits = units.filter(
    (unit) =>
      unit.is_active &&
      eventById.get(unit.event_edition_id)?.is_archived === false &&
      (eventMemberManagers.has(unit.event_edition_id) || hasUnitPermissionForMe(unit.id, "members.manage"))
  );
  const manageableUnitIds = new Set(manageableUnits.map((unit) => unit.id));

  function canAssignRole(unit: (typeof units)[number], role: RoleRecord) {
    if (!(ROLE_NAMES_BY_UNIT_TYPE[unit.unit_type] ?? []).includes(role.name)) return false;
    if (roleManagerEvents.has(unit.event_edition_id)) return true;
    if (!role.is_system_role || !hasUnitPermissionForMe(unit.id, "members.manage")) return false;
    if (unit.unit_type === "subcommittee" && role.name === "Subcommittee Lead") {
      return (
        hasUnitPermissionForMe(unit.id, "members.manage") &&
        ownMemberships.some(
          (m) => m.organizational_unit_id === unit.parent_id && hasPermission(m, "members.manage")
        )
      );
    }
    return (UNIT_MANAGER_ASSIGNABLE[unit.unit_type] ?? []).includes(role.name);
  }

  const isCurrentlyActive = (m: { is_active: boolean; ends_at: string | null }) =>
    m.is_active && (!m.ends_at || new Date(m.ends_at).getTime() > currentTimestamp);

  function canRemoveRole(
    membership: { event_edition_id: string; is_active: boolean; ends_at: string | null },
    unit: (typeof units)[number],
    role: RoleRecord
  ) {
    if (!(ROLE_NAMES_BY_UNIT_TYPE[unit.unit_type] ?? []).includes(role.name)) return false;
    if (roleManagerEvents.has(membership.event_edition_id)) return true;
    return isCurrentlyActive(membership) && canAssignRole(unit, role);
  }

  return {
    supabase,
    eventFilter,
    unitById,
    eventById,
    roleById,
    namesByMember,
    manageableUnitIds,
    isCurrentlyActive,
    canRemoveRole,
  };
}

export type RoleRowDTO = {
  key: string;
  membershipId: string;
  memberLabel: string;
  unitLabel: string;
  roleId: string;
  roleName: string;
};

export async function fetchAssignedRolesPage(params: { page: number; query: string }): Promise<{
  rows: RoleRowDTO[];
  total: number;
  page: number;
  pageSize: number;
}> {
  const page = Math.max(1, Math.floor(params.page || 1));
  const term = (params.query || "").trim().toLowerCase();
  const scope = await getMemberTableScope();
  const manageableIds = [...scope.manageableUnitIds];

  if (!manageableIds.length) {
    return { rows: [], total: 0, page: 1, pageSize: PAGE_SIZE };
  }

  // If no search query, fetch strictly the requested 5 rows with .range()
  if (!term) {
    const from = (page - 1) * PAGE_SIZE;
    const to = from + PAGE_SIZE - 1;

    const { data, count, error } = await scope.supabase
      .from("role_assignments")
      .select(
        "membership_id,role_id,memberships!inner(id,event_edition_id,organizational_unit_id,user_id,is_active,ends_at),roles(id,name)",
        { count: "exact" }
      )
      .in("memberships.organizational_unit_id", manageableIds)
      .order("created_at", { ascending: false })
      .range(from, to);

    if (error) {
      throw new Error("Could not load assigned roles.");
    }

    const rows: RoleRowDTO[] = (data ?? []).flatMap((item) => {
      const m = asRows(item.memberships as unknown as Record<string, unknown>)[0] as
        | { id: string; event_edition_id: string; organizational_unit_id: string; user_id: string; is_active: boolean; ends_at: string | null }
        | undefined;
      if (!m) return [];
      const unit = scope.unitById.get(m.organizational_unit_id);
      const role = scope.roleById.get(item.role_id);
      if (!unit || !role || !scope.canRemoveRole(m, unit, role)) return [];
      return [
        {
          key: `${item.membership_id}:${item.role_id}`,
          membershipId: item.membership_id,
          memberLabel: scope.namesByMember.get(`${unit.id}:${m.user_id}`) ?? `Account ${m.user_id.slice(0, 8)}`,
          unitLabel: unit.name,
          roleId: role.id,
          roleName: role.name,
        },
      ];
    });

    return { rows, total: count ?? rows.length, page, pageSize: PAGE_SIZE };
  }

  // When searching, search across all records in scope on the server, then slice the requested 5 rows
  const { data, error } = await scope.supabase
    .from("role_assignments")
    .select(
      "membership_id,role_id,memberships!inner(id,event_edition_id,organizational_unit_id,user_id,is_active,ends_at),roles(id,name)"
    )
    .in("memberships.organizational_unit_id", manageableIds)
    .order("created_at", { ascending: false });

  if (error) throw new Error("Could not search assigned roles.");

  const matches: RoleRowDTO[] = (data ?? []).flatMap((item) => {
    const m = asRows(item.memberships as unknown as Record<string, unknown>)[0] as
      | { id: string; event_edition_id: string; organizational_unit_id: string; user_id: string; is_active: boolean; ends_at: string | null }
      | undefined;
    if (!m) return [];
    const unit = scope.unitById.get(m.organizational_unit_id);
    const role = scope.roleById.get(item.role_id);
    if (!unit || !role || !scope.canRemoveRole(m, unit, role)) return [];
    const memberLabel = scope.namesByMember.get(`${unit.id}:${m.user_id}`) ?? `Account ${m.user_id.slice(0, 8)}`;
    const matched =
      memberLabel.toLowerCase().includes(term) ||
      unit.name.toLowerCase().includes(term) ||
      role.name.toLowerCase().includes(term);
    if (!matched) return [];
    return [
      {
        key: `${item.membership_id}:${item.role_id}`,
        membershipId: item.membership_id,
        memberLabel,
        unitLabel: unit.name,
        roleId: role.id,
        roleName: role.name,
      },
    ];
  });

  const from = (page - 1) * PAGE_SIZE;
  return {
    rows: matches.slice(from, from + PAGE_SIZE),
    total: matches.length,
    page,
    pageSize: PAGE_SIZE,
  };
}

export type UnitRowDTO = {
  membershipId: string;
  memberLabel: string;
  unitLabel: string;
  eventLabel: string;
  isActive: boolean;
};

export async function fetchAssignedUnitsPage(params: { page: number; query: string }): Promise<{
  rows: UnitRowDTO[];
  total: number;
  page: number;
  pageSize: number;
}> {
  const page = Math.max(1, Math.floor(params.page || 1));
  const term = (params.query || "").trim().toLowerCase();
  const scope = await getMemberTableScope();
  const manageableIds = [...scope.manageableUnitIds];

  if (!manageableIds.length) {
    return { rows: [], total: 0, page: 1, pageSize: PAGE_SIZE };
  }

  // No search term: query strictly 5 rows using .range()
  if (!term) {
    const from = (page - 1) * PAGE_SIZE;
    const to = from + PAGE_SIZE - 1;

    const { data, count, error } = await scope.supabase
      .from("memberships")
      .select("id,event_edition_id,organizational_unit_id,user_id,is_active,ends_at", { count: "exact" })
      .in("organizational_unit_id", manageableIds)
      .order("created_at", { ascending: false })
      .range(from, to);

    if (error) throw new Error("Could not load assigned units.");

    const rows: UnitRowDTO[] = (data ?? []).flatMap((m) => {
      const unit = scope.unitById.get(m.organizational_unit_id);
      if (!unit) return [];
      const event = scope.eventById.get(m.event_edition_id);
      const eventLabel = event ? `${event.name} '${String(event.year).slice(-2)}` : "Event";
      return [
        {
          membershipId: m.id,
          memberLabel: scope.namesByMember.get(`${unit.id}:${m.user_id}`) ?? `Account ${m.user_id.slice(0, 8)}`,
          unitLabel: unit.name,
          eventLabel,
          isActive: scope.isCurrentlyActive(m),
        },
      ];
    });

    return { rows, total: count ?? rows.length, page, pageSize: PAGE_SIZE };
  }

  // With search term: search across all records in scope on the server, then slice the 5 requested rows
  const { data, error } = await scope.supabase
    .from("memberships")
    .select("id,event_edition_id,organizational_unit_id,user_id,is_active,ends_at")
    .in("organizational_unit_id", manageableIds)
    .order("created_at", { ascending: false });

  if (error) throw new Error("Could not search assigned units.");

  const matches: UnitRowDTO[] = (data ?? []).flatMap((m) => {
    const unit = scope.unitById.get(m.organizational_unit_id);
    if (!unit) return [];
    const event = scope.eventById.get(m.event_edition_id);
    const eventLabel = event ? `${event.name} '${String(event.year).slice(-2)}` : "Event";
    const memberLabel = scope.namesByMember.get(`${unit.id}:${m.user_id}`) ?? `Account ${m.user_id.slice(0, 8)}`;
    const matched =
      memberLabel.toLowerCase().includes(term) ||
      unit.name.toLowerCase().includes(term) ||
      eventLabel.toLowerCase().includes(term);
    if (!matched) return [];
    return [
      {
        membershipId: m.id,
        memberLabel,
        unitLabel: unit.name,
        eventLabel,
        isActive: scope.isCurrentlyActive(m),
      },
    ];
  });

  const from = (page - 1) * PAGE_SIZE;
  return {
    rows: matches.slice(from, from + PAGE_SIZE),
    total: matches.length,
    page,
    pageSize: PAGE_SIZE,
  };
}

export type MembershipRecordDTO = {
  id: string;
  memberLabel: string;
  title: string | null;
  unitLabel: string;
  eventLabel: string;
  roles: string[];
  isActive: boolean;
  isActiveRaw: boolean;
  startsAt: string;
  endsAt: string | null;
  canManage: boolean;
};

export async function fetchMembershipRecordsPage(params: { page: number; query: string }): Promise<{
  rows: MembershipRecordDTO[];
  total: number;
  page: number;
  pageSize: number;
}> {
  const page = Math.max(1, Math.floor(params.page || 1));
  const term = (params.query || "").trim().toLowerCase();
  const scope = await getMemberTableScope();

  // No search term: query strictly 5 rows using .range()
  if (!term) {
    const from = (page - 1) * PAGE_SIZE;
    const to = from + PAGE_SIZE - 1;

    const { data, count, error } = await scope.supabase
      .from("memberships")
      .select(
        "id,event_edition_id,organizational_unit_id,user_id,title,is_active,starts_at,ends_at,role_assignments(role_id,roles(id,name,permissions))",
        { count: "exact" }
      )
      .in("event_edition_id", scope.eventFilter)
      .order("created_at", { ascending: false })
      .range(from, to);

    if (error) throw new Error("Could not load membership records.");

    const rows: MembershipRecordDTO[] = (data ?? []).map((m) => {
      const unit = scope.unitById.get(m.organizational_unit_id);
      const event = scope.eventById.get(m.event_edition_id);
      const roleNames = asRows(m.role_assignments)
        .map((assignment) => asRows(assignment.roles)[0]?.name)
        .filter((name): name is string => Boolean(name));

      return {
        id: m.id,
        memberLabel: scope.namesByMember.get(`${m.organizational_unit_id}:${m.user_id}`) ?? `Account ${m.user_id.slice(0, 8)}`,
        title: m.title,
        unitLabel: unit?.name ?? "Unit unavailable",
        eventLabel: `${event?.name ?? "Event"} ${event?.year ?? ""}`.trim(),
        roles: roleNames,
        isActive: scope.isCurrentlyActive(m),
        isActiveRaw: m.is_active,
        startsAt: m.starts_at,
        endsAt: m.ends_at,
        canManage: scope.manageableUnitIds.has(m.organizational_unit_id),
      };
    });

    return { rows, total: count ?? rows.length, page, pageSize: PAGE_SIZE };
  }

  // With search term: search across all records on the server, then slice the 5 requested rows
  const { data, error } = await scope.supabase
    .from("memberships")
    .select(
      "id,event_edition_id,organizational_unit_id,user_id,title,is_active,starts_at,ends_at,role_assignments(role_id,roles(id,name,permissions))"
    )
    .in("event_edition_id", scope.eventFilter)
    .order("created_at", { ascending: false });

  if (error) throw new Error("Could not search membership records.");

  const matches: MembershipRecordDTO[] = (data ?? []).flatMap((m) => {
    const unit = scope.unitById.get(m.organizational_unit_id);
    const event = scope.eventById.get(m.event_edition_id);
    const memberLabel = scope.namesByMember.get(`${m.organizational_unit_id}:${m.user_id}`) ?? `Account ${m.user_id.slice(0, 8)}`;
    const unitLabel = unit?.name ?? "Unit unavailable";
    const eventLabel = `${event?.name ?? "Event"} ${event?.year ?? ""}`.trim();
    const roleNames = asRows(m.role_assignments)
      .map((assignment) => asRows(assignment.roles)[0]?.name)
      .filter((name): name is string => Boolean(name));

    const matched =
      memberLabel.toLowerCase().includes(term) ||
      (m.title ?? "").toLowerCase().includes(term) ||
      unitLabel.toLowerCase().includes(term) ||
      eventLabel.toLowerCase().includes(term) ||
      roleNames.some((r) => r.toLowerCase().includes(term));

    if (!matched) return [];

    return [
      {
        id: m.id,
        memberLabel,
        title: m.title,
        unitLabel,
        eventLabel,
        roles: roleNames,
        isActive: scope.isCurrentlyActive(m),
        isActiveRaw: m.is_active,
        startsAt: m.starts_at,
        endsAt: m.ends_at,
        canManage: scope.manageableUnitIds.has(m.organizational_unit_id),
      },
    ];
  });

  const from = (page - 1) * PAGE_SIZE;
  return {
    rows: matches.slice(from, from + PAGE_SIZE),
    total: matches.length,
    page,
    pageSize: PAGE_SIZE,
  };
}
