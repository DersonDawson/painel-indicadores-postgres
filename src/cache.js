// Cache em memória com prazo de validade.
//
// O painel fica aberto em várias telas e se atualiza sozinho; sem cache, cada aba
// dispararia todas as consultas a cada atualização. Aqui, pedidos iguais dentro do
// prazo recebem a mesma resposta, e pedidos simultâneos compartilham a mesma ida ao banco.

export function criarCache({ ttlMs = 60000, maximo = 50, agora = Date.now } = {}) {
  const prontos = new Map();    // chave -> { valor, em }
  const emCurso = new Map();    // chave -> Promise

  async function obter(chave, produzir) {
    const guardado = prontos.get(chave);
    if (guardado && agora() - guardado.em < ttlMs) return guardado.valor;
    if (emCurso.has(chave)) return emCurso.get(chave);

    const promessa = (async () => {
      try {
        const valor = await produzir();
        prontos.delete(chave);
        prontos.set(chave, { valor, em: agora() });
        while (prontos.size > maximo) prontos.delete(prontos.keys().next().value);  // descarta o mais antigo
        return valor;
      } finally {
        emCurso.delete(chave);  // erro não fica guardado: o próximo pedido tenta de novo
      }
    })();
    emCurso.set(chave, promessa);
    return promessa;
  }

  return { obter, tamanho: () => prontos.size, limpar: () => prontos.clear() };
}
