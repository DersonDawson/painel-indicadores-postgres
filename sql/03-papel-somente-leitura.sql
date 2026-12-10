-- Papel que o painel usa para se conectar: só enxerga o esquema do painel e só lê.
-- Troque a senha antes de executar e guarde-a apenas no .env (que não vai para o repositório).
-- Uso:  psql "$URL_DE_ADMIN" -f sql/03-papel-somente-leitura.sql

create role painel_leitura login password 'TROQUE_ESTA_SENHA';

-- Sem permissões herdadas de PUBLIC além do necessário.
revoke all on schema demo_painel from painel_leitura;
grant usage on schema demo_painel to painel_leitura;
grant select on all tables in schema demo_painel to painel_leitura;
alter default privileges in schema demo_painel grant select on tables to painel_leitura;

-- Mesmo que alguém conceda escrita por engano, as transações deste papel nascem somente leitura,
-- e nenhuma consulta dele passa de 15 segundos.
alter role painel_leitura set default_transaction_read_only = on;
alter role painel_leitura set statement_timeout = '15s';
