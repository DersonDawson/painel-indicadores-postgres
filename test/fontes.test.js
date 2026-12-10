import assert from 'node:assert/strict';
import { test } from 'node:test';

import { criarCache } from '../src/cache.js';
import { montar } from '../src/consultas.js';
import { criarBaseDemo, executarDemo } from '../src/demo.js';
import { interpretarEnv } from '../src/env.js';
import { coletar, fonteDemo, fontePostgres, opcoesDoPool } from '../src/fontes.js';

const AGORA = new Date('2026-06-15T12:00:00Z');
const painelDemo = async filtros => montar(await coletar(fonteDemo({ agora: () => AGORA }), filtros), filtros, { fonte: 'demo', agora: AGORA });

test('cache: reaproveita dentro do prazo e refaz depois dele', async () => {
  let relogio = 0;
  let chamadas = 0;
  const cache = criarCache({ ttlMs: 1000, agora: () => relogio });
  const produzir = async () => ++chamadas;
  assert.equal(await cache.obter('a', produzir), 1);
  relogio = 999;
  assert.equal(await cache.obter('a', produzir), 1);
  assert.equal(await cache.obter('b', produzir), 2);
  relogio = 1000;
  assert.equal(await cache.obter('a', produzir), 3);
});

test('cache: pedidos simultâneos compartilham uma única ida à fonte', async () => {
  let chamadas = 0;
  let liberar;
  const cache = criarCache();
  const produzir = () => { chamadas += 1; return new Promise(resolve => { liberar = resolve; }); };
  const pedidos = [cache.obter('k', produzir), cache.obter('k', produzir), cache.obter('k', produzir)];
  liberar('pronto');
  assert.deepEqual(await Promise.all(pedidos), ['pronto', 'pronto', 'pronto']);
  assert.equal(chamadas, 1);
});

test('cache: erro não fica guardado', async () => {
  const cache = criarCache();
  await assert.rejects(cache.obter('k', async () => { throw new Error('fora do ar'); }), /fora do ar/);
  assert.equal(await cache.obter('k', async () => 'voltou'), 'voltou');
});

test('cache: descarta as entradas mais antigas ao passar do máximo', async () => {
  const cache = criarCache({ maximo: 2 });
  for (const chave of ['a', 'b', 'c']) await cache.obter(chave, async () => chave);
  assert.equal(cache.tamanho(), 2);
  assert.equal(await cache.obter('a', async () => 'refeito'), 'refeito');
  assert.equal(await cache.obter('c', async () => 'não deveria refazer'), 'c');
});

test('demo: mesma data e semente geram a mesma base', () => {
  assert.deepEqual(criarBaseDemo(AGORA), criarBaseDemo(AGORA));
  assert.notDeepEqual(criarBaseDemo(AGORA, 1).eventos.length, 0);
  assert.throws(() => executarDemo(criarBaseDemo(AGORA), 'inexistente', []), /sem versão de demonstração/);
});

test('demo: painel completo é coerente', async () => {
  const painel = await painelDemo({ dias: 30, regiao: null });
  assert.equal(painel.fonte, 'demo');
  assert.equal(painel.regioes.length, 5);
  assert.equal(painel.resumo.unidades, 40);
  assert.ok(painel.resumo.ativadas > 0 && painel.resumo.ativadas <= 40);
  assert.equal(painel.uso.por_dia.length, 30);
  assert.equal(painel.uso.por_dia.at(-1).dia, '2026-06-15');
  assert.equal(painel.implantacao.no_tempo.length, 12);
  assert.equal(painel.implantacao.no_tempo.at(-1).mes, '2026-06');
  assert.equal(painel.implantacao.no_tempo.at(-1).ativadas, painel.resumo.ativadas);

  const acumulado = painel.implantacao.no_tempo.map(p => p.ativadas);
  assert.deepEqual(acumulado, [...acumulado].sort((a, b) => a - b), 'acumulado nunca diminui');

  const soma = lista => lista.reduce((total, item) => total + item.eventos, 0);
  assert.equal(soma(painel.uso.por_dia), painel.resumo.eventos);
  assert.equal(soma(painel.uso.por_acao), painel.resumo.eventos);
  assert.ok(painel.uso.unidades.length <= 10);
  for (const q of painel.qualidade.por_regiao) {
    assert.ok(q.com_foto <= q.cadastros && q.com_contato <= q.cadastros && q.com_documento <= q.cadastros);
  }
});

test('demo: filtro de região recorta, e as regiões somadas dão o total', async () => {
  const total = await painelDemo({ dias: 90, regiao: null });
  let eventos = 0;
  let ativadas = 0;
  for (const regiao of total.regioes) {
    const parcial = await painelDemo({ dias: 90, regiao: regiao.id });
    assert.deepEqual(parcial.implantacao.por_regiao.map(r => r.regiao), [regiao.nome]);
    assert.ok(parcial.uso.unidades.every(u => u.regiao === regiao.nome));
    eventos += parcial.resumo.eventos;
    ativadas += parcial.resumo.ativadas;
  }
  assert.equal(eventos, total.resumo.eventos);
  assert.equal(ativadas, total.resumo.ativadas);
});

test('demo: período menor nunca tem mais eventos que o maior', async () => {
  const [sete, trinta, noventa] = await Promise.all([7, 30, 90].map(dias => painelDemo({ dias, regiao: null })));
  assert.ok(sete.resumo.eventos <= trinta.resumo.eventos && trinta.resumo.eventos <= noventa.resumo.eventos);
  assert.equal(sete.uso.por_dia.length, 7);
});

test('postgres: sessão somente leitura e consultas enviadas com texto e valores separados', async () => {
  const recebidas = [];
  let opcoesRecebidas;
  const fonte = fontePostgres({
    connectionString: 'postgres://usuario:senha@localhost:5432/banco',
    ssl: 'require',
    esquema: 'demo_painel',
    criarPool: opcoes => {
      opcoesRecebidas = opcoes;
      return { query: async consulta => { recebidas.push(consulta); return { rows: [{ ok: 1 }] }; }, end: async () => {} };
    },
  });
  const linhas = await coletar(fonte, { dias: 7, regiao: 2 });

  assert.match(opcoesRecebidas.options, /default_transaction_read_only=on/);
  assert.equal(opcoesRecebidas.ssl, true);
  assert.equal(opcoesRecebidas.statement_timeout, 15000);
  assert.equal(recebidas.length, fonte.consultas.length);
  assert.deepEqual(linhas.uso_por_dia, [{ ok: 1 }]);
  const porDia = recebidas.find(c => c.text.includes('generate_series(current_date'));
  assert.deepEqual(porDia.values, [2, 7]);
  for (const consulta of recebidas) assert.equal(typeof consulta.text, 'string');
  await fonte.encerrar();
});

test('postgres: modos de TLS', () => {
  assert.equal(opcoesDoPool({ ssl: undefined }).ssl, undefined);
  assert.deepEqual(opcoesDoPool({ ssl: 'no-verify' }).ssl, { rejectUnauthorized: false });
});

test('env: interpreta pares, ignora comentários e valores vazios', () => {
  assert.deepEqual(interpretarEnv('# comentário\nA=1\n B = "dois" \n#C=3\nD=\nE=\'x=y\'\nlinha solta'), { A: '1', B: 'dois', E: 'x=y' });
});
