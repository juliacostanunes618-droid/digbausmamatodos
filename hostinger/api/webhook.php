<?php
require __DIR__ . '/_lib.php';

/* Webhook do Mercado Pago: reconsulta o pagamento e atualiza a compra */
bt_metodo(array('POST', 'GET'));

try {
    $b = bt_corpo();

    $tipo = '';
    foreach (array('type', 'topic') as $k) {
        if (isset($b[$k]) && $b[$k] !== '') { $tipo = (string) $b[$k]; break; }
    }
    if ($tipo === '') {
        foreach (array('type', 'topic') as $k) {
            if (isset($_GET[$k]) && $_GET[$k] !== '') { $tipo = (string) $_GET[$k]; break; }
        }
    }

    $dataId = '';
    if (isset($b['data']['id'])) $dataId = (string) $b['data']['id'];
    elseif (isset($_GET['data_id'])) $dataId = (string) $_GET['data_id'];   /* PHP troca data.id por data_id */
    elseif (isset($_GET['data']['id'])) $dataId = (string) $_GET['data']['id'];
    elseif (isset($_GET['id'])) $dataId = (string) $_GET['id'];

    if ($tipo !== 'payment' || $dataId === '') {
        bt_json(array('ok' => true, 'ignorado' => true));
    }
    if (!bt_webhook_assinatura_ok($dataId)) {
        bt_erro('Assinatura inválida.', 401);
    }

    $p = bt_mp('GET', '/v1/payments/' . rawurlencode($dataId));
    if (!empty($p['external_reference'])) {
        bt_aplicar_pagamento((string) $p['external_reference'], $p);
    }
    bt_json(array('ok' => true));
} catch (BtErro $e) {
    error_log('bt webhook: ' . $e->getMessage());
    bt_erro('Falha ao processar notificação.', 500);
} catch (Exception $e) {
    error_log('bt webhook: ' . $e->getMessage());
    bt_erro('Falha ao processar notificação.', 500);
}
