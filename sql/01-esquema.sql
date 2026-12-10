-- Esquema fictício usado pelo painel. Não corresponde a nenhum sistema real.
-- Uso:  psql "$URL_DE_ADMIN" -f sql/01-esquema.sql

create schema if not exists demo_painel;

create table if not exists demo_painel.regioes (
  id   integer primary key,
  nome text not null unique
);

create table if not exists demo_painel.unidades (
  id          integer primary key,
  regiao_id   integer not null references demo_painel.regioes (id),
  nome        text not null,
  ativada_em  date            -- nulo = a unidade ainda não começou a usar a plataforma
);

create table if not exists demo_painel.cadastros (
  id             bigint generated always as identity primary key,
  unidade_id     integer not null references demo_painel.unidades (id),
  tem_foto       boolean not null default false,
  tem_contato    boolean not null default false,
  tem_documento  boolean not null default false,
  criado_em      timestamptz not null default now()
);

create table if not exists demo_painel.eventos_uso (
  id           bigint generated always as identity primary key,
  unidade_id   integer not null references demo_painel.unidades (id),
  usuario_id   integer not null,
  acao         text not null,
  ocorrido_em  timestamptz not null
);

create index if not exists unidades_regiao_idx on demo_painel.unidades (regiao_id);
create index if not exists cadastros_unidade_idx on demo_painel.cadastros (unidade_id);
create index if not exists eventos_quando_idx on demo_painel.eventos_uso (ocorrido_em);
