-- =====================================================================
-- BuyTicket - banco de dados MySQL (Hostinger)
-- Rode este script no phpMyAdmin (aba SQL) do banco criado no hPanel.
-- Pode rodar mais de uma vez sem erro (IF NOT EXISTS).
-- =====================================================================

CREATE TABLE IF NOT EXISTS eventos (
  id VARCHAR(80) NOT NULL,
  slug VARCHAR(80) NOT NULL,
  dados LONGTEXT NOT NULL,
  atualizado_em DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_eventos_slug (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS compras (
  id VARCHAR(80) NOT NULL,
  status VARCHAR(40) NOT NULL DEFAULT 'Pendente',
  mp_id VARCHAR(80) NULL DEFAULT NULL,
  dados LONGTEXT NOT NULL,
  criado_em DATETIME NOT NULL,
  atualizado_em DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY ix_compras_status (status),
  KEY ix_compras_criado (criado_em)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS config (
  chave VARCHAR(60) NOT NULL,
  valor LONGTEXT NOT NULL,
  atualizado_em DATETIME NOT NULL,
  PRIMARY KEY (chave)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
