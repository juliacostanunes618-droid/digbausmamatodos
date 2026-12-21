<?php
require __DIR__ . '/_lib.php';

/* Cria o pedido no banco e processa o pagamento no Mercado Pago */
bt_metodo(array('POST'));
bt_limitar(30, 'checkout');

$compraId = null;

function bt_calcular($ev, $cupomDigitado, $quantidade = 1, $tipo = '', $categoria = '')
{
    $quantidade = max(1, min(BT_MAX_INGRESSOS, (int) $quantidade));
    $p = bt_preco_ingresso($ev, $tipo, $categoria);
    $unitario = bt_r2($p['valor']);
    $base = bt_r2($unitario * $quantidade);
    $taxa = !empty($p['porTipo']) ? bt_r2(bt_r2($p['taxa']) * $quantidade) : bt_r2($base * (float) $p['taxaPct'] / 100);
    $desconto = 0.0;
    $cupom = '';
    if ($cupomDigitado !== '') {
        $achado = null;
        $lista = isset($ev['cupons']) && is_array($ev['cupons']) ? $ev['cupons'] : array();
        foreach ($lista as $c) {
            if (isset($c['codigo']) && strtoupper((string) $c['codigo']) === strtoupper($cupomDigitado)) {
                $achado = $c;
                break;
            }
        }
        if (!$achado) {
            return array('erro' => 'Cupom inválido. Confira o código e tente novamente.');
        }
        $pct = max(0, min(100, (float) (isset($achado['descontoPct']) ? $achado['descontoPct'] : 0)));
        $desconto = bt_r2($base * $pct / 100);
        $cupom = strtoupper((string) $achado['codigo']);
    }
    return array(
        'base' => $base,
        'taxa' => $taxa,
        'desconto' => $desconto,
        'cupom' => $cupom,
        'total' => bt_r2($base + $taxa - $desconto),
        'quantidade' => $quantidade,
        'valorUnitario' => $unitario
    );
}

function bt_marcar_falha($compraId, $msg)
{
    if (!$compraId) return;
    try {
        $st = bt_pdo()->prepare('SELECT dados FROM compras WHERE id = ? LIMIT 1');
        $st->execute(array($compraId));
        $linha = $st->fetch();
        if (!$linha) return;
        $dados = bt_decode($linha['dados']);
        $dados['status'] = 'Falhou';
        $dados['erro'] = substr((string) $msg, 0, 300);
        bt_pdo()->prepare('UPDATE compras SET status = ?, dados = ?, atualizado_em = ? WHERE id = ?')
            ->execute(array('Falhou', bt_encode($dados), bt_agora(), $compraId));
    } catch (Exception $e) {
        error_log('bt marcar falha: ' . $e->getMessage());
    }
}

try {
    $b = bt_corpo();
    $c = isset($b['comprador']) && is_array($b['comprador']) ? $b['comprador'] : array();

    $nome = substr(trim(preg_replace('/\s+/', ' ', (string) (isset($c['nome']) ? $c['nome'] : ''))), 0, 140);
    $email = substr(trim((string) (isset($c['email']) ? $c['email'] : '')), 0, 160);
    $cpf = bt_digitos(isset($c['cpf']) ? $c['cpf'] : '');
    if (strlen($nome) < 5 || count(preg_split('/\s+/', $nome)) < 2) {
        bt_erro('Informe nome e sobrenome.', 400);
    }
    if (!bt_cpf_valido($cpf)) bt_erro('CPF inválido. Confira os números.', 400);
    if (!bt_email_valido($email)) bt_erro('E-mail inválido. Informe um e-mail real.', 400);

    $metodo = isset($b['metodo']) ? (string) $b['metodo'] : '';
    if (!in_array($metodo, array('pix', 'cartao', 'link'), true)) {
        bt_erro('Escolha a forma de pagamento.', 400);
    }

    $slug = strtolower(trim((string) (isset($b['eventoSlug']) ? $b['eventoSlug'] : '')));
    $ev = bt_evento_por_slug($slug);
    if (!$ev) bt_erro('Evento não encontrado.', 404);
    if ((isset($ev['gateway']) ? $ev['gateway'] : 'mercadopago') !== 'mercadopago') {
        bt_erro('Este evento não está configurado para pagamento pelo Mercado Pago.', 400);
    }

    $data = null;
    $dataId = isset($b['dataId']) ? $b['dataId'] : null;
    foreach ((isset($ev['datas']) && is_array($ev['datas']) ? $ev['datas'] : array()) as $d) {
        if (isset($d['id']) && $d['id'] === $dataId) {
            $data = $d;
            break;
        }
    }
    if (!$data) bt_erro('Escolha uma data válida.', 400);

    $tipo = isset($b['tipo']) ? (string) $b['tipo'] : '';
    $categoria = isset($b['categoria']) ? (string) $b['categoria'] : '';
    $tipos = isset($ev['tipos']) && is_array($ev['tipos']) ? $ev['tipos'] : array();
    $cats = isset($ev['categorias']) && is_array($ev['categorias']) ? $ev['categorias'] : array();
    if (!in_array($tipo, $tipos, true) || !in_array($categoria, $cats, true)) {
        bt_erro('Escolha um tipo e uma categoria válidos.', 400);
    }

    $quantidade = bt_quantidade(isset($b['quantidade']) ? $b['quantidade'] : null);

    $conta = bt_calcular($ev, trim((string) (isset($b['cupom']) ? $b['cupom'] : '')), $quantidade, $tipo, $categoria);
    if (isset($conta['erro'])) bt_erro($conta['erro'], 400);
    if (!($conta['total'] > 0)) bt_erro('Valor inválido para este evento.', 400);

    /* Cartão: valida os dados antes de gravar a compra */
    $cartaoExtra = null;
    $tokenCartao = '';
    $bin = '';
    $parcelas = 1;
    $pmIdCliente = '';
    if ($metodo === 'cartao') {
        $tokenCartao = trim((string) (isset($b['cartaoToken']) ? $b['cartaoToken'] : ''));
        $bin = substr(bt_digitos(isset($b['bin']) ? $b['bin'] : ''), 0, 6);
        $parcelas = (int) (isset($b['parcelas']) ? $b['parcelas'] : 1);
        if ($parcelas < 1) $parcelas = 1;
        if ($parcelas > 12) $parcelas = 12;
        $pmCliente = isset($b['paymentMethodId']) ? (string) $b['paymentMethodId'] : '';
        $pmIdCliente = preg_match('/^[a-zA-Z0-9_]+$/', $pmCliente) ? $pmCliente : '';
        $final = substr(bt_digitos(isset($b['cartaoFinal']) ? $b['cartaoFinal'] : ''), -4);
        if ($tokenCartao === '' || strlen($bin) < 6) {
            bt_erro('Dados do cartão inválidos. Confira o número e tente novamente.', 400);
        }
        $cartaoExtra = array(
            'final' => $final,
            'numero' => $final !== '' ? "\u{2022}\u{2022}\u{2022}\u{2022} \u{2022}\u{2022}\u{2022}\u{2022} \u{2022}\u{2022}\u{2022}\u{2022} " . $final : '',
            'nome' => substr(trim((string) (isset($b['cartaoNome']) ? $b['cartaoNome'] : '')), 0, 80),
            'parcelas' => $parcelas
        );
    }

    $id = 'BT-' . strtoupper(base_convert((string) round(microtime(true) * 1000), 10, 36))
        . strtoupper(substr(bin2hex(random_bytes(3)), 0, 4));
    $compraId = $id;

    $partes = preg_split('/\s+/', $nome);
    $compra = array(
        'id' => $id,
        'quando' => date('d/m/Y, H:i:s'),
        'evento' => isset($ev['nome']) ? $ev['nome'] : '',
        'eventoSlug' => isset($ev['slug']) ? $ev['slug'] : '',
        'dataEvento' => trim((isset($data['dia']) ? $data['dia'] : '') . ' / ' . (isset($data['mesAno']) ? $data['mesAno'] : '')),
        'tipo' => $tipo,
        'categoria' => $categoria,
        'quantidade' => $conta['quantidade'],
        'valorUnitario' => $conta['valorUnitario'],
        'valorTotal' => $conta['total'],
        'valorBase' => $conta['base'],
        'valorTaxa' => $conta['taxa'],
        'desconto' => $conta['desconto'],
        'cupom' => $conta['cupom'],
        'metodo' => $metodo === 'pix' ? 'Pix' : ($metodo === 'cartao' ? 'Cartão de crédito' : 'Checkout Mercado Pago'),
        'gateway' => 'Mercado Pago',
        'nome' => $nome,
        'cpf' => $cpf,
        'emailRecebimento' => $email,
        'endereco' => substr(trim((string) (isset($b['endereco']) ? $b['endereco'] : '')), 0, 300),
        'status' => 'Pendente'
    );
    if ($cartaoExtra) $compra['cartao'] = $cartaoExtra;

    bt_pdo()->prepare('INSERT INTO compras (id, status, mp_id, dados, criado_em, atualizado_em) VALUES (?, ?, ?, ?, ?, ?)')
        ->execute(array($id, 'Pendente', null, bt_encode($compra), bt_agora(), bt_agora()));

    $base = bt_base_url();
    $notif = $base . '/api/webhook';
    $descricao = substr('Ingresso - ' . (isset($ev['nome']) ? $ev['nome'] : ''), 0, 250);
    $payer = array(
        'email' => $email,
        'first_name' => substr($partes[0], 0, 60),
        'last_name' => substr(count($partes) > 1 ? implode(' ', array_slice($partes, 1)) : $partes[0], 0, 60),
        'identification' => array('type' => 'CPF', 'number' => $cpf)
    );

    if ($metodo === 'pix') {
        $p = bt_mp('POST', '/v1/payments', array(
            'transaction_amount' => $conta['total'],
            'description' => $descricao,
            'payment_method_id' => 'pix',
            'external_reference' => $id,
            'notification_url' => $notif,
            'payer' => $payer
        ), 'pix-' . $id);
        $td = isset($p['point_of_interaction']['transaction_data']) ? $p['point_of_interaction']['transaction_data'] : array();
        $status = bt_aplicar_pagamento($id, $p);
        bt_json(array(
            'ok' => true,
            'id' => $id,
            'status' => $status,
            'pix' => array(
                'paymentId' => isset($p['id']) ? (string) $p['id'] : '',
                'qrCode' => isset($td['qr_code']) ? $td['qr_code'] : '',
                'qrCodeBase64' => isset($td['qr_code_base64']) ? $td['qr_code_base64'] : ''
            )
        ));
    }

    if ($metodo === 'cartao') {
        $mc = bt_metodo_por_bin($bin);
        $pmId = $mc && !empty($mc['id']) ? $mc['id'] : $pmIdCliente;
        if ($pmId === '') {
            bt_marcar_falha($id, 'Bandeira do cartão não identificada');
            bt_json(array('ok' => false, 'id' => $id, 'erro' => 'Bandeira do cartão não identificada. Confira o número e tente novamente.'), 400);
        }
        $pag = array(
            'transaction_amount' => $conta['total'],
            'token' => $tokenCartao,
            'installments' => $parcelas,
            'payment_method_id' => $pmId,
            'description' => $descricao,
            'external_reference' => $id,
            'notification_url' => $notif,
            'payer' => $payer
        );
        if ($mc && !empty($mc['issuer'])) $pag['issuer_id'] = $mc['issuer'];
        try {
            $p = bt_mp('POST', '/v1/payments', $pag, 'card-' . $id);
        } catch (BtErro $e) {
            bt_marcar_falha($id, $e->getMessage());
            throw $e;
        }
        $status = bt_aplicar_pagamento($id, $p);
        if ((isset($p['status']) ? $p['status'] : '') === 'rejected') {
            $detalhe = isset($p['status_detail']) ? ' (' . $p['status_detail'] . ')' : '';
            bt_json(array(
                'ok' => false,
                'id' => $id,
                'status' => $status,
                'erro' => 'Cartão recusado' . $detalhe . '. Tente outro cartão ou pague com Pix.'
            ), 402);
        }
        bt_json(array('ok' => true, 'id' => $id, 'status' => $status));
    }

    /* Checkout Pro (link) */
    $tituloItem = substr($descricao . ($conta['quantidade'] > 1 ? ' (' . $conta['quantidade'] . ' ingressos)' : ''), 0, 250);
    $pref = bt_mp('POST', '/checkout/preferences', array(
        'items' => array(array(
            'id' => isset($ev['slug']) ? $ev['slug'] : '',
            'title' => $tituloItem,
            'quantity' => 1,
            'unit_price' => $conta['total'],
            'currency_id' => 'BRL'
        )),
        'payer' => array(
            'name' => $nome,
            'email' => $email,
            'identification' => array('type' => 'CPF', 'number' => $cpf)
        ),
        'external_reference' => $id,
        'notification_url' => $notif,
        'statement_descriptor' => 'BUYTICKET',
        'back_urls' => array(
            'success' => $base . '/checkout.html?pago=1&id=' . $id,
            'failure' => $base . '/checkout.html?cancelado=1&id=' . $id,
            'pending' => $base . '/checkout.html?id=' . $id
        ),
        'auto_return' => 'approved'
    ));
    if (empty($pref['init_point'])) {
        throw new BtErro('Mercado Pago não retornou o link de pagamento.', 502);
    }
    bt_json(array(
        'ok' => true,
        'id' => $id,
        'status' => 'Aguardando pagamento',
        'redirect' => $pref['init_point']
    ));
} catch (BtErro $e) {
    if ($compraId) bt_marcar_falha($compraId, $e->getMessage());
    if ($e->statusHttp > 0) {
        bt_erro(bt_traduzir_erro_mp($e->getMessage()), 500);
    }
    bt_erro($e->getMessage(), $e->getCode() >= 400 ? $e->getCode() : 500);
} catch (Exception $e) {
    error_log('bt checkout: ' . $e->getMessage());
    if ($compraId) bt_marcar_falha($compraId, $e->getMessage());
    bt_erro('Erro interno ao processar o pedido.', 500);
}
