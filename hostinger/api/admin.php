<?php
require __DIR__ . '/_lib.php';

/* Painel administrativo: login por senha + eventos + compras + configurações */
bt_limitar(120, 'admin');

$senhaConfigurada = (string) bt_cfg('ADMIN_PASSWORD', '');
if ($senhaConfigurada === '') {
    bt_erro('ADMIN_PASSWORD não configurado no servidor.', 503);
}
if (!bt_admin_ok()) {
    bt_erro('Usuário ou senha incorretos.', 401);
}

$acao = isset($_GET['acao']) ? (string) $_GET['acao'] : '';
$b = bt_corpo();
$metodoHttp = isset($_SERVER['REQUEST_METHOD']) ? strtoupper($_SERVER['REQUEST_METHOD']) : 'GET';
$statusValidos = array(
    'Pendente', 'Aguardando pagamento', 'Em análise', 'Pago', 'Confirmada',
    'Recusada', 'Falhou', 'Cancelada', 'Divergente', 'Reembolsada'
);

try {
    if ($acao === 'login') {
        bt_json(array('ok' => true, 'banco' => bt_banco_configurado()));
    }

    /* ---------- EVENTOS ---------- */

    if ($acao === 'eventos' && $metodoHttp === 'GET') {
        $st = bt_pdo()->query('SELECT dados FROM eventos ORDER BY atualizado_em ASC, id ASC');
        $eventos = array();
        foreach ($st->fetchAll() as $linha) {
            $ev = bt_decode($linha['dados']);
            if ($ev) $eventos[] = $ev;
        }
        bt_json(array('eventos' => $eventos));
    }

    if (($acao === 'salvar-evento' || $acao === 'sincronizar-eventos') && $metodoHttp === 'POST') {
        if ($acao === 'salvar-evento') {
            $ev = isset($b['evento']) && is_array($b['evento']) ? $b['evento'] : $b;
            $lista = array($ev);
        } else {
            $lista = isset($b['eventos']) && is_array($b['eventos']) ? $b['eventos'] : null;
        }
        if (!$lista || !count($lista)) bt_erro('Nenhum evento para salvar.', 400);
        if (count($lista) > 200) bt_erro('Muitos eventos de uma vez.', 400);

        $validos = array();
        foreach ($lista as $ev) $validos[] = bt_validar_evento($ev);

        $pdo = bt_pdo();
        $pdo->beginTransaction();
        try {
            foreach ($validos as $ev) bt_salvar_evento($ev);
            $pdo->commit();
        } catch (Exception $e) {
            $pdo->rollBack();
            throw $e;
        }
        bt_json(array('ok' => true, 'total' => count($validos)));
    }

    if ($acao === 'excluir-evento' && $metodoHttp === 'POST') {
        $id = trim((string) (isset($b['id']) ? $b['id'] : ''));
        $slug = strtolower(trim((string) (isset($b['slug']) ? $b['slug'] : '')));
        if ($id === '' && $slug === '') bt_erro('Evento inválido.', 400);
        if ($id !== '') {
            bt_pdo()->prepare('DELETE FROM eventos WHERE id = ?')->execute(array($id));
        } else {
            bt_pdo()->prepare('DELETE FROM eventos WHERE slug = ?')->execute(array($slug));
        }
        bt_json(array('ok' => true));
    }

    /* ---------- COMPRAS ---------- */

    if ($acao === 'compras' && $metodoHttp === 'GET') {
        $st = bt_pdo()->query('SELECT dados, status FROM compras ORDER BY criado_em DESC LIMIT 1000');
        $compras = array();
        foreach ($st->fetchAll() as $linha) {
            $d = bt_decode($linha['dados']);
            if (!empty($linha['status'])) $d['status'] = $linha['status'];
            $compras[] = $d;
        }
        bt_json(array('compras' => $compras));
    }

    if ($acao === 'atualizar-compra' && $metodoHttp === 'POST') {
        $id = trim((string) (isset($b['id']) ? $b['id'] : ''));
        $status = trim((string) (isset($b['status']) ? $b['status'] : ''));
        if ($id === '' || !in_array($status, $statusValidos, true)) {
            bt_erro('Pedido ou status inválido.', 400);
        }
        $st = bt_pdo()->prepare('SELECT dados FROM compras WHERE id = ? LIMIT 1');
        $st->execute(array($id));
        $linha = $st->fetch();
        if (!$linha) bt_erro('Pedido não encontrado.', 404);
        $dados = bt_decode($linha['dados']);
        $dados['status'] = $status;
        bt_pdo()->prepare('UPDATE compras SET status = ?, dados = ?, atualizado_em = ? WHERE id = ?')
            ->execute(array($status, bt_encode($dados), bt_agora(), $id));
        bt_json(array('ok' => true, 'id' => $id, 'status' => $status));
    }

    if ($acao === 'excluir-compra' && $metodoHttp === 'POST') {
        $id = trim((string) (isset($b['id']) ? $b['id'] : ''));
        if ($id === '') bt_erro('Pedido inválido.', 400);
        bt_pdo()->prepare('DELETE FROM compras WHERE id = ?')->execute(array($id));
        bt_json(array('ok' => true));
    }

    if ($acao === 'limpar-compras' && $metodoHttp === 'POST') {
        bt_pdo()->exec('DELETE FROM compras');
        bt_json(array('ok' => true));
    }

    /* ---------- CONFIGURAÇÕES ---------- */

    if ($acao === 'config' && $metodoHttp === 'GET') {
        $st = bt_pdo()->prepare("SELECT valor FROM config WHERE chave = 'site' LIMIT 1");
        $st->execute();
        $linha = $st->fetch();
        $valor = $linha ? bt_decode($linha['valor']) : array();
        $token = (string) bt_cfg('MP_ACCESS_TOKEN', '');
        bt_json(array(
            'ok' => true,
            'usuario' => isset($valor['usuario']) ? $valor['usuario'] : null,
            'mercadopago' => array(
                'configurado' => $token !== '',
                'ambiente' => strpos($token, 'TEST-') === 0 ? 'teste' : ($token !== '' ? 'producao' : ''),
                'publicKeyConfigurada' => (string) bt_cfg('MP_PUBLIC_KEY', '') !== ''
            ),
            'webhook' => array(
                'segredoConfigurado' => (string) bt_cfg('MP_WEBHOOK_SECRET', '') !== '',
                'url' => bt_base_url() . '/api/webhook'
            )
        ));
    }

    if ($acao === 'salvar-config' && $metodoHttp === 'POST') {
        $u = isset($b['usuario']) && is_array($b['usuario']) ? $b['usuario'] : array();
        $usuario = array(
            'primeiroNome' => substr((string) (isset($u['primeiroNome']) ? $u['primeiroNome'] : ''), 0, 80),
            'nomeCompleto' => substr((string) (isset($u['nomeCompleto']) ? $u['nomeCompleto'] : ''), 0, 140),
            'cpf' => substr((string) (isset($u['cpf']) ? $u['cpf'] : ''), 0, 20),
            'email' => substr((string) (isset($u['email']) ? $u['email'] : ''), 0, 160)
        );
        bt_salvar_config('site', array('usuario' => $usuario));
        bt_json(array('ok' => true));
    }

    bt_erro('Ação desconhecida.', 400);
} catch (BtErro $e) {
    bt_erro($e->getMessage(), $e->getCode() >= 400 ? $e->getCode() : 500);
} catch (Exception $e) {
    error_log('bt admin: ' . $e->getMessage());
    bt_erro('Erro interno no banco de dados.', 500);
}
