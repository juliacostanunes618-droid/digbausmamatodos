<?php
/* =====================================================================
   BuyTicket - biblioteca comum da API em PHP (Hostinger: PHP + MySQL)
   Não acesse este arquivo pelo navegador (bloqueado no .htaccess).
   ===================================================================== */

date_default_timezone_set('America/Sao_Paulo');
if (!defined('BT_MAX_INGRESSOS')) define('BT_MAX_INGRESSOS', 10);

class BtErro extends RuntimeException
{
    public $statusHttp = 0;
    public $detalhe = null;
}

/* ---------- configuração / segredos ---------- */

function bt_segredos()
{
    static $s = null;
    if ($s !== null) return $s;
    $arquivo = __DIR__ . '/segredos.php';
    $s = array();
    if (is_file($arquivo)) {
        $bruto = (string) file_get_contents($arquivo);
        /* remove BOM UTF-8 / espacos em branco antes do <?php (alguns editores salvam assim) */
        $bruto = ltrim(preg_replace('/^\xEF\xBB\xBF/', '', $bruto));
        if (strpos($bruto, '<?php') === 0) {
            $r = eval('?>' . $bruto);
        } else {
            $r = require $arquivo;
        }
        if (is_array($r)) $s = $r;
    }
    return $s;
}

function bt_cfg($chave, $padrao = null)
{
    $s = bt_segredos();
    return array_key_exists($chave, $s) ? $s[$chave] : $padrao;
}

function bt_banco_configurado()
{
    return (string) bt_cfg('DB_NAME', '') !== '' && (string) bt_cfg('DB_USER', '') !== '';
}

function bt_configurado()
{
    return array(
        'banco' => bt_banco_configurado(),
        'mercadopago' => (string) bt_cfg('MP_ACCESS_TOKEN', '') !== '',
        'admin' => (string) bt_cfg('ADMIN_PASSWORD', '') !== ''
    );
}

/* ---------- respostas / entrada ---------- */

function bt_json($dados, $status = 200)
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
    header('X-Content-Type-Options: nosniff');
    echo json_encode($dados, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function bt_erro($mensagem, $status = 400)
{
    bt_json(array('erro' => $mensagem), $status);
}

function bt_metodo($aceitos)
{
    $m = isset($_SERVER['REQUEST_METHOD']) ? strtoupper($_SERVER['REQUEST_METHOD']) : 'GET';
    if (!in_array($m, $aceitos, true)) {
        header('Allow: ' . implode(', ', $aceitos));
        bt_erro('Método não permitido.', 405);
    }
}

function bt_corpo()
{
    $bruto = file_get_contents('php://input');
    if ($bruto === false || $bruto === '') {
        return !empty($_POST) ? $_POST : array();
    }
    $j = json_decode($bruto, true);
    if (is_array($j)) return $j;
    return !empty($_POST) ? $_POST : array();
}

function bt_ip()
{
    $f = isset($_SERVER['HTTP_X_FORWARDED_FOR']) ? (string) $_SERVER['HTTP_X_FORWARDED_FOR'] : '';
    $ip = $f !== '' ? explode(',', $f)[0] : (isset($_SERVER['REMOTE_ADDR']) ? (string) $_SERVER['REMOTE_ADDR'] : '');
    return trim($ip);
}

/* Rate limit simples por IP e por ação (arquivo em temp) */
function bt_limitar($max, $escopo)
{
    $ip = bt_ip();
    $arq = rtrim(sys_get_temp_dir(), '/\\') . DIRECTORY_SEPARATOR . 'bt_rl_' . md5($escopo . '|' . $ip);
    $agora = time();
    $n = 0;
    $t = $agora;
    if (is_file($arq)) {
        $j = json_decode((string) @file_get_contents($arq), true);
        if (is_array($j) && isset($j['t'], $j['n'])) {
            $t = (int) $j['t'];
            $n = (int) $j['n'];
        }
    }
    if ($agora - $t > 60) {
        $t = $agora;
        $n = 0;
    }
    $n++;
    @file_put_contents($arq, json_encode(array('t' => $t, 'n' => $n)), LOCK_EX);
    if ($n > $max) {
        header('Retry-After: 60');
        bt_erro('Muitas tentativas. Aguarde um minuto e tente de novo.', 429);
    }
}

function bt_admin_ok()
{
    $esperado = (string) bt_cfg('ADMIN_PASSWORD', '');
    if ($esperado === '') return false;
    $dado = isset($_SERVER['HTTP_X_ADMIN_PASSWORD']) ? (string) $_SERVER['HTTP_X_ADMIN_PASSWORD'] : '';
    if (!hash_equals($esperado, $dado)) return false;
    $userCfg = trim((string) bt_cfg('ADMIN_USER', ''));
    $temHeaderUser = array_key_exists('HTTP_X_ADMIN_USER', $_SERVER);
    if ($userCfg !== '' || $temHeaderUser) {
        $uEsperado = strtolower($userCfg !== '' ? $userCfg : 'admin');
        $uDado = strtolower(trim(isset($_SERVER['HTTP_X_ADMIN_USER']) ? (string) $_SERVER['HTTP_X_ADMIN_USER'] : ''));
        if (!hash_equals($uEsperado, $uDado)) return false;
    }
    return true;
}

function bt_base_url()
{
    $host = isset($_SERVER['HTTP_HOST']) ? (string) $_SERVER['HTTP_HOST'] : 'localhost';
    $https = (!empty($_SERVER['HTTPS']) && strtolower((string) $_SERVER['HTTPS']) !== 'off')
        || (isset($_SERVER['HTTP_X_FORWARDED_PROTO']) && strtolower((string) $_SERVER['HTTP_X_FORWARDED_PROTO']) === 'https')
        || (isset($_SERVER['SERVER_PORT']) && (string) $_SERVER['SERVER_PORT'] === '443');
    return ($https ? 'https' : 'http') . '://' . $host;
}

/* ---------- banco (MySQL em produção; SQLite nos testes) ---------- */

function bt_agora()
{
    return date('Y-m-d H:i:s');
}

function bt_pdo()
{
    static $pdo = null;
    if ($pdo instanceof PDO) return $pdo;
    if (!bt_banco_configurado()) {
        throw new BtErro('Banco de dados não configurado no servidor.', 503);
    }
    $driver = strtolower((string) bt_cfg('DB_DRIVER', 'mysql'));
    $opcoes = array(
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false
    );
    try {
        if ($driver === 'sqlite') {
            $caminho = (string) bt_cfg('DB_PATH', rtrim(sys_get_temp_dir(), '/\\') . '/buyticket.sqlite');
            $pdo = new PDO('sqlite:' . $caminho, null, null, $opcoes);
            /* apenas para testes locais (em producao o banco e MySQL e as tabelas vem do banco.sql) */
            $pdo->exec('CREATE TABLE IF NOT EXISTS eventos (id TEXT PRIMARY KEY, slug TEXT UNIQUE NOT NULL, dados TEXT NOT NULL, atualizado_em TEXT NOT NULL)');
            $pdo->exec('CREATE TABLE IF NOT EXISTS compras (id TEXT PRIMARY KEY, status TEXT NOT NULL DEFAULT \'Pendente\', mp_id TEXT NULL, dados TEXT NOT NULL, criado_em TEXT NOT NULL, atualizado_em TEXT NOT NULL)');
            $pdo->exec('CREATE TABLE IF NOT EXISTS config (chave TEXT PRIMARY KEY, valor TEXT NOT NULL, atualizado_em TEXT NOT NULL)');
        } else {
            $host = (string) bt_cfg('DB_HOST', 'localhost');
            $porta = (string) bt_cfg('DB_PORT', '3306');
            $nome = (string) bt_cfg('DB_NAME', '');
            $usuario = (string) bt_cfg('DB_USER', '');
            $senha = (string) bt_cfg('DB_PASS', '');
            $pdo = new PDO(
                'mysql:host=' . $host . ';port=' . $porta . ';dbname=' . $nome . ';charset=utf8mb4',
                $usuario,
                $senha,
                $opcoes
            );
        }
    } catch (PDOException $e) {
        throw new BtErro('Não foi possível conectar ao banco de dados. Confira o segredos.php.', 503);
    }
    return $pdo;
}

function bt_r2($x)
{
    return round((float) $x, 2);
}

function bt_digitos($s)
{
    return preg_replace('/\D+/', '', (string) $s);
}

function bt_cpf_valido($s)
{
    $c = bt_digitos($s);
    if (strlen($c) !== 11 || preg_match('/^(\d)\1{10}$/', $c)) return false;
    for ($t = 9; $t < 11; $t++) {
        $soma = 0;
        for ($i = 0; $i < $t; $i++) $soma += (int) $c[$i] * ($t + 1 - $i);
        $dv = (($soma * 10) % 11) % 10;
        if ($dv !== (int) $c[$t]) return false;
    }
    return true;
}

function bt_email_valido($s)
{
    $e = trim((string) $s);
    return (bool) preg_match('/^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/', $e) && !preg_match('/\.local$/i', $e);
}

/* mensagem amigavel para erros de pagamento vindos do Mercado Pago */
function bt_traduzir_erro_mp($msg)
{
    $m = (string) $msg;
    if (preg_match('/identification number/i', $m)) return 'CPF inválido. Confira os números e tente de novo.';
    if (preg_match('/email/i', $m)) return 'E-mail inválido. Use um e-mail real, como seunome@gmail.com.';
    if (preg_match('/first_name|last_name|name/i', $m)) return 'Nome inválido. Informe nome e sobrenome.';
    return 'O Mercado Pago recusou a operação: ' . $m;
}

/* Quantidade de ingressos por pedido (1 a BT_MAX_INGRESSOS); ausente = 1 */
function bt_quantidade($valor)
{
    if ($valor === null || $valor === '') return 1;
    if (is_bool($valor) || !is_scalar($valor)) {
        throw new BtErro('Quantidade inválida. Escolha de 1 a ' . BT_MAX_INGRESSOS . ' ingressos.', 400);
    }
    $q = filter_var(trim((string) $valor), FILTER_VALIDATE_INT);
    if ($q === false || $q < 1 || $q > BT_MAX_INGRESSOS) {
        throw new BtErro('Quantidade inválida. Escolha de 1 a ' . BT_MAX_INGRESSOS . ' ingressos.', 400);
    }
    return (int) $q;
}

function bt_decode($txt)
{
    $j = json_decode((string) $txt, true);
    return is_array($j) ? $j : array();
}

function bt_encode($arr)
{
    return json_encode($arr, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
}

function bt_evento_por_slug($slug)
{
    $st = bt_pdo()->prepare('SELECT dados FROM eventos WHERE slug = ? LIMIT 1');
    $st->execute(array((string) $slug));
    $linha = $st->fetch();
    return $linha ? bt_decode($linha['dados']) : null;
}

/* ---------- Mercado Pago ---------- */

function bt_mp($metodo, $caminho, $corpo = null, $idem = null)
{
    $base = rtrim((string) bt_cfg('MP_API_BASE', 'https://api.mercadopago.com'), '/');
    $token = (string) bt_cfg('MP_ACCESS_TOKEN', '');
    if ($token === '') {
        throw new BtErro('Mercado Pago não configurado no servidor.', 503);
    }
    $ch = curl_init($base . $caminho);
    $headers = array(
        'Authorization: Bearer ' . $token,
        'Content-Type: application/json',
        'Accept: application/json'
    );
    if ($idem) $headers[] = 'X-Idempotency-Key: ' . $idem;
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_CUSTOMREQUEST, strtoupper($metodo));
    curl_setopt($ch, CURLOPT_HTTPHEADER, $headers);
    curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, 10);
    curl_setopt($ch, CURLOPT_TIMEOUT, 30);
    curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, true);
    if ($corpo !== null) {
        curl_setopt($ch, CURLOPT_POSTFIELDS, bt_encode($corpo));
    }
    $resp = curl_exec($ch);
    $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $err = curl_error($ch);
    curl_close($ch);
    if ($resp === false) {
        throw new BtErro('Falha de conexão com o Mercado Pago: ' . $err, 502);
    }
    $j = json_decode($resp, true);
    if (!is_array($j)) $j = array();
    if ($code >= 400) {
        $msg = isset($j['message']) && $j['message'] !== '' ? $j['message'] : ('Mercado Pago respondeu ' . $code);
        if (!empty($j['cause']) && is_array($j['cause'])) {
            $causas = array();
            foreach ($j['cause'] as $c) {
                if (!is_array($c)) continue;
                if (!empty($c['description'])) $causas[] = $c['description'];
                elseif (!empty($c['code'])) $causas[] = 'código ' . $c['code'];
            }
            if (count($causas) > 0) $msg .= ' (' . implode('; ', array_slice($causas, 0, 3)) . ')';
        }
        $e = new BtErro($msg, $code);
        $e->statusHttp = $code;
        $e->detalhe = $j;
        throw $e;
    }
    return $j;
}

function bt_metodo_por_bin($bin)
{
    try {
        $r = bt_mp('GET', '/v1/payment_methods/search?bin=' . rawurlencode((string) $bin));
    } catch (Exception $e) {
        return null;
    }
    $lista = isset($r['results']) && is_array($r['results']) ? $r['results'] : array();
    $escolhido = null;
    foreach ($lista as $m) {
        if (isset($m['payment_type_id']) && $m['payment_type_id'] === 'credit_card') {
            $escolhido = $m;
            break;
        }
    }
    if (!$escolhido && count($lista)) $escolhido = $lista[0];
    if (!$escolhido) return null;
    return array(
        'id' => isset($escolhido['id']) ? $escolhido['id'] : null,
        'issuer' => isset($escolhido['issuer']['id']) ? $escolhido['issuer']['id'] : null
    );
}

function bt_status_mp($s)
{
    if ($s === 'approved') return 'Pago';
    if ($s === 'rejected' || $s === 'cancelled' || $s === 'refunded' || $s === 'charged_back') return 'Recusada';
    if ($s === 'in_process') return 'Em análise';
    return 'Aguardando pagamento';
}

function bt_aplicar_pagamento($compraId, $p)
{
    $pdo = bt_pdo();
    $st = $pdo->prepare('SELECT dados, status FROM compras WHERE id = ? LIMIT 1');
    $st->execute(array((string) $compraId));
    $linha = $st->fetch();
    if (!$linha) return null;
    if ($linha['status'] === 'Pago') return 'Pago';
    $dados = bt_decode($linha['dados']);
    $status = bt_status_mp(isset($p['status']) ? (string) $p['status'] : '');
    $valor = isset($p['transaction_amount']) ? (float) $p['transaction_amount'] : null;
    if ($status === 'Pago' && $valor !== null && abs($valor - (float) (isset($dados['valorTotal']) ? $dados['valorTotal'] : 0)) > 0.01) {
        $status = 'Divergente';
    }
    $dados['status'] = $status;
    if (isset($p['id'])) $dados['mpPaymentId'] = (string) $p['id'];
    $dados['mpStatus'] = isset($p['status']) ? (string) $p['status'] : '';
    if ($valor !== null) $dados['valorPago'] = $valor;
    if ($status === 'Pago' && empty($dados['pagoEm'])) {
        $dados['pagoEm'] = gmdate('Y-m-d\TH:i:s\Z');
    }
    $up = $pdo->prepare('UPDATE compras SET status = ?, mp_id = ?, dados = ?, atualizado_em = ? WHERE id = ?');
    $up->execute(array(
        $status,
        isset($p['id']) ? (string) $p['id'] : null,
        bt_encode($dados),
        bt_agora(),
        (string) $compraId
    ));
    return $status;
}

/* ---------- eventos: validação e dados públicos ---------- */

function bt_invalido($msg)
{
    throw new BtErro($msg, 400);
}

/* Valores por tipo de ingresso: { [nomeDoTipo]: { valor, taxa } } (taxa em R$ por ingresso) */
function bt_tipos_valores_limpos($tipos, $tv)
{
    $out = array();
    if (!is_array($tipos)) $tipos = array();
    if (!is_array($tv)) $tv = array();
    foreach ($tipos as $t) {
        if (isset($tv[$t]) && is_array($tv[$t])) {
            $out[$t] = array(
                'valor' => max(0, min(1000000, bt_r2(isset($tv[$t]['valor']) ? $tv[$t]['valor'] : 0))),
                'taxa' => max(0, min(1000000, bt_r2(isset($tv[$t]['taxa']) ? $tv[$t]['taxa'] : 0)))
            );
        }
    }
    return $out;
}

/* Valores por categoria de cada tipo: { [nomeDoTipo]: { [nomeDaCategoria]: { valor, taxa } } } */
function bt_categorias_valores_limpos($tipos, $cats, $cv)
{
    $out = array();
    if (!is_array($tipos)) $tipos = array();
    if (!is_array($cats)) $cats = array();
    if (!is_array($cv)) $cv = array();
    foreach ($tipos as $t) {
        $sub = array();
        $porTipo = (isset($cv[$t]) && is_array($cv[$t]) && !array_key_exists('valor', $cv[$t])) ? $cv[$t] : null;
        foreach ($cats as $c) {
            $x = null;
            if ($porTipo !== null && isset($porTipo[$c]) && is_array($porTipo[$c])) {
                $x = $porTipo[$c];
            } elseif ($porTipo === null && isset($cv[$c]) && is_array($cv[$c]) && (array_key_exists('valor', $cv[$c]) || array_key_exists('taxa', $cv[$c]))) {
                $x = $cv[$c];
            }
            if ($x !== null) {
                $sub[$c] = array(
                    'valor' => max(0, min(1000000, bt_r2(isset($x['valor']) ? $x['valor'] : 0))),
                    'taxa' => max(0, min(1000000, bt_r2(isset($x['taxa']) ? $x['taxa'] : 0)))
                );
            }
        }
        if (count($sub) > 0) $out[$t] = $sub;
    }
    return $out;
}

/* Preco unitario de um tipo: usa tiposValores[tipo] quando existe; senao cai no valor do anuncio + taxa % */
function bt_preco_tipo($ev, $tipo)
{
    $tv = isset($ev['tiposValores']) && is_array($ev['tiposValores']) ? $ev['tiposValores'] : array();
    if ($tipo !== null && $tipo !== '' && isset($tv[$tipo]) && is_array($tv[$tipo])) {
        return array(
            'valor' => max(0, bt_r2(isset($tv[$tipo]['valor']) ? $tv[$tipo]['valor'] : 0)),
            'taxa' => max(0, bt_r2(isset($tv[$tipo]['taxa']) ? $tv[$tipo]['taxa'] : 0)),
            'taxaPct' => 0.0,
            'porTipo' => true
        );
    }
    $v = isset($ev['vendedor']) && is_array($ev['vendedor']) ? $ev['vendedor'] : array();
    return array(
        'valor' => max(0, bt_r2(isset($v['valorAnuncio']) ? $v['valorAnuncio'] : 0)),
        'taxa' => 0.0,
        'taxaPct' => (float) (isset($v['taxaPct']) ? $v['taxaPct'] : 0),
        'porTipo' => false
    );
}

/* Preco unitario de (tipo, categoria): usa categoriasValores[tipo][categoria], senao bt_preco_tipo */
function bt_preco_ingresso($ev, $tipo, $categoria)
{
    $cv = isset($ev['categoriasValores']) && is_array($ev['categoriasValores']) ? $ev['categoriasValores'] : array();
    if ($tipo !== null && $tipo !== '' && $categoria !== null && $categoria !== ''
        && isset($cv[$tipo]) && is_array($cv[$tipo])
        && isset($cv[$tipo][$categoria]) && is_array($cv[$tipo][$categoria])) {
        $item = $cv[$tipo][$categoria];
        return array(
            'valor' => max(0, bt_r2(isset($item['valor']) ? $item['valor'] : 0)),
            'taxa' => max(0, bt_r2(isset($item['taxa']) ? $item['taxa'] : 0)),
            'taxaPct' => 0.0,
            'porTipo' => true
        );
    }
    return bt_preco_tipo($ev, $tipo);
}

function bt_validar_evento($ev)
{
    if (!is_array($ev) || !$ev || array_keys($ev) === range(0, count($ev) - 1)) {
        bt_invalido('Evento inválido.');
    }
    $out = $ev;
    $out['id'] = substr(trim((string) (isset($ev['id']) ? $ev['id'] : '')), 0, 80);
    $out['nome'] = substr(trim((string) (isset($ev['nome']) ? $ev['nome'] : '')), 0, 200);
    $out['slug'] = strtolower(trim((string) (isset($ev['slug']) ? $ev['slug'] : '')));
    if ($out['id'] === '' || $out['nome'] === '' || $out['slug'] === '') {
        bt_invalido('Informe nome e slug do evento.');
    }
    if (!preg_match('/^[a-z0-9-]+$/', $out['slug'])) {
        bt_invalido('Slug inválido: use letras minúsculas, números e hífen.');
    }
    if (strlen($out['slug']) > 80) bt_invalido('Slug muito longo.');

    foreach (array('datas', 'tipos', 'categorias', 'cupons', 'tags') as $k) {
        if (!isset($out[$k]) || !is_array($out[$k])) $out[$k] = array();
    }
    if (!isset($out['vendedor']) || !is_array($out['vendedor'])) $out['vendedor'] = array();
    $v = $out['vendedor'];
    $v['valorAnuncio'] = bt_r2(isset($v['valorAnuncio']) ? $v['valorAnuncio'] : 0);
    $v['taxaPct'] = bt_r2(isset($v['taxaPct']) ? $v['taxaPct'] : 0);
    $v['precoVendedorPago'] = bt_r2(isset($v['precoVendedorPago']) ? $v['precoVendedorPago'] : 0);
    $out['vendedor'] = $v;

    $tags = array();
    foreach ($out['tags'] as $t) $tags[] = substr((string) $t, 0, 60);
    $out['tags'] = $tags;

    $tipos = array();
    foreach ($out['tipos'] as $t) $tipos[] = substr((string) $t, 0, 80);
    $out['tipos'] = $tipos;

    $cats = array();
    foreach ($out['categorias'] as $t) $cats[] = substr((string) $t, 0, 80);
    $out['categorias'] = $cats;

    $tvIn = isset($out['tiposValores']) && is_array($out['tiposValores']) ? $out['tiposValores'] : array();
    $out['tiposValores'] = bt_tipos_valores_limpos($out['tipos'], $tvIn);
    $cvIn = isset($out['categoriasValores']) && is_array($out['categoriasValores']) ? $out['categoriasValores'] : array();
    $out['categoriasValores'] = bt_categorias_valores_limpos($out['tipos'], $out['categorias'], $cvIn);

    $datas = array();
    foreach ($out['datas'] as $i => $d) {
        $d = is_array($d) ? $d : array();
        $datas[] = array(
            'id' => substr((string) (isset($d['id']) ? $d['id'] : ('d' . ($i + 1))), 0, 60),
            'dia' => substr((string) (isset($d['dia']) ? $d['dia'] : ''), 0, 10),
            'mesAno' => substr((string) (isset($d['mesAno']) ? $d['mesAno'] : ''), 0, 40),
            'mes' => substr((string) (isset($d['mes']) ? $d['mes'] : ''), 0, 40),
            'semana' => substr((string) (isset($d['semana']) ? $d['semana'] : ''), 0, 40),
            'cidade' => substr((string) (isset($d['cidade']) ? $d['cidade'] : ''), 0, 120),
            'local' => substr((string) (isset($d['local']) ? $d['local'] : ''), 0, 160)
        );
    }
    $out['datas'] = $datas;

    $cupons = array();
    foreach ($out['cupons'] as $c) {
        if (!is_array($c)) continue;
        $codigo = trim((string) (isset($c['codigo']) ? $c['codigo'] : ''));
        if ($codigo === '') continue;
        $cupons[] = array(
            'codigo' => strtoupper(substr($codigo, 0, 40)),
            'descontoPct' => max(0, min(100, (float) (isset($c['descontoPct']) ? $c['descontoPct'] : 0)))
        );
    }
    $out['cupons'] = $cupons;
    return $out;
}

function bt_evento_publico($ev)
{
    $v = isset($ev['vendedor']) && is_array($ev['vendedor']) ? $ev['vendedor'] : array();
    $out = array(
        'id' => isset($ev['id']) ? $ev['id'] : '',
        'slug' => isset($ev['slug']) ? $ev['slug'] : '',
        'nome' => isset($ev['nome']) ? $ev['nome'] : '',
        'cidade' => isset($ev['cidade']) ? $ev['cidade'] : '',
        'local' => isset($ev['local']) ? $ev['local'] : '',
        'imagem' => isset($ev['imagem']) ? $ev['imagem'] : '',
        'poster' => isset($ev['poster']) ? $ev['poster'] : '',
        'ticketeira' => isset($ev['ticketeira']) ? $ev['ticketeira'] : '',
        'tags' => isset($ev['tags']) && is_array($ev['tags']) ? $ev['tags'] : array(),
        'descricaoHtml' => isset($ev['descricaoHtml']) ? $ev['descricaoHtml'] : '',
        'gateway' => !empty($ev['gateway']) ? $ev['gateway'] : 'mercadopago',
        'linkPagamento' => isset($ev['linkPagamento']) ? $ev['linkPagamento'] : '',
        'datas' => isset($ev['datas']) && is_array($ev['datas']) ? $ev['datas'] : array(),
        'tipos' => isset($ev['tipos']) && is_array($ev['tipos']) ? $ev['tipos'] : array(),
        'categorias' => isset($ev['categorias']) && is_array($ev['categorias']) ? $ev['categorias'] : array(),
        'cupons' => isset($ev['cupons']) && is_array($ev['cupons']) ? $ev['cupons'] : array(),
        'tiposValores' => (object) bt_tipos_valores_limpos(
            isset($ev['tipos']) && is_array($ev['tipos']) ? $ev['tipos'] : array(),
            isset($ev['tiposValores']) && is_array($ev['tiposValores']) ? $ev['tiposValores'] : array()
        ),
        'categoriasValores' => (object) bt_categorias_valores_limpos(
            isset($ev['tipos']) && is_array($ev['tipos']) ? $ev['tipos'] : array(),
            isset($ev['categorias']) && is_array($ev['categorias']) ? $ev['categorias'] : array(),
            isset($ev['categoriasValores']) && is_array($ev['categoriasValores']) ? $ev['categoriasValores'] : array()
        ),
        'vendedor' => array(
            'nome' => isset($v['nome']) ? $v['nome'] : '',
            'membroDesde' => isset($v['membroDesde']) ? $v['membroDesde'] : '',
            'ticketeira' => isset($v['ticketeira']) ? $v['ticketeira'] : '',
            'precoVendedorPago' => bt_r2(isset($v['precoVendedorPago']) ? $v['precoVendedorPago'] : 0),
            'valorAnuncio' => bt_r2(isset($v['valorAnuncio']) ? $v['valorAnuncio'] : 0),
            'taxaPct' => bt_r2(isset($v['taxaPct']) ? $v['taxaPct'] : 0)
        )
    );
    foreach (array('legacyFolder', 'legacySessionId', 'legacySessions') as $k) {
        if (isset($ev[$k])) $out[$k] = $ev[$k];
    }
    return $out;
}

/* ---------- escrita no banco ---------- */

function bt_salvar_evento($ev)
{
    $pdo = bt_pdo();
    $agora = bt_agora();
    try {
        $st = $pdo->prepare('SELECT id FROM eventos WHERE id = ? LIMIT 1');
        $st->execute(array($ev['id']));
        if ($st->fetch()) {
            $up = $pdo->prepare('UPDATE eventos SET slug = ?, dados = ?, atualizado_em = ? WHERE id = ?');
            $up->execute(array($ev['slug'], bt_encode($ev), $agora, $ev['id']));
        } else {
            $in = $pdo->prepare('INSERT INTO eventos (id, slug, dados, atualizado_em) VALUES (?, ?, ?, ?)');
            $in->execute(array($ev['id'], $ev['slug'], bt_encode($ev), $agora));
        }
    } catch (PDOException $e) {
        if ((string) $e->getCode() === '23000') {
            throw new BtErro('Já existe outro evento com esse slug.', 409);
        }
        throw $e;
    }
}

function bt_salvar_config($chave, $valor)
{
    $pdo = bt_pdo();
    $agora = bt_agora();
    $st = $pdo->prepare('SELECT chave FROM config WHERE chave = ? LIMIT 1');
    $st->execute(array($chave));
    if ($st->fetch()) {
        $pdo->prepare('UPDATE config SET valor = ?, atualizado_em = ? WHERE chave = ?')
            ->execute(array(bt_encode($valor), $agora, $chave));
    } else {
        $pdo->prepare('INSERT INTO config (chave, valor, atualizado_em) VALUES (?, ?, ?)')
            ->execute(array($chave, bt_encode($valor), $agora));
    }
}

/* ---------- webhook ---------- */

function bt_webhook_assinatura_ok($dataId)
{
    $segredo = (string) bt_cfg('MP_WEBHOOK_SECRET', '');
    if ($segredo === '') return true;
    $hdr = isset($_SERVER['HTTP_X_SIGNATURE']) ? (string) $_SERVER['HTTP_X_SIGNATURE'] : '';
    $reqId = isset($_SERVER['HTTP_X_REQUEST_ID']) ? (string) $_SERVER['HTTP_X_REQUEST_ID'] : '';
    $ts = '';
    $v1 = '';
    foreach (explode(',', $hdr) as $parte) {
        $kv = explode('=', $parte, 2);
        if (count($kv) < 2) continue;
        $k = trim($kv[0]);
        $v = trim($kv[1]);
        if ($k === 'ts') $ts = $v;
        if ($k === 'v1') $v1 = $v;
    }
    if ($ts === '' || $v1 === '') return false;
    $id = strtolower((string) $dataId);
    $manifest = '';
    if ($id !== '' && preg_match('/^[a-z0-9]+$/', $id)) $manifest .= 'id:' . $id . ';';
    if ($reqId !== '') $manifest .= 'request-id:' . $reqId . ';';
    $manifest .= 'ts:' . $ts . ';';
    $esperado = hash_hmac('sha256', $manifest, $segredo);
    return hash_equals($esperado, $v1);
}
