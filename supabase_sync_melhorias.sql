-- BBS POS: Realtime + numeração atómica de documentos. Execute no Supabase > SQL Editor.

-- 1) Realtime: ativa as tabelas de sincronização (ignora as que não existem)
do $$ declare t text; begin
  foreach t in array array['pos_products','pos_orders','pos_customers','pos_tables','pos_settings',
    'pos_employees','pos_payroll_periods','pos_payroll_records','pos_salary_components','pos_salary_advances',
    'pos_attendance','pos_payroll_settings','pos_apt_types','pos_apt_units','pos_apt_bookings'] loop
    if to_regclass('public.'||t) is not null and not exists (
      select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- 2) Numeração atómica por empresa / série / ano / ciclo
create table if not exists public.pos_doc_seq(
  empresa_id uuid not null, serie text not null, year int not null, cycle int not null default 0,
  last int not null default 0, primary key (empresa_id, serie, year, cycle));
alter table public.pos_doc_seq enable row level security;   -- sem policies: só a função acede

create or replace function public.bbs_doc_next(p_serie text, p_year int, p_cycle int, p_min int)
returns int language plpgsql security definer set search_path = public as $$
declare emp uuid; n int;
begin
  if p_serie not in ('ft','rc','ct','oc','sal','res') then raise exception 'serie invalida'; end if;
  select empresa_id into emp from public.profiles where id = auth.uid() and ativo;
  if emp is null then raise exception 'forbidden'; end if;
  insert into public.pos_doc_seq(empresa_id, serie, year, cycle, last)
  values (emp, p_serie, p_year, coalesce(p_cycle,0), greatest(coalesce(p_min,1),1))
  on conflict (empresa_id, serie, year, cycle)
  do update set last = greatest(public.pos_doc_seq.last + 1, coalesce(p_min,1))
  returning last into n;
  return n;
end $$;
revoke all on function public.bbs_doc_next(text,int,int,int) from public, anon;
grant execute on function public.bbs_doc_next(text,int,int,int) to authenticated;
