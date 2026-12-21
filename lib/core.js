const crypto = require('crypto');
const MAX_INGRESSOS = 10;

/* Rate limit simples em memória (por instância da função serverless), separado por ação */
const janelas = new Map();

function env(nome) {
  const v = process.env[nome];
  if (!v) throw new Error('Configuração ausente na Vercel: ' + nome);
  return v;
}

function configurado() {
  return {
    supabase: !!(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_KEY),
    mercadopago: !!process.env.MP_ACCESS_TOKEN,
    admin: !!process.env.ADMIN_PASSWORD
  };
}

function r2(x) { return Math.round((Number(x) || 0) * 100) / 100; }
function soDigitos(s) { return String(s || '').replace(/\D/g, ''); }

function cpfValido(s) {
  const c = soDigitos(s);
  if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false;
  for (let t = 9; t < 11; t++) {
    let soma = 0;
    for (let i = 0; i < t; i++) soma += Number(c.charAt(i)) * (t + 1 - i);
    const dv = ((soma * 10) % 11) % 10;
    if (dv !== Number(c.charAt(t))) return false;
  }
  return true;
}

function emailValido(s) {
  const e = String(s || '').trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/.test(e) && !/\.local$/i.test(e);
}

/* mensagem amigavel para erros de pagamento vindos do Mercado Pago */
function traduzirErroMp(msg) {
  const m = String(msg || '');
  if (/identification number/i.test(m)) return 'CPF inválido. Confira os números e tente de novo.';
  if (/email/i.test(m)) return 'E-mail inválido. Use um e-mail real, como seunome@gmail.com.';
  if (/first_name|last_name|name/i.test(m)) return 'Nome inválido. Informe nome e sobrenome.';
  return 'O Mercado Pago recusou a operação: ' + m;
}

function limitar(req, res, max, escopo) {
  const ip = String((req.headers['x-forwarded-for'] || '').split(',')[0] || (req.socket && req.socket.remoteAddress) || '');
  const chave = (escopo || 'geral') + '|' + ip;
  const agora = Date.now();
  if (janelas.size > 5000) {
    janelas.forEach(function (v, k) { if (agora - v.t > 60000) janelas.delete(k); });
  }
  const reg = janelas.get(chave) || { n: 0, t: agora };
  if (agora - reg.t > 60000) { reg.n = 0; reg.t = agora; }
  reg.n++;
  janelas.set(chave, reg);
  if (reg.n > max) {
    res.setHeader('Retry-After', '60');
    res.status(429).json({ erro: 'Muitas tentativas. Aguarde um minuto e tente de novo.' });
    return false;
  }
  return true;
}

function metodo(req, res, aceitos) {
  if (aceitos.indexOf(req.method) < 0) {
    res.setHeader('Allow', aceitos.join(', '));
    res.status(405).json({ erro: 'Método não permitido.' });
    return false;
  }
  return true;
}

function noStore(res) {
  res.setHeader('Cache-Control', 'no-store');
}

function adminOk(req) {
  const esperadoTxt = process.env.ADMIN_PASSWORD;
  if (!esperadoTxt) return false;
  const dado = Buffer.from(String(req.headers['x-admin-password'] || ''));
  const esperado = Buffer.from(String(esperadoTxt));
  const senhaOk = dado.length === esperado.length && crypto.timingSafeEqual(dado, esperado);
  if (!senhaOk) return false;
  const userCfg = String(process.env.ADMIN_USER || '').trim();
  const temHeaderUser = req.headers['x-admin-user'] !== undefined;
  if (userCfg || temHeaderUser) {
    const uEsperado = Buffer.from((userCfg || 'admin').toLowerCase());
    const uDado = Buffer.from(String(req.headers['x-admin-user'] || '').trim().toLowerCase());
    if (uDado.length !== uEsperado.length || !crypto.timingSafeEqual(uDado, uEsperado)) return false;
  }
  return true;
}

function baseUrl(req) {
  const host = req.headers.host || 'localhost';
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() || (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host) ? 'http' : 'https');
  return proto + '://' + host;
}

async function sb(method, tabela, query, corpo, extra) {
  const chave = env('SUPABASE_SERVICE_KEY');
  const url = String(env('SUPABASE_URL')).replace(/\/+$/, '');
  const headers = Object.assign({
    apikey: chave,
    Authorization: 'Bearer ' + chave,
    'Content-Type': 'application/json',
    Accept: 'application/json',
    Prefer: 'return=representation'
  }, extra || {});
  const r = await fetch(url + '/rest/v1/' + tabela + (query || ''), {
    method,
    headers,
    body: corpo !== undefined ? JSON.stringify(corpo) : undefined
  });
  const txt = await r.text();
  let j = null;
  if (txt) { try { j = JSON.parse(txt); } catch (e) { j = null; } }
  if (!r.ok) {
    const msg = (j && (j.message || j.hint || j.error_description || j.error)) || ('Banco de dados respondeu ' + r.status);
    const err = new Error(msg);
    err.status = r.status;
    throw err;
  }
  return j;
}

async function mp(method, caminho, corpo, idem) {
  const base = String(process.env.MP_API_BASE || 'https://api.mercadopago.com').replace(/\/+$/, '');
  const headers = { Authorization: 'Bearer ' + env('MP_ACCESS_TOKEN'), 'Content-Type': 'application/json' };
  if (idem) headers['X-Idempotency-Key'] = idem;
  const r = await fetch(base + caminho, { method, headers, body: corpo ? JSON.stringify(corpo) : undefined });
  const txt = await r.text();
  let j = {};
  if (txt) { try { j = JSON.parse(txt); } catch (e) { j = {}; } }
  if (!r.ok) {
    let msgMp = j.message || ('Mercado Pago respondeu ' + r.status);
    if (Array.isArray(j.cause) && j.cause.length) {
      const causas = j.cause.filter(c => c && typeof c === 'object').map(c => c.description || (c.code ? 'código ' + c.code : '')).filter(Boolean);
      if (causas.length) msgMp += ' (' + causas.slice(0, 3).join('; ') + ')';
    }
    const e = new Error(msgMp);
    e.status = r.status;
    e.detalhe = j;
    throw e;
  }
  return j;
}

async function metodoPorBin(bin) {
  const r = await mp('GET', '/v1/payment_methods/search?bin=' + encodeURIComponent(bin));
  const lista = r.results || [];
  const m = lista.find(function (x) { return x.payment_type_id === 'credit_card'; }) || lista[0];
  return m ? { id: m.id, issuer: (m.issuer && m.issuer.id) || null } : null;
}

async function eventoPorSlug(slug) {
  const rows = await sb('GET', 'eventos', '?slug=eq.' + encodeURIComponent(slug) + '&select=dados');
  return rows && rows[0] ? rows[0].dados : null;
}

function statusDoMp(s) {
  if (s === 'approved') return 'Pago';
  if (s === 'rejected' || s === 'cancelled' || s === 'refunded' || s === 'charged_back') return 'Recusada';
  if (s === 'in_process') return 'Em análise';
  return 'Aguardando pagamento';
}

async function aplicarPagamento(compraId, p) {
  const rows = await sb('GET', 'compras', '?id=eq.' + encodeURIComponent(compraId) + '&select=dados,status');
  const linha = rows && rows[0];
  if (!linha) return null;
  if (linha.status === 'Pago') return 'Pago';
  let status = statusDoMp(p.status);
  if (status === 'Pago' && Math.abs(Number(p.transaction_amount) - Number(linha.dados.valorTotal)) > 0.01) status = 'Divergente';
  const dados = Object.assign({}, linha.dados, {
    status: status,
    mpPaymentId: String(p.id),
    mpStatus: p.status || '',
    valorPago: p.transaction_amount != null ? Number(p.transaction_amount) : linha.dados.valorPago,
    pagoEm: status === 'Pago' ? new Date().toISOString() : linha.dados.pagoEm
  });
  await sb('PATCH', 'compras', '?id=eq.' + encodeURIComponent(compraId), { status: status, mp_id: String(p.id), dados: dados });
  return status;
}

/* Valores por tipo de ingresso: { [nomeDoTipo]: { valor, taxa } } (taxa em R$ por ingresso) */
function tiposValoresLimpos(ev) {
  const tipos = Array.isArray(ev && ev.tipos) ? ev.tipos : [];
  const tv = (ev && ev.tiposValores && typeof ev.tiposValores === 'object' && !Array.isArray(ev.tiposValores)) ? ev.tiposValores : {};
  const out = {};
  tipos.forEach(function (t) {
    const x = tv[t];
    if (x && typeof x === 'object' && !Array.isArray(x)) {
      out[t] = {
        valor: Math.max(0, Math.min(1000000, r2(Math.max(0, Number(x.valor) || 0)))),
        taxa: Math.max(0, Math.min(1000000, r2(Math.max(0, Number(x.taxa) || 0))))
      };
    }
  });
  return out;
}

/* Valores por categoria de cada tipo: { [nomeDoTipo]: { [nomeDaCategoria]: { valor, taxa } } } */
function categoriasValoresLimpos(ev) {
  const tipos = Array.isArray(ev && ev.tipos) ? ev.tipos : [];
  const cats = Array.isArray(ev && ev.categorias) ? ev.categorias : [];
  const cv = (ev && ev.categoriasValores && typeof ev.categoriasValores === 'object' && !Array.isArray(ev.categoriasValores)) ? ev.categoriasValores : {};
  const out = {};
  tipos.forEach(function (t) {
    const sub = {};
    const porTipo = (cv[t] && typeof cv[t] === 'object' && !Array.isArray(cv[t]) && !('valor' in cv[t])) ? cv[t] : null;
    cats.forEach(function (c) {
      const x = porTipo ? porTipo[c] : (cv[c] && typeof cv[c] === 'object' && !Array.isArray(cv[c]) && ('valor' in cv[c] || 'taxa' in cv[c]) ? cv[c] : null);
      if (x && typeof x === 'object' && !Array.isArray(x)) {
        sub[c] = {
          valor: Math.max(0, Math.min(1000000, r2(Math.max(0, Number(x.valor) || 0)))),
          taxa: Math.max(0, Math.min(1000000, r2(Math.max(0, Number(x.taxa) || 0))))
        };
      }
    });
    if (Object.keys(sub).length) out[t] = sub;
  });
  return out;
}

/* Preco unitario de um tipo: usa tiposValores[tipo] quando existe; senao cai no valor do anuncio + taxa % */
function precoDoTipo(ev, tipo) {
  const tv = (ev && ev.tiposValores && typeof ev.tiposValores === 'object' && !Array.isArray(ev.tiposValores)) ? ev.tiposValores[tipo] : null;
  if (tv && typeof tv === 'object' && !Array.isArray(tv)) {
    return { valor: Math.max(0, r2(tv.valor)), taxa: Math.max(0, r2(tv.taxa)), taxaPct: 0, porTipo: true };
  }
  const v = (ev && ev.vendedor) || {};
  return { valor: Math.max(0, r2(v.valorAnuncio)), taxa: 0, taxaPct: Number(v.taxaPct) || 0, porTipo: false };
}

/* Preco unitario de (tipo, categoria): usa categoriasValores[tipo][categoria], senao precoDoTipo */
function precoDoIngresso(ev, tipo, categoria) {
  if (categoria && ev && ev.categoriasValores && typeof ev.categoriasValores === 'object' && !Array.isArray(ev.categoriasValores)) {
    const porTipo = ev.categoriasValores[tipo];
    const cv = (porTipo && typeof porTipo === 'object' && !Array.isArray(porTipo)) ? porTipo[categoria] : null;
    if (cv && typeof cv === 'object' && !Array.isArray(cv)) {
      return { valor: Math.max(0, r2(cv.valor)), taxa: Math.max(0, r2(cv.taxa)), taxaPct: 0, porTipo: true };
    }
  }
  return precoDoTipo(ev, tipo);
}

/* Valida/normaliza um evento vindo do painel administrativo */
function validarEvento(ev) {
  function invalido(msg) { const e = new Error(msg); e.status = 400; throw e; }
  if (!ev || typeof ev !== 'object' || Array.isArray(ev)) invalido('Evento inválido.');
  const out = Object.assign({}, ev);
  out.id = String(ev.id || '').trim().slice(0, 80);
  out.nome = String(ev.nome || '').trim().slice(0, 200);
  out.slug = String(ev.slug || '').trim().toLowerCase();
  if (!out.id || !out.nome || !out.slug) invalido('Informe nome e slug do evento.');
  if (!/^[a-z0-9-]+$/.test(out.slug)) invalido('Slug inválido: use letras minúsculas, números e hífen.');
  if (out.slug.length > 80) invalido('Slug muito longo.');
  ['datas', 'tipos', 'categorias', 'cupons', 'tags'].forEach(function (k) { if (!Array.isArray(out[k])) out[k] = []; });
  if (!out.vendedor || typeof out.vendedor !== 'object' || Array.isArray(out.vendedor)) out.vendedor = {};
  out.vendedor.valorAnuncio = Number(out.vendedor.valorAnuncio) || 0;
  out.vendedor.taxaPct = Number(out.vendedor.taxaPct) || 0;
  out.vendedor.precoVendedorPago = Number(out.vendedor.precoVendedorPago) || 0;
  out.tags = out.tags.map(function (t) { return String(t).slice(0, 60); });
  out.tipos = out.tipos.map(function (t) { return String(t).slice(0, 80); });
  out.categorias = out.categorias.map(function (t) { return String(t).slice(0, 80); });
  out.tiposValores = tiposValoresLimpos({ tipos: out.tipos, tiposValores: ev.tiposValores });
  out.categoriasValores = categoriasValoresLimpos({ tipos: out.tipos, categorias: out.categorias, categoriasValores: ev.categoriasValores });
  out.datas = out.datas.map(function (d, i) {
    d = (d && typeof d === 'object') ? d : {};
    return {
      id: String(d.id || ('d' + (i + 1))).slice(0, 60),
      dia: String(d.dia || '').slice(0, 10),
      mesAno: String(d.mesAno || '').slice(0, 40),
      mes: String(d.mes || '').slice(0, 40),
      semana: String(d.semana || '').slice(0, 40),
      cidade: String(d.cidade || '').slice(0, 120),
      local: String(d.local || '').slice(0, 160)
    };
  });
  out.cupons = out.cupons.filter(function (c) { return c && String(c.codigo || '').trim(); }).map(function (c) {
    return { codigo: String(c.codigo).trim().toUpperCase().slice(0, 40), descontoPct: Math.max(0, Math.min(100, Number(c.descontoPct) || 0)) };
  });
  return out;
}

/* Confere a assinatura x-signature do webhook do Mercado Pago (quando MP_WEBHOOK_SECRET está definido) */
function webhookAssinaturaOk(req, dataId) {
  const segredo = process.env.MP_WEBHOOK_SECRET;
  if (!segredo) return true;
  const hdr = String(req.headers['x-signature'] || '');
  const reqId = String(req.headers['x-request-id'] || '');
  let ts = '', v1 = '';
  hdr.split(',').forEach(function (parte) {
    const kv = parte.split('=');
    const k = (kv[0] || '').trim();
    const v = kv.slice(1).join('=').trim();
    if (k === 'ts') ts = v;
    if (k === 'v1') v1 = v;
  });
  if (!ts || !v1) return false;
  const id = String(dataId || '').toLowerCase();
  let manifest = '';
  if (id && /^[a-z0-9]+$/.test(id)) manifest += 'id:' + id + ';';
  if (reqId) manifest += 'request-id:' + reqId + ';';
  manifest += 'ts:' + ts + ';';
  const esperado = crypto.createHmac('sha256', segredo).update(manifest).digest('hex');
  const a = Buffer.from(v1);
  const b = Buffer.from(esperado);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/* Dados públicos de um evento (sem campos internos/sensíveis) */
function eventoPublico(ev) {
  const v = ev.vendedor || {};
  return {
    id: ev.id, slug: ev.slug, nome: ev.nome, cidade: ev.cidade, local: ev.local,
    imagem: ev.imagem, poster: ev.poster, ticketeira: ev.ticketeira, tags: ev.tags || [],
    descricaoHtml: ev.descricaoHtml || '', gateway: ev.gateway || 'mercadopago', linkPagamento: ev.linkPagamento || '',
    legacyFolder: ev.legacyFolder, legacySessionId: ev.legacySessionId, legacySessions: ev.legacySessions,
    datas: ev.datas || [], tipos: ev.tipos || [], categorias: ev.categorias || [], cupons: ev.cupons || [],
    tiposValores: tiposValoresLimpos(ev),
    categoriasValores: categoriasValoresLimpos(ev),
    vendedor: {
      nome: v.nome || '', membroDesde: v.membroDesde || '', ticketeira: v.ticketeira || '',
      precoVendedorPago: Number(v.precoVendedorPago) || 0,
      valorAnuncio: Number(v.valorAnuncio) || 0,
      taxaPct: Number(v.taxaPct) || 0
    }
  };
}

module.exports = {
  env, configurado, r2, soDigitos, limitar, metodo, noStore, adminOk, baseUrl, sb, mp, metodoPorBin,
  eventoPorSlug, statusDoMp, aplicarPagamento, validarEvento, webhookAssinaturaOk, eventoPublico, MAX_INGRESSOS,
  tiposValoresLimpos, categoriasValoresLimpos, precoDoTipo, precoDoIngresso, cpfValido, emailValido, traduzirErroMp
};
