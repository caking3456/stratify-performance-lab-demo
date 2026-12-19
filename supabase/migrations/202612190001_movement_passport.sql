-- Stratify Movement Passport foundation
-- Stores user-owned assessment summaries and rep-level metrics.
-- Raw video and frame-by-frame pose landmarks are intentionally excluded.

create table if not exists public.movement_passports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  display_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.assessments (
  id uuid primary key default gen_random_uuid(),
  passport_id uuid not null references public.movement_passports(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  exercise_id text not null,
  exercise_name text not null,
  exercise_variant text,
  source_mode text not null check (source_mode in ('video_analysis', 'pose_import', 'simulation')),
  is_official boolean not null default true,
  status text not null default 'complete' check (status in ('complete', 'incomplete', 'review_required')),
  assessed_at timestamptz not null default now(),
  assessment_engine_version text not null,
  kpi_methodology_version text not null,
  summary jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint assessment_passport_owner_match unique (id, user_id)
);

create table if not exists public.rep_metrics (
  id uuid primary key default gen_random_uuid(),
  assessment_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  rep_number integer not null check (rep_number > 0),
  lowering_seconds numeric(8,3),
  lifting_seconds numeric(8,3),
  pause_seconds numeric(8,3),
  key_value numeric(10,3),
  score numeric(5,2),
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
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users manage their own assessments"
  on public.assessments for all
  to authenticated
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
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

grant select, insert, update, delete on public.movement_passports to authenticated;
grant select, insert, update, delete on public.assessments to authenticated;
grant select, insert, update, delete on public.rep_metrics to authenticated;
