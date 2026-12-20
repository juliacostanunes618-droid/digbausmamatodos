const L = require('../lib/core');

/* Configuração pública do site (sem segredos): informa se o modo nuvem está ativo */
module.exports = async function (req, res) {
  if (!L.metodo(req, res, ['GET'])) return;
  L.noStore(res);
  const c = L.configurado();
  const tk = process.env.MP_ACCESS_TOKEN || '';
  res.json({
    nuvem: !!(c.supabase && c.admin),
    banco: c.supabase,
    supabase: c.supabase,
    admin: c.admin,
    mercadopago: {
      configurado: c.mercadopago,
      ambiente: /^TEST-/.test(tk) ? 'teste' : (tk ? 'producao' : ''),
      publicKey: process.env.MP_PUBLIC_KEY || ''
    }
  });
};
