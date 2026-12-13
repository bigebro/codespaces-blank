-- Brings into migrations the objects that were created on DEV outside migration files (found 2026-12-14 schema diff).
-- Additive and idempotent: new nullable-safe column with default, guarded constraint, guarded storage policies. No data changes.

-- 1. business_experiences.prediction_assessment (exists on dev, missing on live)
alter table public.business_experiences
  add column if not exists prediction_assessment text not null default 'unassessed';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'business_experiences_prediction_assessment_check'
      and conrelid = 'public.business_experiences'::regclass
  ) then
    alter table public.business_experiences
      add constraint business_experiences_prediction_assessment_check
      check (prediction_assessment = any (array['unassessed','prediction_matched','partially_matched','prediction_not_matched','inconclusive']));
  end if;
end $$;

-- 2. Storage policies for the private brand_assets bucket (exist on dev, missing on live).
-- Live already allows the same access through "Allow upload to receipts_evidence", so this does not widen live access.
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'Public Access Brand Assets') then
    create policy "Public Access Brand Assets" on storage.objects
      for select to anon, authenticated
      using (bucket_id = 'brand_assets');
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'Upload Brand Assets') then
    create policy "Upload Brand Assets" on storage.objects
      for insert to authenticated
      with check (bucket_id = 'brand_assets');
  end if;
end $$;
