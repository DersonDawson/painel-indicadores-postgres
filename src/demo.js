// Modo demonstração: uma base fictícia em memória e uma versão em JavaScript de
// cada consulta de consultas.js, devolvendo linhas com as mesmas colunas.
// Serve para abrir o painel sem PostgreSQL. Nenhum dado aqui é real.

const DIA = 24 * 60 * 60 * 1000;
const NOMES_DE_REGIAO = ['Região Fictícia Centro', 'Região Fictícia Leste', 'Região Fictícia Norte',
  'Região Fictícia Oeste', 'Região Fictícia Sul'];
const ACOES = ['consultou cadastro', 'editou cadastro', 'criou cadastro', 'anexou foto'];

// Gerador pseudoaleatório pequeno e determinístico (mulberry32): mesma semente, mesma base.
function sorteador(semente) {
  let estado = semente >>> 0;
  return () => {
    estado = (estado + 0x6d2b79f5) >>> 0;
    let t = estado;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const inicioDoDia = instante => {
  const d = new Date(instante);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
};

export function criarBaseDemo(agora = new Date(), semente = 2026) {
  const sortear = sorteador(semente);
  const inteiro = (minimo, maximo) => minimo + Math.floor(sortear() * (maximo - minimo + 1));
  const hoje = inicioDoDia(agora);

  const regioes = NOMES_DE_REGIAO.map((nome, i) => ({ id: i + 1, nome }));
  const unidades = [];
  const eventos = [];

  for (const regiao of regioes) {
    // Cada região adota a plataforma em ritmo próprio e preenche os cadastros com cuidado diferente.
    const adesao = 0.45 + 0.1 * regiao.id;
    const capricho = 0.3 + 0.09 * regiao.id;
    for (let n = 0; n < 8; n += 1) {
      const id = unidades.length + 1;
      const ativa = sortear() < adesao;
      const unidade = {
        id,
        regiao_id: regiao.id,
        nome: `Unidade Exemplo ${String(id).padStart(2, '0')}`,
        ativada_em: ativa ? hoje - inteiro(5, 330) * DIA : null,
        cadastros: 0, com_foto: 0, com_contato: 0, com_documento: 0,
      };
      if (ativa) {
        unidade.cadastros = inteiro(20, 120);
        for (let c = 0; c < unidade.cadastros; c += 1) {
          if (sortear() < capricho - 0.1) unidade.com_foto += 1;
          if (sortear() < capricho + 0.15) unidade.com_contato += 1;
          if (sortear() < capricho) unidade.com_documento += 1;
        }
        const ritmo = inteiro(1, 5);
        for (let atras = 0; atras < 120; atras += 1) {
          const dia = hoje - atras * DIA;
          if (dia < unidade.ativada_em) break;
          const fimDeSemana = [0, 6].includes(new Date(dia).getUTCDay());
          const quantos = fimDeSemana ? inteiro(0, 1) : inteiro(0, ritmo);
          for (let k = 0; k < quantos; k += 1) {
            eventos.push({
              unidade_id: id,
              usuario_id: id * 10 + inteiro(0, 3),
              acao: ACOES[Math.min(ACOES.length - 1, Math.floor(sortear() * sortear() * ACOES.length * 1.6))],
              ocorrido_em: dia + inteiro(8, 17) * 60 * 60 * 1000,
            });
          }
        }
      }
      unidades.push(unidade);
    }
  }
  return { hoje, regioes, unidades, eventos };
}

const porNome = (a, b) => a.localeCompare(b, 'pt-BR');
const distintos = (lista, campo) => new Set(lista.map(item => item[campo])).size;

function eventosNoPeriodo(base, regiao, dias) {
  const inicio = base.hoje - (dias - 1) * DIA;
  const unidadesDaRegiao = new Set(base.unidades.filter(u => regiao === null || u.regiao_id === regiao).map(u => u.id));
  return base.eventos.filter(e => e.ocorrido_em >= inicio && unidadesDaRegiao.has(e.unidade_id));
}

// Cada função recebe os mesmos parâmetros posicionais da consulta SQL de mesmo nome.
const IMPLEMENTACOES = {
  regioes: base => [...base.regioes].sort((a, b) => porNome(a.nome, b.nome)),

  implantacao_por_regiao: (base, [regiao]) => base.regioes
    .filter(r => regiao === null || r.id === regiao)
    .map(r => {
      const unidades = base.unidades.filter(u => u.regiao_id === r.id);
      return { id: r.id, regiao: r.nome, unidades: unidades.length, ativadas: unidades.filter(u => u.ativada_em !== null).length };
    })
    .sort((a, b) => porNome(a.regiao, b.regiao)),

  implantacao_no_tempo: (base, [regiao]) => {
    const hoje = new Date(base.hoje);
    const linhas = [];
    for (let atras = 11; atras >= 0; atras -= 1) {
      const inicio = Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth() - atras, 1);
      const fim = Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth() - atras + 1, 1);
      linhas.push({
        mes: new Date(inicio).toISOString().slice(0, 7),
        ativadas: base.unidades.filter(u => u.ativada_em !== null && u.ativada_em < fim
          && (regiao === null || u.regiao_id === regiao)).length,
      });
    }
    return linhas;
  },

  qualidade_por_regiao: (base, [regiao]) => base.regioes
    .filter(r => regiao === null || r.id === regiao)
    .map(r => {
      const linha = { id: r.id, regiao: r.nome, cadastros: 0, com_foto: 0, com_contato: 0, com_documento: 0 };
      for (const u of base.unidades.filter(x => x.regiao_id === r.id)) {
        for (const campo of ['cadastros', 'com_foto', 'com_contato', 'com_documento']) linha[campo] += u[campo];
      }
      return linha;
    })
    .sort((a, b) => porNome(a.regiao, b.regiao)),

  uso_resumo: (base, [regiao, dias]) => {
    const eventos = eventosNoPeriodo(base, regiao, dias);
    return [{ eventos: eventos.length, usuarios: distintos(eventos, 'usuario_id') }];
  },

  uso_por_dia: (base, [regiao, dias]) => {
    const eventos = eventosNoPeriodo(base, regiao, dias);
    const linhas = [];
    for (let atras = dias - 1; atras >= 0; atras -= 1) {
      const dia = base.hoje - atras * DIA;
      const doDia = eventos.filter(e => e.ocorrido_em >= dia && e.ocorrido_em < dia + DIA);
      linhas.push({ dia: new Date(dia).toISOString().slice(0, 10), eventos: doDia.length, usuarios: distintos(doDia, 'usuario_id') });
    }
    return linhas;
  },

  uso_por_acao: (base, [regiao, dias]) => {
    const contagem = new Map();
    for (const e of eventosNoPeriodo(base, regiao, dias)) contagem.set(e.acao, (contagem.get(e.acao) ?? 0) + 1);
    return [...contagem].map(([acao, eventos]) => ({ acao, eventos }))
      .sort((a, b) => b.eventos - a.eventos || porNome(a.acao, b.acao));
  },

  unidades_mais_ativas: (base, [regiao, dias]) => {
    const grupos = new Map();
    for (const e of eventosNoPeriodo(base, regiao, dias)) {
      if (!grupos.has(e.unidade_id)) grupos.set(e.unidade_id, []);
      grupos.get(e.unidade_id).push(e);
    }
    return [...grupos].map(([id, eventos]) => {
      const unidade = base.unidades.find(u => u.id === id);
      return {
        unidade: unidade.nome,
        regiao: base.regioes.find(r => r.id === unidade.regiao_id).nome,
        eventos: eventos.length,
        usuarios: distintos(eventos, 'usuario_id'),
      };
    }).sort((a, b) => b.eventos - a.eventos || porNome(a.unidade, b.unidade)).slice(0, 10);
  },
};

export function executarDemo(base, nome, parametros) {
  const implementacao = IMPLEMENTACOES[nome];
  if (!implementacao) throw new Error(`Consulta sem versão de demonstração: ${nome}`);
  return implementacao(base, parametros);
}

export const CONSULTAS_DEMO = Object.keys(IMPLEMENTACOES);
