const L = require('../lib/core');

module.exports = async function (req, res) {
  if (!L.metodo(req, res, ['POST', 'GET'])) return;
  try {
    const tipo = (req.body && (req.body.type || req.body.topic)) || req.query.type || req.query.topic;
    const id = (req.body && req.body.data && req.body.data.id) || req.query['data.id'] || req.query.id;
    if (tipo !== 'payment' || !id) return res.status(200).json({ ok: true, ignorado: true });
    const p = await L.mp('GET', '/v1/payments/' + encodeURIComponent(String(id)));
    if (p.external_reference) await L.aplicarPagamento(String(p.external_reference), p);
    res.status(200).json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Falha ao processar notificação.' });
  }
};
