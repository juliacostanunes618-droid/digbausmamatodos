<?php
require __DIR__ . '/_lib.php';

/* Consulta o status de um pedido (Pix e retorno do Checkout) */
bt_metodo(array('GET'));
bt_limitar(240, 'status');

try {
    $id = isset($_GET['id']) ? preg_replace('/[^A-Za-z0-9-]/', '', (string) $_GET['id']) : '';
    if ($id === '') bt_erro('Pedido inválido.', 400);

    $st = bt_pdo()->prepare('SELECT status, mp_id, dados FROM compras WHERE id = ? LIMIT 1');
    $st->execute(array($id));
    $linha = $st->fetch();
    if (!$linha) bt_erro('Pedido não encontrado.', 404);

    $status = (string) $linha['status'];
    $dados = bt_decode($linha['dados']);
    $emAberto = in_array($status, array('Aguardando pagamento', 'Em análise', 'Pendente'), true);
    $gateway = isset($dados['gateway']) ? (string) $dados['gateway'] : '';
    $metodo = isset($dados['metodo']) ? (string) $dados['metodo'] : '';

    if ($emAberto && $gateway === 'Mercado Pago') {
        try {
            if (!empty($linha['mp_id'])) {
                $p = bt_mp('GET', '/v1/payments/' . rawurlencode((string) $linha['mp_id']));
                $novo = bt_aplicar_pagamento($id, $p);
                if ($novo) $status = $novo;
            } elseif (preg_match('/checkout/i', $metodo)) {
                /* Checkout Pro: procura o pagamento pelo external_reference */
                $busca = bt_mp('GET', '/v1/payments/search?external_reference=' . rawurlencode($id) . '&sort=date_created&criteria=desc&limit=5');
                $lista = isset($busca['results']) && is_array($busca['results']) ? $busca['results'] : array();
                foreach ($lista as $p) {
                    if (isset($p['external_reference']) && $p['external_reference'] === $id
                        && !empty($p['status']) && $p['status'] !== 'rejected') {
                        $novo = bt_aplicar_pagamento($id, $p);
                        if ($novo) $status = $novo;
                        if ($status === 'Pago') break;
                    }
                }
            }
        } catch (Exception $e) {
            error_log('bt status MP: ' . $e->getMessage());
        }
    }

    bt_json(array('ok' => true, 'id' => $id, 'status' => $status));
} catch (BtErro $e) {
    bt_erro($e->getMessage(), $e->getCode() >= 400 ? $e->getCode() : 500);
} catch (Exception $e) {
    error_log('bt status: ' . $e->getMessage());
    bt_erro('Erro interno.', 500);
}
