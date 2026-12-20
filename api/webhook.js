const L = require('../lib/core');

/* Webhook do Mercado Pago: reconsulta o pagamento na API do MP e atualiza a compra */
module.exports = async function (req, res) {
  if (!L.metodo(req, res, ['POST', 'GET'])) return;
  L.noStore(res);
  try {
    const b = (req.body && typeof req.body === 'object') ? req.body : {};
    const tipo = b.type || b.topic || req.query.type || req.query.topic || '';
    const dataId = (b.data && b.data.id) || req.query['data.id'] || req.query.id || '';
    if (tipo !== 'payment' || !dataId) return res.status(200).json({ ok: true, ignorado: true });
    if (!L.webhookAssinaturaOk(req, dataId)) return res.status(401).json({ erro: 'Assinatura inválida.' });
    const p = await L.mp('GET', '/v1/payments/' + encodeURIComponent(String(dataId)));
    if (p && p.external_reference) await L.aplicarPagamento(String(p.external_reference), p);
    res.status(200).json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Falha ao processar notificação.' });
  }
};
