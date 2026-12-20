-- =====================================================================
-- BuyTicket - banco de dados (Supabase / PostgreSQL)
-- Rode este arquivo UMA VEZ no SQL Editor do Supabase.
-- Pode rodar de novo sem erro (é idempotente).
-- =====================================================================

-- Eventos (cada linha guarda o JSON completo do evento usado pelo site/painel)
create table if not exists public.eventos (
  id text primary key,
  slug text unique not null,
  dados jsonb not null,
  atualizado_em timestamptz not null default now()
);

-- Compras / pedidos (dados do pedido em JSON; status e id do Mercado Pago em colunas)
create table if not exists public.compras (
  id text primary key,
  status text not null default 'Pendente',
  mp_id text,
  dados jsonb not null default '{}'::jsonb,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

-- Bancos criados antes desta versão: garante a coluna atualizado_em
alter table public.compras add column if not exists atualizado_em timestamptz not null default now();

-- Configurações do site (ex.: dados padrão do comprador)
create table if not exists public.config (
  chave text primary key,
  valor jsonb not null default '{}'::jsonb,
  atualizado_em timestamptz not null default now()
);

create index if not exists compras_criado_em_idx on public.compras (criado_em desc);
create index if not exists compras_status_idx on public.compras (status);
create index if not exists compras_mp_id_idx on public.compras (mp_id);
create index if not exists eventos_atualizado_em_idx on public.eventos (atualizado_em);

-- Mantém atualizado_em sempre preenchido em updates
create or replace function public.bt_touch_atualizado_em()
returns trigger
language plpgsql
as $$
begin
  new.atualizado_em = now();
  return new;
end
$$;

drop trigger if exists bt_eventos_touch on public.eventos;
create trigger bt_eventos_touch
  before update on public.eventos
  for each row execute function public.bt_touch_atualizado_em();

drop trigger if exists bt_compras_touch on public.compras;
create trigger bt_compras_touch
  before update on public.compras
  for each row execute function public.bt_touch_atualizado_em();

drop trigger if exists bt_config_touch on public.config;
create trigger bt_config_touch
  before update on public.config
  for each row execute function public.bt_touch_atualizado_em();

-- Segurança: bloqueia acesso direto pelo navegador (anon/authenticated).
-- Somente o servidor (Vercel, usando a chave service_role) acessa as tabelas.
alter table public.eventos enable row level security;
alter table public.compras enable row level security;
alter table public.config enable row level security;

revoke all on public.eventos from anon, authenticated;
revoke all on public.compras from anon, authenticated;
revoke all on public.config from anon, authenticated;

revoke all on function public.bt_touch_atualizado_em() from public, anon, authenticated;

-- Pronto. Agora preencha na Vercel (ou no .env.local):
--   SUPABASE_URL          -> Project URL (https://xxxx.supabase.co)
--   SUPABASE_SERVICE_KEY  -> chave service_role (Settings > API)
--   ADMIN_PASSWORD        -> senha do painel
--   MP_ACCESS_TOKEN       -> Access Token do Mercado Pago
--   MP_PUBLIC_KEY         -> Public Key do Mercado Pago (opcional; cartão direto no site)
--   MP_WEBHOOK_SECRET     -> segredo do webhook (opcional, recomendado)
