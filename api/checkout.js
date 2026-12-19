const crypto = require('crypto');
const L = require('../lib/core');

function calcular(ev, cupomDigitado) {
  const v = ev.vendedor || {};
  const base = L.r2(v.valorAnuncio);
  const taxa = L.r2(base * (Number(v.taxaPct) || 0) / 100);
  let desconto = 0, cupom = '';
  if (cupomDigitado) {
    const c = (ev.cupons || []).find(function (x) { return String(x.codigo).toUpperCase() === cupomDigitado.toUpperCase(); });
    if (!c) return { erro: 'Cupom inválido. Confira o código e tente novamente.' };
    desconto = L.r2(base * (Number(c.descontoPct) || 0) / 100);
    cupom = String(c.codigo).toUpperCase();
  }
  return { base: base, taxa: taxa, desconto: desconto, cupom: cupom, total: L.r2(base + taxa - desconto) };
}

module.exports = async function (req, res) {
  if (!L.metodo(req, res, ['POST'])) return;
  if (!L.limitar(req, res, 20)) return;
  try {
    const b = req.body || {};
    const c = b.comprador || {};
    const nome = String(c.nome || '').trim().replace(/\s+/g, ' ');
    const email = String(c.email || '').trim();
    const cpf = L.soDigitos(c.cpf);
    if (nome.length < 3 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || cpf.length !== 11) {
      return res.status(400).json({ erro: 'Confira nome, e-mail e CPF do comprador.' });
    }
    const metodo = ['pix', 'cartao', 'link'].indexOf(b.metodo) >= 0 ? b.metodo : null;
    if (!metodo) return res.status(400).json({ erro: 'Escolha a forma de pagamento.' });

    const ev = await L.eventoPorSlug(String(b.eventoSlug || ''));
    if (!ev) return res.status(404).json({ erro: 'Evento não encontrado.' });
    const data = (ev.datas || []).find(function (d) { return d.id === b.dataId; });
    if (!data) return res.status(400).json({ erro: 'Escolha uma data válida.' });
    if ((ev.tipos || []).indexOf(b.tipo) < 0 || (ev.categorias || []).indexOf(b.categoria) < 0) {
      return res.status(400).json({ erro: 'Escolha um tipo e uma categoria válidos.' });
    }
    const conta = calcular(ev, String(b.cupom || '').trim());
    if (conta.erro) return res.status(400).json({ erro: conta.erro });
    if (!(conta.total > 0)) return res.status(400).json({ erro: 'Valor inválido.' });

    const id = 'BT-' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 6).toUpperCase();
    const partes = nome.split(' ');
    const compra = {
      id: id,
      quando: new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }),
      evento: ev.nome, eventoSlug: ev.slug,
      dataEvento: [data.dia, data.mesAno].filter(Boolean).join(' / '),
      tipo: b.tipo, categoria: b.categoria,
      valorTotal: conta.total, desconto: conta.desconto, cupom: conta.cupom,
      metodo: metodo === 'pix' ? 'Pix' : (metodo === 'cartao' ? 'Cartão de crédito' : 'Checkout Mercado Pago'),
      gateway: 'Mercado Pago', nome: nome, cpf: cpf, emailRecebimento: email,
      status: 'Pendente'
    };
    await L.sb('POST', 'compras', '', { id: id, status: 'Pendente', dados: compra });

    const base = L.baseUrl(req);
    const notif = base + '/api/webhook';
    const descricao = 'Ingresso - ' + ev.nome;
    const payer = { email: email, first_name: partes[0], last_name: partes.slice(1).join(' ') || partes[0], identification: { type: 'CPF', number: cpf } };

    if (metodo === 'pix') {
      const p = await L.mp('POST', '/v1/payments', {
        transaction_amount: conta.total, description: descricao, payment_method_id: 'pix',
        external_reference: id, notification_url: notif, payer: payer
      }, crypto.randomUUID());
      const td = (p.point_of_interaction && p.point_of_interaction.transaction_data) || {};
      const status = await L.aplicarPagamento(id, p);
      return res.json({ ok: true, id: id, status: status, pix: { paymentId: String(p.id), qrCode: td.qr_code || '', qrCodeBase64: td.qr_code_base64 || '' } });
    }

    if (metodo === 'cartao') {
      const token = String(b.cartaoToken || '');
      const bin = L.soDigitos(b.bin).slice(0, 6);
      const parcelas = Math.min(Math.max(parseInt(b.parcelas, 10) || 1, 1), 12);
      if (!token || bin.length < 6) return res.status(400).json({ erro: 'Dados do cartão inválidos.' });
      const mc = await L.metodoPorBin(bin);
      if (!mc) return res.status(400).json({ erro: 'Cartão não reconhecido. Confira o número.' });
      const pag = {
        transaction_amount: conta.total, token: token, installments: parcelas,
        payment_method_id: mc.id, description: descricao, external_reference: id,
        notification_url: notif, payer: payer
      };
      if (mc.issuer) pag.issuer_id = mc.issuer;
      const p = await L.mp('POST', '/v1/payments', pag, crypto.randomUUID());
      const status = await L.aplicarPagamento(id, p);
      if (p.status === 'rejected') {
        return res.status(402).json({ ok: false, id: id, status: status, erro: 'Cartão recusado' + (p.status_detail ? ' (' + p.status_detail + ')' : '') + '. Tente outro cartão ou pague com Pix.' });
      }
      return res.json({ ok: true, id: id, status: status });
    }

    const pref = await L.mp('POST', '/checkout/preferences', {
      items: [{ id: ev.slug, title: descricao, quantity: 1, unit_price: conta.total, currency_id: 'BRL' }],
      payer: { name: nome, email: email, identification: { type: 'CPF', number: cpf } },
      external_reference: id, notification_url: notif,
      back_urls: { success: base + '/checkout.html?pago=1&id=' + id, failure: base + '/checkout.html?id=' + id, pending: base + '/checkout.html?id=' + id },
      auto_return: 'approved'
    });
    return res.json({ ok: true, id: id, status: 'Aguardando pagamento', redirect: pref.init_point });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: e.status ? 'O Mercado Pago recusou a operação: ' + e.message : 'Erro interno ao processar o pedido.' });
  }
};
