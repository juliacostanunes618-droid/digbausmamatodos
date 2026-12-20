<?php
require __DIR__ . '/_lib.php';

/* Evento público (lido do MySQL pelo slug) */
bt_metodo(array('GET'));
bt_limitar(180, 'evento');

try {
    $slug = isset($_GET['slug']) ? strtolower(trim((string) $_GET['slug'])) : '';
    if ($slug === '' || !preg_match('/^[a-z0-9-]+$/', $slug)) {
        bt_erro('Slug inválido.', 400);
    }
    $ev = bt_evento_por_slug($slug);
    if (!$ev) bt_erro('Evento não encontrado.', 404);
    bt_json(bt_evento_publico($ev));
} catch (BtErro $e) {
    bt_erro($e->getMessage(), $e->getCode() >= 400 ? $e->getCode() : 500);
} catch (Exception $e) {
    error_log('bt evento: ' . $e->getMessage());
    bt_erro('Erro interno.', 500);
}
