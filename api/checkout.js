const crypto = require('crypto');
const L = require('../lib/core');

function calcular(ev, cupomDigitado, quantidade, tipo, categoria) {
  const qtd = Math.max(1, Math.min(L.MAX_INGRESSOS, parseInt(quantidade, 10) || 1));
  const p = L.precoDoIngresso(ev, tipo, categoria);
  const unitario = L.r2(p.valor);
  const base = L.r2(unitario * qtd);
  const taxa = p.porTipo ? L.r2(L.r2(p.taxa) * qtd) : L.r2(base * p.taxaPct / 100);
  let desconto = 0, cupom = '';
  if (cupomDigitado) {
    const c = (ev.cupons || []).find(function (x) { return String(x.codigo || '').toUpperCase() === cupomDigitado.toUpperCase(); });
    if (!c) return { erro: 'Cupom inválido. Confira o código e tente novamente.' };
    const pct = Math.max(0, Math.min(100, Number(c.descontoPct) || 0));
    desconto = L.r2(base * pct / 100);
    cupom = String(c.codigo).toUpperCase();
  }
  return { base: base, taxa: taxa, desconto: desconto, cupom: cupom, total: L.r2(base + taxa - desconto), quantidade: qtd, valorUnitario: unitario };
}

async function marcarFalha(compraId, msg) {
  if (!compraId) return;
  try {
    const rows = await L.sb('GET', 'compras', '?id=eq.' + encodeURIComponent(compraId) + '&select=dados');
    if (!rows || !rows[0]) return;
    const dados = Object.assign({}, rows[0].dados, { status: 'Falhou', erro: String(msg || '').slice(0, 300) });
    await L.sb('PATCH', 'compras', '?id=eq.' + encodeURIComponent(compraId), { status: 'Falhou', dados: dados });
  } catch (e) { console.error('marcarFalha', e); }
}

module.exports = async function (req, res) {
  if (!L.metodo(req, res, ['POST'])) return;
  L.noStore(res);
  if (!L.limitar(req, res, 30, 'checkout')) return;
  let compraId = null;
  try {
    const b = req.body || {};
    const c = b.comprador || {};
    const nome = String(c.nome || '').trim().replace(/\s+/g, ' ').slice(0, 140);
    const email = String(c.email || '').trim().slice(0, 160);
    const cpf = L.soDigitos(c.cpf);
    if (nome.length < 5 || nome.split(' ').length < 2) {
      return res.status(400).json({ erro: 'Informe nome e sobrenome.' });
    }
    if (!L.cpfValido(cpf)) return res.status(400).json({ erro: 'CPF inválido. Confira os números.' });
    if (!L.emailValido(email)) return res.status(400).json({ erro: 'E-mail inválido. Informe um e-mail real.' });
    const metodo = ['pix', 'cartao', 'link'].indexOf(b.metodo) >= 0 ? b.metodo : null;
    if (!metodo) return res.status(400).json({ erro: 'Escolha a forma de pagamento.' });

    const ev = await L.eventoPorSlug(String(b.eventoSlug || '').trim().toLowerCase());
    if (!ev) return res.status(404).json({ erro: 'Evento não encontrado.' });
    if ((ev.gateway || 'mercadopago') !== 'mercadopago') {
      return res.status(400).json({ erro: 'Este evento não está configurado para pagamento pelo Mercado Pago.' });
    }
    const data = (ev.datas || []).find(function (d) { return d.id === b.dataId; });
    if (!data) return res.status(400).json({ erro: 'Escolha uma data válida.' });
    if ((ev.tipos || []).indexOf(b.tipo) < 0 || (ev.categorias || []).indexOf(b.categoria) < 0) {
      return res.status(400).json({ erro: 'Escolha um tipo e uma categoria válidos.' });
    }
    const qtdRecebida = b.quantidade;
    let quantidade = 1;
    if (qtdRecebida !== undefined && qtdRecebida !== null && qtdRecebida !== '') {
      const invalida = typeof qtdRecebida === 'boolean' || typeof qtdRecebida === 'object'
        || (typeof qtdRecebida === 'string' && !/^\d+$/.test(qtdRecebida.trim()));
      const n = invalida ? NaN : Number(qtdRecebida);
      if (!Number.isInteger(n) || n < 1 || n > L.MAX_INGRESSOS) {
        return res.status(400).json({ erro: 'Quantidade inválida. Escolha de 1 a ' + L.MAX_INGRESSOS + ' ingressos.' });
      }
      quantidade = n;
    }
    const conta = calcular(ev, String(b.cupom || '').trim(), quantidade, b.tipo, b.categoria);
    if (conta.erro) return res.status(400).json({ erro: conta.erro });
    if (!(conta.total > 0)) return res.status(400).json({ erro: 'Valor inválido para este evento.' });

    /* Para cartão, valida os dados ANTES de gravar a compra */
    let cartaoExtra = null, tokenCartao = '', bin = '', parcelas = 1, pmIdCliente = '';
    if (metodo === 'cartao') {
      tokenCartao = String(b.cartaoToken || '').trim();
      bin = L.soDigitos(b.bin).slice(0, 6);
      parcelas = Math.min(Math.max(parseInt(b.parcelas, 10) || 1, 1), 12);
      pmIdCliente = /^[a-zA-Z0-9_]+$/.test(String(b.paymentMethodId || '')) ? String(b.paymentMethodId) : '';
      const final = L.soDigitos(b.cartaoFinal).slice(-4);
      if (!tokenCartao || bin.length < 6) return res.status(400).json({ erro: 'Dados do cartão inválidos. Confira o número e tente novamente.' });
      cartaoExtra = {
        final: final,
        numero: final ? '\u2022\u2022\u2022\u2022 \u2022\u2022\u2022\u2022 \u2022\u2022\u2022\u2022 ' + final : '',
        nome: String(b.cartaoNome || '').trim().slice(0, 80),
        parcelas: parcelas
      };
    }

    const id = 'BT-' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 6).toUpperCase();
    compraId = id;
    const partes = nome.split(' ');
    const compra = {
      id: id,
      quando: new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }),
      evento: ev.nome, eventoSlug: ev.slug,
      dataEvento: [data.dia, data.mesAno].filter(Boolean).join(' / '),
      tipo: b.tipo, categoria: b.categoria,
      quantidade: conta.quantidade, valorUnitario: conta.valorUnitario,
      valorTotal: conta.total, valorBase: conta.base, valorTaxa: conta.taxa, desconto: conta.desconto, cupom: conta.cupom,
      metodo: metodo === 'pix' ? 'Pix' : (metodo === 'cartao' ? 'Cartão de crédito' : 'Checkout Mercado Pago'),
      gateway: 'Mercado Pago', nome: nome, cpf: cpf, emailRecebimento: email,
      endereco: String(b.endereco || '').trim().slice(0, 300),
      status: 'Pendente'
    };
    if (cartaoExtra) compra.cartao = cartaoExtra;
    await L.sb('POST', 'compras', '', { id: id, status: 'Pendente', dados: compra });

    const base = L.baseUrl(req);
    const notif = base + '/api/webhook';
    const descricao = ('Ingresso - ' + ev.nome).slice(0, 250);
    const payer = {
      email: email, first_name: partes[0].slice(0, 60), last_name: (partes.slice(1).join(' ') || partes[0]).slice(0, 60),
      identification: { type: 'CPF', number: cpf }
    };

    if (metodo === 'pix') {
      const p = await L.mp('POST', '/v1/payments', {
        transaction_amount: conta.total, description: descricao, payment_method_id: 'pix',
        external_reference: id, notification_url: notif, payer: payer
      }, 'pix-' + id);
      const td = (p.point_of_interaction && p.point_of_interaction.transaction_data) || {};
      const status = await L.aplicarPagamento(id, p);
      return res.json({
        ok: true, id: id, status: status,
        pix: { paymentId: String(p.id), qrCode: td.qr_code || '', qrCodeBase64: td.qr_code_base64 || '' }
      });
    }

    if (metodo === 'cartao') {
      let mc = null;
      try { mc = await L.metodoPorBin(bin); } catch (e) { mc = null; }
      const pmId = (mc && mc.id) || pmIdCliente;
      if (!pmId) {
        await marcarFalha(id, 'Bandeira do cartão não identificada');
        return res.status(400).json({ ok: false, id: id, erro: 'Bandeira do cartão não identificada. Confira o número e tente novamente.' });
      }
      const pag = {
        transaction_amount: conta.total, token: tokenCartao, installments: parcelas,
        payment_method_id: pmId, description: descricao, external_reference: id,
        notification_url: notif, payer: payer
      };
      if (mc && mc.issuer) pag.issuer_id = mc.issuer;
      let p;
      try { p = await L.mp('POST', '/v1/payments', pag, 'card-' + id); }
      catch (e) {
        await marcarFalha(id, e.message);
        throw e;
      }
      const status = await L.aplicarPagamento(id, p);
      if (p.status === 'rejected') {
        return res.status(402).json({ ok: false, id: id, status: status, erro: 'Cartão recusado' + (p.status_detail ? ' (' + p.status_detail + ')' : '') + '. Tente outro cartão ou pague com Pix.' });
      }
      return res.json({ ok: true, id: id, status: status });
    }

    /* metodo === 'link': Checkout Pro do Mercado Pago (hospedado) */
    const pref = await L.mp('POST', '/checkout/preferences', {
      items: [{ id: ev.slug, title: (descricao + (conta.quantidade > 1 ? ' (' + conta.quantidade + ' ingressos)' : '')).slice(0, 250), quantity: 1, unit_price: conta.total, currency_id: 'BRL' }],
      payer: { name: nome, email: email, identification: { type: 'CPF', number: cpf } },
      external_reference: id, notification_url: notif,
      statement_descriptor: 'BUYTICKET',
      back_urls: { success: base + '/checkout.html?pago=1&id=' + id, failure: base + '/checkout.html?cancelado=1&id=' + id, pending: base + '/checkout.html?id=' + id },
      auto_return: 'approved'
    });
    if (!pref || !pref.init_point) throw new Error('Mercado Pago não retornou o link de pagamento.');
    return res.json({ ok: true, id: id, status: 'Aguardando pagamento', redirect: pref.init_point });
  } catch (e) {
    console.error(e);
    if (compraId) await marcarFalha(compraId, e.message);
    const msg = e.status ? L.traduzirErroMp(e.message) : 'Erro interno ao processar o pedido.';
    if (!res.headersSent) res.status(500).json({ erro: msg });
  }
};
