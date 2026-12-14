-- ============================================================================
-- 트립플로우 (TripFlow) — Supabase 스키마
-- ----------------------------------------------------------------------------
-- Supabase Dashboard > SQL Editor 에 이 파일을 붙여 넣고 한 번 실행하세요.
-- (여러 번 실행해도 안전하도록 if not exists / drop … if exists 를 사용합니다)
--
--  1. profiles          — 회원 닉네임 (auth.users 와 1:1)
--  2. travelogues       — 커뮤니티 여행기 (일정 plan_json 포함)
--  3. travelogue_likes  — 좋아요 (여행기 × 회원)
--  4. RLS 정책          — 공개 글은 누구나 읽기, 쓰기는 본인만
--  5. RPC               — 좋아요 토글, 조회수 증가
-- ============================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. profiles
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  nickname   text not null check (char_length(nickname) between 1 and 24),
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "profiles are readable" on public.profiles;
create policy "profiles are readable"
  on public.profiles for select
  using (true);

drop policy if exists "profiles insert own" on public.profiles;
create policy "profiles insert own"
  on public.profiles for insert
  to authenticated
  with check (auth.uid() = id);

drop policy if exists "profiles update own" on public.profiles;
create policy "profiles update own"
  on public.profiles for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

-- 회원가입 시 닉네임 프로필 자동 생성
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, nickname)
  values (
    new.id,
    coalesce(
      nullif(new.raw_user_meta_data ->> 'nickname', ''),
      split_part(coalesce(new.email, '여행자'), '@', 1)
    )
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- 2. travelogues
-- ---------------------------------------------------------------------------
create table if not exists public.travelogues (
  id           uuid primary key default gen_random_uuid(),
  author_id    uuid not null references auth.users (id) on delete cascade,
  author_name  text not null default '',
  title        text not null check (char_length(title) between 2 and 120),
  summary      text not null default '',
  region       text not null check (region in ('domestic', 'overseas')),
  region_label text not null default '',
  tags         text[] not null default '{}',
  days_count   int not null default 1 check (days_count between 1 and 60),
  plan_json    jsonb not null,
  likes_count  int not null default 0 check (likes_count >= 0),
  views_count  int not null default 0 check (views_count >= 0),
  is_public    boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists travelogues_created_idx on public.travelogues (created_at desc);
create index if not exists travelogues_likes_idx   on public.travelogues (likes_count desc);
create index if not exists travelogues_region_idx  on public.travelogues (region);
create index if not exists travelogues_author_idx  on public.travelogues (author_id);
create index if not exists travelogues_tags_idx    on public.travelogues using gin (tags);

alter table public.travelogues enable row level security;

-- 공개 글은 누구나, 비공개 글은 작성자만 읽기
drop policy if exists "travelogues read public" on public.travelogues;
create policy "travelogues read public"
  on public.travelogues for select
  using (is_public or auth.uid() = author_id);

drop policy if exists "travelogues insert own" on public.travelogues;
create policy "travelogues insert own"
  on public.travelogues for insert
  to authenticated
  with check (auth.uid() = author_id);

drop policy if exists "travelogues update own" on public.travelogues;
create policy "travelogues update own"
  on public.travelogues for update
  to authenticated
  using (auth.uid() = author_id)
  with check (auth.uid() = author_id);

drop policy if exists "travelogues delete own" on public.travelogues;
create policy "travelogues delete own"
  on public.travelogues for delete
  to authenticated
  using (auth.uid() = author_id);

-- updated_at 자동 갱신
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists travelogues_touch_updated_at on public.travelogues;
create trigger travelogues_touch_updated_at
  before update on public.travelogues
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- 3. travelogue_likes
-- ---------------------------------------------------------------------------
create table if not exists public.travelogue_likes (
  travelogue_id uuid not null references public.travelogues (id) on delete cascade,
  user_id       uuid not null references auth.users (id) on delete cascade,
  created_at    timestamptz not null default now(),
  primary key (travelogue_id, user_id)
);

create index if not exists travelogue_likes_user_idx on public.travelogue_likes (user_id);

alter table public.travelogue_likes enable row level security;

drop policy if exists "likes read own" on public.travelogue_likes;
create policy "likes read own"
  on public.travelogue_likes for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "likes insert own" on public.travelogue_likes;
create policy "likes insert own"
  on public.travelogue_likes for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "likes delete own" on public.travelogue_likes;
create policy "likes delete own"
  on public.travelogue_likes for delete
  to authenticated
  using (auth.uid() = user_id);

-- likes_count 를 항상 실제 좋아요 수와 맞춥니다.
create or replace function public.sync_travelogue_likes()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (tg_op = 'INSERT') then
    update public.travelogues
       set likes_count = likes_count + 1
     where id = new.travelogue_id;
    return new;
  elsif (tg_op = 'DELETE') then
    update public.travelogues
       set likes_count = greatest(likes_count - 1, 0)
     where id = old.travelogue_id;
    return old;
  end if;
  return null;
end;
$$;

drop trigger if exists travelogue_likes_sync on public.travelogue_likes;
create trigger travelogue_likes_sync
  after insert or delete on public.travelogue_likes
  for each row execute function public.sync_travelogue_likes();

-- ---------------------------------------------------------------------------
-- 4. RPC — 좋아요 토글 (로그인 필요)
-- ---------------------------------------------------------------------------
create or replace function public.toggle_travelogue_like(p_travelogue_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user  uuid := auth.uid();
  v_liked boolean;
  v_count int;
begin
  if v_user is null then
    raise exception '로그인이 필요합니다.' using errcode = '42501';
  end if;

  if exists (
    select 1 from public.travelogue_likes
     where travelogue_id = p_travelogue_id and user_id = v_user
  ) then
    delete from public.travelogue_likes
     where travelogue_id = p_travelogue_id and user_id = v_user;
    v_liked := false;
  else
    insert into public.travelogue_likes (travelogue_id, user_id)
    values (p_travelogue_id, v_user)
    on conflict do nothing;
    v_liked := true;
  end if;

  select likes_count into v_count from public.travelogues where id = p_travelogue_id;
  return jsonb_build_object('liked', v_liked, 'likes_count', coalesce(v_count, 0));
end;
$$;

grant execute on function public.toggle_travelogue_like(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. RPC — 조회수 증가 (누구나, 공개 글만)
-- ---------------------------------------------------------------------------
create or replace function public.increment_travelogue_views(p_travelogue_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.travelogues
     set views_count = views_count + 1
   where id = p_travelogue_id
     and is_public = true;
$$;

grant execute on function public.increment_travelogue_views(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. (선택) 샘플 확인용
-- ---------------------------------------------------------------------------
-- select id, title, author_name, region, likes_count, created_at
--   from public.travelogues where is_public order by created_at desc limit 20;
