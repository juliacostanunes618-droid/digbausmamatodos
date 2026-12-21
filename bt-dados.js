/* =====================================================================
   BuyTicket local - core do site + dados do painel administrativo
   Multi-eventos + integracao de pagamento
   ===================================================================== */
(function () {
  var KEY = 'bt_admin_v2';
  var CKEY = 'bt_painel_compras';
  var LEGACY = 'bt_painel_dados';
  var PENDING = 'bt_pending_compra';
  var MAX_QTD = 10;

  var SITE_REAL = 'https://buyticketbrasil.com/';
  var VENDER_URL = 'https://buyticketbrasil.com/sellers/verify';
  var BASE = new URL('.', (document.currentScript && document.currentScript.src) || location.href).href;

  /* ---------------- modo nuvem (API + Supabase + Mercado Pago no servidor) ---------------- */
  var CLOUD = { ativo: false, banco: false, mp: { publicKey: '', configurado: false, ambiente: '' } };
  function urlApi(caminho) { return BASE + 'api/' + caminho; }
  function fetchTimeout(url, opts, ms) {
    opts = opts || {};
    if (typeof AbortController !== 'undefined') {
      var ctl = new AbortController();
      var tid = setTimeout(function () { ctl.abort(); }, ms || 8000);
      opts.signal = ctl.signal;
      return fetch(url, opts).then(function (r) { clearTimeout(tid); return r; }, function (e) { clearTimeout(tid); throw e; });
    }
    return fetch(url, opts);
  }
  function apiJson(path, opts, ms) {
    opts = opts || {};
    return fetchTimeout(urlApi(path), opts, ms || 8000).then(function (r) {
      var ct = (r.headers.get('content-type') || '').toLowerCase();
      if (ct.indexOf('application/json') < 0) throw new Error('API indisponível (' + r.status + ')');
      return r.json().then(function (j) { return { ok: r.ok, status: r.status, body: j }; });
    });
  }
  function apiPost(path, body, headers) {
    var h = { 'Content-Type': 'application/json' };
    if (headers) for (var k in headers) h[k] = headers[k];
    return apiJson(path, { method: 'POST', headers: h, body: JSON.stringify(body || {}) }, 15000);
  }
  function slugDaPagina() {
    var e = qsParam('e');
    if (e) return e;
    var path = location.pathname.replace(/\\/g, '/');
    var m = /\/eventos\/([^\/]+)\/session\//.exec(path) || /\/event\/([^\/]+)\//.exec(path) || /\/eventos\/([^\/]+)\.html$/.exec(path) || /\/event\/([^\/]+)\.html$/.exec(path);
    if (m) {
      var cand = m[1];
      var by = acharEvento(function (x) { return x.slug === cand || x.legacyFolder === cand || x.id === cand; });
      return by ? by.slug : cand;
    }
    return '';
  }
  /* Busca config e o evento atual no banco. Em file://, Hostinger (sem /api) ou erro, mantem o modo local. */
  function prepararNuvem() {
    if (!/^https?:$/.test(location.protocol)) return Promise.resolve(false);
    var slug = slugDaPagina();
    return apiJson('config', {}, 3500).then(function (r) {
      var c = r.ok && r.body && r.body.nuvem ? r.body : null;
      if (!c) return false;
      CLOUD.ativo = true;
      CLOUD.banco = !!(c.banco || c.supabase);
      CLOUD.mp = c.mercadopago || { publicKey: '', configurado: false, ambiente: '' };
      if (!slug) return true;
      return apiJson('evento?slug=' + encodeURIComponent(slug), {}, 5000).then(function (r2) {
        if (r2.ok && r2.body && r2.body.slug) {
          var evN = r2.body;
          var achou = null;
          for (var i = 0; i < estadoAtual.eventos.length; i++) {
            var x = estadoAtual.eventos[i];
            if (x.slug === evN.slug || x.id === evN.id) { achou = x; break; }
          }
          if (achou) {
            /* preserva o caminho de navegação das páginas legadas se o banco não tiver esse campo */
            ['legacyFolder', 'legacySessionId', 'legacySessions'].forEach(function (k) {
              if (evN[k] === undefined && achou[k] !== undefined) evN[k] = achou[k];
            });
            for (var k2 in evN) achou[k2] = evN[k2];
          } else {
            estadoAtual.eventos.push(evN);
          }
        }
        return true;
      }, function () { return true; });
    }).catch(function () { return false; });
  }

  var DESCRICAO_EV1 = '<p>\uD83C\uDF89 <strong>Réveillon Spettacolo 2027 | P12 Jurerê</strong><br><strong>Horário:</strong> Horário do show e abertura dos portões a partir das 22h.</p><p>O P12 em Jurerê Internacional celebra 19 anos de história com a 19ª edição do Réveillon Spettacolo, oferecendo gastronomia com open food exclusivo, open bar premium, atrações de música eletrônica, performances do Grupo Tholl e show de fogos.</p><p>\uD83D\uDD34 <strong>Acesso E Transferência:</strong> Ingresse: Solicite o e-mail do comprador pelo chat da BuyTicket e transfira o QR Code para a conta dele na Ingresse.</p><p>\uD83D\uDCB0 <strong>Sobre Os Valores:</strong> A BuyTicket é um marketplace secundário, não definimos o valor de nenhum ingresso. Os preços são estabelecidos pelos vendedores com base na oferta, demanda e localização do assento. Sempre exibimos a opção mais barata disponível primeiro.</p>';

  var DESCRICAO_EV2 = '<p>\uD83C\uDFA4 <strong>Luan Santana – Registro Histórico #2</strong></p><p>Prepare-se para o espetáculo Registro Histórico #2, uma celebração imperdível da carreira de Luan Santana. O cantor apresenta hits que marcaram sua trajetória e dominam as paradas de sucesso. A turnê passará por Rio De Janeiro - RJ, Porto Alegre - RS, Fortaleza - CE, Salvador - BA, São José Do Rio Preto - SP, Ribeirão Preto - SP, Cariacica - ES e João Pessoa - PB.</p><p>\uD83D\uDD34 <strong>Acesso E Transferência:</strong> <a href="https://ajuda.buyticketbrasil.com/hc/pt-br/articles/35662914387220-Transfer%C3%AAncia-de-ingressos-Como-funciona-em-cada-ticketeira-plataforma" target="_blank" rel="noopener noreferrer"><strong>Clique aqui e confira como transferir ou receber seu ingresso.</strong></a></p><p>\u26A0\uFE0F <strong>Restrições:</strong> O local do evento possui algumas restrições. Por gentileza, verifique no link oficial, antes de comparecer ao evento</p><p>\uD83D\uDCB0 <strong>Sobre Os Valores:</strong> A BuyTicket é um marketplace secundário, não definimos o valor de nenhum ingresso. Os preços são estabelecidos pelos vendedores com base na oferta, demanda e localização do assento. Sempre exibimos a opção mais barata disponível primeiro.</p>';

  var DESCRICAO_EV3 = '<p>\uD83C\uDFB5 <strong>Sandy E Junior: Nada \u00C9 Por Acaso</strong><br><strong>Hor\u00E1rio:</strong> Abertura dos port\u00F5es \u00E0s 16h00 e in\u00EDcio dos shows \u00E0s 19h30.</p><p>Vinte anos ap\u00F3s o an\u00FAncio do fim da dupla, Sandy e Junior voltam a dividir o palco em S\u00E3o Paulo (SP) com a resid\u00EAncia art\u00EDstica "Nada \u00C9 Por Acaso", celebrando d\u00E9cadas de sucessos e a conex\u00E3o afetiva constru\u00EDda com diferentes gera\u00E7\u00F5es de f\u00E3s. O espet\u00E1culo acontece no Nubank Parque e no MorumBIS.</p><p>\uD83D\uDD34 <strong>Acesso E Transfer\u00EAncia:</strong> Ticketmaster: Ingresso digital entregue via app Quentro (Android e iOS). Transfer\u00EAncias habilitadas entre 30 e 7 dias antes do show, conforme pol\u00EDtica da Ticketmaster Brasil. QR Code din\u00E2mico - atualiza constantemente por seguran\u00E7a. Prints n\u00E3o s\u00E3o aceitos na entrada - o ingresso precisa ser apresentado diretamente pelo aplicativo.</p><p>\uD83D\uDCCD <strong>Assentos Marcados:</strong> Esse evento possui lugares numerados. Dessa forma n\u00E3o \u00E9 poss\u00EDvel adquirir lugares juntos. Voc\u00EA s\u00F3 saber\u00E1 o local exato, atrav\u00E9s do chat com o vendedor.</p><p>\uD83D\uDCB0 <strong>Sobre Os Valores:</strong> A BuyTicket \u00E9 um marketplace secund\u00E1rio, n\u00E3o definimos o valor de nenhum ingresso. Os pre\u00E7os s\u00E3o estabelecidos pelos vendedores com base na oferta, demanda e localiza\u00E7\u00E3o do assento. Sempre exibimos a op\u00E7\u00E3o mais barata dispon\u00EDvel primeiro.</p>';

  var DESCRICAO_EV4 = '<p>\uD83C\uDFB5 <strong>U2 - S\u00E3o Paulo</strong><br><strong>Hor\u00E1rio:</strong> Show \u00E0s 21:00 (abertura dos port\u00F5es \u00E0s 16:00).</p><p>A lend\u00E1ria banda U2 se apresenta em S\u00E3o Paulo no Est\u00E1dio do Morumbis com um show espetacular recheado de grandes sucessos do rock mundial.</p><p>\uD83C\uDFAB <strong>Acesso E Transfer\u00EAncia:</strong> Ticketmaster: Ingresso digital entregue via app Quentro (Android e iOS). Transfer\u00EAncias habilitadas entre 30 e 7 dias antes do show, conforme pol\u00EDtica da Ticketmaster Brasil. QR Code din\u00E2mico \u2014 atualiza constantemente por seguran\u00E7a. Prints n\u00E3o s\u00E3o aceitos na entrada \u2014 o ingresso precisa ser apresentado diretamente pelo aplicativo.</p><p>\u26A0\uFE0F <strong>Restri\u00E7\u00F5es:</strong> Pacotes VIPs e Red Zone n\u00E3o s\u00E3o transfer\u00EDveis e por isso n\u00E3o s\u00E3o revendidos nesta plataforma.</p><p>\uD83C\uDFDF\uFE0F <strong>Ingressos Fan Ticket:</strong> Esse ingresso garante o acesso ao evento. O setor somente ser\u00E1 revelado no dia do show, podendo incluir qualquer n\u00EDvel de pre\u00E7o.</p><p>\uD83D\uDCB0 <strong>Sobre Os Valores:</strong> A BuyTicket \u00E9 um marketplace secund\u00E1rio, n\u00E3o definimos o valor de nenhum ingresso. Os pre\u00E7os s\u00E3o estabelecidos pelos vendedores com base na oferta, demanda e localiza\u00E7\u00E3o do assento. Sempre exibimos a op\u00E7\u00E3o mais barata dispon\u00EDvel primeiro.</p>';

  function evento4() {
    return {
      id: 'ev-4',
      slug: 'u2-sao-paulo',
      nome: 'U2 - S\u00E3o Paulo',
      cidade: 'S\u00E3o Paulo',
      local: 'Est\u00E1dio do Morumbis',
      imagem: 'https://assets.buyticketbrasil.com/events/d31a41b6-267d-4373-bd80-d282c2f7da59/flyer/31545bef-0fb9-459a-90c5-50c52bd863d1',
      poster: '',
      ticketeira: 'Ticketmaster',
      tags: ['Destaque', 'Rock'],
      descricaoHtml: DESCRICAO_EV4,
      gateway: 'mercadopago',
      linkPagamento: '',
      datas: [
        { id: 'd1', dia: '10', mesAno: 'Mar 2027', mes: 'Mar\u00E7o', semana: 'Quarta', cidade: 'S\u00E3o Paulo', local: 'Est\u00E1dio do Morumbis' },
        { id: 'd2', dia: '12', mesAno: 'Mar 2027', mes: 'Mar\u00E7o', semana: 'Sexta', cidade: 'S\u00E3o Paulo', local: 'Est\u00E1dio MorumBIS' },
        { id: 'd3', dia: '14', mesAno: 'Mar 2027', mes: 'Mar\u00E7o', semana: 'Domingo', cidade: 'S\u00E3o Paulo', local: 'Est\u00E1dio do Morumbis' },
        { id: 'd4', dia: '16', mesAno: 'Mar 2027', mes: 'Mar\u00E7o', semana: 'Ter\u00E7a', cidade: 'S\u00E3o Paulo', local: 'Est\u00E1dio MorumBIS' }
      ],
      tipos: [],
      tiposValores: {},
      categorias: [],
      categoriasValores: {},
      cupons: [],
      vendedor: { nome: 'Vendedor', membroDesde: '', ticketeira: 'Ticketmaster', precoVendedorPago: 0, valorAnuncio: 0, taxaPct: 10 }
    };
  }

  /* ---------------- estado padrao ---------------- */
  function evento1() {
    return {
      id: 'ev-1',
      slug: 'reveillonspettacolo2027-p12jurere2026',
      nome: 'Réveillon Spettacolo 2027 | P12 Jurerê 2026',
      cidade: 'Florianópolis',
      local: 'P12 Jurerê - Parador 12',
      imagem: 'https://assets.buyticketbrasil.com/events/f41f0d96-3afb-4015-86bb-be03adbf7bea/flyer/c6485f80-b618-40ff-adcf-83f5d3589d16',
      poster: '',
      ticketeira: 'Ingresse',
      tags: ['Destaque', 'Réveillon'],
      descricaoHtml: DESCRICAO_EV1,
      gateway: 'mercadopago',
      linkPagamento: '',
      legacyFolder: 'reveillonspettacolo2027-p12jurere2026',
      legacySessionId: '4bc334aa-33d8-429c-a369-dc20680c0cc2',
      datas: [{ id: 'd1', dia: '31', mesAno: 'Dez 2026', mes: 'Dezembro', semana: 'Quinta', cidade: 'Florianópolis', local: 'P12 Jurerê - Parador 12' }],
      tipos: ['Feminino', 'Masculino', 'Inteira'],
      tiposValores: {
        'Feminino': { valor: 1050, taxa: 105 },
        'Masculino': { valor: 1050, taxa: 105 },
        'Inteira': { valor: 1050, taxa: 105 }
      },
      categorias: ['Inteira', 'Meia-entrada', 'VIP'],
      categoriasValores: {},
      cupons: [],
      vendedor: { nome: 'Natalie P.', membroDesde: 'dez/2026', ticketeira: 'Ingresse', precoVendedorPago: 1000, valorAnuncio: 1050, taxaPct: 10 }
    };
  }

  function evento2() {
    return {
      id: 'ev-2',
      slug: 'luansantana-registrohistorico2026',
      nome: 'Luan Santana - Registro Histórico 2026',
      cidade: 'São Paulo',
      local: 'Mercado Livre Arena Pacaembu',
      imagem: 'https://assets.buyticketbrasil.com/events/35bb3bfd-3829-45af-87eb-540b4a4922d4/flyer/eb11e04c-0b9d-447f-a28b-c5d3fa005bd8',
      poster: '',
      ticketeira: 'Ingresse',
      tags: ['Destaque', 'Sertanejo'],
      descricaoHtml: DESCRICAO_EV2,
      gateway: 'mercadopago',
      linkPagamento: '',
      legacyFolder: 'luansantana-registrohistorico2026',
      legacySessions: { d1: 'fc37dcb0-294a-4198-b6a9-9909184fc92f', d2: '2c64c1c0-4be5-491e-b48a-0e4116946164' },
      datas: [
        { id: 'd1', dia: '19', mesAno: 'Dez 2026', mes: 'Dezembro', semana: 'Sábado', cidade: 'São Paulo', local: 'Mercado Livre Arena Pacaembu' },
        { id: 'd2', dia: '20', mesAno: 'Dez 2026', mes: 'Dezembro', semana: 'Domingo', cidade: 'São Paulo', local: 'Mercado Livre Arena Pacaembu' }
      ],
      tipos: ['Inteira', 'Meia-entrada'],
      tiposValores: {
        'Inteira': { valor: 150, taxa: 15 },
        'Meia-entrada': { valor: 150, taxa: 15 }
      },
      categorias: ['Pista', 'Cadeira', 'Camarote'],
      categoriasValores: {},
      cupons: [],
      vendedor: { nome: 'Carlos M.', membroDesde: 'dez/2026', ticketeira: 'Ingresse', precoVendedorPago: 140, valorAnuncio: 150, taxaPct: 10 }
    };
  }

  function evento3() {
    return {
      id: 'ev-3',
      slug: 'sandy-e-junior-nada-e-por-acaso',
      nome: 'Sandy E Junior: Nada É Por Acaso',
      cidade: 'São Paulo',
      local: 'Nubank Parque e MorumBIS',
      imagem: BASE + 'eventos/sandy-e-junior-nada-e-por-acaso/flyer.jpg',
      poster: BASE + 'eventos/sandy-e-junior-nada-e-por-acaso/flyer.jpg',
      ticketeira: 'Ticketmaster',
      tags: ['Destaque', 'Residência'],
      descricaoHtml: DESCRICAO_EV3,
      gateway: 'mercadopago',
      linkPagamento: '',
      legacyFolder: 'sandy-e-junior-nada-e-por-acaso',
      legacySessions: {
        d1: '567822e0-2763-45b3-a242-b6e57bd22c1a',
        d2: '5c5e7ae2-ce41-44c6-ad32-1410a1ccf129',
        d3: '23f06193-8be4-47b0-8b1d-477081e70ca2',
        d4: 'a8651c49-6544-41da-9544-d51f55449588',
        d5: '21650c39-eb2d-4a66-9b0f-16ee60e98aea',
        d6: '8eab1aa1-ddeb-4691-96b8-086632fd1ddb',
        d7: 'e88a5a67-2475-4ac7-972f-3f78591612cc',
        d8: 'b6232356-18a6-40f9-b36c-03eded51cf2d',
        d9: '0bef06f8-e266-441e-bade-349a19cf374c',
        d10: 'c852b3b4-c682-468a-81bc-47acd6c2f8b3',
        d11: '020a52af-58fd-49a3-a2c3-adca3dabcce9',
        d12: '5d09e969-ef7d-42de-99cb-5e6f7dcd4e07'
      },
      datas: [
        { id: 'd1', dia: '01', mesAno: 'Jul 2027', mes: 'Julho', semana: 'Quinta', cidade: 'São Paulo', local: 'Nubank Parque' },
        { id: 'd2', dia: '03', mesAno: 'Jul 2027', mes: 'Julho', semana: 'Sábado', cidade: 'São Paulo', local: 'Nubank Parque' },
        { id: 'd3', dia: '09', mesAno: 'Jul 2027', mes: 'Julho', semana: 'Sexta', cidade: 'São Paulo', local: 'Nubank Parque' },
        { id: 'd4', dia: '11', mesAno: 'Jul 2027', mes: 'Julho', semana: 'Domingo', cidade: 'São Paulo', local: 'Nubank Parque' },
        { id: 'd5', dia: '23', mesAno: 'Jul 2027', mes: 'Julho', semana: 'Sexta', cidade: 'São Paulo', local: 'Nubank Parque' },
        { id: 'd6', dia: '25', mesAno: 'Jul 2027', mes: 'Julho', semana: 'Domingo', cidade: 'São Paulo', local: 'Nubank Parque' },
        { id: 'd7', dia: '29', mesAno: 'Jul 2027', mes: 'Julho', semana: 'Quinta', cidade: 'São Paulo', local: 'Nubank Parque' },
        { id: 'd8', dia: '31', mesAno: 'Jul 2027', mes: 'Julho', semana: 'Sábado', cidade: 'São Paulo', local: 'Nubank Parque' },
        { id: 'd9', dia: '24', mesAno: 'Set 2027', mes: 'Setembro', semana: 'Sexta', cidade: 'São Paulo', local: 'MorumBIS' },
        { id: 'd10', dia: '26', mesAno: 'Set 2027', mes: 'Setembro', semana: 'Domingo', cidade: 'São Paulo', local: 'MorumBIS' },
        { id: 'd11', dia: '30', mesAno: 'Set 2027', mes: 'Setembro', semana: 'Quinta', cidade: 'São Paulo', local: 'MorumBIS' },
        { id: 'd12', dia: '02', mesAno: 'Out 2027', mes: 'Outubro', semana: 'Sábado', cidade: 'São Paulo', local: 'MorumBIS' }
      ],
      tipos: ['Cadeira Inferior', 'Cadeira Superior', 'Pacote Open Bar', 'Pista', 'Pista Premium'],
      tiposValores: {
        'Cadeira Inferior': { valor: 354, taxa: 35 },
        'Cadeira Superior': { valor: 175, taxa: 18 },
        'Pacote Open Bar': { valor: 0, taxa: 0 },
        'Pista': { valor: 290, taxa: 29 },
        'Pista Premium': { valor: 1099.99, taxa: 110.01 }
      },
      categorias: ['Inteira', 'Meia-entrada'],
      categoriasValores: {},
      cupons: [],
      vendedor: { nome: 'Carlos M.', membroDesde: 'dez/2026', ticketeira: 'Ticketmaster', precoVendedorPago: 1000, valorAnuncio: 290, taxaPct: 10 }
    };
  }

  function estadoPadrao() {
    return {
      versao: 5,
      migracao: 5,
      usuario: { primeiroNome: '', nomeCompleto: '', cpf: '', email: '' },
      gateways: {
        mercadopago: { publicKey: '', accessToken: '' },
        stripe: { publishableKey: '', secretKey: '' },
        asaas: { apiKey: '', sandbox: true },
        pagseguro: { link: '' }
      },
      eventos: [evento1(), evento2(), evento3(), evento4()]
    };
  }

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function limparUsuarioAntigo(u) {
    if (!u || typeof u !== 'object') return false;
    var limpou = false;
    var reBloq = /m[a]ril[e]id[e]/i;
    if (reBloq.test(String(u.primeiroNome || '')) || reBloq.test(String(u.nomeCompleto || ''))) {
      u.primeiroNome = '';
      u.nomeCompleto = '';
      u.cpf = '';
      limpou = true;
    }
    return limpou;
  }

  function carregarEstado() {
    var s = null;
    try { s = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { s = null; }
    var precisaSalvar = false;
    if (!s || !s.eventos || !s.eventos.length) {
      s = estadoPadrao();
      var v1 = null;
      try { v1 = JSON.parse(localStorage.getItem(LEGACY) || 'null'); } catch (e) { v1 = null; }
      if (v1) {
        var ev = s.eventos[0];
        if (v1.usuario) { for (var k in v1.usuario) if (v1.usuario[k] !== undefined) s.usuario[k] = v1.usuario[k]; }
        if (Array.isArray(v1.datas) && v1.datas.length) ev.datas = v1.datas.map(function (d, i) { d = clone(d); if (!d.id) d.id = 'd' + (i + 1); return d; });
        if (Array.isArray(v1.tipos) && v1.tipos.length) ev.tipos = v1.tipos.slice();
        if (Array.isArray(v1.categorias) && v1.categorias.length) ev.categorias = v1.categorias.slice();
        if (v1.vendedor) { for (var k2 in v1.vendedor) if (v1.vendedor[k2] !== undefined) ev.vendedor[k2] = v1.vendedor[k2]; ev.ticketeira = ev.vendedor.ticketeira || ev.ticketeira; }
        if (v1.mp) { s.gateways.mercadopago = { publicKey: v1.mp.publicKey || '', accessToken: v1.mp.accessToken || '' }; }
      }
    }
    // migracao: adiciona o evento Luan Santana em estados salvos antes dele existir
    if (!s.migracao || s.migracao < 2) {
      var temEv2 = s.eventos.some(function (e) { return e.slug === 'luansantana-registrohistorico2026'; });
      if (!temEv2) s.eventos.push(evento2());
      s.migracao = 2;
      precisaSalvar = true;
    }
    // migracao: adiciona o evento Sandy & Junior em estados salvos antes dele existir
    if (!s.migracao || s.migracao < 3) {
      var temEv3 = s.eventos.some(function (e) { return e.slug === 'sandy-e-junior-nada-e-por-acaso'; });
      if (!temEv3) s.eventos.push(evento3());
      s.migracao = 3;
      precisaSalvar = true;
    }
    // migracao: adiciona o evento U2 - Sao Paulo em estados salvos antes dele existir
    if (!s.migracao || s.migracao < 5) {
      var temEv4 = s.eventos.some(function (e) { return e.slug === 'u2-sao-paulo'; });
      if (!temEv4) s.eventos.push(evento4());
      s.migracao = 5;
      precisaSalvar = true;
    }
    // sane defaults
    var def = estadoPadrao();
    if (!s.gateways || typeof s.gateways !== 'object') s.gateways = {};
    if (!s.usuario || typeof s.usuario !== 'object') s.usuario = {};
    for (var g in def.gateways) if (!s.gateways[g]) s.gateways[g] = def.gateways[g];
    for (var u in def.usuario) if (s.usuario[u] === undefined) s.usuario[u] = def.usuario[u];
    if (limparUsuarioAntigo(s.usuario)) precisaSalvar = true;
    s.eventos.forEach(function (e, i) {
      if (!e.id) e.id = 'ev-' + (i + 1);
      if (!e.slug) e.slug = slugify(e.nome || ('evento-' + (i + 1)));
      if (!Array.isArray(e.datas)) e.datas = [];
      e.datas.forEach(function (d, k) { if (!d.id) d.id = 'd' + (i + 1) + '-' + (k + 1); });
      if (!Array.isArray(e.tipos)) e.tipos = [];
      if (!Array.isArray(e.categorias)) e.categorias = [];
      if (!Array.isArray(e.cupons)) e.cupons = [];
      if (!Array.isArray(e.tags)) e.tags = [];
      if (!e.vendedor) e.vendedor = clone(def.eventos[0].vendedor);
      if (!e.gateway) e.gateway = 'mercadopago';
      /* valores por tipo de ingresso: mantem apenas tipos existentes e valores numericos >= 0 */
      var tvOrig = (e.tiposValores && typeof e.tiposValores === 'object' && !Array.isArray(e.tiposValores)) ? e.tiposValores : {};
      var tvLimpo = {};
      e.tipos.forEach(function (t) {
        var x = tvOrig[t];
        if (x && typeof x === 'object') tvLimpo[t] = { valor: Math.max(0, Number(x.valor) || 0), taxa: Math.max(0, Number(x.taxa) || 0) };
      });
      /* migracao 4: preenche valores por tipo nos eventos antigos (ex.: Reveillon e Luan) a partir do valor do anuncio */
      if ((!s.migracao || s.migracao < 4) && !Object.keys(tvLimpo).length && e.tipos.length && (Number(e.vendedor.valorAnuncio) || 0) > 0) {
        var vb = Math.max(0, Number(e.vendedor.valorAnuncio) || 0);
        var vp = Math.max(0, Number(e.vendedor.taxaPct) || 0);
        e.tipos.forEach(function (t) {
          tvLimpo[t] = { valor: Math.round(vb * 100) / 100, taxa: Math.round(vb * vp) / 100 };
        });
        precisaSalvar = true;
      }
      e.tiposValores = tvLimpo;
      /* valores por categoria dentro de cada tipo */
      var cvOrig = (e.categoriasValores && typeof e.categoriasValores === 'object' && !Array.isArray(e.categoriasValores)) ? e.categoriasValores : {};
      var cvLimpo = {};
      e.tipos.forEach(function (t) {
        var porTipo = (cvOrig[t] && typeof cvOrig[t] === 'object' && !Array.isArray(cvOrig[t]) && !('valor' in cvOrig[t])) ? cvOrig[t] : null;
        var sub = {};
        e.categorias.forEach(function (c) {
          var x = porTipo ? porTipo[c] : (cvOrig[c] && typeof cvOrig[c] === 'object' && !Array.isArray(cvOrig[c]) && ('valor' in cvOrig[c] || 'taxa' in cvOrig[c]) ? cvOrig[c] : null);
          if (x && typeof x === 'object' && !Array.isArray(x)) {
            sub[c] = { valor: Math.max(0, Number(x.valor) || 0), taxa: Math.max(0, Number(x.taxa) || 0) };
          }
        });
        if (Object.keys(sub).length) cvLimpo[t] = sub;
      });
      e.categoriasValores = cvLimpo;
    });
    if (!s.migracao || s.migracao < 5) { s.migracao = 5; s.versao = 5; precisaSalvar = true; }
    if (precisaSalvar) {
      try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) {}
    }
    return s;
  }

  var estadoAtual = carregarEstado();

  /* ---------------- utilidades ---------------- */
  function fmtBRL(v) { return Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function round2(v) { return Math.round(Number(v) * 100) / 100; }
  function slugify(txt) {
    return String(txt || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'evento';
  }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  /* sanitiza HTML administrativo: remove <script>, eventos inline e atributos perigosos */
  function sanitizarHtml(html) {
    var div = document.createElement('div');
    div.innerHTML = html;
    var scripts = div.querySelectorAll('script,style,iframe,object,embed,link,meta');
    for (var i = 0; i < scripts.length; i++) scripts[i].parentNode.removeChild(scripts[i]);
    var todos = div.querySelectorAll('*');
    for (var j = 0; j < todos.length; j++) {
      var el = todos[j], attrs = [].slice.call(el.attributes);
      for (var k = 0; k < attrs.length; k++) {
        var n = attrs[k].name.toLowerCase(), v = attrs[k].value;
        if (n.indexOf('on') === 0 || n === 'srcdoc' || (n === 'href' && /^\s*javascript:/i.test(v)) || (n === 'style' && /expression|javascript:/i.test(v))) el.removeAttribute(attrs[k].name);
      }
    }
    return div.innerHTML;
  }
  function digits(s) { return String(s || '').replace(/\D/g, ''); }
  /* aviso dentro da propria pagina (erro = vermelho, aviso = ambar); some sozinho ou ao clicar em fechar */
  function avisar(msg, tipo) {
    var box = document.getElementById('bt-aviso');
    if (!box) {
      box = document.createElement('div');
      box.id = 'bt-aviso';
      box.setAttribute('role', 'alert');
      box.style.cssText = 'position:fixed;left:50%;top:16px;transform:translateX(-50%);z-index:2147483647;width:min(560px,calc(100vw - 32px));border-radius:14px;box-shadow:0 12px 30px rgba(0,0,0,.18);padding:14px 40px 14px 16px;font:600 14px/1.45 system-ui,-apple-system,Segoe UI,sans-serif;white-space:pre-line;display:none;box-sizing:border-box';
      var txt = document.createElement('span');
      txt.id = 'bt-aviso-txt';
      var x = document.createElement('button');
      x.type = 'button';
      x.setAttribute('aria-label', 'Fechar aviso');
      x.textContent = '\u00D7';
      x.style.cssText = 'position:absolute;right:8px;top:6px;border:0;background:transparent;font-size:22px;line-height:1;color:inherit;cursor:pointer';
      x.addEventListener('click', function () { box.style.display = 'none'; });
      box.appendChild(txt);
      box.appendChild(x);
      document.body.appendChild(box);
    }
    var cor = tipo === 'aviso'
      ? { bg: '#fffbeb', fg: '#92400e', bd: '#fde68a' }
      : { bg: '#fff1f2', fg: '#9f1239', bd: '#fecdd3' };
    box.style.background = cor.bg;
    box.style.color = cor.fg;
    box.style.border = '1px solid ' + cor.bd;
    document.getElementById('bt-aviso-txt').textContent = msg;
    box.style.display = 'block';
    clearTimeout(box._t);
    box._t = setTimeout(function () { box.style.display = 'none'; }, 12000);
  }

  /* CPF com digitos verificadores; e-mail real (sem dominio .local usado em testes) */
  function cpfValido(s) {
    var c = digits(s);
    if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false;
    for (var t = 9; t < 11; t++) {
      var soma = 0;
      for (var i = 0; i < t; i++) soma += Number(c.charAt(i)) * (t + 1 - i);
      var dv = ((soma * 10) % 11) % 10;
      if (dv !== Number(c.charAt(t))) return false;
    }
    return true;
  }
  /* bandeira pelo numero do cartao (usada quando a consulta do Mercado Pago nao identifica) */
  function bandeiraDoCartao(n) {
    var c = digits(n);
    if (/^(4011|4312|4389|4514|4576|5041|5066|5067|6277|6362|6363|6504|6505|6507|6509|6516|6550)/.test(c)) return 'elo';
    if (/^4/.test(c)) return 'visa';
    if (/^(5[1-5]|2[2-7])/.test(c)) return 'master';
    if (/^3[47]/.test(c)) return 'amex';
    if (/^(606282|3841)/.test(c)) return 'hipercard';
    return '';
  }
  function emailValido(s) {
    var e = String(s || '').trim();
    return /^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/.test(e) && !/\.local$/i.test(e);
  }
  /* mensagem amigavel para erros de pagamento vindos do Mercado Pago */
  function traduzirErroPagamento(msg) {
    var m = String(msg || '');
    if (/identification number/i.test(m)) return 'CPF inv\u00E1lido. Confira os n\u00FAmeros e tente de novo.';
    if (/email/i.test(m)) return 'E-mail inv\u00E1lido. Use um e-mail real, como seunome@gmail.com.';
    if (/first_name|last_name|name/i.test(m)) return 'Nome inv\u00E1lido. Informe nome e sobrenome.';
    return m;
  }
  function saudacao() { var h = new Date().getHours(); return (h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite') + ' \uD83D\uDC4B'; }
  var MESES = { janeiro: 1, fevereiro: 2, marco: 3, abril: 4, maio: 5, junho: 6, julho: 7, agosto: 8, setembro: 9, outubro: 10, novembro: 11, dezembro: 12 };
  function dataCurta(d) {
    var m = MESES[String((d && d.mes) || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')];
    return (d.dia || '') + '/' + (m ? ('0' + m).slice(-2) : (d.mesAno || ''));
  }
  function dataExtenso(d) {
    if (!d) return '';
    var ano = (String(d.mesAno || '').match(/\d{4}/) || [''])[0];
    return (d.dia || '') + ' ' + (d.mes || d.mesAno || '') + (ano ? ', ' + ano : '');
  }
  function dataEventoCurta(d) { return d ? (d.dia + '/' + (d.mesAno || d.mes || '')) : ''; }
  function gwNome(g) { return ({ mercadopago: 'Mercado Pago', stripe: 'Stripe', asaas: 'Asaas', pagseguro: 'PagSeguro', link: 'Link de pagamento', simulado: 'Simulado' })[g] || g || '—'; }

  function compras() { try { return JSON.parse(localStorage.getItem(CKEY) || '[]'); } catch (e) { return []; } }
  function gravarCompras(a) { localStorage.setItem(CKEY, JSON.stringify(a)); }
  function salvarCompra(c) { var a = compras(); a.push(c); gravarCompras(a); }
  function atualizarCompra(id, patch) {
    var a = compras();
    for (var i = 0; i < a.length; i++) if (a[i].id === id) { for (var k in patch) a[i][k] = patch[k]; break; }
    gravarCompras(a);
  }
  function limparCompras() { gravarCompras([]); }

  /* ---------------- urls ---------------- */
  function urlPaginaEvento(ev) {
    if (ev.legacyFolder) return BASE + 'eventos/' + ev.legacyFolder + '.html';
    return BASE + 'eventos/evento.html?e=' + encodeURIComponent(ev.slug);
  }
  function urlSessao(ev, d) {
    var did = d && d.id ? '&d=' + encodeURIComponent(d.id) : '';
    if (ev.legacyFolder) {
      var sid = (ev.legacySessions && d && ev.legacySessions[d.id]) || ev.legacySessionId;
      if (sid) return BASE + 'eventos/' + ev.legacyFolder + '/session/' + sid + '.html?e=' + encodeURIComponent(ev.slug) + did;
    }
    return BASE + 'eventos/evento/sessao.html?e=' + encodeURIComponent(ev.slug) + did;
  }
  function urlCheckout(ev, d, tipo, categoria) {
    var q = '?e=' + encodeURIComponent(ev.slug);
    if (d && d.id) q += '&d=' + encodeURIComponent(d.id);
    if (tipo) q += '&t=' + encodeURIComponent(tipo);
    if (categoria) q += '&c=' + encodeURIComponent(categoria);
    return BASE + 'checkout.html' + q;
  }

  /* ---------------- evento atual (paginas) ---------------- */
  function qsParam(nome) {
    var m = new RegExp('[?&]' + nome + '=([^&#]*)').exec(location.search);
    return m ? decodeURIComponent(m[1].replace(/\+/g, ' ')) : '';
  }
  function acharEvento(pred) {
    var evs = estadoAtual.eventos;
    for (var i = 0; i < evs.length; i++) if (pred(evs[i])) return evs[i];
    return null;
  }
  function eventoAtual() {
    var e = qsParam('e');
    if (e) {
      var bySlug = acharEvento(function (x) { return x.slug === e || x.id === e; });
      if (bySlug) return bySlug;
    }
    var path = location.pathname.replace(/\\/g, '/');
    var m = /\/eventos\/([^\/]+)\/session\//.exec(path); // /eventos/<pasta>/session/...
    if (!m) m = /\/event\/([^\/]+)\//.exec(path); // /event/<slug>/session/...
    if (!m) m = /\/eventos\/([^\/]+)\.html$/.exec(path);
    if (!m) m = /\/event\/([^\/]+)\.html$/.exec(path);
    if (m) {
      var cand = m[1];
      var byPath = acharEvento(function (x) { return x.slug === cand || x.legacyFolder === cand || x.id === cand; });
      if (byPath) return byPath;
    }
    return estadoAtual.eventos[0];
  }
  function acharData(ev, id) {
    if (!ev.datas || !ev.datas.length) return null;
    if (id) for (var i = 0; i < ev.datas.length; i++) if (ev.datas[i].id === id) return ev.datas[i];
    return ev.datas[0];
  }
  /* valor (sem taxa) e taxa de servico em R$ de um tipo de ingresso; sem valor proprio usa o valor do anuncio + taxa % */
  function valorDoTipo(ev, tipo) {
    var tv = (ev && ev.tiposValores && typeof ev.tiposValores === 'object' && !Array.isArray(ev.tiposValores)) ? ev.tiposValores[tipo] : null;
    if (tv && typeof tv === 'object') {
      return { valor: Math.max(0, Number(tv.valor) || 0), taxa: Math.max(0, Number(tv.taxa) || 0), taxaPct: 0, porTipo: true };
    }
    var v = (ev && ev.vendedor) || {};
    var base = Math.max(0, Number(v.valorAnuncio) || 0);
    return { valor: base, taxa: 0, taxaPct: Number(v.taxaPct) || 0, porTipo: false };
  }
  /* valor (sem taxa) e taxa em R$ de um par (tipo, categoria); sem valor proprio na categoria herda do tipo */
  function valorDoIngresso(ev, tipo, categoria) {
    if (categoria && ev && ev.categoriasValores && typeof ev.categoriasValores === 'object' && !Array.isArray(ev.categoriasValores)) {
      var porTipo = ev.categoriasValores[tipo];
      var cv = (porTipo && typeof porTipo === 'object' && !Array.isArray(porTipo)) ? porTipo[categoria] : null;
      if (cv && typeof cv === 'object' && !Array.isArray(cv)) {
        return { valor: Math.max(0, Number(cv.valor) || 0), taxa: Math.max(0, Number(cv.taxa) || 0), taxaPct: 0, porTipo: true };
      }
    }
    return valorDoTipo(ev, tipo);
  }
  function taxaDoTipo(p) { return p.porTipo ? round2(p.taxa) : round2(p.valor * p.taxaPct / 100); }
  function precoTotal(ev, tipo, categoria) {
    var p = valorDoIngresso(ev, tipo || (ev.tipos && ev.tipos[0]), categoria);
    return round2(p.valor + taxaDoTipo(p));
  }

  /* ---------------- comum a todas as paginas ---------------- */
  function comum() {
    var D = estadoAtual;
    var nomeCurto = String((D.usuario && D.usuario.primeiroNome) || '').trim();
    var avs = document.querySelectorAll('[class*=AccountTrigger-module] [class*=Avatar-module]');
    for (var av = 0; av < avs.length; av++) {
      avs[av].classList.remove('Avatar-module__ZYOtkq__photo');
      avs[av].style.removeProperty('--avatar-photo');
      avs[av].textContent = nomeCurto ? nomeCurto.charAt(0).toUpperCase() : 'B';
      avs[av].setAttribute('aria-label', nomeCurto || 'Minha conta');
    }
    var nome = document.querySelector('[class*=HomeHeader-module__2Ld0za__name]');
    if (nome) nome.textContent = nomeCurto || 'Acesse sua conta';
    var accNome = document.querySelector('[class*=AccountTrigger-module__aRlcwG__name]');
    if (accNome) accNome.textContent = nomeCurto || 'Minha conta';
    var accMenu = document.querySelector('details[class*=HomeHeader-module__2Ld0za__accountMenu]');
    if (accMenu) accMenu.style.display = nomeCurto ? '' : 'none';
    var idt = document.querySelectorAll('[class*=HomeHeader-module__2Ld0za__identityText] p');
    for (var j = 0; j < idt.length; j++) idt[j].textContent = nomeCurto ? saudacao() : '';
    var els = document.querySelectorAll('a,button');
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (el.textContent.trim() === 'Entrar' && !el.hasAttribute('data-bt-keep')) el.style.display = 'none';
    }
    var logos = document.querySelectorAll('a[href="/"], a[class*=HomeHeader-module__2Ld0za__desktopLogo]');
    for (var a1 = 0; a1 < logos.length; a1++) { logos[a1].href = SITE_REAL; logos[a1].removeAttribute('target'); }
    var sells = document.querySelectorAll('a[href="/sellers/new"], a[class*=HomeHeader-module__2Ld0za__sellAction]');
    for (var s1 = 0; s1 < sells.length; s1++) { sells[s1].href = VENDER_URL; sells[s1].setAttribute('target', '_blank'); sells[s1].setAttribute('rel', 'noopener'); }
    // deslogar nao faz sentido no espelho local
    var sair = document.querySelectorAll('button[class*=AccountMenu-module]');
    for (var s2 = 0; s2 < sair.length; s2++) sair[s2].style.display = 'none';

    // botao flutuante do painel removido
  }

  /* aplica dados do evento atual em metas, JSON-LD, imagens de capa e links que vieram do template */
  function aplicarEventoNaPagina(ev) {
    var desc = 'Compre ingressos para ' + ev.nome + ' (' + (ev.datas && ev.datas.length ? dataEventoCurta(ev.datas[0]) : '') + (ev.cidade ? ' · ' + ev.cidade : '') + ') com segurança na BuyTicket.';
    function metaSet(sel, val) { var el = document.querySelector(sel); if (el) el.setAttribute('content', val); }
    metaSet('meta[name="description"]', desc);
    metaSet('meta[property="og:title"]', 'Ingressos para ' + ev.nome);
    metaSet('meta[property="og:description"]', desc);
    metaSet('meta[property="og:url"]', urlPaginaEvento(ev));
    metaSet('meta[name="twitter:title"]', 'Ingressos para ' + ev.nome);
    metaSet('meta[name="twitter:description"]', desc);
    var ogImg = ev.imagem || '';
    if (ev.legacyFolder) ogImg = BASE + 'eventos/' + ev.legacyFolder + '/opengraph-imaged1eb.png';
    metaSet('meta[property="og:image"]', ogImg);
    metaSet('meta[name="twitter:image"]', ogImg);
    var can = document.querySelector('link[rel="canonical"]'); if (can) can.setAttribute('href', urlPaginaEvento(ev));
    // JSON-LD do template (evento 1) -> recriado com os dados do evento atual
    Array.prototype.forEach.call(document.querySelectorAll('script[type="application/ld+json"]'), function (s) {
      var dd = (ev.datas && ev.datas[0]) || {};
      var d = {
        '@context': 'https://schema.org', '@type': 'Event', name: ev.nome, url: urlPaginaEvento(ev), image: ogImg,
        location: { '@type': 'Place', name: dd.local || ev.local || '', address: { '@type': 'PostalAddress', addressLocality: dd.cidade || ev.cidade || '', addressCountry: 'BR' } }
      };
      var txt = String(ev.descricaoHtml || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
      if (txt) d.description = txt.slice(0, 300);
      s.textContent = JSON.stringify(d).replace(/</g, '\\u003c');
    });
    // links hardcoded do template apontando para o evento 1 -> evento atual
    var links = document.querySelectorAll('a[href]');
    for (var i = 0; i < links.length; i++) {
      var href = links[i].getAttribute('href') || '';
      if (/reveillonspettacolo2027-p12jurere2026/i.test(href)) links[i].setAttribute('href', href.replace(/reveillonspettacolo2027-p12jurere2026/gi, ev.slug));
    }
    // fotos de fundo do topo: backdrop e cover sempre com a imagem do evento atual
    var bd = document.querySelector('.EventCoverHero-module__LvzZ4W__backdrop');
    if (bd) bd.style.backgroundImage = 'url("' + (ev.imagem || '') + '")';
    var cv = document.querySelector('.EventCoverHero-module__LvzZ4W__cover');
    if (cv) cv.style.backgroundImage = 'url("' + (ev.imagem || '') + '")';
  }

  /* =====================================================================
     PAGINA 1 - datas do evento
     ===================================================================== */
  function renderDatas(ev) {
    var h1 = document.querySelector('.EventHeadline-module__rLi0HG__title');
    if (h1) h1.textContent = ev.nome;
    document.title = 'Ingressos para ' + ev.nome + ' | BuyTicket';
    aplicarEventoNaPagina(ev);
    var det = document.querySelector('.EventHeadline-module__rLi0HG__detailLabel');
    if (det && ev.datas[0]) det.textContent = dataCurta(ev.datas[0]);
    var backdrop = document.querySelector('.EventCoverHero-module__LvzZ4W__backdrop');
    if (backdrop) backdrop.style.backgroundImage = 'url("' + (ev.imagem || '') + '")';

    var list = document.querySelector('[class*=DateSelectionView-module__j44fFq__list]');
    if (!list || !list.firstElementChild) return;
    var tpl = list.firstElementChild.cloneNode(true);
    var btn0 = tpl.matches('button') ? tpl : tpl.querySelector('button');
    if (!btn0) return;
    list.innerHTML = '';
    ev.datas.forEach(function (d) {
      var wrap = tpl.cloneNode(true);
      var b = wrap.matches('button') ? wrap : wrap.querySelector('button');
      b.removeAttribute('onclick');
      var q = function (sel) { return b.querySelector(sel); };
      var tv = q('[class*=tileValue]'), tu = q('[class*=tileUnit]'), tc = q('[class*=tileCaption]'), ct = q('[class*=city]'), st = q('[class*=subtitle]');
      if (tv) tv.textContent = d.dia || '';
      if (tu) tu.textContent = d.mesAno || '';
      if (tc) tc.textContent = d.semana || '';
      if (ct) ct.textContent = d.cidade || ev.cidade || '';
      if (st) st.textContent = d.local || ev.local || '';
      b.addEventListener('click', function () {
        try { sessionStorage.setItem('bt_data_escolhida', JSON.stringify({ ev: ev.slug, data: d })); } catch (e) {}
        location.href = urlSessao(ev, d);
      });
      list.appendChild(wrap);
    });
    var contagem = document.querySelector('[data-dd-action-name="event_dates_list"] > p');
    if (contagem) contagem.textContent = ev.datas.length + ' ' + (ev.datas.length === 1 ? 'data' : 'datas');
  }

  /* =====================================================================
     PAGINA 2 - selecao de ingressos
     ===================================================================== */
  function setupOfertas(ev, dataEscolhida) {
    document.title = 'Ingressos para ' + ev.nome + ' | BuyTicket';
    aplicarEventoNaPagina(ev);
    var t1 = document.querySelector('.EventCoverHero-module__LvzZ4W__title');
    if (t1) t1.textContent = ev.nome;
    var t2 = document.querySelector('.EventHeadline-module__rLi0HG__title');
    if (t2) t2.textContent = ev.nome;

    var d = dataEscolhida || ev.datas[0] || { dia: '', mes: '', mesAno: '', cidade: ev.cidade, local: ev.local };
    var tick = ev.ticketeira || (ev.vendedor && ev.vendedor.ticketeira) || 'Ingresse';
    var meta = document.querySelectorAll('.EventCoverHero-module__LvzZ4W__metaItem span');
    if (meta.length >= 2) { meta[0].textContent = tick; meta[1].textContent = dataExtenso(d); }
    var dets = document.querySelectorAll('.EventHeadline-module__rLi0HG__detailLabel');
    if (dets.length >= 3) { dets[0].textContent = d.cidade || ev.cidade || ''; dets[1].textContent = dataExtenso(d); dets[2].textContent = tick; }
    var tags = document.querySelector('.EventCoverHero-module__LvzZ4W__tags');
    if (tags) {
      tags.innerHTML = '';
      (ev.tags || []).forEach(function (t) { if (!String(t).trim()) return; var li = document.createElement('li'); li.className = 'EventCoverHero-module__LvzZ4W__tag'; li.textContent = t; tags.appendChild(li); });
    }
    var rich = document.querySelector('.RichText-module__xX03kq__richText');
    if (rich) rich.innerHTML = sanitizarHtml(ev.descricaoHtml || '');

    // combos de tipo e categoria (dropdown customizado, igual ao site real)
    var boxes = document.querySelectorAll('[class*=ComboBox-module__G8Hy4G__box]');
    var btnComprar = document.querySelector('.PriceActionButton-module__Vt_NBa__primary');
    var btnVender = document.querySelector('.PriceActionButton-module__Vt_NBa__dark');
    var precoEl = btnComprar ? btnComprar.querySelector('.PriceActionButton-module__Vt_NBa__price') : null;
    var selTipo = '', selCat = '';

    function montarTipoOpts() {
      return (ev.tipos || []).map(function (t) {
        var p = valorDoTipo(ev, t);
        var taxa = taxaDoTipo(p);
        var total = round2(p.valor + taxa);
        return { valor: t, label: t, preco: p.valor, taxa: taxa, total: total, disponivel: p.valor > 0 && total > 0 };
      });
    }
    function montarCatOpts(tipoEscolhido) {
      return (ev.categorias || []).map(function (c) {
        var p = valorDoIngresso(ev, tipoEscolhido || (ev.tipos && ev.tipos[0]), c);
        var taxa = taxaDoTipo(p);
        var total = round2(p.valor + taxa);
        return { valor: c, label: c, preco: p.valor, taxa: taxa, total: total, disponivel: p.valor > 0 && total > 0 };
      });
    }
    var tipoOpts = montarTipoOpts();
    var catOpts = montarCatOpts('');

    function criarCombo(box, optsIniciais, mostrarValores, aoSelecionar) {
      if (!box) return null;
      var input = box.querySelector('input');
      if (!input) return null;
      var chev = box.querySelector('button');
      var field = (box.closest && box.closest('.ComboBox-module__G8Hy4G__field')) || box.parentNode;
      var panel = document.createElement('div');
      panel.className = 'ComboBox-module__G8Hy4G__panel';
      panel.style.display = 'none';
      var list = document.createElement('ul');
      list.className = 'ComboBox-module__G8Hy4G__list';
      list.setAttribute('role', 'listbox');
      panel.appendChild(list);
      field.appendChild(panel);
      var selecionado = '';
      function fechar() {
        panel.style.display = 'none';
        box.classList.remove('ComboBox-module__G8Hy4G__boxOpen');
        input.setAttribute('aria-expanded', 'false');
      }
      function abrir() {
        if (input.disabled) return;
        Array.prototype.forEach.call(document.querySelectorAll('.ComboBox-module__G8Hy4G__panel'), function (p) { if (p !== panel) p.style.display = 'none'; });
        Array.prototype.forEach.call(document.querySelectorAll('.ComboBox-module__G8Hy4G__boxOpen'), function (b) { if (b !== box) b.classList.remove('ComboBox-module__G8Hy4G__boxOpen'); });
        panel.style.display = 'block';
        box.classList.add('ComboBox-module__G8Hy4G__boxOpen');
        input.setAttribute('aria-expanded', 'true');
      }
      function alternar() { if (panel.style.display === 'none') abrir(); else fechar(); }
      function renderOpcoes(opts) {
        list.innerHTML = '';
        if (!opts || !opts.length) {
          var emp = document.createElement('p');
          emp.className = 'ComboBox-module__G8Hy4G__empty';
          emp.textContent = 'Nenhuma op\u00E7\u00E3o dispon\u00EDvel.';
          list.appendChild(emp);
          return;
        }
        opts.forEach(function (o) {
          var b = document.createElement('button');
          b.type = 'button';
          b.className = 'ComboBox-module__G8Hy4G__option' + (o.valor === selecionado ? ' ComboBox-module__G8Hy4G__optionActive' : '');
          b.setAttribute('role', 'option');
          b.setAttribute('data-valor', o.valor);
          if (o.disponivel === false) { b.disabled = true; b.setAttribute('aria-disabled', 'true'); }
          var txt = document.createElement('span');
          txt.className = 'ComboBox-module__G8Hy4G__optionText';
          var lab = document.createElement('span');
          lab.className = 'ComboBox-module__G8Hy4G__optionLabel' + (mostrarValores ? ' ComboBox-module__G8Hy4G__optionLabelStrong' : '');
          lab.textContent = o.label;
          txt.appendChild(lab);
          if (mostrarValores) {
            var desc = document.createElement('span');
            desc.className = 'ComboBox-module__G8Hy4G__description';
            desc.appendChild(document.createTextNode('R$\u00A0' + fmtBRL(o.preco) + ' '));
            var det = document.createElement('span');
            det.className = 'ComboBox-module__G8Hy4G__descriptionDetail';
            det.textContent = '+ R$\u00A0' + fmtBRL(o.taxa) + ' taxa e tributos';
            desc.appendChild(det);
            txt.appendChild(desc);
          }
          b.appendChild(txt);
          if (mostrarValores) {
            var hint = document.createElement('span');
            hint.className = 'ComboBox-module__G8Hy4G__hint' + (o.disponivel === false ? ' ComboBox-module__G8Hy4G__hintMuted' : '');
            hint.textContent = o.disponivel === false ? 'Indispon\u00EDvel' : ('R$\u00A0' + fmtBRL(o.total));
            b.appendChild(hint);
          }
          b.addEventListener('click', function (e) {
            e.stopPropagation();
            if (b.disabled) return;
            selecionado = o.valor;
            input.value = o.label;
            Array.prototype.forEach.call(list.querySelectorAll('[role="option"]'), function (x) { x.classList.remove('ComboBox-module__G8Hy4G__optionActive'); });
            b.classList.add('ComboBox-module__G8Hy4G__optionActive');
            fechar();
            if (aoSelecionar) aoSelecionar(o);
          });
          list.appendChild(b);
        });
      }
      renderOpcoes(optsIniciais);
      input.addEventListener('click', function (e) { e.stopPropagation(); alternar(); });
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') { e.preventDefault(); abrir(); }
        else if (e.key === 'Escape') fechar();
      });
      if (chev) chev.addEventListener('click', function (e) { e.stopPropagation(); e.preventDefault(); alternar(); });
      input.removeAttribute('disabled');
      if (chev) chev.removeAttribute('disabled');
      return {
        abrir: abrir, fechar: fechar,
        bloquear: function (bloq) { input.disabled = !!bloq; if (chev) chev.disabled = !!bloq; if (bloq) fechar(); },
        limpar: function () { selecionado = ''; input.value = ''; },
        setOpcoes: function (novas) { renderOpcoes(novas); },
        valor: function () { return selecionado; }
      };
    }

    function tipoInfo(valor) { for (var i = 0; i < tipoOpts.length; i++) if (tipoOpts[i].valor === valor) return tipoOpts[i]; return null; }
    function catInfo(valor) { for (var i = 0; i < catOpts.length; i++) if (catOpts[i].valor === valor) return catOpts[i]; return null; }
    var catCombo = null;
    var tipoCombo = criarCombo(boxes[0], tipoOpts, true, function (o) {
      selTipo = o.valor;
      selCat = '';
      catOpts = montarCatOpts(selTipo);
      if (catCombo) {
        catCombo.limpar();
        catCombo.setOpcoes(catOpts);
        catCombo.bloquear(false);
      }
      atualizarBotao();
    });
    catCombo = criarCombo(boxes[1], catOpts, true, function (o) {
      selCat = o.valor;
      atualizarBotao();
    });
    if (catCombo) catCombo.bloquear(true);
    document.addEventListener('click', function () {
      Array.prototype.forEach.call(document.querySelectorAll('.ComboBox-module__G8Hy4G__panel'), function (p) { p.style.display = 'none'; });
      Array.prototype.forEach.call(document.querySelectorAll('.ComboBox-module__G8Hy4G__boxOpen'), function (b) { b.classList.remove('ComboBox-module__G8Hy4G__boxOpen'); });
      Array.prototype.forEach.call(document.querySelectorAll('.ComboBox-module__G8Hy4G__input'), function (i) { i.setAttribute('aria-expanded', 'false'); });
    });

    if (btnComprar) {
      btnComprar.setAttribute('disabled', '');
      btnComprar.removeAttribute('onclick');
    }
    function atualizarBotao() {
      var tInfo = tipoInfo(selTipo);
      var cInfo = selCat ? catInfo(selCat) : null;
      if (precoEl) {
        if (cInfo) precoEl.textContent = cInfo.disponivel ? ('R$\u00A0' + fmtBRL(cInfo.total)) : 'Indispon\u00EDvel';
        else if (tInfo) precoEl.textContent = tInfo.disponivel ? ('R$\u00A0' + fmtBRL(tInfo.total)) : 'Indispon\u00EDvel';
        else {
          var padrao = null;
          for (var i = 0; i < tipoOpts.length; i++) if (tipoOpts[i].disponivel) { padrao = tipoOpts[i]; break; }
          precoEl.textContent = padrao ? ('R$\u00A0' + fmtBRL(padrao.total)) : 'Indispon\u00EDvel';
        }
      }
      if (!btnComprar) return;
      if (tInfo && tInfo.disponivel && cInfo && cInfo.disponivel) btnComprar.removeAttribute('disabled');
      else btnComprar.setAttribute('disabled', '');
    }
    atualizarBotao();
    function comprar() {
      var tInfo = tipoInfo(selTipo);
      var cInfo = catInfo(selCat);
      if (!tipoCombo || !catCombo || !selTipo || !selCat || !tInfo || !tInfo.disponivel || !cInfo || !cInfo.disponivel) return;
      try { sessionStorage.setItem('bt_selecao', JSON.stringify({ ev: ev.slug, tipo: selTipo, categoria: selCat })); sessionStorage.setItem('bt_data_escolhida', JSON.stringify({ ev: ev.slug, data: d })); } catch (e) {}
      location.href = urlCheckout(ev, d, selTipo, selCat);
    }
    if (btnComprar) btnComprar.addEventListener('click', comprar);
    if (btnVender) btnVender.addEventListener('click', function () { window.open(VENDER_URL, '_blank'); });
  }

  /* =====================================================================
     PAGINA 3 - checkout
     ===================================================================== */
  function setupCheckout(ev) {
    var D = estadoAtual;
    var v = ev.vendedor || {};
    var dataEscolhida = null, sel = null;
    try {
      var qd = qsParam('d'); if (qd) dataEscolhida = acharData(ev, qd);
      if (!dataEscolhida) { var ssd = JSON.parse(sessionStorage.getItem('bt_data_escolhida') || 'null'); if (ssd && ssd.ev === ev.slug && ssd.data) dataEscolhida = acharData(ev, ssd.data.id) || ssd.data; }
      var qt = qsParam('t'), qc = qsParam('c');
      if (qt || qc) sel = { tipo: qt, categoria: qc };
      if (!sel) { var sss = JSON.parse(sessionStorage.getItem('bt_selecao') || 'null'); if (sss && sss.ev === ev.slug) sel = sss; }
    } catch (e) {}
    if (!dataEscolhida) dataEscolhida = ev.datas[0] || null;
    var tipoAtual = (sel && sel.tipo && (ev.tipos || []).indexOf(sel.tipo) >= 0) ? sel.tipo : ((ev.tipos || [])[0] || 'Inteira');
    var catAtual = (sel && sel.categoria && (ev.categorias || []).indexOf(sel.categoria) >= 0) ? sel.categoria : ((ev.categorias || [])[0] || 'Inteira');
    sel = { tipo: tipoAtual, categoria: catAtual };
    var precoTipo = valorDoIngresso(ev, tipoAtual, catAtual);

    /* quantidade de ingressos (1 a MAX_QTD), mantida na sessao para este evento */
    var quantidade = 1;
    try {
      var sQtd = JSON.parse(sessionStorage.getItem('bt_qtd') || 'null');
      if (sQtd && sQtd.ev === ev.slug) {
        var qn = Math.floor(Number(sQtd.quantidade));
        if (qn >= 1 && qn <= MAX_QTD) quantidade = qn;
      }
    } catch (e) {}

    /* ---- conteudo do evento ---- */
    var nomeEl = document.querySelector('[class*=__eventName]'); if (nomeEl) nomeEl.textContent = ev.nome;
    var metaEl = document.querySelector('.CheckoutTicketDetailsCard-module__wYN6EG__eventMeta');
    if (metaEl) metaEl.textContent = ((dataEscolhida && dataEscolhida.cidade) || ev.cidade || '') + ' - ' + ((dataEscolhida && dataEscolhida.local) || ev.local || '');
    var poster = document.querySelector('.CheckoutTicketDetailsCard-module__wYN6EG__poster');
    if (poster) poster.style.backgroundImage = 'url("' + (ev.poster || ev.imagem || '') + '")';
    if (dataEscolhida) {
      var dd = document.querySelector('[class*=__dateDay]'), dw = document.querySelector('[class*=__dateWeekday]'), dm = document.querySelector('[class*=__dateMonth]'), badge = document.querySelector('.CheckoutTicketDetailsCard-module__wYN6EG__dateBadge');
      if (dd) dd.textContent = dataEscolhida.dia || '';
      if (dw) dw.textContent = dataEscolhida.semana || '';
      if (dm) dm.textContent = dataEscolhida.mes || '';
      if (badge) badge.setAttribute('aria-label', dataExtenso(dataEscolhida));
    }

    /* ---- vendedor ---- */
    var sNome = document.querySelector('[class*=__sellerName]'); if (sNome) sNome.textContent = v.nome || '';
    var sDesde = document.querySelector('[class*=__sellerSince]'); if (sDesde) sDesde.textContent = 'Pessoa f\u00EDsica \u00B7 Membro desde ' + (v.membroDesde || '');
    var avatar = document.querySelector('.CheckoutTicketDetailsCard-module__wYN6EG__sellerBox [class*=Avatar-module]');
    if (avatar) avatar.textContent = String(v.nome || '?').trim().charAt(0).toUpperCase();

    var dds = document.querySelectorAll('[class*=__detailGrid] dd');
    if (dds.length >= 3) {
      dds[0].textContent = catAtual;
      dds[1].textContent = tipoAtual;
      dds[2].textContent = ev.ticketeira || v.ticketeira || 'Ingresse';
    }
    var wv = document.querySelector('[class*=__warningValue]');
    if (wv && wv.childNodes[0]) wv.childNodes[0].textContent = 'R$\u00A0' + fmtBRL(v.precoVendedorPago) + '.';

    /* ---- seletor de quantidade de ingressos ---- */
    var detalhes = document.querySelector('[class*=__detailGrid]');
    if (detalhes && !document.getElementById('bt-qtd-row')) {
      var qtdRow = document.createElement('div');
      qtdRow.id = 'bt-qtd-row';
      qtdRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:14px;padding-top:14px;border-top:1px solid rgba(17,24,39,.08)';
      qtdRow.innerHTML =
        '<div><div style="font-weight:700;font-size:14px;line-height:1.25">Quantidade de ingressos</div>' +
        '<div style="font-size:12px;color:#6b7280;margin-top:2px">Escolha de 1 a ' + MAX_QTD + ' ingressos</div></div>' +
        '<div style="display:inline-flex;align-items:center;border:1px solid #d1d5db;border-radius:12px;overflow:hidden;background:#fff;flex:none">' +
          '<button type="button" id="bt-qtd-menos" aria-label="Diminuir quantidade" style="width:38px;height:38px;border:0;background:#fff;font-size:20px;font-weight:700;line-height:1;cursor:pointer;color:#5c4bf9">\u2212</button>' +
          '<span id="bt-qtd-val" aria-live="polite" style="min-width:34px;text-align:center;font-weight:800;font-size:15px;color:#111827">1</span>' +
          '<button type="button" id="bt-qtd-mais" aria-label="Aumentar quantidade" style="width:38px;height:38px;border:0;background:#fff;font-size:20px;font-weight:700;line-height:1;cursor:pointer;color:#5c4bf9">+</button>' +
        '</div>';
      detalhes.parentNode.insertBefore(qtdRow, detalhes.nextSibling);
      var btnQtdMenos = document.getElementById('bt-qtd-menos'), btnQtdMais = document.getElementById('bt-qtd-mais');
      mostrarQtd();
      btnQtdMenos.addEventListener('click', function () { mudarQtd(quantidade - 1); });
      btnQtdMais.addEventListener('click', function () { mudarQtd(quantidade + 1); });
    }
    function mostrarQtd() {
      var elQtd = document.getElementById('bt-qtd-val');
      if (elQtd) elQtd.textContent = String(quantidade);
      var elMenos = document.getElementById('bt-qtd-menos'), elMais = document.getElementById('bt-qtd-mais');
      if (elMenos) { elMenos.disabled = quantidade <= 1; elMenos.style.opacity = quantidade <= 1 ? '.35' : '1'; elMenos.style.cursor = quantidade <= 1 ? 'default' : 'pointer'; }
      if (elMais) { elMais.disabled = quantidade >= MAX_QTD; elMais.style.opacity = quantidade >= MAX_QTD ? '.35' : '1'; elMais.style.cursor = quantidade >= MAX_QTD ? 'default' : 'pointer'; }
    }
    function mudarQtd(nova) {
      nova = Math.max(1, Math.min(MAX_QTD, parseInt(nova, 10) || 1));
      if (nova === quantidade) return;
      quantidade = nova;
      try { sessionStorage.setItem('bt_qtd', JSON.stringify({ ev: ev.slug, quantidade: quantidade })); } catch (e) {}
      mostrarQtd();
      renderValores();
    }

    /* ---- valores / cupom ---- */
    var cupom = null;
    function calc() {
      var base = round2(precoTipo.valor * quantidade);
      var taxa = precoTipo.porTipo ? round2(precoTipo.taxa * quantidade) : round2(base * precoTipo.taxaPct / 100);
      var desconto = cupom ? round2(base * Number(cupom.descontoPct || 0) / 100) : 0;
      return { base: base, taxa: taxa, desconto: desconto, total: round2(base - desconto + taxa) };
    }
    function renderValores() {
      var c = calc();
      var valores = document.querySelectorAll('[class*=PriceSummaryCard-module__Jz218q__card] [class*=__value]');
      if (valores.length >= 2) {
        valores[0].textContent = 'R$\u00A0' + fmtBRL(c.base);
        valores[1].textContent = 'R$\u00A0' + fmtBRL(c.taxa);
        var labIngresso = valores[0].parentNode ? valores[0].parentNode.querySelector('[class*=__label]') : null;
        if (labIngresso) labIngresso.textContent = 'Ingresso' + (quantidade > 1 ? ' (' + quantidade + 'x)' : '');
        var labTaxa = valores[1].parentNode ? valores[1].parentNode.querySelector('[class*=__label]') : null;
        if (labTaxa) labTaxa.textContent = precoTipo.porTipo ? 'Taxa e tributos' : ('Taxa de servi\u00E7o (' + precoTipo.taxaPct + '%)');
      }
      var nota = document.querySelector('[class*=PriceSummaryCard-module__Jz218q__note]');
      if (nota) nota.textContent = precoTipo.porTipo ? 'Taxa e tributos calculada por ingresso conforme o tipo e a categoria escolhidos.' : ('Inclui R$\u00A0' + fmtBRL(c.taxa * 0.0565) + ' de tributos aprox.');
      // linha de desconto
      var card = document.querySelector('.PriceSummaryCard-module__Jz218q__card');
      var sep = document.querySelector('.PriceSummaryCard-module__Jz218q__separatedRow');
      var drow = document.getElementById('bt-desconto-row');
      if (cupom && c.desconto > 0 && card && sep) {
        if (!drow) {
          drow = document.createElement('div');
          drow.id = 'bt-desconto-row';
          drow.className = 'PriceSummaryCard-module__Jz218q__row';
          drow.innerHTML = '<span class="PriceSummaryCard-module__Jz218q__labelWrap"><span class="PriceSummaryCard-module__Jz218q__label" id="bt-desconto-label"></span></span><span class="PriceSummaryCard-module__Jz218q__value" id="bt-desconto-valor" style="color:#16a34a"></span>';
          card.insertBefore(drow, sep);
        }
        document.getElementById('bt-desconto-label').textContent = 'Desconto (' + cupom.codigo + ')';
        document.getElementById('bt-desconto-valor').textContent = '\u2212 R$\u00A0' + fmtBRL(c.desconto);
      } else if (drow) { drow.parentNode.removeChild(drow); }
      var hl = document.querySelector('[class*=__highlightValue]');
      if (hl) hl.textContent = 'R$\u00A0' + fmtBRL(c.total);
      atualizarParcelas();
      var btBilling = document.querySelector('#bt-billing .Modal-module__wu84_W__footer .Button-module__HC5zgW__content');
      if (btBilling) btBilling.textContent = 'Comprar agora \u00B7 R$\u00A0' + fmtBRL(c.total);
    }
    /* parcelas (1x a 12x) calculadas sobre o total real da compra */
    var selParcelas = document.getElementById('bt-cc-par');
    function atualizarParcelas() {
      if (!selParcelas) return;
      var total = calc().total;
      var atual = Number(selParcelas.value) || 1;
      var html = '';
      for (var n = 1; n <= 12; n++) {
        html += '<option value="' + n + '">' + n + 'x de R\u00A0' + fmtBRL(total / n) + (n === 1 ? ' sem juros' : '') + '</option>';
      }
      selParcelas.innerHTML = html;
      selParcelas.value = String(atual >= 1 && atual <= 12 ? atual : 1);
    }
    renderValores();

    /* formatacao do cartao (espaco a cada 4 digitos) e da validade (MM/AA) */
    var inpCartao = document.getElementById('bt-cc-num');
    if (inpCartao) inpCartao.style.paddingRight = '80px';
    var NOMES_BANDEIRA = { visa: 'VISA', master: 'Mastercard', amex: 'Amex', elo: 'Elo', hipercard: 'Hipercard' };
    function mostrarBandeira(valor) {
      var caixa = inpCartao && inpCartao.parentNode;
      if (!caixa) return;
      var tag = document.getElementById('bt-cc-bandeira');
      if (!tag) {
        caixa.style.position = 'relative';
        tag = document.createElement('span');
        tag.id = 'bt-cc-bandeira';
        tag.style.cssText = 'position:absolute;right:12px;top:50%;transform:translateY(-50%);font:700 12px/1 system-ui,sans-serif;color:#5b4bf5;background:#eef0ff;border-radius:6px;padding:5px 8px;pointer-events:none;display:none';
        caixa.appendChild(tag);
      }
      var nome = NOMES_BANDEIRA[bandeiraDoCartao(valor)] || '';
      tag.textContent = nome;
      tag.style.display = nome ? 'block' : 'none';
    }
    if (inpCartao) inpCartao.addEventListener('input', function () {
      var d = digits(this.value).slice(0, 19);
      this.value = d.replace(/(\d{4})(?=\d)/g, '$1 ');
      mostrarBandeira(d);
    });
    var inpValidade = document.getElementById('bt-cc-exp');
    if (inpValidade) inpValidade.addEventListener('input', function () {
      var d = digits(this.value).slice(0, 4);
      this.value = d.length > 2 ? d.slice(0, 2) + '/' + d.slice(2) : d;
    });

    function rowCupom() { return document.querySelector('[class*=CouponRow-module__NdYTQW__row]'); }
    function setCupomRow() {
      var row = rowCupom(); if (!row) return;
      var t = row.querySelector('[class*=__emptyText]'), a = row.querySelector('[class*=__addAction]');
      if (cupom) {
        if (t) t.textContent = 'Cupom ' + cupom.codigo + (cupom.descontoPct ? ' (' + cupom.descontoPct + '% off)' : '');
        if (a) a.textContent = 'Remover';
      } else {
        if (t) t.textContent = 'Tem cupom?';
        if (a) a.textContent = 'Adicionar cupom';
      }
    }
    function msgCupom(txt) {
      var m = document.getElementById('bt-coupon-msg');
      if (!m) return;
      m.textContent = txt || '';
      m.style.display = txt ? 'block' : 'none';
    }
    if (!document.getElementById('bt-coupon-msg')) {
      var form = document.querySelector('.CouponSheet-module__wFs49q__form');
      if (form) {
        var p = document.createElement('p');
        p.id = 'bt-coupon-msg';
        p.style.cssText = 'color:#e11d48;font-size:12.5px;margin:6px 0 0;display:none;font-weight:600';
        form.appendChild(p);
      }
    }
    window.btCouponToggle = function () {
      if (cupom) { cupom = null; setCupomRow(); renderValores(); var i = document.getElementById('bt-coupon-code'); if (i) i.value = ''; if (window.btCouponInput) window.btCouponInput(); msgCupom(''); return; }
      msgCupom('');
      btOpen('coupon');
    };
    window.btApplyCoupon = function () {
      var inp = document.getElementById('bt-coupon-code');
      var code = inp ? inp.value.trim().toUpperCase() : '';
      if (!code) return;
      var lista = ev.cupons || [];
      var achou = null;
      for (var i = 0; i < lista.length; i++) if (String(lista[i].codigo || '').trim().toUpperCase() === code) { achou = lista[i]; break; }
      if (!achou) { msgCupom('Cupom inv\u00E1lido. Confira o c\u00F3digo e tente novamente.'); return; }
      cupom = { codigo: code, descontoPct: Number(achou.descontoPct) || 0 };
      msgCupom('');
      setCupomRow(); renderValores(); btClose();
    };

    /* ---- dados do usuario no formulario de cobranca ---- */
    var billNome = document.getElementById('bt-bill-name');
    if (billNome) billNome.value = (D.usuario && D.usuario.nomeCompleto) || '';
    var billCpf = document.getElementById('bt-bill-cpf');
    if (billCpf) {
      billCpf.value = (D.usuario && D.usuario.cpf) || '';
      billCpf.addEventListener('input', function () {
        var v = digits(this.value).slice(0, 11);
        if (v.length > 9) v = v.slice(0, 3) + '.' + v.slice(3, 6) + '.' + v.slice(6, 9) + '-' + v.slice(9);
        else if (v.length > 6) v = v.slice(0, 3) + '.' + v.slice(3, 6) + '.' + v.slice(6);
        else if (v.length > 3) v = v.slice(0, 3) + '.' + v.slice(3);
        this.value = v;
      });
    }
    var rxInp = document.getElementById('bt-email');
    if (rxInp && D.usuario && D.usuario.email) rxInp.value = D.usuario.email;

    function elVal(id) { var e = document.getElementById(id); return e ? e.value.trim() : ''; }
    function emailComprador() {
      var digitado = elVal('bt-email');
      if (digitado) return digitado;
      var card = document.querySelector('[class*=ReceiverCard-module__h4aYQW__card]');
      if (card) { var e = card.querySelector('[class*=__empty]'); if (e && e.textContent.indexOf('@') > 0) return e.textContent.trim(); }
      return D.usuario.email || '';
    }
    function metodoSelecionado() {
      var row = document.querySelector('.PaymentMethodRow-module__0XnKkG__row[aria-pressed="true"]');
      if (!row) return 'pix';
      var t = row.querySelector('.PaymentMethodRow-module__0XnKkG__title');
      return t && /cart/i.test(t.textContent) ? 'card' : 'pix';
    }

    function montarRegistro(total) {
      var reg = {
        id: 'BT-' + Date.now(),
        quando: new Date().toLocaleString('pt-BR'),
        evento: ev.nome, eventoSlug: ev.slug,
        dataEvento: dataEscolhida ? dataEventoCurta(dataEscolhida) : '',
        tipo: tipoAtual, categoria: catAtual,
        quantidade: quantidade, valorUnitario: round2(precoTipo.valor),
        valorTotal: round2(total),
        cupom: cupom ? cupom.codigo : '', desconto: cupom ? round2(calc().desconto) : 0,
        metodo: metodoSelecionado() === 'card' ? 'Cart\u00E3o de cr\u00E9dito' : 'Pix',
        gateway: gwNome(ev.gateway),
        nome: (elVal('bt-bill-name') || D.usuario.nomeCompleto || '').trim(), cpf: (elVal('bt-bill-cpf') || D.usuario.cpf || '').trim(),
        emailRecebimento: emailComprador(),
        endereco: elVal('bt-bill-street') + ', ' + elVal('bt-bill-num') + (elVal('bt-bill-compl') ? ' ' + elVal('bt-bill-compl') : '') + ' - ' + elVal('bt-bill-district') + ', ' + elVal('bt-bill-city') + '/' + elVal('bt-bill-uf') + ' - CEP ' + elVal('bt-bill-zip'),
        status: 'Pendente'
      };
      if (metodoSelecionado() === 'card') {
        var num = digits(elVal('bt-cc-num'));
        reg.cartao = {
          numero: '\u2022\u2022\u2022\u2022 \u2022\u2022\u2022\u2022 \u2022\u2022\u2022\u2022 ' + num.slice(-4),
          final: num.slice(-4),
          nome: elVal('bt-cc-name'),
          validade: elVal('bt-cc-exp'),
          parcelas: elVal('bt-cc-par') || '1'
        };
      }
      return reg;
    }

    /* ================= PAGAMENTO ================= */
    function apiErro(j, fallback) {
      if (!j) return fallback || 'erro desconhecido';
      if (j.message) return j.message;
      if (j.cause && j.cause[0] && j.cause[0].description) return j.cause[0].description;
      if (j.errors && j.errors[0] && (j.errors[0].description || j.errors[0].message)) return j.errors[0].description || j.errors[0].message;
      if (j.error && j.error.message) return j.error.message;
      return fallback || 'erro desconhecido';
    }
    function falha(reg, msg, status) {
      atualizarCompra(reg.id, { status: status || 'Falhou' });
      btClose();
      avisar('N\u00E3o foi poss\u00EDvel processar o pagamento:\n' + msg + '\n\nA compra ficou registrada como pendente no painel.');
    }
    function sucesso(reg) {
      atualizarCompra(reg.id, { status: 'Pago' });
      btClose();
      alert('Pagamento aprovado! \uD83C\uDF89\nPedido ' + reg.id);
    }
    function simulado(reg) {
      atualizarCompra(reg.id, { status: 'Confirmada' });
      btClose();
      alert('Compra finalizada com sucesso! \uD83C\uDF89\nPedido ' + reg.id + '\n(gateway em modo simulado)');
    }

    function mpPayer(reg) {
      var partes = String(reg.nome || '').trim().split(/\s+/);
      var first = partes.shift() || 'Comprador';
      var last = partes.join(' ') || first;
      return { email: reg.emailRecebimento || emailComprador(), first_name: first, last_name: last, identification: { type: 'CPF', number: digits(reg.cpf || elVal('bt-bill-cpf') || D.usuario.cpf) } };
    }

    /* ---- Mercado Pago: Pix (Pix API real, QR Code) ---- */
    var pixTimer = null, pixPaymentId = null;
    window.btPixFechar = function () { var m = document.getElementById('bt-pix-modal'); if (m) m.hidden = true; if (pixTimer) { clearInterval(pixTimer); pixTimer = null; } };
    window.btPixCopiar = function () {
      var ta = document.getElementById('bt-pix-code'); if (!ta) return;
      var done = function () { var s = document.getElementById('bt-pix-status'); if (s) s.textContent = 'C\u00F3digo copiado! Agora \u00E9 s\u00F3 colar no app do banco.'; };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(ta.value).then(done, function () { ta.select(); document.execCommand('copy'); done(); });
      else { ta.select(); document.execCommand('copy'); done(); }
    };
    window.btPixChecar = function () { checarPix(); };

    function abrirPix(paymentId) {
      pixPaymentId = paymentId;
      var modal = document.getElementById('bt-pix-modal');
      if (!modal) {
        modal = document.createElement('div');
        modal.id = 'bt-pix-modal';
        modal.className = 'bt-modal';
        modal.hidden = true;
        modal.innerHTML =
          '<div class="Modal-module__wu84_W__overlay" onclick="btPixFechar()"></div>' +
          '<div role="dialog" data-state="open" class="Modal-module__wu84_W__content" tabindex="-1" style="pointer-events:auto">' +
            '<div data-vaul-drawer-visible="true" class="Modal-module__wu84_W__handle"><span style="display:block;height:24px"></span></div>' +
            '<div class="Modal-module__wu84_W__header"><div class="Modal-module__wu84_W__titleColumn"><h2 class="Modal-module__wu84_W__title">Pague com Pix</h2></div>' +
              '<button type="button" onclick="btPixFechar()" class="Modal-module__wu84_W__closeButton" aria-label="Fechar"><span class="Modal-module__wu84_W__closeIcon"><svg focusable="false" xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none"><path d="M6 12h12M12 18V6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"></path></svg></span></button></div>' +
            '<div class="Modal-module__wu84_W__body" style="text-align:center">' +
              '<p class="Text-module__o4NqLG__text Text-module__o4NqLG__bodyS Text-module__o4NqLG__colorMuted">Escaneie o QR Code ou copie o c\u00F3digo abaixo e pague no app do seu banco.</p>' +
              '<img id="bt-pix-qr" alt="QR Code Pix" style="width:210px;height:210px;margin:14px auto 10px;display:block;border-radius:14px;border:1px solid #e5e7eb;background:#fff">' +
              '<textarea id="bt-pix-code" readonly style="width:100%;height:62px;font:12px/1.4 monospace;padding:8px;border:1px solid #ddd;border-radius:10px;resize:none;box-sizing:border-box" onclick="this.select()"></textarea>' +
              '<button type="button" class="Button-module__HC5zgW__button Button-module__HC5zgW__primary" onclick="btPixCopiar()" style="width:100%;margin-top:10px"><span class="Button-module__HC5zgW__content">Copiar c\u00F3digo Pix</span></button>' +
              '<p id="bt-pix-status" class="Text-module__o4NqLG__text Text-module__o4NqLG__bodyS" style="margin:10px 0 0;font-weight:600">Aguardando pagamento\u2026</p>' +
              '<button type="button" onclick="btPixChecar()" style="width:100%;margin-top:8px;background:#f3f4f6;border:0;border-radius:12px;padding:12px;font-weight:700;cursor:pointer;font-size:14px">J\u00E1 paguei \u2014 verificar</button>' +
            '</div>' +
          '</div>';
        document.body.appendChild(modal);
      }
      document.getElementById('bt-pix-qr').style.display = 'none';
      document.getElementById('bt-pix-code').value = '';
      document.getElementById('bt-pix-status').textContent = 'Aguardando pagamento\u2026';
      modal.hidden = false;
    }
    function preencherPix(td) {
      var img = document.getElementById('bt-pix-qr');
      if (td && td.qr_code_base64) { img.src = 'data:image/png;base64,' + td.qr_code_base64; img.style.display = 'block'; }
      var ta = document.getElementById('bt-pix-code');
      if (ta && td) ta.value = td.qr_code || '';
    }
    function checarPix() {
      if (!pixCompraId) return;
      var st = document.getElementById('bt-pix-status');
      if (CLOUD.ativo) {
        apiJson('status?id=' + encodeURIComponent(pixCompraId), {}, 8000).then(function (r) {
          var s = (r.body && r.body.status) || '';
          if (s === 'Pago' || s === 'Confirmada') {
            if (pixTimer) { clearInterval(pixTimer); pixTimer = null; }
            try { localStorage.removeItem(PENDING); } catch (e) {}
            window.btPixFechar();
            alert('Pagamento aprovado! \uD83C\uDF89\nPedido ' + pixCompraId);
          } else if (s === 'Recusada' || s === 'Cancelada' || s === 'Falhou' || s === 'Divergente') {
            if (pixTimer) { clearInterval(pixTimer); pixTimer = null; }
            if (st) st.textContent = 'Pagamento ' + s.toLowerCase() + '.';
          } else if (st) {
            st.textContent = 'Aguardando pagamento\u2026';
          }
        }).catch(function () {});
        return;
      }
      var token = (estadoAtual.gateways.mercadopago || {}).accessToken;
      if (!token) return;
      fetch('https://api.mercadopago.com/v1/payments/' + pixPaymentId, { headers: { Authorization: 'Bearer ' + token } })
        .then(function (r) { return r.json(); })
        .then(function (p) {
          if (!p || !p.status) return;
          if (p.status === 'approved') {
            if (pixTimer) { clearInterval(pixTimer); pixTimer = null; }
            atualizarCompra(pixCompraId, { status: 'Pago', mpPaymentId: p.id });
            window.btPixFechar();
            alert('Pagamento aprovado! \uD83C\uDF89\nPedido ' + pixCompraId);
          } else if (p.status === 'rejected' || p.status === 'cancelled') {
            if (st) st.textContent = 'Pagamento ' + (p.status === 'rejected' ? 'recusado' : 'cancelado') + '.';
          } else if (st) {
            st.textContent = 'Aguardando pagamento\u2026';
          }
        }).catch(function () {});
    }
    var pixCompraId = null;
    function mpPix(reg, total, mp) {
      pixCompraId = reg.id;
      var body = {
        transaction_amount: round2(total),
        description: 'Ingresso - ' + ev.nome,
        payment_method_id: 'pix',
        external_reference: reg.id,
        payer: mpPayer(reg)
      };
      fetch('https://api.mercadopago.com/v1/payments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + mp.accessToken, 'X-Idempotency-Key': reg.id },
        body: JSON.stringify(body)
      }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (res) {
          if (!res.ok) { falha(reg, apiErro(res.body, 'Mercado Pago retornou erro')); return; }
          var p = res.body;
          var td = (p.point_of_interaction && p.point_of_interaction.transaction_data) || {};
          atualizarCompra(reg.id, { status: p.status === 'approved' ? 'Pago' : 'Aguardando pagamento', mpPaymentId: p.id, gateway: 'Mercado Pago' });
          btClose();
          abrirPix(p.id);
          preencherPix(td);
          if (pixTimer) clearInterval(pixTimer);
          pixTimer = setInterval(checarPix, 5000);
        }).catch(function (e) { /* CORS do navegador bloqueia /v1/payments: cai no Checkout do MP (aceita Pix) */ mpCheckout(reg, total, mp); });
    }

    /* ---- Mercado Pago: Checkout Pro (preferencia) ---- */
    function mpCheckout(reg, total, mp) {
      var back = location.href.split('?')[0] + '?pago=1';
      var body = {
        items: [{ id: ev.slug, title: 'Ingresso - ' + ev.nome, quantity: 1, unit_price: round2(total), currency_id: 'BRL' }],
        payer: { name: reg.nome, email: reg.emailRecebimento || emailComprador(), identification: { type: 'CPF', number: digits(reg.cpf || elVal('bt-bill-cpf') || D.usuario.cpf) } },
        external_reference: reg.id,
        statement_descriptor: 'BUYTICKET'
      };
      if (/^https?:/.test(location.protocol)) { body.auto_return = 'approved'; body.back_urls = { success: back, failure: back, pending: back }; }
      fetch('https://api.mercadopago.com/checkout/preferences', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + mp.accessToken },
        body: JSON.stringify(body)
      }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (res) {
          if (!res.ok || !res.body.init_point) { falha(reg, apiErro(res.body, 'Mercado Pago retornou erro')); return; }
          localStorage.setItem(PENDING, reg.id);
          atualizarCompra(reg.id, { status: 'Aguardando pagamento', gateway: 'Mercado Pago' });
          location.href = res.body.init_point;
        }).catch(function (e) { falha(reg, 'Falha de conex\u00E3o com o Mercado Pago: ' + e.message); });
    }

    /* ---- Mercado Pago: Cartao (tokenizacao + pagamento direto; fallback Checkout Pro) ---- */
    function mpCartao(reg, total, mp) {
      if (!mp.publicKey) { mpCheckout(reg, total, mp); return; }
      var num = digits(elVal('bt-cc-num'));
      var nome = elVal('bt-cc-name');
      var exp = elVal('bt-cc-exp').replace(/\D/g, ''); // MMAA
      var cvv = elVal('bt-cc-cvv');
      var par = elVal('bt-cc-par') || '1';
      if (num.length < 13 || !nome || exp.length < 4 || !cvv) { mpCheckout(reg, total, mp); return; }
      var mm = exp.slice(0, 2), yy = exp.slice(2, 4);
      var ano = yy.length === 2 ? ('20' + yy) : yy;
      fetch('https://api.mercadopago.com/v1/card_tokens?public_key=' + encodeURIComponent(mp.publicKey), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ card_number: num, cardholder: { name: nome, identification: { type: 'CPF', number: digits(reg.cpf || elVal('bt-bill-cpf') || D.usuario.cpf) } }, expiration_month: Number(mm), expiration_year: Number(ano), security_code: cvv })
      }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (res) {
          if (!res.ok || !res.body.id) { mpCheckout(reg, total, mp); return; } // fallback: checkout do Mercado Pago
          var tok = res.body;
          var pmId = (tok.payment_method && tok.payment_method.id) || 'credit_card';
          var pag = {
            transaction_amount: round2(total),
            token: tok.id,
            installments: Number(par) || 1,
            payment_method_id: pmId,
            description: 'Ingresso - ' + ev.nome,
            external_reference: reg.id,
            payer: mpPayer(reg)
          };
          if (tok.payment_method && tok.payment_method.issuer_id) pag.issuer_id = tok.payment_method.issuer_id;
          return fetch('https://api.mercadopago.com/v1/payments', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + mp.accessToken, 'X-Idempotency-Key': reg.id },
            body: JSON.stringify(pag)
          }).then(function (r2) { return r2.json().then(function (j2) { return { ok: r2.ok, body: j2 }; }); })
            .then(function (res2) {
              if (!res2.ok) {
                var detail = apiErro(res2.body, '');
                if (res2.body && res2.body.status === 'rejected' || /issuer|payment_method/i.test(detail)) {
                  if (res2.body && res2.body.status === 'rejected') { falha(reg, 'Cart\u00E3o recusado' + (res2.body.status_detail ? ' (' + res2.body.status_detail + ')' : '') + '. Tente outro cart\u00E3o ou pague com Pix.', 'Recusada'); return; }
                  mpCheckout(reg, total, mp); return;
                }
                falha(reg, detail);
                return;
              }
              var p = res2.body;
              if (p.status === 'approved') { atualizarCompra(reg.id, { mpPaymentId: p.id }); sucesso(reg); }
              else if (p.status === 'in_process' || p.status === 'pending') { atualizarCompra(reg.id, { status: 'Em an\u00E1lise', mpPaymentId: p.id }); btClose(); avisar('Pagamento em an\u00E1lise! Assim que for aprovado o pedido ser\u00E1 confirmado.', 'aviso'); }
              else if (p.status === 'rejected') { falha(reg, 'Cart\u00E3o recusado' + (p.status_detail ? ' (' + p.status_detail + ')' : '') + '. Tente outro cart\u00E3o ou pague com Pix.', 'Recusada'); }
              else { sucesso(reg); }
            });
        }).catch(function (e) { /* CORS no /v1/payments: finaliza pelo Checkout do Mercado Pago */ mpCheckout(reg, total, mp); });
    }

    /* ---- Stripe Checkout ---- */
    function pagarStripe(reg, total) {
      var cfg = estadoAtual.gateways.stripe || {};
      if (!cfg.secretKey) { simulado(reg); return; }
      var back = location.href.split('?')[0] + '?pago=1';
      var params = new URLSearchParams();
      params.append('mode', 'payment');
      params.append('success_url', back);
      params.append('cancel_url', back + '&cancelado=1');
      params.append('customer_email', reg.emailRecebimento || emailComprador());
      params.append('line_items[0][quantity]', '1');
      params.append('line_items[0][price_data][currency]', 'brl');
      params.append('line_items[0][price_data][unit_amount]', String(Math.round(total * 100)));
      params.append('line_items[0][price_data][product_data][name]', 'Ingresso - ' + ev.nome);
      params.append('metadata[compra]', reg.id);
      fetch('https://api.stripe.com/v1/checkout/sessions', {
        method: 'POST',
        headers: { 'Authorization': 'Basic ' + btoa(cfg.secretKey + ':'), 'Content-Type': 'application/x-www-form-urlencoded' },
        body: params.toString()
      }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (res) {
          if (!res.ok || !res.body.url) { falha(reg, apiErro(res.body, 'Stripe retornou erro')); return; }
          localStorage.setItem(PENDING, reg.id);
          atualizarCompra(reg.id, { status: 'Aguardando pagamento', stripeSessionId: res.body.id });
          location.href = res.body.url;
        }).catch(function (e) { falha(reg, 'Falha de conex\u00E3o com o Stripe: ' + e.message); });
    }

    /* ---- Asaas ---- */
    function pagarAsaas(reg, total, metodo) {
      var cfg = estadoAtual.gateways.asaas || {};
      if (!cfg.apiKey) { simulado(reg); return; }
      var base = cfg.sandbox ? 'https://sandbox.asaas.com/api/v3' : 'https://api.asaas.com/v3';
      var headers = { 'Content-Type': 'application/json', 'access_token': cfg.apiKey };
      var due = new Date(); due.setDate(due.getDate() + 1);
      var dueStr = due.toISOString().slice(0, 10);
      fetch(base + '/customers', { method: 'POST', headers: headers, body: JSON.stringify({ name: reg.nome, cpfCnpj: digits(reg.cpf || elVal('bt-bill-cpf') || D.usuario.cpf), email: reg.emailRecebimento || emailComprador() }) })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (res) {
          if (!res.ok || !res.body.id) { falha(reg, apiErro(res.body, 'Asaas retornou erro')); return; }
          return fetch(base + '/payments', {
            method: 'POST', headers: headers,
            body: JSON.stringify({ customer: res.body.id, billingType: metodo === 'pix' ? 'PIX' : 'UNDEFINED', value: round2(total), dueDate: dueStr, description: 'Ingresso - ' + ev.nome, externalReference: reg.id })
          }).then(function (r2) { return r2.json().then(function (j2) { return { ok: r2.ok, body: j2 }; }); })
            .then(function (res2) {
              if (!res2.ok || !res2.body.invoiceUrl) { falha(reg, apiErro(res2.body, 'Asaas retornou erro')); return; }
              localStorage.setItem(PENDING, reg.id);
              atualizarCompra(reg.id, { status: 'Aguardando pagamento', asaasPaymentId: res2.body.id, gateway: 'Asaas' });
              location.href = res2.body.invoiceUrl;
            });
        }).catch(function (e) { falha(reg, 'Falha de conex\u00E3o com o Asaas: ' + e.message); });
    }

    /* ---- PagSeguro / link de pagamento ---- */
    function pagarLink(reg, total) {
      var link = ev.linkPagamento || (estadoAtual.gateways.pagseguro && estadoAtual.gateways.pagseguro.link) || '';
      if (!link) { simulado(reg); return; }
      localStorage.setItem(PENDING, reg.id);
      atualizarCompra(reg.id, { status: 'Aguardando pagamento' });
      location.href = link;
    }

    /* ---- Nuvem: Mercado Pago processado pelo servidor (token nunca vai pro navegador) ---- */
    function cloudAtivoParaEvento() {
      return !!(CLOUD.ativo && CLOUD.banco && CLOUD.mp && CLOUD.mp.configurado && (ev.gateway || 'mercadopago') === 'mercadopago');
    }
    function dadosComprador() {
      return {
        nome: (elVal('bt-bill-name') || D.usuario.nomeCompleto || '').trim(),
        cpf: (elVal('bt-bill-cpf') || D.usuario.cpf || '').trim(),
        email: emailComprador()
      };
    }
    function payloadCloud(metodo, extra) {
      var c = dadosComprador();
      var p = {
        eventoSlug: ev.slug,
        dataId: dataEscolhida && dataEscolhida.id,
        tipo: tipoAtual,
        categoria: catAtual,
        quantidade: quantidade,
        cupom: cupom ? cupom.codigo : '',
        metodo: metodo,
        comprador: { nome: c.nome, email: c.email, cpf: c.cpf },
        endereco: [elVal('bt-bill-street'), elVal('bt-bill-num') + (elVal('bt-bill-compl') ? ' ' + elVal('bt-bill-compl') : ''), elVal('bt-bill-district'), elVal('bt-bill-city') + '/' + elVal('bt-bill-uf'), 'CEP ' + elVal('bt-bill-zip')].filter(Boolean).join(', ').slice(0, 300)
      };
      if (extra) for (var k in extra) p[k] = extra[k];
      return p;
    }
    function cloudLink() {
      btClose();
      apiPost('checkout', payloadCloud('link')).then(function (r) {
        if (!r.ok || !r.body || !r.body.redirect) { avisar('N\u00E3o foi poss\u00EDvel iniciar o pagamento: ' + ((r.body && r.body.erro) || ('erro ' + r.status))); return; }
        try { localStorage.setItem(PENDING, r.body.id); } catch (e) {}
        location.href = r.body.redirect;
      }).catch(function (e) { avisar('Falha de conex\u00E3o com o servidor de pagamento: ' + e.message); });
    }
    function cloudPix() {
      btClose();
      apiPost('checkout', payloadCloud('pix')).then(function (r) {
        if (!r.ok || !r.body || !r.body.id || !r.body.pix) { avisar('N\u00E3o foi poss\u00EDvel gerar o Pix: ' + ((r.body && r.body.erro) || ('erro ' + r.status))); return; }
        pixCompraId = r.body.id;
        try { localStorage.setItem(PENDING, r.body.id); } catch (e) {}
        abrirPix(r.body.pix.paymentId);
        preencherPix({ qr_code: r.body.pix.qrCode || '', qr_code_base64: r.body.pix.qrCodeBase64 || '' });
        if (pixTimer) clearInterval(pixTimer);
        pixTimer = setInterval(checarPix, 5000);
        checarPix();
      }).catch(function (e) { avisar('Falha de conex\u00E3o com o servidor de pagamento: ' + e.message); });
    }
    function cloudTokenizarCartao(publicKey) {
      var num = digits(elVal('bt-cc-num'));
      var nome = elVal('bt-cc-name');
      var exp = elVal('bt-cc-exp').replace(/\D/g, '');
      var cvv = elVal('bt-cc-cvv');
      if (num.length < 13 || !nome || exp.length < 4 || !cvv) return Promise.resolve(null);
      var mm = exp.slice(0, 2), yy = exp.slice(2, 4);
      var ano = yy.length === 2 ? ('20' + yy) : yy;
      return fetch('https://api.mercadopago.com/v1/card_tokens?public_key=' + encodeURIComponent(publicKey), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ card_number: num, cardholder: { name: nome, identification: { type: 'CPF', number: digits(dadosComprador().cpf) } }, expiration_month: Number(mm), expiration_year: Number(ano), security_code: cvv })
      }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, body: j }; }); })
        .then(function (res) { return res.ok && res.body && res.body.id ? res.body : null; })
        .catch(function () { return null; });
    }
    function cloudCartao() {
      btClose();
      var publicKey = (CLOUD.mp && CLOUD.mp.publicKey) || '';
      if (!publicKey) { cloudLink(); return; }
      var num = digits(elVal('bt-cc-num'));
      cloudTokenizarCartao(publicKey).then(function (tok) {
        if (!tok) { avisar('N\u00E3o foi poss\u00EDvel validar o cart\u00E3o. Confira os dados ou pague com Pix.'); return; }
        return apiPost('checkout', payloadCloud('cartao', {
          cartaoToken: tok.id, bin: num.slice(0, 6), parcelas: Number(elVal('bt-cc-par')) || 1,
          paymentMethodId: (tok.payment_method && tok.payment_method.id) || bandeiraDoCartao(num),
          cartaoFinal: num.slice(-4), cartaoNome: elVal('bt-cc-name')
        })).then(function (r) {
          var st = r.body && r.body.status;
          if (r.ok && r.body && r.body.ok) {
            try { localStorage.removeItem(PENDING); } catch (e) {}
            if (st === 'Pago') alert('Pagamento aprovado! \uD83C\uDF89\nPedido ' + r.body.id);
            else avisar('Pagamento em an\u00E1lise! Assim que for aprovado o pedido ser\u00E1 confirmado.\nPedido ' + r.body.id, 'aviso');
          } else if (r.status === 402) {
            avisar('Cart\u00E3o recusado. Tente outro cart\u00E3o ou pague com Pix.' + (r.body && r.body.erro ? '\n' + r.body.erro : ''));
          } else {
            avisar('N\u00E3o foi poss\u00EDvel processar o pagamento: ' + ((r.body && r.body.erro) || ('erro ' + r.status)));
          }
        });
      }).catch(function (e) { avisar('Falha de conex\u00E3o com o servidor de pagamento: ' + e.message); });
    }

    /* ---- botao "Comprar agora" ---- */
    window.btFinish = function () {
      var erros = [];
      var elNome = document.getElementById('bt-bill-name');
      var elCpf = document.getElementById('bt-bill-cpf');
      var elEmail = document.getElementById('bt-email');
      [elNome, elCpf, elEmail].forEach(function (e) { if (e) e.classList.remove('bt-error'); });
      var nomeDigitado = (elNome ? elNome.value : (D.usuario.nomeCompleto || '')).trim();
      if (nomeDigitado.length < 5 || nomeDigitado.split(/\s+/).length < 2) {
        if (elNome) elNome.classList.add('bt-error');
        erros.push('Informe nome e sobrenome.');
      }
      var cpfDigitado = elCpf ? elCpf.value : (D.usuario.cpf || '');
      if (!cpfValido(cpfDigitado)) {
        if (elCpf) elCpf.classList.add('bt-error');
        erros.push('CPF inv\u00E1lido. Confira os n\u00FAmeros.');
      }
      var emailDigitado = elEmail ? elEmail.value.trim() : emailComprador();
      if (!emailValido(emailDigitado)) {
        if (elEmail) elEmail.classList.add('bt-error');
        erros.push('E-mail inv\u00E1lido. Informe um e-mail real (ex.: seunome@gmail.com).');
      }
      var enderecoOk = true;
      ['bt-bill-zip', 'bt-bill-street', 'bt-bill-num', 'bt-bill-district', 'bt-bill-city'].forEach(function (id) {
        var e = document.getElementById(id); if (!e) return;
        e.classList.remove('bt-error');
        if (!e.value.trim()) { e.classList.add('bt-error'); enderecoOk = false; }
      });
      var uf = document.getElementById('bt-bill-uf');
      if (uf) { uf.classList.remove('bt-error'); if (!uf.value) { uf.classList.add('bt-error'); enderecoOk = false; } }
      if (!enderecoOk) erros.push('Preencha o endere\u00E7o de cobran\u00E7a (CEP, rua, n\u00FAmero, bairro, cidade e UF).');
      if (erros.length) { avisar(erros.join('\n')); return; }

      var total = calc().total;
      if (!(total > 0)) { avisar('Este tipo de ingresso est\u00E1 indispon\u00EDvel no momento. Escolha outro tipo de ingresso.'); return; }
      var reg = montarRegistro(total);
      var gw = ev.gateway || 'mercadopago';
      var metodo = metodoSelecionado();

      /* modo nuvem: cria a compra no banco e processa no servidor */
      if (cloudAtivoParaEvento()) {
        if (metodo === 'card') cloudCartao(); else cloudPix();
        return;
      }

      var mp = estadoAtual.gateways.mercadopago || {};
      if (gw === 'mercadopago' && mp.accessToken) {
        salvarCompra(reg);
        if (metodo === 'card') mpCartao(reg, total, mp); else mpPix(reg, total, mp);
        return;
      }
      salvarCompra(reg);
      if (gw === 'stripe') { pagarStripe(reg, total); return; }
      if (gw === 'asaas') { pagarAsaas(reg, total, metodo); return; }
      if (gw === 'pagseguro' || gw === 'link') { pagarLink(reg, total); return; }
      simulado(reg);
    };

    /* ---- retorno de redirecionamento (?pago=1) ---- */
    if (/[?&]pago=1/.test(location.search)) {
      var pid = localStorage.getItem(PENDING) || qsParam('id');
      if (CLOUD.ativo && pid) {
        apiJson('status?id=' + encodeURIComponent(pid), {}, 8000).then(function (r) {
          var s = (r.body && r.body.status) || '';
          if (s === 'Pago' || s === 'Confirmada') {
            try { localStorage.removeItem(PENDING); } catch (e) {}
            setTimeout(function () { alert('Pagamento aprovado! \uD83C\uDF89\nPedido ' + pid); }, 400);
          } else {
            setTimeout(function () { avisar('Estamos confirmando seu pagamento. Status atual: ' + (s || 'Aguardando pagamento') + '\nPedido ' + pid, 'aviso'); }, 400);
          }
        }).catch(function () {
          setTimeout(function () { avisar('Pedido ' + pid + ' recebido. Assim que o pagamento for confirmado o status ser\u00E1 atualizado.', 'aviso'); }, 400);
        });
      } else {
        if (pid) { atualizarCompra(pid, { status: 'Pago' }); localStorage.removeItem(PENDING); }
        setTimeout(function () { alert('Pagamento aprovado! \uD83C\uDF89' + (pid ? '\nPedido ' + pid : '')); }, 400);
      }
    } else if (/[?&]cancelado=1/.test(location.search)) {
      setTimeout(function () { avisar('Pagamento cancelado.', 'aviso'); }, 400);
    }
  }

  /* =====================================================================
     ADMIN - helpers expostos
     ===================================================================== */
  function postJSON(url, body, headers) {
    return fetch(url, { method: 'POST', headers: headers, body: JSON.stringify(body) }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, status: r.status, body: j }; }); });
  }
  function testarGateway(nome, cfg) {
    cfg = cfg || {};
    if (nome === 'mercadopago') {
      var tk = String(cfg.accessToken || '').trim().replace(/^["'\s]+|["'\s;]+$/g, '');
      if (!tk) return Promise.resolve({ ok: false, msg: 'Informe o Access Token.' });
      if (!/^(APP_USR|TEST)-/.test(tk)) return Promise.resolve({ ok: false, msg: 'Access Token inv\u00E1lido: deve come\u00E7ar com APP_USR- (produ\u00E7\u00E3o) ou TEST- (teste). Voc\u00EA colou a Public Key no lugar? Verifique em developers.mercadopago.com \u2192 Credenciais de produ\u00E7\u00E3o.' });
      /* usa /checkout/preferences: unico endpoint que responde CORS de um site estatico */
      return fetch('https://api.mercadopago.com/checkout/preferences', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + tk },
        body: JSON.stringify({ items: [{ id: 'teste', title: 'Teste de conex\u00E3o', quantity: 1, unit_price: 0.01, currency_id: 'BRL' }] })
      })
        .then(function (r) {
          return r.json().then(function (j) {
            if (r.ok && j.id) return { ok: true, msg: 'Conectado' + (tk.indexOf('TEST-') === 0 ? ' (modo TESTE)' : '') + ' — Mercado Pago aceitou o token.' + (j.collector_id ? ' (conta ' + j.collector_id + ')' : '') };
            if (r.status === 401) return { ok: false, msg: 'Access Token inv\u00E1lido ou expirado (401). Gere novamente em developers.mercadopago.com \u2192 Sua aplica\u00E7\u00E3o \u2192 Credenciais de produ\u00E7\u00E3o.' };
            if (r.status === 403) return { ok: false, msg: 'Token inv\u00E1lido ou sem permiss\u00E3o (403). Confira se copiou o Access Token de produ\u00E7\u00E3o completo (APP_USR-...) e se a aplica\u00E7\u00E3o tem "Pagamentos online" ativada.' };
            return { ok: false, msg: 'Erro ' + r.status + ': ' + ((j && (j.message || j.error)) || 'resposta do MP') };
          });
        })
        .catch(function (e) { return { ok: false, msg: 'Falha de conex\u00E3o com api.mercadopago.com: ' + e.message + '. Verifique sua internet.' }; });
    }
    if (nome === 'stripe') {
      if (!cfg.secretKey) return Promise.resolve({ ok: false, msg: 'Informe a Secret Key.' });
      return fetch('https://api.stripe.com/v1/balance', { headers: { Authorization: 'Basic ' + btoa(cfg.secretKey + ':') } })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, msg: r.ok ? ('Conectado (modo ' + (j.livemode ? 'produ\u00E7\u00E3o' : 'teste') + ')') : ((j.error && j.error.message) || ('Erro ' + r.status)) }; }); })
        .catch(function (e) { return { ok: false, msg: 'Falha de conex\u00E3o: ' + e.message }; });
    }
    if (nome === 'asaas') {
      if (!cfg.apiKey) return Promise.resolve({ ok: false, msg: 'Informe a API Key.' });
      var base = cfg.sandbox ? 'https://sandbox.asaas.com/api/v3' : 'https://api.asaas.com/v3';
      return fetch(base + '/customers?limit=1', { headers: { access_token: cfg.apiKey } })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, msg: r.ok ? 'Conectado \u00E0 conta Asaas.' : ((j.errors && j.errors[0] && j.errors[0].description) || ('Erro ' + r.status)) }; }); })
        .catch(function (e) { return { ok: false, msg: 'Falha de conex\u00E3o: ' + e.message }; });
    }
    if (nome === 'pagseguro') {
      return Promise.resolve(cfg.link ? { ok: true, msg: 'Link configurado.' } : { ok: false, msg: 'Informe o link de pagamento.' });
    }
    return Promise.resolve({ ok: true, msg: 'Gateway simulado (sem API).' });
  }

  function salvarEstado(novo) {
    if (novo) estadoAtual = novo;
    if (estadoAtual && estadoAtual.usuario) limparUsuarioAntigo(estadoAtual.usuario);
    localStorage.setItem(KEY, JSON.stringify(estadoAtual));
  }
  function gerarId(prefixo) { return (prefixo || 'id') + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

  window.BT_DADOS = {
    BASE: BASE, SITE_REAL: SITE_REAL, VENDER_URL: VENDER_URL,
    cloud: function () { return CLOUD; },
    api: apiJson, apiPost: apiPost, urlApi: urlApi,
    estado: function () { return estadoAtual; },
    salvarEstado: salvarEstado,
    carregarEstado: function () { estadoAtual = carregarEstado(); return estadoAtual; },
    estadoPadrao: estadoPadrao,
    limparUsuarioAntigo: limparUsuarioAntigo,
    compras: compras, salvarCompra: salvarCompra, atualizarCompra: atualizarCompra, limparCompras: limparCompras,
    fmtBRL: fmtBRL, dataExtenso: dataExtenso, dataCurta: dataCurta, gwNome: gwNome,
    slugify: slugify, gerarId: gerarId, esc: esc, digits: digits,
    urlPaginaEvento: urlPaginaEvento, urlSessao: urlSessao, urlCheckout: urlCheckout,
    precoTotal: precoTotal, valorDoTipo: valorDoTipo, valorDoIngresso: valorDoIngresso, taxaDoTipo: taxaDoTipo, testarGateway: testarGateway, clone: clone,
    avisar: avisar
  };

  /* =====================================================================
     BOOT
     ===================================================================== */
  function iniciarPagina() {
    comum();
    var ev = eventoAtual();
    if (!ev) return;
    if (document.querySelector('[class*=DateSelectionView]')) renderDatas(ev);
    else if (document.querySelector('[class*=EventOffersView]')) {
      var d = acharData(ev, qsParam('d'));
      setupOfertas(ev, d);
    } else if (document.querySelector('[class*=CheckoutTicketDetailsCard]')) setupCheckout(ev);
  }
  function boot() {
    var isAdmin = /admin\.html$/.test(location.pathname);
    if (isAdmin) return;
    /* tenta carregar o evento do banco (API); se nao existir API, segue com os dados locais */
    prepararNuvem().then(iniciarPagina, iniciarPagina);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
