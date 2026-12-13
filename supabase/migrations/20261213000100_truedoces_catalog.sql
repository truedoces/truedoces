begin;

create schema if not exists truedoces_private;
revoke all on schema truedoces_private from public, anon, authenticated;

create table truedoces_private.admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);
revoke all on table truedoces_private.admins from public, anon, authenticated;
grant usage on schema truedoces_private to authenticated;
grant select on table truedoces_private.admins to authenticated;
alter table truedoces_private.admins enable row level security;

create policy "True Doces users can verify their own administrative access"
on truedoces_private.admins for select to authenticated
using (user_id = (select auth.uid()));

create function public.truedoces_is_admin()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select exists (
    select 1 from truedoces_private.admins
    where user_id = (select auth.uid())
  );
$$;
revoke execute on function public.truedoces_is_admin() from public, anon, authenticated;
grant execute on function public.truedoces_is_admin() to authenticated;

create table public.truedoces_products (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 100),
  description text not null check (length(btrim(description)) between 1 and 1500),
  category text not null check (category in ('bolos', 'copos', 'brigadeiros', 'outros')),
  units integer not null check (units between 1 and 9999),
  stock integer not null default 0 check (stock between 0 and 99999),
  weight_g integer not null check (weight_g between 1 and 1000000),
  price_cents integer not null check (price_cents between 1 and 999999999),
  photo_path text check (
    photo_path is null or photo_path ~ ('^' || id::text || '/[a-f0-9-]{36}[.]webp$')
  ),
  allergens text not null default '' check (length(allergens) <= 300),
  active boolean not null default false,
  featured boolean not null default false,
  made_to_order boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (not active or photo_path is not null)
);

create index truedoces_active_catalog on public.truedoces_products (featured desc, name)
where active;

create function truedoces_private.touch_product()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = clock_timestamp();
  return new;
end;
$$;
revoke execute on function truedoces_private.touch_product() from public, anon, authenticated;

create trigger truedoces_products_updated_at
before update on public.truedoces_products
for each row execute function truedoces_private.touch_product();

alter table public.truedoces_products enable row level security;
revoke all on table public.truedoces_products from public, anon, authenticated;
grant select on table public.truedoces_products to anon, authenticated;
grant insert, update on table public.truedoces_products to authenticated;

create policy "Read active True Doces products"
on public.truedoces_products for select to anon, authenticated
using (active);

create policy "True Doces admins can read all products"
on public.truedoces_products for select to authenticated
using ((select public.truedoces_is_admin()));

create policy "True Doces admins can add products"
on public.truedoces_products for insert to authenticated
with check ((select public.truedoces_is_admin()));

create policy "True Doces admins can update products"
on public.truedoces_products for update to authenticated
using ((select public.truedoces_is_admin()))
with check ((select public.truedoces_is_admin()));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('truedoces-product-photos', 'truedoces-product-photos', true, 3145728, array['image/webp']);

create policy "True Doces admins can upload product photos"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'truedoces-product-photos'
  and name ~ '^[a-f0-9-]{36}/[a-f0-9-]{36}[.]webp$'
  and (select public.truedoces_is_admin())
);

commit;
