const L = require('../lib/core');

const STATUS_VALIDOS = ['Pendente', 'Aguardando pagamento', 'Em análise', 'Pago', 'Confirmada', 'Recusada', 'Falhou', 'Cancelada', 'Divergente', 'Reembolsada'];

module.exports = async function (req, res) {
  L.noStore(res);
  if (!L.limitar(req, res, 120, 'admin')) return;
  if (!process.env.ADMIN_PASSWORD) return res.status(503).json({ erro: 'ADMIN_PASSWORD não configurado no servidor.' });
  if (!L.adminOk(req)) return res.status(401).json({ erro: 'Usuário ou senha incorretos.' });
  try {
    const acao = String(req.query.acao || '');
    const b = (req.body && typeof req.body === 'object') ? req.body : {};

    if (acao === 'login') return res.json({ ok: true, supabase: !!(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_KEY) });

    /* ---------- EVENTOS ---------- */
    if (acao === 'eventos' && req.method === 'GET') {
      const rows = await L.sb('GET', 'eventos', '?select=dados&order=atualizado_em.asc');
      return res.json({ eventos: (rows || []).map(function (r) { return r.dados; }).filter(Boolean) });
    }

    if ((acao === 'salvar-evento' || acao === 'sincronizar-eventos') && req.method === 'POST') {
      let lista;
      if (acao === 'salvar-evento') lista = [b.evento && typeof b.evento === 'object' ? b.evento : b];
      else lista = Array.isArray(b.eventos) ? b.eventos : null;
      if (!lista || !lista.length) return res.status(400).json({ erro: 'Nenhum evento para salvar.' });
      if (lista.length > 200) return res.status(400).json({ erro: 'Muitos eventos de uma vez.' });
      const agora = new Date().toISOString();
      const linhas = lista.map(function (ev) {
        const e = L.validarEvento(ev);
        return { id: e.id, slug: e.slug, dados: e, atualizado_em: agora };
      });
      await L.sb('POST', 'eventos', '?on_conflict=id', linhas, { Prefer: 'resolution=merge-duplicates,return=minimal' });
      return res.json({ ok: true, total: linhas.length });
    }

    if (acao === 'excluir-evento' && req.method === 'POST') {
      const id = String(b.id || '').trim();
      const slug = String(b.slug || '').trim().toLowerCase();
      if (!id && !slug) return res.status(400).json({ erro: 'Evento inválido.' });
      const filtro = id ? ('?id=eq.' + encodeURIComponent(id)) : ('?slug=eq.' + encodeURIComponent(slug));
      await L.sb('DELETE', 'eventos', filtro, undefined, { Prefer: 'return=minimal' });
      return res.json({ ok: true });
    }

    /* ---------- COMPRAS ---------- */
    if (acao === 'compras' && req.method === 'GET') {
      const rows = await L.sb('GET', 'compras', '?select=dados,status&order=criado_em.desc&limit=1000');
      const compras = (rows || []).map(function (r) {
        const d = Object.assign({}, r.dados || {});
        if (r.status) d.status = r.status;
        return d;
      });
      return res.json({ compras: compras });
    }

    if (acao === 'atualizar-compra' && req.method === 'POST') {
      const id = String(b.id || '').trim();
      const status = String(b.status || '').trim();
      if (!id || STATUS_VALIDOS.indexOf(status) < 0) return res.status(400).json({ erro: 'Pedido ou status inválido.' });
      const rows = await L.sb('GET', 'compras', '?id=eq.' + encodeURIComponent(id) + '&select=dados');
      if (!rows || !rows[0]) return res.status(404).json({ erro: 'Pedido não encontrado.' });
      const dados = Object.assign({}, rows[0].dados, { status: status });
      await L.sb('PATCH', 'compras', '?id=eq.' + encodeURIComponent(id), { status: status, dados: dados }, { Prefer: 'return=minimal' });
      return res.json({ ok: true, id: id, status: status });
    }

    if (acao === 'excluir-compra' && req.method === 'POST') {
      const id = String(b.id || '').trim();
      if (!id) return res.status(400).json({ erro: 'Pedido inválido.' });
      await L.sb('DELETE', 'compras', '?id=eq.' + encodeURIComponent(id), undefined, { Prefer: 'return=minimal' });
      return res.json({ ok: true });
    }

    if (acao === 'limpar-compras' && req.method === 'POST') {
      await L.sb('DELETE', 'compras', '?id=not.is.null', undefined, { Prefer: 'return=minimal' });
      return res.json({ ok: true });
    }

    /* ---------- CONFIGURAÇÕES ---------- */
    if (acao === 'config' && req.method === 'GET') {
      const rows = await L.sb('GET', 'config', '?chave=eq.site&select=valor');
      const valor = (rows && rows[0] && rows[0].valor) || {};
      const tk = process.env.MP_ACCESS_TOKEN || '';
      return res.json({
        ok: true,
        usuario: valor.usuario || null,
        mercadopago: { configurado: !!tk, ambiente: /^TEST-/.test(tk) ? 'teste' : (tk ? 'producao' : ''), publicKeyConfigurada: !!process.env.MP_PUBLIC_KEY },
        webhook: { segredoConfigurado: !!process.env.MP_WEBHOOK_SECRET, url: L.baseUrl(req) + '/api/webhook' }
      });
    }

    if (acao === 'salvar-config' && req.method === 'POST') {
      const u = (b.usuario && typeof b.usuario === 'object') ? b.usuario : {};
      const usuario = {
        primeiroNome: String(u.primeiroNome || '').slice(0, 80),
        nomeCompleto: String(u.nomeCompleto || '').slice(0, 140),
        cpf: String(u.cpf || '').slice(0, 20),
        email: String(u.email || '').slice(0, 160)
      };
      await L.sb('POST', 'config', '?on_conflict=chave', { chave: 'site', valor: { usuario: usuario }, atualizado_em: new Date().toISOString() }, { Prefer: 'resolution=merge-duplicates,return=minimal' });
      return res.json({ ok: true });
    }

    return res.status(400).json({ erro: 'Ação desconhecida.' });
  } catch (e) {
    console.error(e);
    if (e.status === 400) return res.status(400).json({ erro: e.message });
    res.status(500).json({ erro: 'Erro interno no banco de dados.' });
  }
};
