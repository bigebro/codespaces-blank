// Шинэ түүхий эд үүсгэх: IngredientsPanel-ийн saveIngredientRow-той ижил payload ба schema fallback.
import { supabase } from "@/lib/supabase";
import { isMissingSchemaError } from "@/lib/countSchema";

export async function insertIngredient(payload: Record<string, unknown>): Promise<{ data: any | null; error: any | null }> {
  const inserted = await supabase.from("ingredients").insert([payload]).select().single();
  if (inserted.error && isMissingSchemaError(inserted.error)) {
    const { allow_rough_count: _ignored, ...basic } = payload as any;
    const retry = await supabase.from("ingredients").insert([basic]).select().single();
    return { data: retry.data, error: retry.error };
  }
  return { data: inserted.data, error: inserted.error };
}
