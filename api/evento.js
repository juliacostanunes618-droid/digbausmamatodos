const L = require('../lib/core');

/* Evento público (lido do Supabase pelo slug) */
module.exports = async function (req, res) {
  if (!L.metodo(req, res, ['GET'])) return;
  L.noStore(res);
  if (!L.limitar(req, res, 180, 'evento')) return;
  try {
    const slug = String(req.query.slug || '').trim().toLowerCase();
    if (!slug || !/^[a-z0-9-]+$/.test(slug)) return res.status(400).json({ erro: 'Slug inválido.' });
    const ev = await L.eventoPorSlug(slug);
    if (!ev) return res.status(404).json({ erro: 'Evento não encontrado.' });
    res.json(L.eventoPublico(ev));
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro interno.' });
  }
};
