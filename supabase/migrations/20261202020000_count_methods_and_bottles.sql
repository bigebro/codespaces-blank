-- Additive only. Apply on the dev project after Bilguun approves.
-- Never apply to the live project fcpwvualdbuakrwmqgmg.

ALTER TABLE public.ingredients
  ADD COLUMN IF NOT EXISTS bottle_count_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS density_g_per_ml numeric,
  ADD COLUMN IF NOT EXISTS allow_rough_count boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.ingredient_bottle_sizes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id text NOT NULL,
  ingredient_id uuid NOT NULL REFERENCES public.ingredients(id) ON DELETE CASCADE,
  label text NOT NULL,
  full_ml numeric NOT NULL CHECK (full_ml > 0),
  empty_weight_g numeric NOT NULL CHECK (empty_weight_g > 0),
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  UNIQUE (ingredient_id, label)
);

CREATE INDEX IF NOT EXISTS idx_ingredient_bottle_sizes_client
  ON public.ingredient_bottle_sizes (client_id);
CREATE INDEX IF NOT EXISTS idx_ingredient_bottle_sizes_ingredient
  ON public.ingredient_bottle_sizes (ingredient_id);

ALTER TABLE public.ingredient_bottle_sizes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Tenant isolate ingredient_bottle_sizes" ON public.ingredient_bottle_sizes;
CREATE POLICY "Tenant isolate ingredient_bottle_sizes"
ON public.ingredient_bottle_sizes FOR ALL TO authenticated
USING (client_id = public.get_current_client_id())
WITH CHECK (client_id = public.get_current_client_id());

GRANT ALL ON TABLE public.ingredient_bottle_sizes TO authenticated;
GRANT ALL ON TABLE public.ingredient_bottle_sizes TO service_role;

ALTER TABLE public.inventory_logs
  ADD COLUMN IF NOT EXISTS count_method text,
  ADD COLUMN IF NOT EXISTS count_detail jsonb NOT NULL DEFAULT '{}'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'inventory_logs_count_method_check'
  ) THEN
    ALTER TABLE public.inventory_logs
      ADD CONSTRAINT inventory_logs_count_method_check
      CHECK (count_method IS NULL OR count_method IN ('exact', 'rough', 'bottle'));
  END IF;
END $$;
