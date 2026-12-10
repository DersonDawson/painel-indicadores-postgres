// Todas as consultas do painel ficam neste arquivo.
//
// Regras:
//  - só leitura (SELECT / WITH ... SELECT);
//  - valores de filtro entram sempre como parâmetros ($1, $2), nunca por concatenação;
//  - o nome do esquema é o único texto interpolado e, por isso, é validado antes.
//
// O esquema usado aqui é fictício (ver sql/01-esquema.sql).

export const PERIODOS_ACEITOS = [7, 30, 90];
export const PERIODO_PADRAO = 30;

export class ErroDeFiltro extends Error {}

export function validarEsquema(nome) {
  if (typeof nome !== 'string' || !/^[a-z_][a-z0-9_]{0,62}$/.test(nome)) {
    throw new Error('Nome de esquema inválido: use apenas letras minúsculas, dígitos e "_".');
  }
  return nome;
}

// Converte os parâmetros da URL em filtros confiáveis. Qualquer coisa fora do esperado vira erro 400.
export function normalizarFiltros({ dias, regiao } = {}) {
  let periodo = PERIODO_PADRAO;
  if (dias !== undefined && dias !== null && dias !== '') {
    periodo = Number(dias);
    if (!PERIODOS_ACEITOS.includes(periodo)) {
      throw new ErroDeFiltro(`Período inválido. Use um de: ${PERIODOS_ACEITOS.join(', ')}.`);
    }
  }
  let idRegiao = null;
  if (regiao !== undefined && regiao !== null && regiao !== '') {
    if (!/^\d{1,9}$/.test(String(regiao))) throw new ErroDeFiltro('Região inválida.');
    idRegiao = Number(regiao);
  }
  return { dias: periodo, regiao: idRegiao };
}

// Devolve { nome: { texto, parametros(filtros) } } para o esquema informado.
export function criarConsultas(esquema = 'demo_painel') {
  const s = validarEsquema(esquema);
  const soRegiao = f => [f.regiao];
  const regiaoEPeriodo = f => [f.regiao, f.dias];

  // Eventos dentro do período e da região escolhidos; reaproveitado pelas consultas de uso.
  const eventosNoPeriodo = `
    select e.id, e.usuario_id, e.acao, e.ocorrido_em, e.unidade_id
      from ${s}.eventos_uso e
      join ${s}.unidades u on u.id = e.unidade_id
     where ($1::int is null or u.regiao_id = $1::int)
       and e.ocorrido_em >= current_date - ($2::int - 1)`;

  return {
    regioes: {
      texto: `select r.id, r.nome from ${s}.regioes r order by r.nome`,
      parametros: () => [],
    },

    implantacao_por_regiao: {
      texto: `
        select r.id, r.nome as regiao,
               count(u.id)::int as unidades,
               count(u.ativada_em)::int as ativadas
          from ${s}.regioes r
          left join ${s}.unidades u on u.regiao_id = r.id
         where ($1::int is null or r.id = $1::int)
         group by r.id, r.nome
         order by r.nome`,
      parametros: soRegiao,
    },

    implantacao_no_tempo: {
      texto: `
        with meses as (
          select generate_series(date_trunc('month', current_date) - interval '11 months',
                                 date_trunc('month', current_date), interval '1 month') as inicio
        )
        select to_char(m.inicio, 'YYYY-MM') as mes,
               (select count(*)::int
                  from ${s}.unidades u
                 where u.ativada_em < m.inicio + interval '1 month'
                   and ($1::int is null or u.regiao_id = $1::int)) as ativadas
          from meses m
         order by m.inicio`,
      parametros: soRegiao,
    },

    qualidade_por_regiao: {
      texto: `
        select r.id, r.nome as regiao,
               count(c.id)::int as cadastros,
               count(c.id) filter (where c.tem_foto)::int as com_foto,
               count(c.id) filter (where c.tem_contato)::int as com_contato,
               count(c.id) filter (where c.tem_documento)::int as com_documento
          from ${s}.regioes r
          left join ${s}.unidades u on u.regiao_id = r.id
          left join ${s}.cadastros c on c.unidade_id = u.id
         where ($1::int is null or r.id = $1::int)
         group by r.id, r.nome
         order by r.nome`,
      parametros: soRegiao,
    },

    uso_resumo: {
      texto: `
        select count(*)::int as eventos, count(distinct e.usuario_id)::int as usuarios
          from (${eventosNoPeriodo}) e`,
      parametros: regiaoEPeriodo,
    },

    uso_por_dia: {
      texto: `
        with dias as (
          select generate_series(current_date - ($2::int - 1), current_date, interval '1 day')::date as dia
        )
        select to_char(d.dia, 'YYYY-MM-DD') as dia,
               count(e.id)::int as eventos,
               count(distinct e.usuario_id)::int as usuarios
          from dias d
          left join (${eventosNoPeriodo}) e on e.ocorrido_em::date = d.dia
         group by d.dia
         order by d.dia`,
      parametros: regiaoEPeriodo,
    },

    uso_por_acao: {
      texto: `
        select e.acao, count(*)::int as eventos
          from (${eventosNoPeriodo}) e
         group by e.acao
         order by eventos desc, e.acao`,
      parametros: regiaoEPeriodo,
    },

    unidades_mais_ativas: {
      texto: `
        select u.nome as unidade, r.nome as regiao,
               count(*)::int as eventos,
               count(distinct e.usuario_id)::int as usuarios
          from (${eventosNoPeriodo}) e
          join ${s}.unidades u on u.id = e.unidade_id
          join ${s}.regioes r on r.id = u.regiao_id
         group by u.id, u.nome, r.nome
         order by eventos desc, u.nome
         limit 10`,
      parametros: regiaoEPeriodo,
    },
  };
}

const numero = valor => Number(valor) || 0;
const percentual = (parte, todo) => (todo > 0 ? Math.round((1000 * parte) / todo) / 10 : null);

// Transforma as linhas cruas (do Postgres ou do modo demonstração) no objeto que a página consome.
export function montar(linhas, filtros, { fonte = 'postgres', agora = new Date() } = {}) {
  const implantacao = (linhas.implantacao_por_regiao ?? []).map(l => ({
    regiao: l.regiao,
    unidades: numero(l.unidades),
    ativadas: numero(l.ativadas),
    pct_ativadas: percentual(numero(l.ativadas), numero(l.unidades)),
  }));
  const qualidade = (linhas.qualidade_por_regiao ?? []).map(l => {
    const cadastros = numero(l.cadastros);
    return {
      regiao: l.regiao,
      cadastros,
      com_foto: numero(l.com_foto),
      com_contato: numero(l.com_contato),
      com_documento: numero(l.com_documento),
      pct_foto: percentual(numero(l.com_foto), cadastros),
      pct_contato: percentual(numero(l.com_contato), cadastros),
      pct_documento: percentual(numero(l.com_documento), cadastros),
    };
  });
  const soma = (lista, campo) => lista.reduce((total, item) => total + item[campo], 0);
  const unidades = soma(implantacao, 'unidades');
  const ativadas = soma(implantacao, 'ativadas');
  const cadastros = soma(qualidade, 'cadastros');
  const uso = (linhas.uso_resumo ?? [])[0] ?? {};

  return {
    gerado_em: agora.toISOString(),
    fonte,
    filtros,
    regioes: (linhas.regioes ?? []).map(l => ({ id: numero(l.id), nome: l.nome })),
    resumo: {
      unidades,
      ativadas,
      pct_ativadas: percentual(ativadas, unidades),
      cadastros,
      pct_foto: percentual(soma(qualidade, 'com_foto'), cadastros),
      pct_contato: percentual(soma(qualidade, 'com_contato'), cadastros),
      pct_documento: percentual(soma(qualidade, 'com_documento'), cadastros),
      eventos: numero(uso.eventos),
      usuarios_ativos: numero(uso.usuarios),
    },
    implantacao: {
      por_regiao: implantacao,
      no_tempo: (linhas.implantacao_no_tempo ?? []).map(l => ({ mes: l.mes, ativadas: numero(l.ativadas) })),
    },
    qualidade: { por_regiao: qualidade },
    uso: {
      por_dia: (linhas.uso_por_dia ?? []).map(l => ({ dia: l.dia, eventos: numero(l.eventos), usuarios: numero(l.usuarios) })),
      por_acao: (linhas.uso_por_acao ?? []).map(l => ({ acao: l.acao, eventos: numero(l.eventos) })),
      unidades: (linhas.unidades_mais_ativas ?? []).map(l => ({
        unidade: l.unidade, regiao: l.regiao, eventos: numero(l.eventos), usuarios: numero(l.usuarios),
      })),
    },
  };
}
