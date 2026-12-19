-- Rode este arquivo no SQL Editor do Supabase (uma vez).

create table if not exists eventos (
  id text primary key,
  slug text unique not null,
  dados jsonb not null,
  atualizado_em timestamptz not null default now()
);

create table if not exists compras (
  id text primary key,
  status text not null default 'Pendente',
  mp_id text,
  dados jsonb not null,
  criado_em timestamptz not null default now()
);

-- Bloqueia acesso direto pelo navegador. Só o servidor (service_role) acessa as tabelas.
alter table eventos enable row level security;
alter table compras enable row level security;
