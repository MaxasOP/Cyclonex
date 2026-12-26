create schema if not exists cyclonex_private;
revoke all on schema cyclonex_private from public, anon, authenticated;
create table cyclonex_private.credentials (digest text primary key);
create function cyclonex_private.is_backend() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from cyclonex_private.credentials where digest=encode(sha256(convert_to(current_setting('request.headers',true)::json->>'x-cyclonex-key','UTF8')),'hex'))
$$;
revoke execute on function cyclonex_private.is_backend() from public;
grant execute on function cyclonex_private.is_backend() to anon;
create table public.scenarios(id uuid primary key, created_at timestamptz not null, payload text not null);
create table public.news_sources(id text primary key, name text not null, url text not null, scrape_type text not null, active int not null, created_at timestamptz not null);
create table public.news_articles(id text primary key,source_id text not null references public.news_sources on delete cascade,source_name text not null,title text not null,url text not null,snippet text,published_at timestamptz,impact_level text,cyclone_tag text,scraped_at timestamptz not null);
create index article_date on public.news_articles(published_at desc nulls last);
create index article_source on public.news_articles(source_id);
do $$ declare t text; begin
 foreach t in array array['scenarios','news_sources','news_articles'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant select,insert,update,delete on public.%I to anon',t);
 execute format('create policy backend_only on public.%I for all to anon using ((select cyclonex_private.is_backend())) with check ((select cyclonex_private.is_backend()))',t);
 end loop;
end $$;
revoke delete,update on public.scenarios from anon;
