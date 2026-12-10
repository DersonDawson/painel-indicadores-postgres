// Leitor mínimo de arquivo .env (CHAVE=valor), para não depender de pacote externo.
// Variáveis já definidas no ambiente têm prioridade sobre o arquivo.

import { existsSync, readFileSync } from 'node:fs';

export function interpretarEnv(texto) {
  const pares = {};
  for (const linha of texto.split(/\r?\n/)) {
    const achado = linha.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!achado || linha.trimStart().startsWith('#')) continue;
    const valor = achado[2].replace(/^(['"])(.*)\1$/, '$2');
    if (valor !== '') pares[achado[1]] = valor;
  }
  return pares;
}

export function carregarEnv(caminho, ambiente = process.env) {
  if (!existsSync(caminho)) return false;
  for (const [chave, valor] of Object.entries(interpretarEnv(readFileSync(caminho, 'utf8')))) {
    if (ambiente[chave] === undefined) ambiente[chave] = valor;
  }
  return true;
}
