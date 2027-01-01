"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

const milestoneInput = z.object({
  unitId: z.string().uuid(),
  name: z.string().trim().min(3).max(180),
  description: z.string().trim().max(4000).default(""),
  dueOn: z.iso.date().optional(),
  weight: z.coerce.number().min(0.01).max(999.99),
});

function refreshMilestoneViews() {
  revalidatePath("/milestones");
  revalidatePath("/projects");
  revalidatePath("/departments");
  revalidatePath("/");
}

export async function createMilestone(formData: FormData) {
  const parsed = milestoneInput.safeParse({
    unitId: formData.get("unitId"), name: formData.get("name"),
    description: formData.get("description") ?? "", dueOn: formData.get("dueOn") || undefined,
    weight: formData.get("weight") || "1",
  });
  if (!parsed.success) throw new Error("Check the milestone fields and try again.");
  const supabase = await createClient();
  if (!supabase) throw new Error("Supabase is not configured.");
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Sign in is required.");
  const { data: unit } = await supabase.from("organizational_units").select("id,event_edition_id").eq("id", parsed.data.unitId).eq("is_active",true).maybeSingle();
  if (!unit) throw new Error("You do not have access to that committee.");
  const { error } = await supabase.from("milestones").insert({
    event_edition_id: unit.event_edition_id,
    organizational_unit_id: unit.id,
    name: parsed.data.name,
    description: parsed.data.description,
    due_on: parsed.data.dueOn || null,
    weight: parsed.data.weight,
  });
  if (error) throw new Error("Milestone could not be saved. Check committee management permission.");
  refreshMilestoneViews();
}

export async function toggleMilestone(formData: FormData) {
  const milestoneId = z.string().uuid().safeParse(formData.get("milestoneId"));
  if (!milestoneId.success) throw new Error("Invalid milestone.");
  const supabase = await createClient();
  if (!supabase) throw new Error("Supabase is not configured.");
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Sign in is required.");
  const { data: milestone } = await supabase.from("milestones").select("id,completed_at").eq("id", milestoneId.data).maybeSingle();
  if (!milestone) throw new Error("Milestone was not found.");
  const completedAt = milestone.completed_at ? null : new Date().toISOString();
  const { data: saved, error } = await supabase.from("milestones").update({ completed_at: completedAt }).eq("id", milestone.id).select("id").maybeSingle();
  if (error || !saved) throw new Error("Milestone could not be updated. Committee management permission may be required.");
  refreshMilestoneViews();
}

export async function deleteMilestone(formData: FormData) {
  const milestoneId = z.string().uuid().safeParse(formData.get("milestoneId"));
  if (!milestoneId.success) throw new Error("Invalid milestone ID.");
  const supabase = await createClient();
  if (!supabase) throw new Error("Supabase is not configured.");
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Sign in is required.");

  const { data: deleted, error } = await supabase
    .from("milestones")
    .delete()
    .eq("id", milestoneId.data)
    .select("id")
    .maybeSingle();

  if (error) {
    console.error("deleteMilestone error:", error);
    if (error.code === "42501") {
      throw new Error("Permission denied. Run the DELETE RLS policy SQL in Supabase.");
    }
    if (error.code === "23503") {
      throw new Error("Cannot delete this milestone because it is linked to other records.");
    }
    throw new Error(error.message || "Milestone could not be deleted.");
  }
  if (!deleted) {
    throw new Error("Milestone was not deleted. Check the DELETE RLS policy and GRANT DELETE on public.milestones.");
  }

  refreshMilestoneViews();
}
