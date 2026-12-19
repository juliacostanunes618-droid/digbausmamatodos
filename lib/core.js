const crypto = require('crypto');

const janela = new Map();

function env(nome) {
  const v = process.env[nome];
  if (!v) throw new Error('Configuração ausente na Vercel: ' + nome);
  return v;
}

function r2(x) { return Math.round((Number(x) || 0) * 100) / 100; }
function soDigitos(s) { return String(s || '').replace(/\D/g, ''); }

function limitar(req, res, max) {
  const ip = String((req.headers['x-forwarded-for'] || '').split(',')[0] || req.socket.remoteAddress || '');
  const agora = Date.now();
  const reg = janela.get(ip) || { n: 0, t: agora };
  if (agora - reg.t > 60000) { reg.n = 0; reg.t = agora; }
  reg.n++;
  janela.set(ip, reg);
  if (reg.n > max) { res.status(429).json({ erro: 'Muitas tentativas. Aguarde um minuto e tente de novo.' }); return false; }
  return true;
}

function metodo(req, res, aceitos) {
  if (aceitos.indexOf(req.method) < 0) { res.status(405).json({ erro: 'Método não permitido.' }); return false; }
  return true;
}

function adminOk(req) {
  const dado = Buffer.from(String(req.headers['x-admin-password'] || ''));
  const esperado = Buffer.from(env('ADMIN_PASSWORD'));
  return dado.length === esperado.length && crypto.timingSafeEqual(dado, esperado);
}

function baseUrl(req) { return 'https://' + req.headers.host; }

async function sb(method, tabela, query, corpo, extra) {
  const chave = env('SUPABASE_SERVICE_KEY');
  const headers = Object.assign({ apikey: chave, Authorization: 'Bearer ' + chave, 'Content-Type': 'application/json', Prefer: 'return=representation' }, extra || {});
  const r = await fetch(env('SUPABASE_URL') + '/rest/v1/' + tabela + (query || ''), { method, headers, body: corpo !== undefined ? JSON.stringify(corpo) : undefined });
  const txt = await r.text();
  const j = txt ? JSON.parse(txt) : null;
  if (!r.ok) throw new Error((j && (j.message || j.hint)) || ('Banco de dados respondeu ' + r.status));
  return j;
}

async function mp(method, caminho, corpo, idem) {
  const headers = { Authorization: 'Bearer ' + env('MP_ACCESS_TOKEN'), 'Content-Type': 'application/json' };
  if (idem) headers['X-Idempotency-Key'] = idem;
  const r = await fetch('https://api.mercadopago.com' + caminho, { method, headers, body: corpo ? JSON.stringify(corpo) : undefined });
  const j = await r.json().catch(function () { return {}; });
  if (!r.ok) { const e = new Error(j.message || ('Mercado Pago respondeu ' + r.status)); e.status = r.status; e.detalhe = j; throw e; }
  return j;
}

async function metodoPorBin(bin) {
  const r = await mp('GET', '/v1/payment_methods/search?bin=' + bin);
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
  const dados = Object.assign({}, linha.dados, { status: status, mpPaymentId: String(p.id) });
  await sb('PATCH', 'compras', '?id=eq.' + encodeURIComponent(compraId), { status: status, mp_id: String(p.id), dados: dados });
  return status;
}

module.exports = { env, r2, soDigitos, limitar, metodo, adminOk, baseUrl, sb, mp, metodoPorBin, eventoPorSlug, aplicarPagamento };
