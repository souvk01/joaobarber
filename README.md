# Barbearia Seu João — aba de cadastro

Primeira etapa do app de agendamento de cortes de cabelo, conforme o mapa fornecido:

1. **aba inicial / entrar** — e-mail + senha, com link para cadastro;
2. **cadastrar** — nome, e-mail (`exemplo@exemplo.com`), telefone (`99 999-999999`) e senha de 6 a 20 caracteres, com letras, números e caractere especial;
3. os dados são enviados ao **banco de dados** e conferidos (`tem no banco de dados?`). A troca de aba nunca é automática: após o cadastro aparece o botão **Ir para Entrar**, que o usuário aciona quando quiser;
   - **sim** (e-mail já cadastrado) → aviso e botão para `entrar`;
   - **não** → salva, confirma a gravação e oferece o botão para `entrar`;
4. após o login correto → **aba principal**, com menu (Agendar em destaque, Minha conta, Dúvidas, Quem somos?, Contato, Instagram, TikTok), lista de **valores** (corte social 25$, degradê 30$, militar 20$, sobrancelha 10$, barba 20$, química 50$), aba **Minha conta** com nome/e-mail/telefone do usuário e dos agendamentos, textos “Quem somos?” e a dúvida “Devo confiar?”.

## Agendamento

Na aba **Agendar** o usuário escolhe o serviço, o dia no calendário e um horário disponível. Os horários vão das 09:00 às 18:00, com intervalo de **1 hora** entre eles. Não aparecem horários que já passaram (no dia de hoje) nem horários já reservados. Em **Minha conta**, os horários escolhidos aparecem com a opção **Cancelar**; ao cancelar, o horário volta para a lista de disponíveis.

A aba principal só aparece após um **login válido** em `entrar`. Depois disso, ela permanece ao atualizar a página e ao fechar/reabrir o navegador (sessão salva em `localStorage`, com reforço em `sessionStorage` e `window.name`). Ao clicar em **Sair**, a sessão é apagada e a próxima abertura pede login novamente. Sem login, o app abre sempre na tela de entrar, sem preencher o e-mail sozinho.

## Como usar

**Para os cadastros sobreviverem ao fechamento do navegador**, dê duplo clique em `iniciar.bat`. Ele inicia o servidor local e abre o site em `http://localhost:8080/index.html`. Os cadastros passam a ser gravados em `banco-de-dados/usuarios.json` (arquivo em disco).

Também é possível abrir `index.html` diretamente, sem servidor. Nesse modo o app funciona normalmente e guarda os dados no navegador (IndexedDB/localStorage/window.name), mas ao fechar a aba em ambientes que limpam esse armazenamento os cadastros podem não ser encontrados.

## Banco de dados

- `db.js` usa **IndexedDB** (`barbearia_seu_joao` → tabela `usuarios`, chave = e-mail), com espelhos em `localStorage` e `window.name` para os cadastros não sumirem ao atualizar a página nem em pré-visualizações que limpam o armazenamento.
- As senhas são armazenadas como hash PBKDF2 com salt, nunca em texto puro.
- `banco-de-dados/schema.sql` traz a estrutura equivalente em SQL para uma futura versão com servidor.

## Arquivos

| Arquivo | Função |
| --- | --- |
| `index.html` | Telas: entrar, cadastrar, aba principal e aba de agendamento com calendário |
| `styles.css` | Identidade visual da barbearia e responsividade |
| `db.js` | Banco de dados e operações de salvar/buscar/listar |
| `app.js` | Navegação, validações, cadastro, login e agendamentos |
| `banco-de-dados/schema.sql` | Modelo relacional do banco |
| `banco-de-dados/usuarios.json` | Cadastros gravados pelo servidor local |
| `servidor.ps1` / `iniciar.bat` | Servidor local e atalho para abrir o site com persistência em disco |
