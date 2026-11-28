/*
 * Banco de dados da Barbearia Seu JoÃ£o.
 * Usa IndexedDB (banco nativo do navegador) com espelhos em localStorage e
 * window.name, para os cadastros sobreviverem a recarregamentos mesmo em
 * prÃ©-visualizaÃ§Ãµes que limpam o armazenamento do navegador.
 * A estrutura equivalente em SQL estÃ¡ em banco-de-dados/schema.sql.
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

  // Quando o servidor local estÃ¡ rodando, ele Ã© a fonte oficial dos cadastros
  // (arquivo em disco). Sem servidor, o app continua funcionando sÃ³ no navegador.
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
        reject(new Error('IndexedDB indisponÃ­vel'));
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

  // Executa uma operaÃ§Ã£o no IndexedDB e resolve quando a transaÃ§Ã£o termina.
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
      tx.onerror = () => reject(tx.error || new Error('Erro na transaÃ§Ã£o'));
      tx.onabort = () => reject(tx.error || new Error('TransaÃ§Ã£o cancelada'));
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
    // INSERT OR REPLACE: a chave Ã© o e-mail (Ãºnico).
    // Grava tambÃ©m no localStorage como espelho, para o cadastro sobreviver
    // quando o navegador limpar o IndexedDB (comum em prÃ©-visualizaÃ§Ãµes).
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

    // SELECT * â€” Ãºtil para conferir se algo foi gravado.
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

(() => {
  'use strict';

  const $ = seletor => document.querySelector(seletor);
  const $$ = seletor => Array.from(document.querySelectorAll(seletor));

  const telas = {
    entrar: $('#screen-entrar'),
    cadastrar: $('#screen-cadastrar'),
    principal: $('#site-principal')
  };
  const abas = $$('.tab');
  const CHAVE_SESSAO = 'bsj_sessao';
  let usuarioAtual = null;

  // O app sÃ³ muda de aba em resposta a um clique do usuÃ¡rio. Isso impede que
  // uma restauraÃ§Ã£o assÃ­ncrona da sessÃ£o troque a tela no meio do preenchimento.
  let interagiu = false;
  const marcarInteracao = () => { interagiu = true; };
  document.addEventListener('pointerdown', marcarInteracao, true);
  document.addEventListener('keydown', marcarInteracao, true);

  function limparCamposAcesso() {
    ['login-email', 'login-senha', 'cad-nome', 'cad-email', 'cad-telefone', 'cad-senha'].forEach(id => {
      const campo = $('#' + id);
      if (campo) campo.value = '';
    });
    $('#btn-ir-entrar').hidden = true;
  }

  // localStorage sobrevive a atualizaÃ§Ãµes e ao fechar/abrir o navegador.
  // sessionStorage e window.name reforÃ§am a sessÃ£o em ambientes que limpam
  // o armazenamento local a cada recarregamento (prÃ©-visualizaÃ§Ãµes, por exemplo).
  function salvarSessao(usuario) {
    const dados = JSON.stringify({
      email: usuario.email,
      nome: usuario.nome,
      telefone: usuario.telefone,
      agendamentos: usuario.agendamentos || []
    });
    localStorage.setItem(CHAVE_SESSAO, dados);
    sessionStorage.setItem(CHAVE_SESSAO, dados);
    const janela = window.bsjJanela.ler();
    janela.sessao = JSON.parse(dados);
    window.bsjJanela.escrever(janela);
  }

  function lerSessao() {
    const fontes = [localStorage, sessionStorage];
    for (const armazenamento of fontes) {
      try {
        const bruto = armazenamento.getItem(CHAVE_SESSAO);
        if (bruto) {
          const dados = JSON.parse(bruto);
          if (dados && dados.email) return dados;
        }
      } catch (erro) {
        // valor em formato antigo ou invÃ¡lido: ignorar
      }
    }
    const daJanela = window.bsjJanela.ler().sessao;
    if (daJanela && daJanela.email) return daJanela;
    return null;
  }

  function limparSessao() {
    localStorage.removeItem(CHAVE_SESSAO);
    sessionStorage.removeItem(CHAVE_SESSAO);
    const janela = window.bsjJanela.ler();
    delete janela.sessao;
    window.bsjJanela.escrever(janela);
  }

  /* ---------------- navegaÃ§Ã£o entre abas ---------------- */
  function mostrarTela(nome) {
    Object.entries(telas).forEach(([chave, elemento]) => {
      elemento.hidden = chave !== nome;
      elemento.classList.toggle('active', chave === nome);
    });
    abas.forEach(aba => {
      const ativa = aba.dataset.tab === nome || (nome === 'principal' && aba.dataset.tab === 'entrar');
      aba.classList.toggle('active', ativa);
      aba.setAttribute('aria-selected', String(ativa));
    });

    // A aba principal Ã© um site completo; o acesso fica escondido enquanto ela estÃ¡ aberta.
    $('#auth').hidden = nome === 'principal';
    $('#app').classList.toggle('site-mode', nome === 'principal');

    if (nome === 'principal') {
      $('#agendamento').hidden = true;
      $('#pagina-principal').hidden = false;
    }
  }

  function irPara(nome, evento) {
    if (evento) {
      evento.preventDefault();
      evento.stopPropagation();
    }
    mostrarTela(nome);
  }

  abas.forEach(aba => aba.addEventListener('click', evento => irPara(aba.dataset.tab, evento)));
  $$('[data-go]').forEach(botao => botao.addEventListener('click', evento => irPara(botao.dataset.go, evento)));

  /* ---------------- sessÃ£o e dados da conta ---------------- */
  function preencherConta(usuario) {
    usuarioAtual = usuario;
    const nome = usuario.nome || 'Cliente';
    const iniciais = nome.trim().split(/\s+/).map(parte => parte[0]).slice(0, 2).join('').toUpperCase();
    $('#conta-iniciais').textContent = iniciais || 'â€“';
    $('#conta-nome').textContent = nome;
    $('#conta-email').textContent = usuario.email || 'â€”';
    $('#conta-telefone').textContent = usuario.telefone || 'â€”';
    $('#usuario-header').textContent = nome.split(' ')[0];
    $('#nome-usuario').textContent = nome.split(' ')[0];
    renderAgendamentos();
  }

  // Sem sessÃ£o vÃ¡lida, a aba principal nunca aparece sozinha.
  async function restaurarEstado() {
    const sessao = lerSessao();
    // Sem sessÃ£o o HTML jÃ¡ abre em "entrar": nÃ£o precisamos trocar nada.
    if (!sessao) return;

    let usuario = null;
    try {
      usuario = await BancoDados.buscar(sessao.email);
    } catch (erro) {
      usuario = null;
    }
    // Se o banco foi limpo, os dados da sessÃ£o (criados sÃ³ apÃ³s login vÃ¡lido)
    // ainda permitem manter o usuÃ¡rio na aba principal.
    if (!usuario) {
      if (!sessao.nome) {
        limparSessao();
        if (!interagiu) mostrarTela('entrar');
        return;
      }
      usuario = sessao;
    }
    // Se a pessoa jÃ¡ clicou em "Cadastrar", nÃ£o interceptamos a escolha dela.
    if (interagiu) return;
    preencherConta(usuario);
    mostrarTela('principal');
  }

  /* ---------------- avisos ---------------- */
  let timerAviso;
  function aviso(mensagem, tipo = 'info') {
    const el = $('#toast');
    el.textContent = mensagem;
    el.className = `toast show ${tipo}`;
    clearTimeout(timerAviso);
    timerAviso = setTimeout(() => el.classList.remove('show'), 5500);
  }

  /* ---------------- senha: hash com salt ---------------- */
  function gerarSalt() {
    const bytes = new Uint8Array(16);
    if (window.crypto && window.crypto.getRandomValues) {
      window.crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    return Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
  }

  async function hashSenha(senha, salt) {
    if (window.crypto && window.crypto.subtle) {
      const codificar = new TextEncoder();
      const chave = await crypto.subtle.importKey('raw', codificar.encode(senha), 'PBKDF2', false, ['deriveBits']);
      const bits = await crypto.subtle.deriveBits({
        name: 'PBKDF2',
        salt: codificar.encode(salt),
        iterations: 120000,
        hash: 'SHA-256'
      }, chave, 256);
      return Array.from(new Uint8Array(bits)).map(b => b.toString(16).padStart(2, '0')).join('');
    }
    // Fallback para contextos sem Web Crypto (ainda melhor que guardar a senha pura).
    let h = 2166136261;
    const texto = `${salt}:${senha}`;
    for (let i = 0; i < texto.length; i++) {
      h ^= texto.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return `fb-${(h >>> 0).toString(16)}`;
  }

  /* ---------------- validaÃ§Ã£o e mÃ¡scara ---------------- */
  function marcarErro(id, mensagem) {
    const campo = $('#' + id);
    const erro = $('#erro-' + id);
    if (erro) erro.textContent = mensagem || '';
    if (campo) campo.classList.toggle('invalido', Boolean(mensagem));
  }

  function limparErros(prefixo) {
    ['nome', 'email', 'telefone', 'senha'].forEach(campo => {
      const id = `${prefixo}-${campo}`;
      if ($('#erro-' + id)) marcarErro(id, '');
    });
  }

  function validarEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
  }

  // Senha: 6 a 20 caracteres, com letra, nÃºmero e caractere especial.
  function validarSenha(senha) {
    if (senha.length < 6 || senha.length > 20) return 'A senha deve ter de 6 a 20 caracteres.';
    if (!/[A-Za-zÃ€-Ã¿]/.test(senha)) return 'A senha precisa ter pelo menos uma letra.';
    if (!/\d/.test(senha)) return 'A senha precisa ter pelo menos um nÃºmero.';
    if (!/[^A-Za-zÃ€-Ã¿\d\s]/.test(senha)) return 'A senha precisa ter um caractere especial (ex.: @, #, !).';
    return null;
  }

  function mascaraTelefone(valor) {
    const d = valor.replace(/\D/g, '').slice(0, 11);
    if (d.length <= 2) return d;
    if (d.length <= 5) return `${d.slice(0, 2)} ${d.slice(2)}`;
    return `${d.slice(0, 2)} ${d.slice(2, 5)}-${d.slice(5)}`;
  }

  $('#cad-telefone').addEventListener('input', evento => {
    evento.target.value = mascaraTelefone(evento.target.value);
  });

  $('#cad-email').addEventListener('input', () => {
    $('#btn-ir-entrar').hidden = true;
  });

  $('#btn-ir-entrar').addEventListener('click', evento => irPara('entrar', evento));

  $$('.toggle-senha').forEach(botao => {
    botao.addEventListener('click', () => {
      const input = $('#' + botao.dataset.para);
      const mostra = input.type === 'password';
      input.type = mostra ? 'text' : 'password';
      botao.textContent = mostra ? 'ðŸ™ˆ' : 'ðŸ‘';
      botao.setAttribute('aria-label', mostra ? 'Ocultar senha' : 'Mostrar senha');
    });
  });

  /* ---------------- cadastro ---------------- */
  $('#form-cadastrar').addEventListener('submit', async evento => {
    evento.preventDefault();
    limparErros('cad');
    $('#btn-ir-entrar').hidden = true;

    const dados = {
      nome: $('#cad-nome').value.trim(),
      email: $('#cad-email').value.trim().toLowerCase(),
      telefone: $('#cad-telefone').value.trim(),
      senha: $('#cad-senha').value
    };

    let invalido = false;
    if (dados.nome.length < 3) {
      marcarErro('cad-nome', 'Informe seu nome completo.');
      invalido = true;
    }
    if (!validarEmail(dados.email)) {
      marcarErro('cad-email', 'Informe um e-mail vÃ¡lido (exemplo@exemplo.com).');
      invalido = true;
    }
    if (dados.telefone.replace(/\D/g, '').length !== 11) {
      marcarErro('cad-telefone', 'Informe os 11 dÃ­gitos no formato 99 999-999999.');
      invalido = true;
    }
    const erroSenha = validarSenha(dados.senha);
    if (erroSenha) {
      marcarErro('cad-senha', erroSenha);
      invalido = true;
    }
    if (invalido) return;

    const botao = $('#btn-cadastrar');
    botao.disabled = true;
    botao.textContent = 'Salvando no banco...';

    try {
      // "tem no banco de dados?"
      if (await BancoDados.buscar(dados.email)) {
        // sim â†’ oferece a ida para entrar, sem trocar a aba automaticamente
        $('#btn-ir-entrar').hidden = false;
        marcarErro('cad-email', 'Este e-mail jÃ¡ estÃ¡ cadastrado. Clique em "Ir para Entrar".');
        aviso('Este e-mail jÃ¡ estÃ¡ cadastrado. Use o botÃ£o abaixo para entrar.', 'info');
        return;
      }

      // nÃ£o â†’ "mande pro banco de dados"
      const salt = gerarSalt();
      const senhaHash = await hashSenha(dados.senha, salt);

      await BancoDados.salvar({
        nome: dados.nome,
        email: dados.email,
        telefone: dados.telefone,
        senhaHash,
        salt,
        criadoEm: new Date().toISOString()
      });

      // Confere se a gravaÃ§Ã£o chegou ao banco antes de sair da aba.
      const gravado = await BancoDados.buscar(dados.email);

      $('#form-cadastrar').reset();
      $('#btn-ir-entrar').hidden = false;

      if (gravado) {
        aviso('Cadastro salvo no banco de dados! Clique em "Ir para Entrar" para agendar.', 'sucesso');
      } else {
        aviso('NÃ£o foi possÃ­vel confirmar o cadastro no banco. Tente novamente.', 'erro');
      }
    } catch (erro) {
      aviso('Falha ao salvar no banco de dados. Tente novamente.', 'erro');
      console.error(erro);
    } finally {
      botao.disabled = false;
      botao.textContent = 'Cadastrar';
    }
  });

  /* ---------------- entrar ---------------- */
  $('#form-entrar').addEventListener('submit', async evento => {
    evento.preventDefault();
    limparErros('login');

    const email = $('#login-email').value.trim().toLowerCase();
    const senha = $('#login-senha').value;

    let invalido = false;
    if (!validarEmail(email)) {
      marcarErro('login-email', 'Informe um e-mail vÃ¡lido.');
      invalido = true;
    }
    if (senha.length < 6 || senha.length > 20) {
      marcarErro('login-senha', 'Informe sua senha (de 6 a 20 caracteres).');
      invalido = true;
    }
    if (invalido) return;

    const usuario = await BancoDados.buscar(email);
    if (!usuario) {
      marcarErro('login-email', 'E-mail nÃ£o encontrado no banco de dados. Cadastre-se.');
      return;
    }
    if (await hashSenha(senha, usuario.salt) !== usuario.senhaHash) {
      marcarErro('login-senha', 'Senha incorreta.');
      return;
    }

    salvarSessao(usuario);
    preencherConta(usuario);
    $('#login-senha').value = '';
    mostrarTela('principal');
    aviso('Login realizado com sucesso. Bem-vindo Ã  Barbearia Seu JoÃ£o!', 'sucesso');
  });

  $('#btn-sair').addEventListener('click', evento => {
    limparSessao();
    $('#login-email').value = '';
    $('#login-senha').value = '';
    irPara('entrar', evento);
  });

  /* ---------------- aba de agendamento ---------------- */
  const HORARIOS = ['09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00', '17:00', '18:00'];
  let mesExibido = new Date();
  let diaSelecionado = null;
  let horarioSelecionado = null;
  let horariosOcupados = [];

  function chaveData(data) {
    return `${data.getFullYear()}-${String(data.getMonth() + 1).padStart(2, '0')}-${String(data.getDate()).padStart(2, '0')}`;
  }

  function dataDaChave(chave) {
    const [ano, mes, dia] = chave.split('-').map(Number);
    return new Date(ano, mes - 1, dia);
  }

  function formatarData(chave) {
    return dataDaChave(chave).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' });
  }

  function popularServicos() {
    const select = $('#ag-servico');
    if (select.options.length) return;
    $$('.preco-item').forEach(item => {
      const servico = `${item.querySelector('span').textContent} ${item.querySelector('strong').textContent}`.trim();
      const opcao = document.createElement('option');
      opcao.value = servico;
      opcao.textContent = `${servico} â€” ${item.querySelector('b').textContent.trim()}`;
      select.appendChild(opcao);
    });
  }

  function renderCalendario() {
    const ano = mesExibido.getFullYear();
    const mes = mesExibido.getMonth();
    $('#mes-atual').textContent = mesExibido.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });

    const grade = $('#calendario-dias');
    grade.innerHTML = '';
    for (let i = 0; i < new Date(ano, mes, 1).getDay(); i++) {
      const vazio = document.createElement('span');
      vazio.className = 'vazio';
      grade.appendChild(vazio);
    }

    const hoje = new Date();
    hoje.setHours(0, 0, 0, 0);
    const total = new Date(ano, mes + 1, 0).getDate();
    for (let dia = 1; dia <= total; dia++) {
      const data = new Date(ano, mes, dia);
      const chave = chaveData(data);
      const botao = document.createElement('button');
      botao.type = 'button';
      botao.textContent = String(dia);
      botao.dataset.data = chave;
      if (data < hoje) botao.disabled = true;
      if (chave === chaveData(hoje)) botao.classList.add('hoje');
      if (chave === diaSelecionado) botao.classList.add('selecionado');
      botao.addEventListener('click', () => selecionarDia(chave));
      grade.appendChild(botao);
    }
  }

  // horÃ¡rio em "dia|hora" jÃ¡ reservado por qualquer cliente.
  async function carregarOcupados() {
    horariosOcupados = [];
    try {
      const usuarios = await BancoDados.listar();
      usuarios.forEach(usuario => {
        (usuario.agendamentos || []).forEach(item => {
          if (item.data && item.horario) horariosOcupados.push(`${item.data}|${item.horario}`);
        });
      });
    } catch (erro) {
      horariosOcupados = [];
    }
  }

  function horarioPassou(hora) {
    const agora = new Date();
    if (diaSelecionado !== chaveData(agora)) return false;
    const [horas, minutos] = hora.split(':').map(Number);
    const horario = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate(), horas, minutos);
    return horario.getTime() <= agora.getTime();
  }

  function renderHorarios() {
    const area = $('#horarios');
    const dica = $('#horarios-dica');
    area.innerHTML = '';
    if (!diaSelecionado) {
      dica.textContent = 'Selecione um dia no calendÃ¡rio para ver os horÃ¡rios.';
      return;
    }

    // Esconde o que jÃ¡ passou (no dia de hoje) e o que jÃ¡ estÃ¡ agendado.
    const disponiveis = HORARIOS.filter(hora =>
      !horarioPassou(hora) && !horariosOcupados.includes(`${diaSelecionado}|${hora}`)
    );
    dica.textContent = disponiveis.length
      ? `HorÃ¡rios disponÃ­veis em ${formatarData(diaSelecionado)}:`
      : `NÃ£o hÃ¡ horÃ¡rios disponÃ­veis em ${formatarData(diaSelecionado)}.`;

    disponiveis.forEach(hora => {
      const botao = document.createElement('button');
      botao.type = 'button';
      botao.textContent = hora;
      if (hora === horarioSelecionado) botao.classList.add('selecionado');
      botao.addEventListener('click', () => {
        horarioSelecionado = hora;
        renderHorarios();
        atualizarResumo();
      });
      area.appendChild(botao);
    });
  }

  async function selecionarDia(chave) {
    diaSelecionado = chave;
    horarioSelecionado = null;
    await carregarOcupados();
    renderCalendario();
    renderHorarios();
    atualizarResumo();
  }

  function atualizarResumo() {
    const resumo = $('#resumo-agendamento');
    const botao = $('#confirmar-agendamento');
    if (!botao) return;
    if (diaSelecionado && horarioSelecionado) {
      resumo.textContent = `${$('#ag-servico').value} â€” ${formatarData(diaSelecionado)} Ã s ${horarioSelecionado}`;
      botao.disabled = false;
    } else {
      resumo.textContent = diaSelecionado ? 'Agora escolha um horÃ¡rio na lista.' : 'Escolha um dia e um horÃ¡rio para continuar.';
      botao.disabled = true;
    }
  }

  async function abrirAgendamento() {
    popularServicos();
    await carregarOcupados();
    horarioSelecionado = null;
    $('#agendamento').hidden = false;
    $('#pagina-principal').hidden = true;
    renderCalendario();
    renderHorarios();
    atualizarResumo();
    $('#agendamento').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function voltarPrincipal(destino) {
    $('#agendamento').hidden = true;
    $('#pagina-principal').hidden = false;
    if (destino && $(destino)) $(destino).scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function renderAgendamentos() {
    const area = $('#lista-agendamentos');
    if (!area) return;
    area.innerHTML = '';
    const lista = (usuarioAtual && usuarioAtual.agendamentos) || [];
    if (!lista.length) {
      const vazio = document.createElement('p');
      vazio.className = 'vazio';
      vazio.textContent = 'VocÃª ainda nÃ£o tem horÃ¡rios agendados.';
      area.appendChild(vazio);
      return;
    }
    lista.forEach(item => {
      const cartao = document.createElement('div');
      cartao.className = 'agendamento-item';
      const info = document.createElement('div');
      info.className = 'agendamento-info';
      const titulo = document.createElement('strong');
      titulo.textContent = `${formatarData(item.data)} Ã s ${item.horario}`;
      const detalhe = document.createElement('span');
      detalhe.textContent = item.servico || 'Corte';
      info.append(titulo, detalhe);
      const cancelar = document.createElement('button');
      cancelar.type = 'button';
      cancelar.className = 'btn-cancelar';
      cancelar.textContent = 'Cancelar';
      cancelar.addEventListener('click', () => cancelarAgendamento(item.id));
      cartao.append(info, cancelar);
      area.appendChild(cartao);
    });
  }

  async function gravarAgendamentos(lista) {
    const registro = (await BancoDados.buscar(usuarioAtual.email)) || usuarioAtual;
    registro.agendamentos = lista;
    await BancoDados.salvar(registro);
    usuarioAtual = registro;
    salvarSessao(registro);
    preencherConta(registro);
  }

  async function cancelarAgendamento(id) {
    if (!usuarioAtual) return;
    const lista = ((usuarioAtual.agendamentos) || []).filter(item => item.id !== id);
    try {
      await gravarAgendamentos(lista);
      await carregarOcupados(); // o horÃ¡rio cancelado volta a ficar disponÃ­vel
      renderHorarios();
      aviso('Agendamento cancelado.', 'info');
    } catch (erro) {
      aviso('NÃ£o foi possÃ­vel cancelar. Tente novamente.', 'erro');
      console.error(erro);
    }
  }

  $('#btn-agendar').addEventListener('click', abrirAgendamento);
  $('#btn-voltar').addEventListener('click', () => voltarPrincipal());
  $('#mes-anterior').addEventListener('click', () => {
    mesExibido.setMonth(mesExibido.getMonth() - 1);
    renderCalendario();
  });
  $('#mes-proximo').addEventListener('click', () => {
    mesExibido.setMonth(mesExibido.getMonth() + 1);
    renderCalendario();
  });
  $('#ag-servico').addEventListener('change', atualizarResumo);

  $('#confirmar-agendamento').addEventListener('click', async () => {
    if (!usuarioAtual || !diaSelecionado || !horarioSelecionado) return;
    const botao = $('#confirmar-agendamento');
    botao.disabled = true;
    botao.textContent = 'Salvando...';
    try {
      const lista = (usuarioAtual.agendamentos || []).slice();
      lista.push({
        id: `${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        servico: $('#ag-servico').value,
        data: diaSelecionado,
        horario: horarioSelecionado,
        criadoEm: new Date().toISOString()
      });
      await gravarAgendamentos(lista);
      await carregarOcupados(); // o horÃ¡rio reservado sai da lista
      diaSelecionado = null;
      horarioSelecionado = null;
      renderCalendario();
      renderHorarios();
      aviso('HorÃ¡rio agendado com sucesso!', 'sucesso');
      voltarPrincipal('#minha-conta');
    } catch (erro) {
      aviso('NÃ£o foi possÃ­vel salvar o agendamento. Tente novamente.', 'erro');
      console.error(erro);
    } finally {
      botao.textContent = 'Confirmar agendamento';
      atualizarResumo();
    }
  });

  $('#menu-toggle').addEventListener('click', evento => {
    const nav = $('#site-nav');
    const aberta = nav.classList.toggle('aberta');
    evento.currentTarget.setAttribute('aria-expanded', String(aberta));
  });

  $$('#site-nav a[href^="#"]').forEach(link => {
    link.addEventListener('click', evento => {
      evento.preventDefault();
      const destino = link.getAttribute('href');
      if (destino === '#agendar') abrirAgendamento();
      else voltarPrincipal(destino);
      $('#site-nav').classList.remove('aberta');
      $('#menu-toggle').setAttribute('aria-expanded', 'false');
    });
  });

  // Estado inicial previsÃ­vel: login limpo, ou aba principal com sessÃ£o vÃ¡lida.
  limparCamposAcesso();
  restaurarEstado();

  // Alguns navegadores preenchem os campos depois do script rodar; limpamos
  // novamente se a pessoa ainda nÃ£o tiver digitado nada.
  window.addEventListener('load', () => {
    setTimeout(() => { if (!interagiu) limparCamposAcesso(); }, 400);
  });
})();

