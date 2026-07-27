create extension if not exists pgcrypto;

create table if not exists public.designs (
  id uuid primary key default gen_random_uuid(),
  design_version integer not null check (design_version = 4),
  design_json jsonb not null,
  source text not null check (source in ('physical_quote', 'stl_checkout')),
  material text not null,
  color text not null,
  gradient text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique,
  order_type text not null check (order_type in ('physical', 'stl')),
  design_id uuid not null references public.designs(id),
  design_version integer not null check (design_version = 4),
  design_json jsonb not null,
  customer_name text,
  customer_email text not null,
  customer_phone text,
  shipping_address jsonb,
  quantity integer not null default 1 check (quantity between 1 and 20),
  physical_size text,
  customer_notes text,
  material text not null,
  color text not null,
  gradient text not null,
  preview_path text,
  amount_cents integer,
  currency text,
  request_status text not null,
  payment_status text not null,
  fulfillment_status text not null,
  stripe_session_id text unique,
  stripe_payment_intent_id text,
  stl_path text,
  email_status text not null default 'pending',
  email_error text,
  fulfillment_error text,
  fulfilled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint stl_fixed_price check (
    order_type <> 'stl' or (amount_cents = 999 and currency = 'usd')
  )
);

create index if not exists orders_customer_email_idx on public.orders(customer_email);
create index if not exists orders_status_idx on public.orders(payment_status, fulfillment_status);
create index if not exists orders_created_at_idx on public.orders(created_at desc);

create table if not exists public.processed_stripe_events (
  event_id text primary key,
  event_type text not null,
  status text not null check (status in ('processing', 'completed', 'failed')),
  processed_at timestamptz,
  created_at timestamptz not null default now()
);

create or replace function public.claim_stripe_event(
  p_event_id text,
  p_event_type text
) returns boolean
language plpgsql
as $$
declare
  affected integer;
begin
  insert into public.processed_stripe_events (event_id, event_type, status)
  values (p_event_id, p_event_type, 'processing')
  on conflict (event_id) do nothing;
  get diagnostics affected = row_count;
  if affected = 1 then
    return true;
  end if;

  update public.processed_stripe_events
  set event_type = p_event_type,
      status = 'processing',
      created_at = now()
  where event_id = p_event_id
    and status = 'processing'
    and created_at < now() - interval '10 minutes';
  get diagnostics affected = row_count;
  return affected = 1;
end;
$$;

alter table public.designs enable row level security;
alter table public.orders enable row level security;
alter table public.processed_stripe_events enable row level security;

-- No browser-facing policies are created. All commerce reads and writes use
-- the server-only service role after application validation.

insert into storage.buckets (id, name, public)
values ('paid-stl', 'paid-stl', false)
on conflict (id) do update set public = false;

insert into storage.buckets (id, name, public)
values ('order-previews', 'order-previews', false)
on conflict (id) do update set public = false;

-- Storage intentionally has no anon/authenticated policies. The service role
-- uploads files and creates short-lived signed URLs after payment verification.
