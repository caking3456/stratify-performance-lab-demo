-- Ownership relationships are enforced by composite foreign keys; RLS checks the caller.
alter policy "Users manage their own movement passport" on public.movement_passports
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
alter policy "Users manage their own assessments" on public.assessments
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id and not is_official);
alter policy "Users manage rep metrics for their own assessments" on public.rep_metrics
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create index if not exists rep_metrics_assessment_owner_idx on public.rep_metrics(assessment_id,user_id);