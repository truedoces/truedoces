begin;

create table public.truedoces_site_content (
  id boolean primary key default true check (id),
  hero_title text not null check (char_length(btrim(hero_title)) between 1 and 45),
  hero_highlight text not null check (char_length(btrim(hero_highlight)) between 1 and 45),
  hero_description text not null check (char_length(btrim(hero_description)) between 1 and 240),
  catalog_title text not null check (char_length(btrim(catalog_title)) between 1 and 65),
  catalog_highlight text not null check (char_length(btrim(catalog_highlight)) between 1 and 45),
  contact_title text not null check (char_length(btrim(contact_title)) between 1 and 45),
  contact_highlight text not null check (char_length(btrim(contact_highlight)) between 1 and 45),
  contact_description text not null check (char_length(btrim(contact_description)) between 1 and 600),
  contact_button text not null check (char_length(btrim(contact_button)) between 1 and 50),
  instagram_handle text not null check (instagram_handle ~ '^[a-zA-Z0-9._]{1,30}$'),
  whatsapp text not null default '' check (whatsapp = '' or whatsapp ~ '^[0-9]{11,15}$'),
  hero_photo_path text check (hero_photo_path ~ '^hero/[a-f0-9-]{36}[.]webp$'),
  contact_photo_path text check (contact_photo_path ~ '^contact/[a-f0-9-]{36}[.]webp$'),
  bolos_photo_path text check (bolos_photo_path ~ '^bolos/[a-f0-9-]{36}[.]webp$'),
  copos_photo_path text check (copos_photo_path ~ '^copos/[a-f0-9-]{36}[.]webp$'),
  brigadeiros_photo_path text check (brigadeiros_photo_path ~ '^brigadeiros/[a-f0-9-]{36}[.]webp$'),
  updated_at timestamptz not null default now()
);

insert into public.truedoces_site_content (
  hero_title, hero_highlight, hero_description, catalog_title, catalog_highlight,
  contact_title, contact_highlight, contact_description, contact_button, instagram_handle
) values (
  'Seu momento', 'mais doce.', 'Um doce para presentear, celebrar ou guardar só para você.',
  'Escolha o seu', 'favorito.', 'Giovanna', 'Barros.',
  'Receber amigos, presentear alguém ou comemorar uma data? Conte à Giovanna o que você tem em mente e combine sabores, quantidades e disponibilidade para a sua encomenda.',
  'Falar com a Giovanna', 'truedoces_'
);

create trigger truedoces_site_content_updated_at
before update on public.truedoces_site_content
for each row execute function truedoces_private.touch_product();

alter table public.truedoces_site_content enable row level security;
revoke all on table public.truedoces_site_content from public, anon, authenticated;
grant select on table public.truedoces_site_content to anon, authenticated;
grant update on table public.truedoces_site_content to authenticated;

create policy "Visitors can read the True Doces site content"
on public.truedoces_site_content for select to anon, authenticated
using (true);

create policy "True Doces admins can edit the site content"
on public.truedoces_site_content for update to authenticated
using ((select public.truedoces_is_admin()))
with check ((select public.truedoces_is_admin()));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('truedoces-site-photos', 'truedoces-site-photos', true, 3145728, array['image/webp']);

create policy "True Doces admins can upload site photos"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'truedoces-site-photos'
  and name ~ '^(hero|contact|bolos|copos|brigadeiros)/[a-f0-9-]{36}[.]webp$'
  and (select public.truedoces_is_admin())
);

commit;
