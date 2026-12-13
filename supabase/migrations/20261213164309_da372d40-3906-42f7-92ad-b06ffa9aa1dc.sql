begin;

-- Estado de primeiro acesso: todo administrador nasce pendente.
alter table truedoces_private.admins
  add column email text,
  add column provisioned_at timestamptz not null default now(),
  add column activated_at timestamptz,
  add column challenge_session_id uuid,
  add column challenge_at timestamptz,
  add column challenge_credential bytea;

-- A tabela passa a ser lida somente pelas funções abaixo.
drop policy "True Doces users can verify their own administrative access" on truedoces_private.admins;
revoke all on table truedoces_private.admins from public, anon, authenticated;
revoke usage on schema truedoces_private from authenticated;

create function truedoces_private.provision_pending_admin()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  select lower(u.email) into new.email from auth.users u where u.id = new.user_id;
  if new.email is null or new.email = '' then
    raise exception 'A conta administrativa da True Doces precisa ter um e-mail.';
  end if;
  new.provisioned_at := clock_timestamp();
  new.activated_at := null;
  new.challenge_session_id := null;
  new.challenge_at := null;
  new.challenge_credential := null;
  return new;
end;
$$;
revoke execute on function truedoces_private.provision_pending_admin() from public, anon, authenticated;

create trigger truedoces_admins_pending
before insert on truedoces_private.admins
for each row execute function truedoces_private.provision_pending_admin();

-- Uso pelo proprietário no SQL Editor: select truedoces_private.provision_admin('email@exemplo.com');
create function truedoces_private.provision_admin(p_email text)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_user uuid;
begin
  select id into v_user from auth.users where lower(email) = lower(btrim(p_email)) limit 1;
  if v_user is null then
    raise exception 'Conta não encontrada em Authentication → Users.';
  end if;
  insert into truedoces_private.admins (user_id) values (v_user) on conflict (user_id) do nothing;
  return v_user;
end;
$$;
revoke execute on function truedoces_private.provision_admin(text) from public, anon, authenticated;

create function truedoces_private.session_id()
returns uuid
language sql
stable
set search_path = ''
as $$
  select nullif((select auth.jwt()) ->> 'session_id', '')::uuid;
$$;
revoke execute on function truedoces_private.session_id() from public, anon, authenticated;

-- Momento em que a sessão atual comprovou posse da caixa de e-mail (link ou código enviado pelo Supabase Auth).
create function truedoces_private.email_proof_at()
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select to_timestamp(max((entry ->> 'timestamp')::bigint))
  from jsonb_array_elements(
    case when jsonb_typeof((select auth.jwt()) -> 'amr') = 'array'
      then (select auth.jwt()) -> 'amr' else '[]'::jsonb end
  ) entry
  where entry ->> 'method' in ('recovery', 'invite', 'magiclink', 'otp')
    and entry ->> 'timestamp' ~ '^[0-9]{1,12}$';
$$;
revoke execute on function truedoces_private.email_proof_at() from public, anon, authenticated;

create function truedoces_private.verified_credential(p_user uuid, p_session uuid, p_email text, p_since timestamptz)
returns bytea
language plpgsql
stable
set search_path = ''
as $$
declare
  v_account record;
  v_proof timestamptz := truedoces_private.email_proof_at();
begin
  if p_session is null or not exists (
    select 1 from auth.sessions s where s.id = p_session and s.user_id = p_user
  ) then
    raise exception using errcode = '42501', message = 'Sessão inválida. Entre novamente.';
  end if;
  select u.email, u.email_confirmed_at, u.phone, u.encrypted_password into v_account
  from auth.users u where u.id = p_user;
  if not found
    or v_account.email_confirmed_at is null
    or lower(v_account.email) is distinct from p_email
    or coalesce(v_account.phone, '') <> ''
    or coalesce(v_account.encrypted_password, '') = '' then
    raise exception using errcode = '42501', message = 'A conta não corresponde ao e-mail administrativo cadastrado.';
  end if;
  if v_proof is null
    or v_proof < clock_timestamp() - interval '30 minutes'
    or v_proof < date_trunc('second', p_since) then
    raise exception using errcode = '42501',
      message = 'Confirme o acesso pelo link ou código enviado ao e-mail antes de cadastrar a senha.';
  end if;
  return sha256(convert_to(v_account.encrypted_password, 'UTF8'));
end;
$$;
revoke execute on function truedoces_private.verified_credential(uuid, uuid, text, timestamptz) from public, anon, authenticated;

-- Administrador: ativado e em sessão iniciada depois da ativação.
create or replace function public.truedoces_is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from truedoces_private.admins a
    join auth.sessions s on s.user_id = a.user_id
    where a.user_id = (select auth.uid())
      and a.activated_at is not null
      and s.id = truedoces_private.session_id()
      and s.created_at > a.activated_at
  );
$$;
revoke execute on function public.truedoces_is_admin() from public, anon, authenticated;
grant execute on function public.truedoces_is_admin() to authenticated;

create function public.truedoces_admin_access()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case
      when a.activated_at is null then 'pending'
      when exists (
        select 1 from auth.sessions s
        where s.id = truedoces_private.session_id()
          and s.user_id = a.user_id
          and s.created_at > a.activated_at
      ) then 'active'
      else 'relogin'
    end
    from truedoces_private.admins a
    where a.user_id = (select auth.uid())
  ), 'none');
$$;
revoke execute on function public.truedoces_admin_access() from public, anon, authenticated;
grant execute on function public.truedoces_admin_access() to authenticated;

-- Passo 1: a sessão comprovada por e-mail registra a credencial vigente antes da troca de senha.
create function public.truedoces_begin_first_access()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_session uuid := truedoces_private.session_id();
  v_admin truedoces_private.admins%rowtype;
begin
  select * into v_admin from truedoces_private.admins where user_id = v_user for update;
  if not found or v_admin.activated_at is not null then
    raise exception using errcode = '42501', message = 'Não há primeiro acesso pendente para esta conta.';
  end if;
  update truedoces_private.admins set
    challenge_credential = truedoces_private.verified_credential(v_user, v_session, v_admin.email, v_admin.provisioned_at),
    challenge_session_id = v_session,
    challenge_at = clock_timestamp()
  where user_id = v_user;
end;
$$;
revoke execute on function public.truedoces_begin_first_access() from public, anon, authenticated;
grant execute on function public.truedoces_begin_first_access() to authenticated;

-- Passo 2: mesma sessão, senha trocada depois do passo 1 e nenhuma outra sessão aberta.
create function public.truedoces_complete_first_access()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_session uuid := truedoces_private.session_id();
  v_admin truedoces_private.admins%rowtype;
  v_credential bytea;
begin
  select * into v_admin from truedoces_private.admins where user_id = v_user for update;
  if not found or v_admin.activated_at is not null then
    raise exception using errcode = '42501', message = 'Não há primeiro acesso pendente para esta conta.';
  end if;
  if v_admin.challenge_session_id is null
    or v_admin.challenge_session_id is distinct from v_session
    or v_admin.challenge_at < clock_timestamp() - interval '30 minutes' then
    raise exception using errcode = '42501',
      message = 'A verificação por e-mail expirou. Solicite um novo e-mail e tente novamente.';
  end if;
  v_credential := truedoces_private.verified_credential(v_user, v_session, v_admin.email, v_admin.provisioned_at);
  if v_credential = v_admin.challenge_credential then
    raise exception using errcode = '42501', message = 'Cadastre uma senha pessoal nova antes de concluir o primeiro acesso.';
  end if;
  if exists (select 1 from auth.sessions s where s.user_id = v_user and s.id <> v_session) then
    raise exception using errcode = '42501',
      message = 'Ainda há outras sessões abertas nesta conta. Tente novamente em instantes.';
  end if;
  update truedoces_private.admins set
    activated_at = clock_timestamp(),
    challenge_session_id = null,
    challenge_at = null,
    challenge_credential = null
  where user_id = v_user;
end;
$$;
revoke execute on function public.truedoces_complete_first_access() from public, anon, authenticated;
grant execute on function public.truedoces_complete_first_access() to authenticated;

-- Autoteste: simula o primeiro acesso e desfaz tudo ao final. Qualquer falha cancela a migração.
do $selftest$
declare
  v_owner text := current_user;
  v_user uuid := gen_random_uuid();
  v_stranger uuid := gen_random_uuid();
  s_temp uuid := gen_random_uuid();
  s_mail uuid := gen_random_uuid();
  s_new uuid := gen_random_uuid();
  v_product uuid := gen_random_uuid();
  v_mail text := 'autoteste-' || gen_random_uuid()::text || '@truedoces.invalid';
  v_now bigint;
  v_rows integer;
  v_denied boolean;
begin
  begin
    insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at)
    values (v_user, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', v_mail, 'hash-temporario', now(), now(), now());
    insert into auth.sessions (id, user_id, created_at, updated_at)
    values (s_temp, v_user, clock_timestamp(), clock_timestamp()), (s_mail, v_user, clock_timestamp(), clock_timestamp());
    insert into public.truedoces_products (id, name, description, category, units, weight_g, price_cents)
    values (v_product, 'Autoteste', 'Autoteste', 'outros', 1, 1, 1);
    insert into truedoces_private.admins (user_id, activated_at) values (v_user, now());
    if not exists (select 1 from truedoces_private.admins where user_id = v_user and activated_at is null and email = v_mail) then
      raise exception 'Autoteste 01: administrador novo deveria nascer pendente';
    end if;
    v_now := floor(extract(epoch from clock_timestamp()));

    -- A. Pendente, sessão criada apenas com a senha temporária.
    perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user, 'role', 'authenticated', 'session_id', s_temp,
      'amr', jsonb_build_array(jsonb_build_object('method', 'password', 'timestamp', v_now)))::text, true);
    set local role authenticated;
    if public.truedoces_admin_access() <> 'pending' or public.truedoces_is_admin() then
      raise exception 'Autoteste 02: estado pendente incorreto';
    end if;
    if exists (select 1 from public.truedoces_products where id = v_product) then
      raise exception 'Autoteste 03: pendente leu produto oculto';
    end if;
    v_denied := false;
    begin
      insert into public.truedoces_products (name, description, category, units, weight_g, price_cents)
      values ('Autoteste', 'Autoteste', 'outros', 1, 1, 1);
    exception when insufficient_privilege then v_denied := true;
    end;
    if not v_denied then raise exception 'Autoteste 04: pendente gravou produto'; end if;
    update public.truedoces_products set stock = 1 where id = v_product;
    get diagnostics v_rows = row_count;
    if v_rows <> 0 then raise exception 'Autoteste 05: pendente alterou produto'; end if;
    update public.truedoces_site_content set hero_title = hero_title;
    get diagnostics v_rows = row_count;
    if v_rows <> 0 then raise exception 'Autoteste 06: pendente alterou conteúdo'; end if;
    v_denied := false;
    begin
      insert into storage.objects (bucket_id, name)
      values ('truedoces-site-photos', 'hero/' || gen_random_uuid()::text || '.webp');
    exception when insufficient_privilege then v_denied := true;
    end;
    if not v_denied then raise exception 'Autoteste 07: pendente enviou foto'; end if;
    v_denied := false;
    begin perform public.truedoces_begin_first_access();
    exception when insufficient_privilege then v_denied := true;
    end;
    if not v_denied then raise exception 'Autoteste 08: senha temporária iniciou o primeiro acesso sem e-mail'; end if;
    v_denied := false;
    begin perform public.truedoces_complete_first_access();
    exception when insufficient_privilege then v_denied := true;
    end;
    if not v_denied then raise exception 'Autoteste 09: senha temporária concluiu o primeiro acesso sem e-mail'; end if;

    -- B. Comprovação por e-mail antiga não vale.
    perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user, 'role', 'authenticated', 'session_id', s_mail,
      'amr', jsonb_build_array(jsonb_build_object('method', 'recovery', 'timestamp', v_now - 7200)))::text, true);
    v_denied := false;
    begin perform public.truedoces_begin_first_access();
    exception when insufficient_privilege then v_denied := true;
    end;
    if not v_denied then raise exception 'Autoteste 10: comprovação antiga foi aceita'; end if;

    -- C. E-mail da conta trocado depois do provisionamento não vale.
    perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user, 'role', 'authenticated', 'session_id', s_mail,
      'amr', jsonb_build_array(jsonb_build_object('method', 'recovery', 'timestamp', v_now)))::text, true);
    execute format('set local role %I', v_owner);
    update auth.users set email = 'outro-' || v_mail where id = v_user;
    set local role authenticated;
    v_denied := false;
    begin perform public.truedoces_begin_first_access();
    exception when insufficient_privilege then v_denied := true;
    end;
    if not v_denied then raise exception 'Autoteste 11: e-mail trocado foi aceito'; end if;
    execute format('set local role %I', v_owner);
    update auth.users set email = v_mail where id = v_user;
    set local role authenticated;

    -- D. Sessão comprovada por e-mail: inicia, mas só conclui com senha nova e sem outras sessões.
    perform public.truedoces_begin_first_access();
    v_denied := false;
    begin perform public.truedoces_complete_first_access();
    exception when insufficient_privilege then v_denied := true;
    end;
    if not v_denied then raise exception 'Autoteste 12: concluiu sem trocar a senha'; end if;
    execute format('set local role %I', v_owner);
    update auth.users set encrypted_password = 'hash-pessoal' where id = v_user;
    set local role authenticated;
    v_denied := false;
    begin perform public.truedoces_complete_first_access();
    exception when insufficient_privilege then v_denied := true;
    end;
    if not v_denied then raise exception 'Autoteste 13: concluiu com outra sessão aberta'; end if;
    execute format('set local role %I', v_owner);
    delete from auth.sessions where id = s_temp;
    set local role authenticated;
    perform public.truedoces_complete_first_access();
    if public.truedoces_admin_access() <> 'relogin' or public.truedoces_is_admin() then
      raise exception 'Autoteste 14: sessão anterior à ativação deveria exigir novo login';
    end if;
    v_denied := false;
    begin
      insert into public.truedoces_products (name, description, category, units, weight_g, price_cents)
      values ('Autoteste', 'Autoteste', 'outros', 1, 1, 1);
    exception when insufficient_privilege then v_denied := true;
    end;
    if not v_denied then raise exception 'Autoteste 15: sessão antiga gravou produto'; end if;

    -- E. Novo login com a senha pessoal: acesso liberado.
    execute format('set local role %I', v_owner);
    insert into auth.sessions (id, user_id, created_at, updated_at) values (s_new, v_user, clock_timestamp(), clock_timestamp());
    perform set_config('request.jwt.claims', jsonb_build_object('sub', v_user, 'role', 'authenticated', 'session_id', s_new,
      'amr', jsonb_build_array(jsonb_build_object('method', 'password', 'timestamp', v_now)))::text, true);
    set local role authenticated;
    if public.truedoces_admin_access() <> 'active' or not public.truedoces_is_admin() then
      raise exception 'Autoteste 16: administrador ativado deveria ter acesso';
    end if;
    if not exists (select 1 from public.truedoces_products where id = v_product) then
      raise exception 'Autoteste 17: administrador não leu produto oculto';
    end if;
    insert into public.truedoces_products (name, description, category, units, weight_g, price_cents)
    values ('Autoteste', 'Autoteste', 'outros', 1, 1, 1);
    update public.truedoces_products set stock = 1 where id = v_product;
    get diagnostics v_rows = row_count;
    if v_rows <> 1 then raise exception 'Autoteste 18: administrador não alterou produto'; end if;
    update public.truedoces_site_content set hero_title = hero_title;
    get diagnostics v_rows = row_count;
    if v_rows <> 1 then raise exception 'Autoteste 19: administrador não alterou conteúdo'; end if;
    insert into storage.objects (bucket_id, name)
    values ('truedoces-site-photos', 'hero/' || gen_random_uuid()::text || '.webp');

    -- F. Conta sem vínculo administrativo e visitante anônimo.
    perform set_config('request.jwt.claims', jsonb_build_object('sub', v_stranger, 'role', 'authenticated', 'session_id', gen_random_uuid(),
      'amr', jsonb_build_array(jsonb_build_object('method', 'recovery', 'timestamp', v_now)))::text, true);
    if public.truedoces_admin_access() <> 'none' or public.truedoces_is_admin() then
      raise exception 'Autoteste 20: conta comum não deveria ter acesso';
    end if;
    v_denied := false;
    begin perform public.truedoces_begin_first_access();
    exception when insufficient_privilege then v_denied := true;
    end;
    if not v_denied then raise exception 'Autoteste 21: conta comum iniciou primeiro acesso'; end if;
    execute format('set local role %I', v_owner);
    set local role anon;
    v_denied := false;
    begin perform public.truedoces_admin_access();
    exception when insufficient_privilege then v_denied := true;
    end;
    if not v_denied then raise exception 'Autoteste 22: visitante consultou acesso administrativo'; end if;

    raise exception 'truedoces_selftest_rollback';
  exception when others then
    if sqlerrm <> 'truedoces_selftest_rollback' then raise; end if;
  end;
end;
$selftest$;

commit;