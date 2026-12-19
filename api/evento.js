const L = require('../lib/core');

module.exports = async function (req, res) {
  if (!L.metodo(req, res, ['GET'])) return;
  if (!L.limitar(req, res, 120)) return;
  try {
    const ev = await L.eventoPorSlug(String(req.query.slug || ''));
    if (!ev) return res.status(404).json({ erro: 'Evento não encontrado.' });
    res.setHeader('Cache-Control', 'public, max-age=30');
    res.json({
      id: ev.id, slug: ev.slug, nome: ev.nome, cidade: ev.cidade, local: ev.local,
      imagem: ev.imagem, poster: ev.poster, ticketeira: ev.ticketeira, tags: ev.tags,
      descricaoHtml: ev.descricaoHtml, datas: ev.datas, tipos: ev.tipos, categorias: ev.categorias,
      vendedor: { nome: (ev.vendedor || {}).nome, membroDesde: (ev.vendedor || {}).membroDesde, taxaPct: (ev.vendedor || {}).taxaPct, valorAnuncio: (ev.vendedor || {}).valorAnuncio }
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro interno.' });
  }
};
