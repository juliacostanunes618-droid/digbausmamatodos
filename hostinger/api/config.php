<?php
require __DIR__ . '/_lib.php';

/* Configuração pública do site (sem segredos) */
bt_metodo(array('GET'));

$c = bt_configurado();
$token = (string) bt_cfg('MP_ACCESS_TOKEN', '');
bt_json(array(
    'nuvem' => $c['banco'] && $c['admin'],
    'banco' => $c['banco'],
    'supabase' => $c['banco'],
    'admin' => $c['admin'],
    'mercadopago' => array(
        'configurado' => $c['mercadopago'],
        'ambiente' => strpos($token, 'TEST-') === 0 ? 'teste' : ($token !== '' ? 'producao' : ''),
        'publicKey' => (string) bt_cfg('MP_PUBLIC_KEY', '')
    )
));
