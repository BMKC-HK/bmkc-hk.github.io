-- 善意榜 · Supabase 資料庫設定
-- 在 Supabase Dashboard → SQL Editor 貼上整份執行。
-- 執行前把下面兩處 <ADMIN_PASSWORD> 換成你自己的管理密碼（兩處要一樣）。

create extension if not exists pgcrypto;

-- ---------- 資料表 ----------
create table if not exists public.entries (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  name        text not null check (char_length(btrim(name)) between 1 and 40),
  class_label text not null default '' check (char_length(class_label) <= 20),
  story       text not null check (char_length(btrim(story)) between 4 and 600),
  photo       text,
  votes       int  not null default 0 check (votes >= 0),
  status      text not null default 'live' check (status in ('live','hidden','deleted')),
  flag_note   text,
  device      text
);

create index if not exists entries_status_votes_idx on public.entries (status, votes desc, created_at asc);

create table if not exists public.votes_log (
  entry_id   uuid not null references public.entries(id) on delete cascade,
  device     text not null,
  created_at timestamptz not null default now(),
  primary key (entry_id, device)
);

-- 管理密碼（這張表沒有任何 RLS 政策，anon 讀不到）
create table if not exists public.board_secrets (
  k text primary key,
  v text not null
);
alter table public.board_secrets enable row level security;

insert into public.board_secrets (k, v)
values ('admin_pass', '<ADMIN_PASSWORD>')
on conflict (k) do update set v = excluded.v;

-- ---------- RLS：只可讀公開中的提名，所有寫入走 RPC ----------
alter table public.entries    enable row level security;
alter table public.votes_log  enable row level security;

drop policy if exists "public read live" on public.entries;
create policy "public read live" on public.entries
  for select using (status = 'live');

-- votes_log 不開放任何 anon 存取

-- ---------- 內部工具 ----------
create or replace function public._is_admin(p_pass text)
returns boolean language sql security definer set search_path = public as $$
  select exists (select 1 from board_secrets where k = 'admin_pass' and v = p_pass);
$$;

-- ---------- 對外 API ----------
-- 1. 公開榜單
create or replace function public.board_list()
returns table (id uuid, created_at timestamptz, name text, class_label text,
               story text, photo text, votes int)
language sql security definer set search_path = public as $$
  select e.id, e.created_at, e.name, e.class_label, e.story, e.photo, e.votes
  from entries e
  where e.status = 'live'
  order by e.votes desc, e.created_at asc
  limit 300;
$$;

-- 2. 投稿
create or replace function public.submit_entry(
  p_name text, p_class text, p_story text, p_photo text, p_device text)
returns table (id uuid, votes int)
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if p_device is null or length(p_device) < 4 then
    raise exception '裝置識別無效';
  end if;

  -- 同一裝置每小時最多 5 則
  if (select count(*) from entries
      where device = p_device and created_at > now() - interval '1 hour') >= 5 then
    raise exception '投稿太頻繁，請一小時後再試';
  end if;

  if p_photo is not null and length(p_photo) > 900000 then
    raise exception '相片過大，請重新選擇';
  end if;

  insert into entries (name, class_label, story, photo, device)
  values (btrim(p_name), coalesce(btrim(p_class), ''), btrim(p_story), p_photo, p_device)
  returning entries.id into v_id;

  return query select v_id, 0;
end $$;

-- 3. 投票（每裝置每項一次）
create or replace function public.cast_vote(p_entry uuid, p_device text)
returns int language plpgsql security definer set search_path = public as $$
declare v_votes int; v_status text;
begin
  select status, votes into v_status, v_votes from entries where id = p_entry;
  if v_status is null then raise exception '找不到這則提名'; end if;
  if v_status <> 'live' then raise exception '這則提名已下架'; end if;

  insert into votes_log (entry_id, device) values (p_entry, p_device)
  on conflict do nothing;

  if not found then
    raise exception '你已經投過這一票';
  end if;

  update entries set votes = votes + 1 where id = p_entry
  returning votes into v_votes;

  return v_votes;
end $$;

-- 4. 要求移除
create or replace function public.flag_entry(p_entry uuid, p_note text)
returns void language sql security definer set search_path = public as $$
  update entries set flag_note = left(coalesce(nullif(btrim(p_note), ''), '要求移除'), 200)
  where id = p_entry;
$$;

-- 5. 管理
create or replace function public.admin_auth(p_pass text)
returns boolean language sql security definer set search_path = public as $$
  select public._is_admin(p_pass);
$$;

create or replace function public.admin_list(p_pass text)
returns table (id uuid, created_at timestamptz, name text, class_label text,
               story text, photo text, votes int, status text, flag_note text)
language plpgsql security definer set search_path = public as $$
begin
  if not public._is_admin(p_pass) then raise exception '管理密碼不正確'; end if;
  return query
    select e.id, e.created_at, e.name, e.class_label, e.story, e.photo,
           e.votes, e.status, e.flag_note
    from entries e
    where e.status <> 'deleted'
    order by (e.flag_note is not null) desc, e.votes desc;
end $$;

create or replace function public.admin_op(p_pass text, p_op text, p_id uuid, p_value text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public._is_admin(p_pass) then raise exception '管理密碼不正確'; end if;

  if p_op = 'hide' then
    update entries set status = 'hidden' where id = p_id;
  elsif p_op = 'show' then
    update entries set status = 'live' where id = p_id;
  elsif p_op = 'delete' then
    update entries set status = 'deleted' where id = p_id;
    delete from votes_log where entry_id = p_id;
  elsif p_op = 'votes' then
    update entries set votes = greatest(0, coalesce(nullif(p_value,'')::int, 0)) where id = p_id;
  elsif p_op = 'clearflag' then
    update entries set flag_note = null where id = p_id;
  else
    raise exception '未知操作';
  end if;
end $$;

-- 6. 管理員修改內容與圖片
create or replace function public.admin_update(
  p_pass text, p_id uuid, p_name text, p_class text, p_story text,
  p_photo text, p_clear_photo boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public._is_admin(p_pass) then raise exception '管理密碼不正確'; end if;
  if p_name is not null and char_length(btrim(p_name)) = 0 then
    raise exception '名稱不可留空';
  end if;
  if p_story is not null and char_length(btrim(p_story)) < 4 then
    raise exception '內容太短';
  end if;
  if p_photo is not null and length(p_photo) > 900000 then
    raise exception '相片過大';
  end if;

  update entries e set
    name        = coalesce(nullif(btrim(p_name), ''), e.name),
    class_label = coalesce(nullif(btrim(p_class), ''), e.class_label),
    story       = coalesce(nullif(btrim(p_story), ''), e.story),
    photo       = case
                    when p_clear_photo then null
                    when p_photo is not null then p_photo
                    else e.photo
                  end
  where e.id = p_id;

  if not found then raise exception '找不到這則提名'; end if;
end $$;

-- 7. 下架申請（必須附自拍照；自拍照只有管理員讀得到）
create table if not exists public.removal_requests (
  id         uuid primary key default gen_random_uuid(),
  entry_id   uuid not null references public.entries(id) on delete cascade,
  note       text,
  photo      text not null,
  created_at timestamptz not null default now()
);
alter table public.removal_requests enable row level security;
create index if not exists removal_requests_entry_idx
  on public.removal_requests (entry_id, created_at desc);

create or replace function public.request_removal(p_entry uuid, p_note text, p_photo text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_photo is null or length(p_photo) < 100 then
    raise exception '請提供自拍照';
  end if;
  if length(p_photo) > 900000 then
    raise exception '相片過大';
  end if;
  if not exists (select 1 from entries where id = p_entry) then
    raise exception '找不到這則提名';
  end if;

  insert into removal_requests (entry_id, note, photo)
  values (p_entry, left(coalesce(btrim(p_note), ''), 200), p_photo);

  update entries
     set flag_note = left(coalesce(nullif(btrim(p_note), ''), '要求移除'), 200)
   where id = p_entry;
end $$;

create or replace function public.admin_removal_photo(p_pass text, p_entry uuid)
returns table (id uuid, created_at timestamptz, note text, photo text)
language plpgsql security definer set search_path = public as $$
begin
  if not public._is_admin(p_pass) then raise exception '管理密碼不正確'; end if;
  return query
    select r.id, r.created_at, r.note, r.photo
      from removal_requests r
     where r.entry_id = p_entry
     order by r.created_at desc
     limit 1;
end $$;

create or replace function public.admin_purge_removal(p_pass text, p_entry uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public._is_admin(p_pass) then raise exception '管理密碼不正確'; end if;
  delete from removal_requests where entry_id = p_entry;
end $$;

-- ---------- 權限 ----------
revoke all on function public._is_admin(text) from anon, authenticated;
grant execute on function public.board_list() to anon, authenticated;
grant execute on function public.submit_entry(text,text,text,text,text) to anon, authenticated;
grant execute on function public.cast_vote(uuid,text) to anon, authenticated;
grant execute on function public.flag_entry(uuid,text) to anon, authenticated;
grant execute on function public.admin_auth(text) to anon, authenticated;
grant execute on function public.admin_list(text) to anon, authenticated;
grant execute on function public.admin_op(text,text,uuid,text) to anon, authenticated;
grant execute on function public.admin_update(text,uuid,text,text,text,text,boolean) to anon, authenticated;
grant execute on function public.request_removal(uuid,text,text) to anon, authenticated;
grant execute on function public.admin_removal_photo(text,uuid) to anon, authenticated;
grant execute on function public.admin_purge_removal(text,uuid) to anon, authenticated;

-- 完成。管理密碼即上面 <ADMIN_PASSWORD> 所填的值。
