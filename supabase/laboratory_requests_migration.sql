-- ==============================================================================
-- CHITTORTECH QA LABORATORY MANAGEMENT SYSTEM
-- LABORATORY SERVICE REQUEST, FEASIBILITY REVIEW & WORK ALLOCATION MIGRATION
--
-- IMPORTANT:
-- - Creates exactly two new tables:
--     1. public.laboratory_service_requests
--     2. public.laboratory_request_samples
-- - Atomic RPC ct_create_laboratory_service_request ensures request + samples
--   are saved together in one transaction.
-- - Default-deny PostgREST access for anon/authenticated (API uses service_role).
-- - Execute manually in Supabase SQL Editor.
-- ==============================================================================

BEGIN;

-- 1. Main Laboratory Service Requests Table (Request + Feasibility Review)
create table if not exists public.laboratory_service_requests (
  id uuid default gen_random_uuid() primary key,
  request_number text not null unique,
  request_date date not null,
  lab_address text not null default 'ChittorTech QA Laboratories, Industrial Quality Assurance Facility',
  bis_week_number integer not null check (bis_week_number between 1 and 53),
  requester_type text not null default 'internal' check (requester_type in ('internal', 'external')),
  customer_name text not null,
  department text not null,
  customer_contact text,
  sample_details text not null default 'Weekly Dispatch Sample',
  test_witness_required boolean not null default false,
  remnant_return_required boolean not null default false,
  conformity_statement_required boolean not null default false,
  customer_acknowledgement text,
  customer_ack_date date,
  status text not null default 'pending_review' check (
    status in ('pending_review', 'clarification_required', 'rejected', 'approved', 'assigned')
  ),
  created_by_id text not null,
  created_by_name text not null,
  created_by_role text not null,

  -- Technical Manager Feasibility Review fields
  review_date date,
  reviewed_by_id text,
  reviewed_by_name text,
  reviewed_at timestamp with time zone,
  manpower_available text check (manpower_available in ('Yes', 'No')),
  equipment_status text check (equipment_status in ('OK', 'Not OK')),
  reagents_available text check (reagents_available in ('Yes', 'No')),
  conformity_confirmed text check (conformity_confirmed in ('Yes', 'No')),
  conformity_specification text,
  conformity_decision_rule text,
  outsourcing_required text check (outsourcing_required in ('Yes', 'No')),
  method_deviation text check (method_deviation in ('Yes', 'No')),
  test_witness_confirmed text check (test_witness_confirmed in ('Yes', 'No')),
  remnant_return_confirmed text check (remnant_return_confirmed in ('Yes', 'No')),
  review_remarks text,
  review_history jsonb not null default '[]'::jsonb,

  created_at timestamp with time zone not null default now(),
  updated_at timestamp with time zone not null default now()
);

create index if not exists idx_lab_service_requests_status
  on public.laboratory_service_requests (status);
create index if not exists idx_lab_service_requests_created_by
  on public.laboratory_service_requests (created_by_id);
create index if not exists idx_lab_service_requests_date
  on public.laboratory_service_requests (request_date desc);

alter table public.laboratory_service_requests enable row level security;
revoke all on public.laboratory_service_requests from public, anon, authenticated;
grant all on public.laboratory_service_requests to service_role;

-- 2. Associated Request Samples & Sample-Level Work Allocation Table
create table if not exists public.laboratory_request_samples (
  id uuid default gen_random_uuid() primary key,
  request_id uuid not null references public.laboratory_service_requests(id) on delete cascade,
  product_type text not null check (
    product_type in ('OPC Grade 53', 'OPC Grade 43', 'PPC', 'PPC perf. +')
  ),
  sample_lab_id text,
  sample_quantity_kg numeric(8, 2),
  mechanical_tests jsonb not null default '[]'::jsonb,
  chemical_tests jsonb not null default '[]'::jsonb,

  -- Work Allocation fields (populated only after feasibility approval)
  allocation_status text not null default 'unassigned' check (
    allocation_status in ('unassigned', 'assigned', 'in_progress', 'completed')
  ),
  assigned_tester_id text,
  assigned_tester_name text,
  assigned_by_id text,
  assigned_by_name text,
  assignment_date date,
  expected_completion_date date,
  special_instructions text,
  assigned_at timestamp with time zone,

  created_at timestamp with time zone not null default now(),
  updated_at timestamp with time zone not null default now()
);

create index if not exists idx_lab_request_samples_request_id
  on public.laboratory_request_samples (request_id);
create index if not exists idx_lab_request_samples_tester
  on public.laboratory_request_samples (assigned_tester_id, allocation_status);

alter table public.laboratory_request_samples enable row level security;
revoke all on public.laboratory_request_samples from public, anon, authenticated;
grant all on public.laboratory_request_samples to service_role;

-- 3. Atomic Creation RPC (Request + Samples in one transaction)
create or replace function public.ct_create_laboratory_service_request(
  p_request jsonb,
  p_samples jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_req public.laboratory_service_requests%rowtype;
  v_sample jsonb;
  v_samples_out jsonb := '[]'::jsonb;
  v_inserted_sample public.laboratory_request_samples%rowtype;
begin
  if jsonb_typeof(p_samples) <> 'array' or jsonb_array_length(p_samples) = 0 then
    return jsonb_build_object('ok', false, 'error', 'At least one product sample with requested tests is required.');
  end if;

  insert into public.laboratory_service_requests (
    request_number,
    request_date,
    lab_address,
    bis_week_number,
    requester_type,
    customer_name,
    department,
    customer_contact,
    sample_details,
    test_witness_required,
    remnant_return_required,
    conformity_statement_required,
    customer_acknowledgement,
    customer_ack_date,
    status,
    created_by_id,
    created_by_name,
    created_by_role
  ) values (
    p_request->>'request_number',
    (p_request->>'request_date')::date,
    coalesce(nullif(trim(p_request->>'lab_address'), ''), 'ChittorTech QA Laboratories, Industrial Quality Assurance Facility'),
    (p_request->>'bis_week_number')::integer,
    coalesce(nullif(trim(p_request->>'requester_type'), ''), 'internal'),
    p_request->>'customer_name',
    p_request->>'department',
    nullif(trim(coalesce(p_request->>'customer_contact', '')), ''),
    coalesce(nullif(trim(p_request->>'sample_details'), ''), 'Weekly Dispatch Sample'),
    coalesce((p_request->>'test_witness_required')::boolean, false),
    coalesce((p_request->>'remnant_return_required')::boolean, false),
    coalesce((p_request->>'conformity_statement_required')::boolean, false),
    nullif(trim(coalesce(p_request->>'customer_acknowledgement', '')), ''),
    nullif(trim(coalesce(p_request->>'customer_ack_date', '')), '')::date,
    'pending_review',
    p_request->>'created_by_id',
    p_request->>'created_by_name',
    p_request->>'created_by_role'
  )
  returning * into v_req;

  for v_sample in select * from jsonb_array_elements(p_samples)
  loop
    insert into public.laboratory_request_samples (
      request_id,
      product_type,
      sample_lab_id,
      sample_quantity_kg,
      mechanical_tests,
      chemical_tests
    ) values (
      v_req.id,
      v_sample->>'product_type',
      nullif(trim(coalesce(v_sample->>'sample_lab_id', '')), ''),
      nullif(trim(coalesce(v_sample->>'sample_quantity_kg', '')), '')::numeric,
      coalesce(v_sample->'mechanical_tests', '[]'::jsonb),
      coalesce(v_sample->'chemical_tests', '[]'::jsonb)
    )
    returning * into v_inserted_sample;

    v_samples_out := v_samples_out || jsonb_build_array(to_jsonb(v_inserted_sample));
  end loop;

  return jsonb_build_object(
    'ok', true,
    'request', to_jsonb(v_req),
    'samples', v_samples_out
  );
end;
$$;

revoke all on function public.ct_create_laboratory_service_request(jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.ct_create_laboratory_service_request(jsonb, jsonb) to service_role;

notify pgrst, 'reload schema';

COMMIT;

