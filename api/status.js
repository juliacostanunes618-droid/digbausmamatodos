const L = require('../lib/core');

module.exports = async function (req, res) {
  if (!L.metodo(req, res, ['GET'])) return;
  if (!L.limitar(req, res, 120)) return;
  try {
    const id = String(req.query.id || '').replace(/[^A-Za-z0-9-]/g, '');
    if (!id) return res.status(400).json({ erro: 'Pedido inválido.' });
    const rows = await L.sb('GET', 'compras', '?id=eq.' + encodeURIComponent(id) + '&select=status,mp_id');
    const linha = rows && rows[0];
    if (!linha) return res.status(404).json({ erro: 'Pedido não encontrado.' });
    let status = linha.status;
    if (linha.mp_id && (status === 'Aguardando pagamento' || status === 'Em análise')) {
      const p = await L.mp('GET', '/v1/payments/' + encodeURIComponent(linha.mp_id));
      status = await L.aplicarPagamento(id, p);
    }
    res.json({ ok: true, id: id, status: status });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro interno.' });
  }
};
