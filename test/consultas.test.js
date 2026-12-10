import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ErroDeFiltro, criarConsultas, montar, normalizarFiltros, validarEsquema } from '../src/consultas.js';
import { CONSULTAS_DEMO } from '../src/demo.js';

const consultas = criarConsultas('demo_painel');
const filtros = { dias: 30, regiao: 3 };

test('toda consulta é somente leitura e de comando único', () => {
  for (const [nome, { texto }] of Object.entries(consultas)) {
    assert.match(texto.trim(), /^(select|with)\b/i, nome);
    assert.doesNotMatch(texto, /\b(insert|update|delete|drop|alter|create|truncate|grant|revoke|copy|call|do)\b/i, nome);
    assert.ok(!texto.includes(';'), `${nome} não pode ter ";"`);
  }
});

test('os marcadores $n batem com a lista de parâmetros de cada consulta', () => {
  for (const [nome, { texto, parametros }] of Object.entries(consultas)) {
    const usados = new Set([...texto.matchAll(/\$(\d+)/g)].map(m => Number(m[1])));
    const valores = parametros(filtros);
    assert.deepEqual([...usados].sort(), valores.map((_, i) => i + 1), nome);
  }
  assert.deepEqual(consultas.uso_por_dia.parametros(filtros), [3, 30]);
  assert.deepEqual(consultas.implantacao_por_regiao.parametros({ dias: 7, regiao: null }), [null]);
});

test('toda consulta tem versão de demonstração e vice-versa', () => {
  assert.deepEqual(Object.keys(consultas).sort(), [...CONSULTAS_DEMO].sort());
});

test('nome de esquema é validado antes de entrar no SQL', () => {
  assert.equal(validarEsquema('painel_2'), 'painel_2');
  for (const ruim of ['', 'a b', 'x; drop table y', 'Publico', 'a.b', '"x"', null, 'a'.repeat(64)]) {
    assert.throws(() => criarConsultas(ruim), /esquema inválido/, String(ruim));
  }
  assert.match(criarConsultas('outro').regioes.texto, /from outro\.regioes/);
});

test('normalizarFiltros aceita o esperado e aplica padrões', () => {
  assert.deepEqual(normalizarFiltros({}), { dias: 30, regiao: null });
  assert.deepEqual(normalizarFiltros({ dias: null, regiao: '' }), { dias: 30, regiao: null });
  assert.deepEqual(normalizarFiltros({ dias: '7', regiao: '12' }), { dias: 7, regiao: 12 });
});

test('normalizarFiltros recusa valores fora da lista ou malformados', () => {
  for (const ruim of [{ dias: '31' }, { dias: 'abc' }, { dias: '7 or 1=1' }, { regiao: '-1' }, { regiao: '1; select 1' },
    { regiao: '1.5' }, { regiao: '12345678901' }]) {
    assert.throws(() => normalizarFiltros(ruim), ErroDeFiltro, JSON.stringify(ruim));
  }
});

test('montar converte números que o driver devolve como texto e calcula percentuais', () => {
  const painel = montar({
    regioes: [{ id: '1', nome: 'A' }],
    implantacao_por_regiao: [{ regiao: 'A', unidades: '8', ativadas: '6' }, { regiao: 'B', unidades: '0', ativadas: '0' }],
    implantacao_no_tempo: [{ mes: '2026-01', ativadas: '6' }],
    qualidade_por_regiao: [{ regiao: 'A', cadastros: '3', com_foto: '1', com_contato: '3', com_documento: '0' },
      { regiao: 'B', cadastros: '0', com_foto: '0', com_contato: '0', com_documento: '0' }],
    uso_resumo: [{ eventos: '42', usuarios: '5' }],
    uso_por_dia: [{ dia: '2026-01-01', eventos: '42', usuarios: '5' }],
    uso_por_acao: [{ acao: 'x', eventos: '42' }],
    unidades_mais_ativas: [{ unidade: 'U', regiao: 'A', eventos: '42', usuarios: '5' }],
  }, { dias: 7, regiao: null }, { fonte: 'postgres', agora: new Date('2026-01-02T03:04:05Z') });

  assert.equal(painel.gerado_em, '2026-01-02T03:04:05.000Z');
  assert.deepEqual(painel.resumo, {
    unidades: 8, ativadas: 6, pct_ativadas: 75, cadastros: 3,
    pct_foto: 33.3, pct_contato: 100, pct_documento: 0, eventos: 42, usuarios_ativos: 5,
  });
  assert.equal(painel.implantacao.por_regiao[1].pct_ativadas, null);  // sem unidades: não inventa 0%
  assert.equal(painel.qualidade.por_regiao[1].pct_foto, null);
  assert.deepEqual(painel.uso.por_dia, [{ dia: '2026-01-01', eventos: 42, usuarios: 5 }]);
  assert.deepEqual(painel.regioes, [{ id: 1, nome: 'A' }]);
});

test('montar tolera fonte sem linhas', () => {
  const painel = montar({}, { dias: 30, regiao: null });
  assert.equal(painel.resumo.unidades, 0);
  assert.equal(painel.resumo.pct_ativadas, null);
  assert.deepEqual(painel.uso.unidades, []);
});
