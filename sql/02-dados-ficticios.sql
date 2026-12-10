-- Dados de exemplo, gerados por sorteio. Tudo aqui é inventado.
-- As datas são relativas a hoje, para o painel sempre ter movimento recente.
-- Uso:  psql "$URL_DE_ADMIN" -f sql/02-dados-ficticios.sql

begin;

truncate demo_painel.eventos_uso, demo_painel.cadastros, demo_painel.unidades, demo_painel.regioes;

select setseed(0.2026);

insert into demo_painel.regioes (id, nome) values
  (1, 'Região Fictícia Centro'),
  (2, 'Região Fictícia Leste'),
  (3, 'Região Fictícia Norte'),
  (4, 'Região Fictícia Oeste'),
  (5, 'Região Fictícia Sul');

-- 40 unidades, 8 por região; regiões de número maior aderiram mais.
insert into demo_painel.unidades (id, regiao_id, nome, ativada_em)
select n,
       (n - 1) / 8 + 1,
       'Unidade Exemplo ' || lpad(n::text, 2, '0'),
       case when random() < 0.45 + 0.1 * ((n - 1) / 8 + 1)
            then current_date - (5 + floor(random() * 326))::int
       end
  from generate_series(1, 40) as n;

-- Cadastros das unidades ativas, com preenchimento melhor em algumas regiões.
insert into demo_painel.cadastros (unidade_id, tem_foto, tem_contato, tem_documento, criado_em)
select u.id,
       random() < 0.25 + 0.1 * u.regiao_id,
       random() < 0.50 + 0.1 * u.regiao_id,
       random() < 0.35 + 0.1 * u.regiao_id,
       u.ativada_em + random() * (current_date - u.ativada_em) * interval '1 day'
  from demo_painel.unidades u
 cross join generate_series(1, 120) as g
 where u.ativada_em is not null
   and g <= 20 + (u.id * 37) % 100;

-- Eventos de uso dos últimos 120 dias, mais ralos no fim de semana.
insert into demo_painel.eventos_uso (unidade_id, usuario_id, acao, ocorrido_em)
select u.id,
       u.id * 10 + floor(random() * 4)::int,
       (array['consultou cadastro', 'consultou cadastro', 'consultou cadastro',
              'editou cadastro', 'editou cadastro', 'criou cadastro', 'anexou foto'])[1 + floor(random() * 7)::int],
       d.dia + interval '8 hours' + random() * interval '9 hours'
  from demo_painel.unidades u
 cross join generate_series(current_date - 119, current_date, interval '1 day') as d (dia)
 cross join generate_series(1, 5) as k
 where u.ativada_em is not null
   and d.dia >= u.ativada_em
   and random() < case when extract(isodow from d.dia) >= 6 then 0.08 else 0.2 + 0.1 * (u.id % 4) end;

commit;
