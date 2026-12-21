<?php
/* =====================================================================
   BuyTicket - modelo de segredos (Hostinger)
   1. Copie este arquivo como  segredos.php  (na mesma pasta api/).
   2. Preencha os valores abaixo no segredos.php.
   3. NUNCA envie o segredos.php para o GitHub nem para o chat.
   O segredos.php fica bloqueado para acesso externo pelo api/.htaccess.
   ===================================================================== */

return array(
    /* Banco de dados MySQL criado no hPanel da Hostinger
       (hPanel -> Bancos de dados MySQL -> Gerenciar / phpMyAdmin) */
    'DB_HOST' => 'localhost',          /* na Hostinger costuma ser localhost (veja no hPanel) */
    'DB_PORT' => '3306',
    'DB_NAME' => 'u000000000_buyticket',
    'DB_USER' => 'u000000000_buyticket',
    'DB_PASS' => 'SENHA_DO_BANCO',

    /* Usuário e senha para entrar no painel (/painel/admin.html) */
    'ADMIN_USER' => 'admin',
    'ADMIN_PASSWORD' => 'TROQUE_ESTA_SENHA_FORTE',

    /* Mercado Pago -> Suas integrações -> Credenciais
       Access Token de PRODUCAO (APP_USR-...) ou de TESTE (TEST-...) */
    'MP_ACCESS_TOKEN' => 'APP_USR-...',

    /* Public Key do Mercado Pago (mesma tela das credenciais).
       Opcional: com ela o cartao e processado direto no site;
       sem ela o cartao cai no Checkout do Mercado Pago. */
    'MP_PUBLIC_KEY' => 'APP_USR-...',

    /* Segredo do webhook (opcional, recomendado).
       Se preencher, cadastre a mesma chave no painel do Mercado Pago
       (Webhooks -> URL https://SEU-DOMINIO/api/webhook -> evento "Pagamentos")
       para validar a assinatura das notificacoes. */
    'MP_WEBHOOK_SECRET' => '',
);
