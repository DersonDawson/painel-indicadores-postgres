# Painel de indicadores em código (Node.js + PostgreSQL)

> **English summary.** A small "dashboard as code": a Node.js server runs parametrized, read-only SQL queries against PostgreSQL and serves a single HTML page showing rollout, data quality and usage indicators. This repository is a clean-room rewrite for portfolio purposes; it uses a fictitious schema and also runs in a demo mode with an in-memory fake dataset, so no database is needed to try it.

## Contexto

Este caso vem do meu trabalho com dados no CDIC-BR (Centro de Dados da Igreja Católica no Brasil, da CNBB). Ao lado de um observatório em Grafana, construí painéis em código para mostrar à gestão o andamento da implantação, a qualidade dos dados e o uso da plataforma.

O código aqui foi reescrito do zero para servir de portfólio. O esquema, as tabelas e os números são fictícios (ver [Aviso](#aviso)).

## O problema

A gestão precisa acompanhar três coisas sobre uma plataforma em implantação: quem já aderiu, se os dados cadastrados estão completos e se a plataforma está de fato sendo usada.

O painel que responde a isso precisa:

- ler o banco sem nenhum risco de alterá-lo;
- manter todas as consultas em um lugar só, versionadas e revisáveis;
- não deixar credenciais no repositório;
- abrir em qualquer navegador, sem etapa de build;
- não repetir as mesmas consultas a cada tela aberta ou atualização.

## A solução

Um servidor Node.js pequeno, com uma única dependência (o driver `pg`, carregado só quando há banco configurado). As consultas ficam em um módulo, todas parametrizadas e somente leitura. O resultado passa por um cache em memória e chega ao navegador como JSON. A página é um único arquivo HTML, com estilos, script e gráficos em SVG escritos à mão.

```mermaid
flowchart LR
    N[Navegador: painel.html] -->|"GET /api/painel"| S[server.js]
    S --> V[Validação dos filtros]
    V --> C{Cache válido?}
    C -->|sim| S
    C -->|não| F[Fonte de dados]
    F -->|DATABASE_URL definido| P[(PostgreSQL, papel somente leitura)]
    F -->|modo demonstração| D[Base fictícia em memória]
    P --> M[montar: linhas para indicadores]
    D --> M
    M --> C
    Q[src/consultas.js] -. texto e parâmetros .-> F
```

## Como funciona

1. **Consultas em um módulo** (`src/consultas.js`). Cada indicador é uma entrada com o texto SQL e a função que monta seus parâmetros. Os filtros (período e região) entram sempre como `$1` e `$2`. O único texto interpolado é o nome do esquema, validado por expressão regular antes de entrar no SQL.
2. **Filtros validados** (`normalizarFiltros`). O período só aceita 7, 30 ou 90 dias; a região só aceita inteiro. Qualquer outra coisa recebe `400` e nem chega à fonte de dados.
3. **Fonte de dados** (`src/fontes.js`). Duas implementações com a mesma interface: PostgreSQL e demonstração. No PostgreSQL, o pool abre sessões com `default_transaction_read_only=on` e tempo máximo por consulta.
4. **Modo demonstração** (`src/demo.js`). Uma base fictícia gerada por sorteio com semente fixa e uma versão em JavaScript de cada consulta, devolvendo as mesmas colunas. Um teste garante que toda consulta SQL tem sua versão de demonstração.
5. **Montagem** (`montar`). Converte as linhas em um objeto único com resumo, implantação, qualidade e uso. Percentual sem denominador vira `null`, não zero.
6. **Cache** (`src/cache.js`). Guarda o JSON pronto por combinação de filtros, com prazo de validade. Pedidos simultâneos para a mesma chave compartilham uma única ida ao banco. Erros não ficam guardados.
7. **Página** (`public/painel.html`). Busca `/api/painel`, desenha os cartões, as tabelas e os gráficos, e se atualiza a cada minuto. Tem tema claro e escuro e não carrega nada de fora.

Indicadores do painel de exemplo:

| Bloco | O que mostra |
|---|---|
| Implantação | unidades ativadas acumuladas por mês; percentual de unidades ativadas por região |
| Qualidade dos dados | percentual de cadastros com foto, contato e documento, por região |
| Uso | eventos por dia; eventos por tipo de ação; unidades mais ativas; usuários ativos no período |

## Como rodar

Requisito: Node.js 20 ou mais novo.

### Modo demonstração (sem banco, sem `npm install`)

```bash
node server.js --demo
```

Abra `http://127.0.0.1:4173`. O selo "dados de demonstração" aparece no topo da página.

### Testes

```bash
node --test
```

Os testes não precisam de PostgreSQL nem de `npm install`: usam o modo demonstração e um pool falso.

### Com PostgreSQL

```bash
npm install                      # instala o driver pg

# como administrador do banco: esquema, dados fictícios e papel somente leitura
psql "$URL_DE_ADMIN" -f sql/01-esquema.sql
psql "$URL_DE_ADMIN" -f sql/02-dados-ficticios.sql
psql "$URL_DE_ADMIN" -f sql/03-papel-somente-leitura.sql   # troque a senha no arquivo antes

cp .env.example .env             # preencha DATABASE_URL com o papel painel_leitura
node server.js
```

Observação honesta: neste repositório, o caminho com PostgreSQL é coberto por testes com um pool falso (texto e parâmetros de cada consulta, opções da sessão). Os arquivos `.sql` e as consultas não foram executados contra um servidor PostgreSQL neste ambiente de portfólio; o que roda de ponta a ponta aqui é o modo demonstração.

## Decisões de projeto

- **Painel em código, ao lado do Grafana.** O Grafana cobre bem a exploração e o monitoramento. Um painel em código serve quando a apresentação precisa ser sob medida, e traz revisão por diff e testes.
- **Somente leitura em três camadas.** Papel do banco só com `SELECT` (`sql/03-papel-somente-leitura.sql`), sessão aberta como somente leitura, e servidor HTTP que só responde a `GET`. Um teste reprova qualquer consulta que não comece com `SELECT` ou `WITH`.
- **Parâmetros, nunca concatenação.** Um teste confere que os marcadores `$n` de cada consulta batem com a lista de parâmetros.
- **Sem segredos no repositório.** A conexão vem do `.env`, que está no `.gitignore`. O `.env.example` só tem marcadores. Erros do banco vão para o terminal do servidor; o navegador recebe uma mensagem genérica.
- **Cache simples em vez de infraestrutura.** Um `Map` com prazo resolve o caso de várias telas abertas no mesmo painel. O prazo é configurável por `CACHE_SEGUNDOS`.
- **Uma página, sem build.** HTML, CSS e JavaScript em um arquivo, com gráficos em SVG feitos à mão. Qualquer pessoa abre o arquivo e entende de onde vem cada número. A política de conteúdo (`Content-Security-Policy`) bloqueia qualquer recurso externo.
- **Gráficos sóbrios.** Uma cor de série, eixo com valores redondos, rótulo só no último ponto, dica ao passar o cursor e tabela onde a leitura exata importa.
- **Demonstração com a mesma forma dos dados reais.** O modo demonstração devolve as mesmas colunas das consultas, então a página e a montagem são exercitadas de verdade nos testes.

## Estrutura do repositório

```
painel-indicadores-postgres/
├── server.js                  servidor HTTP, rotas, escolha da fonte
├── src/
│   ├── consultas.js           consultas parametrizadas, validação de filtros, montagem
│   ├── fontes.js              fonte PostgreSQL e fonte de demonstração
│   ├── demo.js                base fictícia em memória e consultas equivalentes
│   ├── cache.js               cache em memória com prazo
│   └── env.js                 leitor mínimo de .env
├── public/painel.html         página única do painel
├── sql/
│   ├── 01-esquema.sql         esquema fictício
│   ├── 02-dados-ficticios.sql dados de exemplo gerados por sorteio
│   └── 03-papel-somente-leitura.sql
├── test/                      node:test
├── .env.example
└── package.json
```

## Aviso

Código reescrito para fins de portfólio, com dados fictícios. Este repositório não contém código nem dados proprietários: o esquema, os nomes de tabelas, as regiões, as unidades e os números foram inventados para a demonstração.

## Licença

[MIT](LICENSE) © 2026 Anderson Machado Morais
