-- Stratify Movement Passport foundation
-- Stores user-owned assessment summaries and rep-level metrics.
-- Raw video and frame-by-frame pose landmarks are intentionally excluded.

create table if not exists public.movement_passports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  display_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);

create table if not exists public.assessments (
  id uuid primary key default gen_random_uuid(),
  passport_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  exercise_id text not null,
  exercise_name text not null,
  exercise_variant text,
  source_mode text not null check (source_mode in ('video_analysis', 'pose_import', 'simulation')),
  is_official boolean not null default false,
  status text not null default 'complete' check (status in ('complete', 'incomplete', 'review_required')),
  assessed_at timestamptz not null default now(),
  assessment_engine_version text not null,
  kpi_methodology_version text not null,
  summary jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint assessment_identity unique (id, user_id),
  foreign key (passport_id, user_id) references public.movement_passports(id, user_id) on delete cascade,
  check (jsonb_typeof(summary) = 'object' and octet_length(summary::text) <= 16000),
  check (not is_official or (source_mode = 'video_analysis' and status = 'complete'))
);

create table if not exists public.rep_metrics (
  id uuid primary key default gen_random_uuid(),
  assessment_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  rep_number integer not null check (rep_number between 1 and 1000),
  lowering_seconds numeric(8,3),
  lifting_seconds numeric(8,3),
  pause_seconds numeric(8,3),
  key_value numeric(10,3),
  score numeric(5,2) check (score between 0 and 100),
  tracking_status text not null default 'usable' check (tracking_status in ('usable', 'shaky', 'unavailable')),
  created_at timestamptz not null default now(),
  foreign key (assessment_id, user_id)
    references public.assessments(id, user_id) on delete cascade,
  unique (assessment_id, rep_number)
);

create index if not exists assessments_user_assessed_at_idx
  on public.assessments (user_id, assessed_at desc);
create index if not exists rep_metrics_assessment_idx
  on public.rep_metrics (assessment_id, rep_number);

alter table public.movement_passports enable row level security;
alter table public.assessments enable row level security;
alter table public.rep_metrics enable row level security;

create policy "Users manage their own movement passport"
  on public.movement_passports for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check (auth.uid() = user_id);

create policy "Users manage their own assessments"
  on public.assessments for all
  to authenticated
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and not is_official
    and exists (
      select 1 from public.movement_passports p
      where p.id = passport_id and p.user_id = auth.uid()
    )
  );

create policy "Users manage rep metrics for their own assessments"
  on public.rep_metrics for all
  to authenticated
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.assessments a
      where a.id = assessment_id and a.user_id = auth.uid()
    )
  );


-- Anonymous callers have no table access; assessed results are client-reported and unverified.
revoke all on public.movement_passports, public.assessments, public.rep_metrics from public, anon, authenticated;
grant select, insert, delete on public.movement_passports, public.assessments, public.rep_metrics to authenticated;
create index assessments_passport_owner_idx on public.assessments(passport_id, user_id);
create index rep_metrics_user_idx on public.rep_metrics(user_id);

-- Atomic insert of a passport, assessment, and rep rows; runs with caller privileges.
create function public.save_movement_assessment(p_id uuid, p_exercise_id text, p_exercise_name text,
  p_variant text, p_source text, p_status text, p_assessed_at timestamptz, p_engine text,
  p_methodology text, p_summary jsonb, p_reps jsonb)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_user uuid := (select auth.uid());
  v_passport uuid;
begin
  if v_user is null then raise exception 'Sign in to save an assessment'; end if;
  if p_source <> 'video_analysis' then raise exception 'Only video assessments can be saved'; end if;
  if p_status not in ('complete','review_required') then raise exception 'Invalid assessment status'; end if;
  if jsonb_typeof(p_reps) is distinct from 'array' then raise exception 'Invalid rep records'; end if;
  if jsonb_array_length(p_reps) not between 1 and 1000 then raise exception 'Invalid rep count'; end if;
  insert into public.movement_passports(user_id) values(v_user) on conflict(user_id) do nothing;
  select id into v_passport from public.movement_passports where user_id=v_user;
  insert into public.assessments(id,passport_id,user_id,exercise_id,exercise_name,exercise_variant,
    source_mode,status,assessed_at,assessment_engine_version,kpi_methodology_version,summary)
  values(p_id,v_passport,v_user,p_exercise_id,p_exercise_name,p_variant,p_source,p_status,p_assessed_at,p_engine,p_methodology,p_summary)
  on conflict(id) do nothing;
  if not found then
    if exists(select 1 from public.assessments where id=p_id and user_id=v_user) then return p_id; end if;
    raise exception 'Assessment ID unavailable';
  end if;
  insert into public.rep_metrics(assessment_id,user_id,rep_number,lowering_seconds,lifting_seconds,pause_seconds,key_value,score,tracking_status)
  select p_id,v_user,r."repNumber",r."loweringSeconds",r."liftingSeconds",r."pauseSeconds",r."keyValue",r.score,r."trackingStatus"
  from jsonb_to_recordset(p_reps) as r("repNumber" integer,"loweringSeconds" numeric,"liftingSeconds" numeric,"pauseSeconds" numeric,"keyValue" numeric,score numeric,"trackingStatus" text);
  return p_id;
end;
$$;
revoke all on function public.save_movement_assessment(uuid,text,text,text,text,text,timestamptz,text,text,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.save_movement_assessment(uuid,text,text,text,text,text,timestamptz,text,text,jsonb,jsonb) to authenticated;
