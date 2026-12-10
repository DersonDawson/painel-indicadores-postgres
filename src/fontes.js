// Fontes de dados do painel. As duas expõem a mesma interface:
//   fonte.executar(nome, parametros) -> Promise<linhas>
// de modo que o restante do código não sabe se está falando com o Postgres ou com a base fictícia.

import { criarConsultas } from './consultas.js';
import { criarBaseDemo, executarDemo, inicioDoDia } from './demo.js';

export function opcoesDoPool({ connectionString, ssl }) {
  return {
    connectionString,
    max: 3,
    // Segunda barreira, além do papel somente leitura: toda transação da sessão nasce read-only.
    options: '-c default_transaction_read_only=on',
    statement_timeout: 15000,
    connectionTimeoutMillis: 8000,
    ssl: ssl === 'require' ? true : ssl === 'no-verify' ? { rejectUnauthorized: false } : undefined,
  };
}

// `criarPool` é injetável para os testes; em uso normal o driver `pg` é carregado só aqui,
// então o modo demonstração funciona sem `npm install`.
export function fontePostgres({ connectionString, ssl, esquema, criarPool } = {}) {
  const consultas = criarConsultas(esquema);
  let pool;
  async function obterPool() {
    if (!pool) {
      const opcoes = opcoesDoPool({ connectionString, ssl });
      if (criarPool) {
        pool = criarPool(opcoes);
      } else {
        const { default: pg } = await import('pg');
        pool = new pg.Pool(opcoes);
      }
    }
    return pool;
  }
  return {
    nome: 'postgres',
    consultas: Object.keys(consultas),
    parametrosDe: (nome, filtros) => consultas[nome].parametros(filtros),
    async executar(nome, parametros) {
      const resultado = await (await obterPool()).query({ text: consultas[nome].texto, values: parametros });
      return resultado.rows;
    },
    async encerrar() {
      if (pool) await pool.end();
    },
  };
}

export function fonteDemo({ agora = () => new Date() } = {}) {
  const consultas = criarConsultas();
  let base;
  return {
    nome: 'demo',
    consultas: Object.keys(consultas),
    parametrosDe: (nome, filtros) => consultas[nome].parametros(filtros),
    async executar(nome, parametros) {
      const instante = agora();
      if (!base || base.hoje !== inicioDoDia(instante)) base = criarBaseDemo(instante);  // refaz na virada do dia
      return executarDemo(base, nome, parametros);
    },
    async encerrar() {},
  };
}

// Roda todas as consultas em paralelo e devolve { nome: linhas }.
export async function coletar(fonte, filtros) {
  const pares = await Promise.all(fonte.consultas.map(async nome => [
    nome, await fonte.executar(nome, fonte.parametrosDe(nome, filtros)),
  ]));
  return Object.fromEntries(pares);
}
