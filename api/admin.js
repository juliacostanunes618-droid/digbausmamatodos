const L = require('../lib/core');

module.exports = async function (req, res) {
  if (!L.limitar(req, res, 60)) return;
  if (!L.adminOk(req)) return res.status(401).json({ erro: 'Senha incorreta.' });
  try {
    const acao = String(req.query.acao || '');
    if (acao === 'login') return res.json({ ok: true });

    if (acao === 'eventos' && req.method === 'GET') {
      const rows = await L.sb('GET', 'eventos', '?select=dados&order=atualizado_em.asc');
      return res.json({ eventos: rows.map(function (r) { return r.dados; }) });
    }

    if (acao === 'salvar-evento' && req.method === 'POST') {
      const ev = req.body || {};
      if (!ev.id || !ev.nome || !ev.slug) return res.status(400).json({ erro: 'Informe nome e slug do evento.' });
      if (!/^[a-z0-9-]+$/.test(ev.slug)) return res.status(400).json({ erro: 'Slug inválido: use letras minúsculas, números e hífen.' });
      await L.sb('POST', 'eventos?on_conflict=id', { id: ev.id, slug: ev.slug, dados: ev, atualizado_em: new Date().toISOString() }, undefined, { Prefer: 'resolution=merge-duplicates,return=minimal' });
      return res.json({ ok: true });
    }

    if (acao === 'excluir-evento' && req.method === 'POST') {
      const id = String((req.body || {}).id || '');
      if (!id) return res.status(400).json({ erro: 'Evento inválido.' });
      await L.sb('DELETE', 'eventos', '?id=eq.' + encodeURIComponent(id), undefined, { Prefer: 'return=minimal' });
      return res.json({ ok: true });
    }

    if (acao === 'compras' && req.method === 'GET') {
      const rows = await L.sb('GET', 'compras', '?select=dados&order=criado_em.desc&limit=500');
      return res.json({ compras: rows.map(function (r) { return r.dados; }) });
    }

    return res.status(400).json({ erro: 'Ação desconhecida.' });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: e.message });
  }
};
