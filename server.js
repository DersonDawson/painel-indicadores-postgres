// Servidor do painel: entrega a página única e um endpoint JSON com os indicadores.
//
//   node server.js           usa o PostgreSQL configurado no .env (ou cai no modo demonstração)
//   node server.js --demo    força o modo demonstração, com dados fictícios em memória

import http from 'node:http';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { criarCache } from './src/cache.js';
import { ErroDeFiltro, montar, normalizarFiltros } from './src/consultas.js';
import { carregarEnv } from './src/env.js';
import { coletar, fonteDemo, fontePostgres } from './src/fontes.js';

const RAIZ = path.dirname(fileURLToPath(import.meta.url));
const PAGINA = path.join(RAIZ, 'public', 'painel.html');

const CABECALHOS_COMUNS = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
};
// A página não carrega nada de fora: estilos e script são embutidos.
const CSP = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src data:";

export function criarApp({ fonte, cacheSegundos = 60, agora = () => new Date(), registrar = console.error } = {}) {
  const cache = criarCache({ ttlMs: cacheSegundos * 1000 });

  function responderJson(res, status, corpo) {
    res.writeHead(status, { ...CABECALHOS_COMUNS, 'content-type': 'application/json; charset=utf-8' });
    res.end(typeof corpo === 'string' ? corpo : JSON.stringify(corpo));
  }

  async function painel(url, res) {
    let filtros;
    try {
      filtros = normalizarFiltros({ dias: url.searchParams.get('dias'), regiao: url.searchParams.get('regiao') });
    } catch (erro) {
      if (erro instanceof ErroDeFiltro) return responderJson(res, 400, { erro: erro.message });
      throw erro;
    }
    try {
      // Guarda o JSON já serializado: um acerto de cache não refaz consulta nem serialização.
      const corpo = await cache.obter(`${filtros.dias}|${filtros.regiao ?? ''}`, async () =>
        JSON.stringify(montar(await coletar(fonte, filtros), filtros, { fonte: fonte.nome, agora: agora() })));
      return responderJson(res, 200, corpo);
    } catch (erro) {
      registrar('[api/painel]', erro);  // o detalhe fica no terminal, não vai para o navegador
      return responderJson(res, 502, { erro: 'Não foi possível consultar a fonte de dados. Veja o terminal do servidor.' });
    }
  }

  return http.createServer(async (req, res) => {
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { ...CABECALHOS_COMUNS, allow: 'GET, HEAD' });
        return res.end();
      }
      const url = new URL(req.url, 'http://local');
      if (url.pathname === '/' || url.pathname === '/painel.html') {
        res.writeHead(200, { ...CABECALHOS_COMUNS, 'content-type': 'text/html; charset=utf-8', 'content-security-policy': CSP });
        return res.end(await readFile(PAGINA));
      }
      if (url.pathname === '/api/painel') return await painel(url, res);
      if (url.pathname === '/api/saude') return responderJson(res, 200, { ok: true, fonte: fonte.nome });
      return responderJson(res, 404, { erro: 'Não encontrado.' });
    } catch (erro) {
      registrar('[servidor]', erro);
      if (!res.headersSent) responderJson(res, 500, { erro: 'Erro interno.' });
      else res.end();
      return undefined;
    }
  });
}

export function escolherFonte(ambiente, argumentos = []) {
  const querDemo = argumentos.includes('--demo') || ambiente.MODO_DEMO === '1';
  if (!querDemo && ambiente.DATABASE_URL) {
    return fontePostgres({
      connectionString: ambiente.DATABASE_URL,
      ssl: ambiente.DATABASE_SSL,
      esquema: ambiente.DB_SCHEMA || 'demo_painel',
    });
  }
  return fonteDemo();
}

async function principal() {
  carregarEnv(path.join(RAIZ, '.env'));
  const fonte = escolherFonte(process.env, process.argv.slice(2));
  const porta = Number(process.env.PORT || 4173);
  const host = process.env.HOST || '127.0.0.1';
  const servidor = criarApp({ fonte, cacheSegundos: Number(process.env.CACHE_SEGUNDOS || 60) });

  servidor.listen(porta, host, () => {
    console.log(`Painel em http://${host === '0.0.0.0' ? 'localhost' : host}:${porta}`);
    console.log(fonte.nome === 'demo'
      ? 'Fonte: modo demonstração (dados fictícios em memória).'
      : 'Fonte: PostgreSQL, em sessão somente leitura.');
  });

  const encerrar = () => servidor.close(() => fonte.encerrar().finally(() => process.exit(0)));
  process.on('SIGINT', encerrar);
  process.on('SIGTERM', encerrar);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await principal();
}
