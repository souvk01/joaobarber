-- ============================================================
-- Barbearia Seu João — estrutura do banco de dados
-- Compatível com SQLite (e facilmente adaptável a MySQL/PostgreSQL)
-- A versão usada pelo app roda no navegador (IndexedDB); este arquivo
-- documenta o equivalente relacional para uma futura API/servidor.
-- ============================================================

CREATE TABLE IF NOT EXISTS usuarios (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    nome        TEXT    NOT NULL,
    email       TEXT    NOT NULL UNIQUE,
    telefone    TEXT    NOT NULL,
    senha_hash  TEXT    NOT NULL,
    salt        TEXT    NOT NULL,
    criado_em   TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_usuarios_email ON usuarios(email);

-- Agendamentos de cortes (horários de 1 em 1 hora).
CREATE TABLE IF NOT EXISTS agendamentos (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    usuario_id   INTEGER NOT NULL REFERENCES usuarios(id),
    servico      TEXT    NOT NULL,
    data         TEXT    NOT NULL,
    horario      TEXT    NOT NULL,
    criado_em    TEXT    NOT NULL DEFAULT (datetime('now')),
    UNIQUE (data, horario)
);

CREATE INDEX IF NOT EXISTS idx_agendamentos_data ON agendamentos(data, horario);
