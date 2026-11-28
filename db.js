/*
 * Banco de dados da Barbearia Seu João.
 * Usa IndexedDB (banco nativo do navegador) com espelhos em localStorage e
 * window.name, para os cadastros sobreviverem a recarregamentos mesmo em
 * pré-visualizações que limpam o armazenamento do navegador.
 * A estrutura equivalente em SQL está em banco-de-dados/schema.sql.
 */
const BancoDados = (() => {
  'use strict';

  const NOME_BANCO = 'barbearia_seu_joao';
  const STORE = 'usuarios';
  const CHAVE_FALLBACK = 'bsj_usuarios';
  const VERSAO = 1;
  const API = 'http://localhost:8080/api/usuarios';

  let conexao = null;
  let apiDisponivel = null;

  // Quando o servidor local está rodando, ele é a fonte oficial dos cadastros
  // (arquivo em disco). Sem servidor, o app continua funcionando só no navegador.
  async function usarAPI() {
    if (apiDisponivel === null) {
      try {
        const resposta = await fetch(API, { cache: 'no-store' });
        apiDisponivel = resposta.ok;
      } catch (erro) {
        apiDisponivel = false;
      }
    }
    return apiDisponivel;
  }

  async function listaAPI() {
    const resposta = await fetch(API, { cache: 'no-store' });
    if (!resposta.ok) throw new Error('Falha ao consultar o servidor');
    const dados = await resposta.json();
    return Array.isArray(dados) ? dados : [];
  }

  function abrir() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error('IndexedDB indisponível'));
        return;
      }
      const req = indexedDB.open(NOME_BANCO, VERSAO);

      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE)) {
          const tabela = db.createObjectStore(STORE, { keyPath: 'email' });
          tabela.createIndex('criadoEm', 'criadoEm');
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('Falha ao abrir o banco'));
      req.onblocked = () => reject(new Error('Banco bloqueado por outra aba'));
    });
  }

  async function obterConexao() {
    if (!conexao) conexao = await abrir();
    return conexao;
  }

  // Executa uma operação no IndexedDB e resolve quando a transação termina.
  function operacao(modo, callback) {
    return obterConexao().then(db => new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, modo);
      const tabela = tx.objectStore(STORE);
      let requisicao;
      try {
        requisicao = callback(tabela);
      } catch (erro) {
        reject(erro);
        return;
      }
      tx.oncomplete = () => resolve(requisicao ? requisicao.result : undefined);
      tx.onerror = () => reject(tx.error || new Error('Erro na transação'));
      tx.onabort = () => reject(tx.error || new Error('Transação cancelada'));
    }));
  }

  function listaLocal() {
    try {
      const dados = JSON.parse(localStorage.getItem(CHAVE_FALLBACK));
      return Array.isArray(dados) ? dados : [];
    } catch (erro) {
      return [];
    }
  }

  function salvarLocal(usuario) {
    const lista = listaLocal();
    const indice = lista.findIndex(u => u.email === usuario.email);
    if (indice >= 0) lista[indice] = usuario;
    else lista.push(usuario);
    localStorage.setItem(CHAVE_FALLBACK, JSON.stringify(lista));
  }

  // Espelho extra em window.name: sobrevive a reloads mesmo quando o
  // navegador apaga IndexedDB e localStorage (ocorre no file:// preview).
  const Janela = {
    ler() {
      try {
        const bruto = window.name || '';
        if (!bruto.startsWith('bsj:')) return {};
        const dados = JSON.parse(bruto.slice(4));
        return dados && typeof dados === 'object' ? dados : {};
      } catch (erro) {
        return {};
      }
    },

    escrever(dados) {
      window.name = `bsj:${JSON.stringify(dados)}`;
    },

    usuarios() {
      const lista = Janela.ler().usuarios;
      return Array.isArray(lista) ? lista : [];
    },

    salvarUsuarios(lista) {
      Janela.escrever({ ...Janela.ler(), usuarios: lista });
    }
  };
  window.bsjJanela = Janela;

  function salvarJanela(usuario) {
    const lista = Janela.usuarios();
    const indice = lista.findIndex(u => u.email === usuario.email);
    if (indice >= 0) lista[indice] = usuario;
    else lista.push(usuario);
    Janela.salvarUsuarios(lista);
  }

  return {
    // INSERT OR REPLACE: a chave é o e-mail (único).
    // Grava também no localStorage como espelho, para o cadastro sobreviver
    // quando o navegador limpar o IndexedDB (comum em pré-visualizações).
    async salvar(usuario) {
      if (await usarAPI()) {
        try {
          const resposta = await fetch(API, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(usuario)
          });
          if (resposta.ok) return true;
        } catch (erro) {
          apiDisponivel = false;
        }
      }
      try {
        await operacao('readwrite', tabela => tabela.put(usuario));
      } catch (erro) {
        // segue para os espelhos abaixo
      }
      salvarLocal(usuario);
      salvarJanela(usuario);
      return true;
    },

    // SELECT ... WHERE email = ?
    async buscar(email) {
      const chave = String(email || '').trim().toLowerCase();
      if (await usarAPI()) {
        try {
          const encontrado = (await listaAPI()).find(u => u.email === chave);
          if (encontrado) return encontrado;
        } catch (erro) {
          apiDisponivel = false;
        }
      }
      try {
        const encontrado = await operacao('readonly', tabela => tabela.get(chave));
        if (encontrado) return encontrado;
      } catch (erro) {
        // tenta os espelhos abaixo
      }
      const local = listaLocal().find(u => u.email === chave);
      if (local) return local;
      return Janela.usuarios().find(u => u.email === chave) || null;
    },

    // SELECT * — útil para conferir se algo foi gravado.
    async listar() {
      const unicos = new Map();
      if (await usarAPI()) {
        try {
          (await listaAPI()).forEach(u => unicos.set(u.email, u));
        } catch (erro) {
          apiDisponivel = false;
        }
      }
      try {
        const doBanco = await operacao('readonly', tabela => tabela.getAll());
        (doBanco || []).forEach(u => unicos.set(u.email, u));
      } catch (erro) {
        // segue com os espelhos
      }
      listaLocal().forEach(u => { if (!unicos.has(u.email)) unicos.set(u.email, u); });
      Janela.usuarios().forEach(u => { if (!unicos.has(u.email)) unicos.set(u.email, u); });
      return Array.from(unicos.values());
    }
  };
})();
