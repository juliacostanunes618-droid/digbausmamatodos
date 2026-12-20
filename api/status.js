const L = require('../lib/core');

/* Consulta o status de um pedido (usado pelo Pix e pelo retorno do Checkout) */
module.exports = async function (req, res) {
  if (!L.metodo(req, res, ['GET'])) return;
  L.noStore(res);
  if (!L.limitar(req, res, 240, 'status')) return;
  try {
    const id = String(req.query.id || '').replace(/[^A-Za-z0-9-]/g, '');
    if (!id) return res.status(400).json({ erro: 'Pedido inválido.' });
    const rows = await L.sb('GET', 'compras', '?id=eq.' + encodeURIComponent(id) + '&select=status,mp_id,dados');
    const linha = rows && rows[0];
    if (!linha) return res.status(404).json({ erro: 'Pedido não encontrado.' });
    let status = linha.status;
    const dados = linha.dados || {};
    const emAberto = status === 'Aguardando pagamento' || status === 'Em análise' || status === 'Pendente';
    if (emAberto && dados.gateway === 'Mercado Pago') {
      try {
        if (linha.mp_id) {
          const p = await L.mp('GET', '/v1/payments/' + encodeURIComponent(linha.mp_id));
          status = (await L.aplicarPagamento(id, p)) || status;
        } else if (/checkout/i.test(dados.metodo || '')) {
          /* Checkout Pro: o pagamento ainda não tem mp_id; procura pelo external_reference */
          const busca = await L.mp('GET', '/v1/payments/search?external_reference=' + encodeURIComponent(id) + '&sort=date_created&criteria=desc&limit=5');
          const lista = (busca && busca.results) || [];
          for (let i = 0; i < lista.length; i++) {
            const p = lista[i];
            if (p && p.external_reference === id && p.status && p.status !== 'rejected') {
              status = (await L.aplicarPagamento(id, p)) || status;
              if (status === 'Pago') break;
            }
          }
        }
      } catch (e) {
        console.error('consulta MP no status:', e.message);
      }
    }
    res.json({ ok: true, id: id, status: status });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro interno.' });
  }
};
