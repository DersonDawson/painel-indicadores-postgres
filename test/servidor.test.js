import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';

import { criarApp, escolherFonte } from '../server.js';
import { fonteDemo } from '../src/fontes.js';

// Fonte de demonstração que conta as idas à "base", para observar o cache.
function fonteContada() {
  const fonte = fonteDemo({ agora: () => new Date('2026-06-15T12:00:00Z') });
  const original = fonte.executar;
  fonte.chamadas = 0;
  fonte.executar = (...argumentos) => { fonte.chamadas += 1; return original(...argumentos); };
  return fonte;
}

async function subir(opcoes) {
  const servidor = criarApp({ registrar: () => {}, ...opcoes });
  await new Promise(resolve => servidor.listen(0, '127.0.0.1', resolve));
  return { servidor, base: `http://127.0.0.1:${servidor.address().port}` };
}

let app;
let fonte;
before(async () => { fonte = fonteContada(); app = await subir({ fonte }); });
after(() => app.servidor.close());

test('GET / entrega a página com política de conteúdo restrita', async () => {
  const resposta = await fetch(app.base + '/');
  assert.equal(resposta.status, 200);
  assert.match(resposta.headers.get('content-type'), /text\/html/);
  assert.match(resposta.headers.get('content-security-policy'), /default-src 'none'/);
  const html = await resposta.text();
  assert.match(html, /Painel de indicadores/);
  assert.doesNotMatch(html, /<script[^>]+src=|<link[^>]+href=|https?:\/\/(?!www\.w3\.org)/, 'a página não carrega nada de fora');
});

test('GET /api/painel devolve os indicadores e usa o cache no segundo pedido', async () => {
  const primeiro = await fetch(app.base + '/api/painel?dias=7');
  assert.equal(primeiro.status, 200);
  assert.equal(primeiro.headers.get('cache-control'), 'no-store');
  const painel = await primeiro.json();
  assert.equal(painel.fonte, 'demo');
  assert.deepEqual(painel.filtros, { dias: 7, regiao: null });
  assert.equal(painel.uso.por_dia.length, 7);

  const depoisDoPrimeiro = fonte.chamadas;
  assert.equal(depoisDoPrimeiro, fonte.consultas.length);
  assert.deepEqual(await (await fetch(app.base + '/api/painel?dias=7')).json(), painel);
  assert.equal(fonte.chamadas, depoisDoPrimeiro, 'segundo pedido igual não consulta de novo');

  await fetch(app.base + '/api/painel?dias=7&regiao=1');
  assert.equal(fonte.chamadas, depoisDoPrimeiro * 2, 'filtro diferente é outra entrada de cache');
});

test('filtros inválidos recebem 400 sem tocar na fonte', async () => {
  const antes = fonte.chamadas;
  for (const consulta of ['dias=31', 'dias=abc', 'regiao=1%3Bdrop', 'regiao=-2']) {
    const resposta = await fetch(`${app.base}/api/painel?${consulta}`);
    assert.equal(resposta.status, 400, consulta);
    assert.ok((await resposta.json()).erro);
  }
  assert.equal(fonte.chamadas, antes);
});

test('rotas desconhecidas e métodos de escrita', async () => {
  assert.equal((await fetch(app.base + '/nao-existe')).status, 404);
  assert.equal((await fetch(app.base + '/.env')).status, 404);
  const escrita = await fetch(app.base + '/api/painel', { method: 'POST', body: '{}' });
  assert.equal(escrita.status, 405);
  assert.deepEqual(await (await fetch(app.base + '/api/saude')).json(), { ok: true, fonte: 'demo' });
});

test('falha da fonte vira 502 genérico; o detalhe fica só no registro do servidor', async () => {
  const registros = [];
  const quebrada = {
    nome: 'postgres',
    consultas: ['regioes'],
    parametrosDe: () => [],
    executar: async () => { throw new Error('password authentication failed for user "segredo"'); },
  };
  const outro = await subir({ fonte: quebrada, registrar: (...partes) => registros.push(partes) });
  try {
    const resposta = await fetch(outro.base + '/api/painel');
    const texto = await resposta.text();
    assert.equal(resposta.status, 502);
    assert.doesNotMatch(texto, /segredo|password/);
    assert.equal(registros.length, 1);
  } finally {
    outro.servidor.close();
  }
});

test('escolha da fonte: demonstração quando pedido ou quando não há banco configurado', () => {
  assert.equal(escolherFonte({}, []).nome, 'demo');
  assert.equal(escolherFonte({ DATABASE_URL: 'postgres://u:s@localhost/b' }, ['--demo']).nome, 'demo');
  assert.equal(escolherFonte({ DATABASE_URL: 'postgres://u:s@localhost/b', MODO_DEMO: '1' }, []).nome, 'demo');
  assert.equal(escolherFonte({ DATABASE_URL: 'postgres://u:s@localhost/b' }, []).nome, 'postgres');
  assert.throws(() => escolherFonte({ DATABASE_URL: 'postgres://u:s@localhost/b', DB_SCHEMA: 'x;y' }, []), /esquema inválido/);
});
