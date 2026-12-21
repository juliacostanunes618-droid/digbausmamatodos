/* Painel administrativo BuyTicket - logica das telas */
(function () {
  var D = window.BT_DADOS;
  var ST = D.estado();
  var $ = function (s) { return document.querySelector(s); };
  var $$ = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)); };

  var view = 'visao';
  var evSelId = ST.eventos[0] ? ST.eventos[0].id : null;
  var filtro = { busca: '', ev: '', status: '' };
  var NUVEM = { disponivel: false, ativo: false, logado: false, usuario: '', senha: '', bancoVazio: false, mp: { configurado: false, ambiente: '' }, mpPublicKey: false, webhook: null };

  var TITULOS = { visao: 'Visão geral', eventos: 'Eventos', datas: 'Datas do evento', ingressos: 'Tipos e categorias', checkout: 'Checkout e vendedor', pagamentos: 'Pagamentos', compras: 'Compras', config: 'Usuário e configurações' };
  var EV_SCOPED = ['datas', 'ingressos', 'checkout', 'pagamentos'];

  function usaNuvem() { return NUVEM.ativo && NUVEM.logado; }
  function cabecalhoAdmin() { return { 'X-Admin-Password': NUVEM.senha || '', 'X-Admin-User': NUVEM.usuario || '' }; }
  function adminGet(acao, ms) { return D.api('admin?acao=' + encodeURIComponent(acao), { headers: cabecalhoAdmin() }, ms || 10000); }
  function adminPost(acao, body) { return D.apiPost('admin?acao=' + encodeURIComponent(acao), body, cabecalhoAdmin()); }
  function indicador(txt, cls) { var el = document.getElementById('cloud-ind'); if (el) { el.textContent = txt; el.className = 'badge ' + (cls || 'muted'); } }
  function modoTexto() { var el = document.getElementById('cloud-mode-txt'); if (el) el.textContent = usaNuvem() ? 'Dados salvos no banco de dados' : 'Dados salvos neste navegador (localStorage)'; }

  function commit() {
    D.salvarEstado(ST);
    if (usaNuvem()) salvarEventoNuvem(evAtual());
  }
  function salvarEventoNuvem(ev) {
    if (!ev || !usaNuvem()) return Promise.resolve(false);
    var copia = D.clone(ev);
    indicador('Salvando…', 'warn');
    return adminPost('salvar-evento', copia).then(function (r) {
      if (r.ok && r.body && r.body.ok) { indicador('Banco conectado', 'ok'); NUVEM.bancoVazio = false; return true; }
      indicador('Erro ao salvar', 'err');
      toast('Não foi possível salvar no banco: ' + ((r.body && r.body.erro) || ('erro ' + r.status)), 'err');
      return false;
    }, function (e) {
      indicador('Sem conexão', 'err');
      toast('Falha ao salvar no banco: ' + e.message, 'err');
      return false;
    });
  }
  function recarregarCompras() {
    if (!usaNuvem()) return Promise.resolve(false);
    return adminGet('compras').then(function (r) {
      if (r.ok && r.body && Array.isArray(r.body.compras)) {
        try { localStorage.setItem('bt_painel_compras', JSON.stringify(r.body.compras)); } catch (e) {}
        return true;
      }
      return false;
    }, function () { return false; });
  }
  function sincronizarEventos() {
    if (!usaNuvem()) return;
    indicador('Publicando…', 'warn');
    adminPost('sincronizar-eventos', { eventos: ST.eventos }).then(function (r) {
      if (r.ok && r.body && r.body.ok) {
        NUVEM.bancoVazio = false; indicador('Banco conectado', 'ok');
        toast((r.body.total || ST.eventos.length) + ' evento(s) publicado(s) no banco! O site já passa a exibir esses dados.');
        renderTopo(); render();
      } else {
        indicador('Erro ao salvar', 'err');
        toast('Não foi possível publicar: ' + ((r.body && r.body.erro) || ('erro ' + r.status)), 'err');
      }
    }, function (e) { indicador('Sem conexão', 'err'); toast('Falha ao publicar: ' + e.message, 'err'); });
  }
  function evAtual() {
    for (var i = 0; i < ST.eventos.length; i++) if (ST.eventos[i].id === evSelId) return ST.eventos[i];
    return ST.eventos[0];
  }
  function toast(msg, tipo) {
    var w = $('#toasts'); var t = document.createElement('div');
    t.className = 'toast ' + (tipo || 'ok'); t.textContent = msg;
    w.appendChild(t);
    setTimeout(function () { t.style.opacity = '0'; t.style.transform = 'translateX(14px)'; t.style.transition = 'all .25s'; setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 280); }, 3200);
  }
  function abrirModal(html, w) {
    var root = $('#modal-root');
    root.innerHTML = '<div class="modal"><div class="modal-box" style="max-width:' + (w || 600) + 'px">' + html + '</div></div>';
    root.style.display = 'block';
    document.body.style.overflow = 'hidden';
  }
  function fecharModal() { $('#modal-root').innerHTML = ''; $('#modal-root').style.display = 'none'; document.body.style.overflow = ''; }
  function statusColor(s) {
    if (/pago|confirmada/i.test(s || '')) return 'ok';
    if (/aguard|pendente|análise|analise/i.test(s || '')) return 'warn';
    if (/recus|falh|cancel/i.test(s || '')) return 'err';
    return 'muted';
  }
  function statusBadge(s) { return '<span class="badge ' + statusColor(s) + '">' + D.esc(s || '—') + '</span>'; }
  function contarCompras() { var el = $('#nav-compras-count'); if (el) el.textContent = D.compras().length; }
  function vendasDoEvento(ev) {
    return D.compras().filter(function (c) { return c.eventoSlug === ev.slug || c.evento === ev.nome; });
  }

  /* ============ navegacao ============ */
  function renderTopo() {
    $('#view-title').textContent = TITULOS[view] || '';
    var sel = $('#ev-select');
    sel.innerHTML = ST.eventos.map(function (e) {
      return '<option value="' + D.esc(e.id) + '"' + (e.id === evSelId ? ' selected' : '') + '>' + D.esc(e.nome) + '</option>';
    }).join('');
    var mostrar = EV_SCOPED.indexOf(view) >= 0;
    $('#ev-select-wrap').style.display = mostrar ? '' : 'none';
    var ev = evAtual();
    var btn = $('#btn-ver-site');
    if (ev) { btn.style.display = ''; btn.href = D.urlPaginaEvento(ev); } else { btn.style.display = 'none'; }
    $$('.nav-item').forEach(function (n) { n.classList.toggle('active', n.getAttribute('data-view') === view); });
    contarCompras();
    var sairBtn = document.getElementById('btn-sair');
    if (usaNuvem()) {
      if (!sairBtn) {
        sairBtn = document.createElement('button');
        sairBtn.id = 'btn-sair'; sairBtn.type = 'button'; sairBtn.className = 'btn btn-ghost btn-sm';
        sairBtn.textContent = 'Sair';
        sairBtn.addEventListener('click', function () {
          try { sessionStorage.removeItem('bt_admin_pw'); sessionStorage.removeItem('bt_admin_user'); } catch (e) {}
          location.reload();
        });
        $('.top-actions').appendChild(sairBtn);
      }
    } else if (sairBtn && sairBtn.parentNode) sairBtn.parentNode.removeChild(sairBtn);
  }
  function ir(v) { view = v; renderTopo(); render(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  function render() {
    if (view === 'visao') renderVisao();
    else if (view === 'eventos') renderEventos();
    else if (view === 'datas') renderDatas();
    else if (view === 'ingressos') renderIngressos();
    else if (view === 'checkout') renderCheckout();
    else if (view === 'pagamentos') renderPagamentos();
    else if (view === 'compras') renderCompras();
    else if (view === 'config') renderConfig();
  }

  /* ============ VISÃO GERAL ============ */
  var ICO = {
    ev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9a2 2 0 0 0 0 6v3a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1v-3a2 2 0 0 1 0-6V6a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v3Z"/><path d="M14 5v14"/></svg>',
    bag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 7h12l1 13H5L6 7Z"/><path d="M9 7a3 3 0 0 1 6 0"/></svg>',
    money: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v10M15 9.5c0-1.1-1.3-2-3-2s-3 .9-3 2 1.3 1.7 3 2 3 .9 3 2-1.3 2-3 2-3-.9-3-2"/></svg>',
    tag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20.6 13.4 12 22 2 12V2h10l8.6 8.6a2 2 0 0 1 0 2.8Z"/><circle cx="7" cy="7" r="1.5"/></svg>'
  };
  function renderVisao() {
    var cs = D.compras();
    var pagas = cs.filter(function (c) { return /pago|confirmada/i.test(c.status || ''); });
    var receita = pagas.reduce(function (a, c) { return a + (Number(c.valorTotal) || 0); }, 0);
    var pend = cs.filter(function (c) { return /aguard|pendente|análise|analise/i.test(c.status || ''); }).length;
    var ticket = pagas.length ? receita / pagas.length : 0;

    var porEv = ST.eventos.map(function (e) {
      var arr = vendasDoEvento(e);
      var rec = arr.reduce(function (a, c) { return a + (Number(c.valorTotal) || 0); }, 0);
      return { nome: e.nome, n: arr.length, rec: rec };
    }).sort(function (a, b) { return b.n - a.n || b.rec - a.rec; });
    var maxN = 1; porEv.forEach(function (x) { if (x.n > maxN) maxN = x.n; });
    var barras = porEv.length && porEv.some(function (x) { return x.n > 0; })
      ? porEv.slice(0, 6).map(function (x) {
        return '<div class="bar-row"><div class="bar-label">' + D.esc(x.nome) + '</div><div class="bar-track"><div class="bar-fill" style="width:' + Math.round(x.n / maxN * 100) + '%"></div></div><div class="bar-val">' + x.n + (x.n === 1 ? ' compra' : ' compras') + ' · R$ ' + D.fmtBRL(x.rec) + '</div></div>';
      }).join('')
      : '<div class="empty"><strong>Sem vendas ainda</strong>As compras finalizadas no site aparecem aqui.</div>';

    var ultimas = cs.slice(-5).reverse();
    var tabelaUlt = ultimas.length
      ? '<div class="table-wrap"><table class="table compact"><thead><tr><th>Pedido</th><th>Evento</th><th>Comprador</th><th>Total</th><th>Status</th></tr></thead><tbody>' +
        ultimas.map(function (c) {
          return '<tr><td><div class="cell-main">' + D.esc(c.id) + '</div><div class="cell-sub">' + D.esc(c.quando || '') + '</div></td><td>' + D.esc(c.evento || '') + '</td><td>' + D.esc(c.nome || '') + '</td><td class="num">R$ ' + D.fmtBRL(c.valorTotal) + '</td><td>' + statusBadge(c.status) + '</td></tr>';
        }).join('') + '</tbody></table></div>'
      : '<div class="empty"><strong>Nenhuma compra registrada</strong>Faça uma compra no site para vê-la aqui.</div>';

    $('#content').innerHTML =
      '<div class="stats">' +
        '<div class="stat"><div class="stat-icon b1">' + ICO.ev + '</div><div><small>Eventos cadastrados</small><strong>' + ST.eventos.length + '</strong><div class="stat-sub">' + ST.eventos.reduce(function (a, e) { return a + e.datas.length; }, 0) + ' datas no total</div></div></div>' +
        '<div class="stat"><div class="stat-icon b2">' + ICO.bag + '</div><div><small>Compras registradas</small><strong>' + cs.length + '</strong><div class="stat-sub">' + pend + ' aguardando pagamento</div></div></div>' +
        '<div class="stat"><div class="stat-icon b3">' + ICO.money + '</div><div><small>Receita confirmada</small><strong>R$ ' + D.fmtBRL(receita) + '</strong><div class="stat-sub">' + pagas.length + ' pagamento(s) aprovado(s)</div></div></div>' +
        '<div class="stat"><div class="stat-icon b4">' + ICO.tag + '</div><div><small>Ticket médio</small><strong>R$ ' + D.fmtBRL(ticket) + '</strong><div class="stat-sub">por compra confirmada</div></div></div>' +
      '</div>' +
      '<div class="grid-2">' +
        '<div class="card"><div class="card-head"><div><h3>Compras por evento</h3><p class="hint">Volume de vendas registradas em cada evento.</p></div></div><div class="card-body">' + barras + '</div></div>' +
        '<div class="card"><div class="card-head"><div><h3>Ações rápidas</h3><p class="hint">Atalhos para gerenciar o site.</p></div></div><div class="card-body quick">' +
          '<button class="btn btn-primary" data-action="ev-novo">+ Criar novo evento</button>' +
          '<button class="btn btn-ghost" data-action="ir" data-view="eventos">Gerenciar eventos e duplicar páginas</button>' +
          '<button class="btn btn-ghost" data-action="ir" data-view="pagamentos">Configurar gateway de pagamento</button>' +
          '<button class="btn btn-ghost" data-action="ir" data-view="compras">Ver todas as compras</button>' +
        '</div></div>' +
      '</div>' +
      '<div class="card"><div class="card-head"><div><h3>Últimas compras</h3><p class="hint">Os 5 pedidos mais recentes.</p></div><button class="btn btn-soft btn-sm" data-action="ir" data-view="compras">Ver todas</button></div><div class="card-body">' + tabelaUlt + '</div></div>';
  }

  /* ============ EVENTOS ============ */
  function slugUnico(base, ignorarId) {
    var s = D.slugify(base), orig = s, n = 2;
    while (ST.eventos.some(function (e) { return e.slug === s && e.id !== ignorarId; })) { s = orig + '-' + n; n++; }
    return s;
  }
  function renderEventos() {
    var cards = ST.eventos.map(function (ev) {
      var vendas = vendasDoEvento(ev).length;
      var capa = ev.imagem ? 'background-image:url(&quot;' + D.esc(ev.imagem) + '&quot;)' : '';
      return '<article class="event-card">' +
        '<div class="event-cover" style="' + capa + '"></div>' +
        '<div class="event-body">' +
          '<div class="event-title">' + D.esc(ev.nome) + '</div>' +
          '<div class="event-meta">' + D.esc([ev.cidade, ev.local].filter(Boolean).join(' · ') || 'Sem local definido') + '</div>' +
          '<div class="event-badges">' +
            '<span class="badge brand">' + ev.datas.length + (ev.datas.length === 1 ? ' data' : ' datas') + '</span>' +
            '<span class="badge info">' + D.esc(D.gwNome(ev.gateway)) + '</span>' +
            '<span class="badge ' + (vendas ? 'ok' : 'muted') + '">' + vendas + (vendas === 1 ? ' venda' : ' vendas') + '</span>' +
            (ev.legacyFolder ? '<span class="badge muted">página original</span>' : '') +
          '</div>' +
        '</div>' +
        '<div class="event-actions">' +
          '<a class="btn btn-soft btn-sm grow2" href="' + D.esc(D.urlPaginaEvento(ev)) + '" target="_blank">Abrir página ↗</a>' +
          '<button class="btn btn-ghost btn-sm" data-action="ev-duplicar" data-id="' + D.esc(ev.id) + '">Duplicar</button>' +
          '<button class="btn btn-ghost btn-sm" data-action="ev-editar" data-id="' + D.esc(ev.id) + '">Editar</button>' +
          '<button class="btn btn-danger-soft btn-sm" data-action="ev-excluir" data-id="' + D.esc(ev.id) + '">Excluir</button>' +
        '</div>' +
      '</article>';
    }).join('');

    var aviso = (usaNuvem() && NUVEM.bancoVazio)
      ? '<div class="card"><div class="card-body"><strong>O banco de dados está vazio.</strong> <span class="hint">Os eventos atuais estão salvos só neste navegador. Clique em <strong>Publicar eventos no banco</strong> para gravá-los no banco e deixá-los disponíveis para todos os visitantes.</span></div></div>'
      : '';
    $('#content').innerHTML = aviso +
      '<div class="card"><div class="card-head"><div><h3>Eventos</h3><p class="hint">Crie eventos, edite as informações e use <strong>Duplicar</strong> para copiar a página para outro evento — o novo evento já sai com página, datas, ingressos, vendedor e gateway copiados.' +
      (usaNuvem() ? ' Os eventos ficam salvos no banco de dados e são exibidos para todos os visitantes.' : '') + '</p></div><div class="head-actions">' +
      (usaNuvem() ? '<button class="btn btn-soft" data-action="ev-sync" title="Envia todos os eventos atuais para o banco de dados">Publicar eventos no banco</button>' : '') +
      '<button class="btn btn-primary" data-action="ev-novo">+ Novo evento</button></div></div><div class="card-body"><div class="events-grid">' + cards + '</div></div></div>';
  }

  function abrirEventoModal(id) {
    var ev = id ? ST.eventos.filter(function (e) { return e.id === id; })[0] : null;
    var novo = !ev;
    var d = ev || { nome: '', slug: '', cidade: '', local: '', imagem: '', poster: '', ticketeira: 'Ingresse', tags: [], descricaoHtml: '', gateway: 'mercadopago', linkPagamento: '' };
    var gwOpts = [['mercadopago', 'Mercado Pago (Pix com QR / Cartão / Checkout)'], ['stripe', 'Stripe (Checkout)'], ['asaas', 'Asaas (Pix / Cartão / Boleto)'], ['pagseguro', 'PagSeguro (link de pagamento)'], ['link', 'Link de pagamento personalizado (outro gateway)'], ['simulado', 'Simulado (sem gateway)']];
    abrirModal(
      '<div class="modal-head"><h3>' + (novo ? 'Novo evento' : 'Editar evento') + '</h3><button class="icon-btn" data-action="modal-fechar">✕</button></div>' +
      '<div class="modal-body">' +
        '<div class="field"><label for="ev-nome">Nome do evento</label><input class="input" id="ev-nome" value="' + D.esc(d.nome) + '" placeholder="Ex.: Réveillon Spacattolo 2027"></div>' +
        '<div class="field"><label for="ev-slug">Slug (endereço da página)</label><input class="input" id="ev-slug" value="' + D.esc(d.slug) + '" placeholder="reveillon-2027"><p class="hint">A página do evento fica em <strong>event/evento.html?e=slug</strong>. Gerado automaticamente pelo nome.</p></div>' +
        '<div class="row-2">' +
          '<div class="field"><label for="ev-cidade">Cidade</label><input class="input" id="ev-cidade" value="' + D.esc(d.cidade) + '" placeholder="Florianópolis"></div>' +
          '<div class="field"><label for="ev-local">Local</label><input class="input" id="ev-local" value="' + D.esc(d.local) + '" placeholder="P12 Jurerê - Parador 12"></div>' +
        '</div>' +
        '<div class="field"><label for="ev-imagem">Imagem de capa (URL)</label><input class="input" id="ev-imagem" value="' + D.esc(d.imagem) + '" placeholder="https://..."></div>' +
        '<div class="row-2">' +
          '<div class="field"><label for="ev-poster">Imagem do ingresso no checkout (opcional)</label><input class="input" id="ev-poster" value="' + D.esc(d.poster) + '" placeholder="Usa a capa se ficar vazio"></div>' +
          '<div class="field"><label for="ev-ticketeira">Ticketeira</label><input class="input" id="ev-ticketeira" value="' + D.esc(d.ticketeira) + '" placeholder="Ingresse"></div>' +
        '</div>' +
        '<div class="field"><label for="ev-tags">Tags (separadas por vírgula)</label><input class="input" id="ev-tags" value="' + D.esc((d.tags || []).join(', ')) + '" placeholder="Destaque, Réveillon"></div>' +
        '<div class="field"><label for="ev-desc">Descrição do evento (aceita HTML simples, ex.: &lt;p&gt;texto&lt;/p&gt;)</label><textarea class="input" id="ev-desc" rows="6">' + D.esc(d.descricaoHtml || '') + '</textarea></div>' +
        '<div class="row-2">' +
          '<div class="field"><label for="ev-gateway">Gateway de pagamento</label><select class="input" id="ev-gateway">' + gwOpts.map(function (o) { return '<option value="' + o[0] + '"' + (d.gateway === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div>' +
          '<div class="field"><label for="ev-link">Link de pagamento (PagSeguro / link)</label><input class="input" id="ev-link" value="' + D.esc(d.linkPagamento || '') + '" placeholder="https://..."></div>' +
        '</div>' +
      '</div>' +
      '<div class="modal-foot"><button class="btn btn-ghost" data-action="modal-fechar">Cancelar</button><button class="btn btn-primary" id="ev-salvar">' + (novo ? 'Criar evento' : 'Salvar alterações') + '</button></div>', 660);

    var slugTouched = !novo;
    $('#ev-slug').addEventListener('input', function () { slugTouched = true; });
    $('#ev-nome').addEventListener('input', function () { if (!slugTouched) $('#ev-slug').value = D.slugify(this.value); });

    $('#ev-salvar').addEventListener('click', function () {
      var nome = $('#ev-nome').value.trim();
      if (!nome) { toast('Informe o nome do evento.', 'err'); return; }
      var campos = {
        nome: nome,
        cidade: $('#ev-cidade').value.trim(), local: $('#ev-local').value.trim(),
        imagem: $('#ev-imagem').value.trim(), poster: $('#ev-poster').value.trim(),
        ticketeira: $('#ev-ticketeira').value.trim() || 'Ingresse',
        tags: $('#ev-tags').value.split(',').map(function (t) { return t.trim(); }).filter(Boolean),
        descricaoHtml: $('#ev-desc').value,
        gateway: $('#ev-gateway').value, linkPagamento: $('#ev-link').value.trim()
      };
      campos.slug = slugUnico($('#ev-slug').value.trim() || nome, id || null);
      if (novo) {
        var e = D.clone(campos);
        e.id = D.gerarId('ev');
        e.datas = []; e.tipos = ['Inteira', 'Meia-entrada']; e.tiposValores = {}; e.categorias = ['Inteira', 'VIP']; e.cupons = [];
        e.vendedor = { nome: 'Vendedor', membroDesde: '', ticketeira: campos.ticketeira, precoVendedorPago: 0, valorAnuncio: 0, taxaPct: 10 };
        ST.eventos.push(e); evSelId = e.id;
        commit(); fecharModal(); toast('Evento criado! Adicione as datas e os ingressos.');
        renderTopo(); ir('datas');
      } else {
        for (var k in campos) ev[k] = campos[k];
        commit(); fecharModal(); toast('Evento atualizado!');
        renderTopo(); render();
      }
    });
  }

  function duplicarEvento(id) {
    var ev = ST.eventos.filter(function (e) { return e.id === id; })[0]; if (!ev) return;
    var o = D.clone(ev);
    o.id = D.gerarId('ev');
    o.nome = ev.nome + ' (cópia)';
    o.slug = slugUnico(ev.slug + '-2', null);
    delete o.legacyFolder; delete o.legacySessionId; delete o.legacySessions;
    o.datas = (o.datas || []).map(function (d) { d.id = D.gerarId('d'); return d; });
    ST.eventos.push(o); evSelId = o.id; commit();
    toast('Evento duplicado! A página do novo evento já está pronta.');
    renderTopo(); render();
  }
  function excluirEvento(id) {
    var ev = ST.eventos.filter(function (e) { return e.id === id; })[0]; if (!ev) return;
    if (ST.eventos.length <= 1) { toast('Não é possível excluir o único evento.', 'warn'); return; }
    if (!confirm('Excluir o evento "' + ev.nome + '"? As compras já registradas continuam no painel.')) return;
    ST.eventos = ST.eventos.filter(function (e) { return e.id !== id; });
    if (evSelId === id) evSelId = ST.eventos[0].id;
    commit(); toast('Evento excluído.');
    if (usaNuvem()) {
      D.apiPost('admin?acao=excluir-evento', { id: id }, cabecalhoAdmin()).then(function (r) {
        if (!(r.ok && r.body && r.body.ok)) toast('Excluído aqui, mas houve erro ao excluir no banco: ' + ((r.body && r.body.erro) || ('erro ' + r.status)), 'err');
        else indicador('Banco conectado', 'ok');
      }, function (e) { toast('Excluído aqui, mas sem conexão com o banco: ' + e.message, 'err'); });
    }
    renderTopo(); render();
  }

  /* ============ DATAS ============ */
  function renderDatas() {
    var ev = evAtual();
    $('#content').innerHTML =
      '<div class="card"><div class="card-head"><div><h3>Datas — ' + D.esc(ev.nome) + '</h3><p class="hint">Estas datas aparecem na primeira página do evento. Ao clicar em uma data, o cliente vai para a seleção de ingressos.</p></div>' +
      '<div class="head-actions"><button class="btn btn-ghost" id="dt-add">+ Adicionar data</button><button class="btn btn-primary" id="dt-salvar">Salvar alterações</button></div></div>' +
      '<div class="card-body"><div id="dt-rows"></div></div></div>';
    function rows() {
      if (!ev.datas.length) { $('#dt-rows').innerHTML = '<div class="empty"><strong>Nenhuma data cadastrada</strong>Clique em “Adicionar data” para criar a primeira.</div>'; return; }
      var h = '<div class="dt-grid dt-head"><span>Dia</span><span>Mês (ex.: Dez 2026)</span><span>Mês por extenso</span><span>Semana</span><span>Cidade</span><span>Local</span><span></span></div>';
      ev.datas.forEach(function (d, i) {
        h += '<div class="dt-grid" data-i="' + i + '">' +
          '<input class="input" data-f="dia" value="' + D.esc(d.dia || '') + '" placeholder="31">' +
          '<input class="input" data-f="mesAno" value="' + D.esc(d.mesAno || '') + '" placeholder="Dez 2026">' +
          '<input class="input" data-f="mes" value="' + D.esc(d.mes || '') + '" placeholder="Dezembro">' +
          '<input class="input" data-f="semana" value="' + D.esc(d.semana || '') + '" placeholder="Quinta">' +
          '<input class="input" data-f="cidade" value="' + D.esc(d.cidade || '') + '" placeholder="Cidade">' +
          '<input class="input" data-f="local" value="' + D.esc(d.local || '') + '" placeholder="Local">' +
          '<button class="icon-btn danger" data-action="dt-del" data-i="' + i + '" title="Remover data">✕</button>' +
        '</div>';
      });
      $('#dt-rows').innerHTML = h;
    }
    rows();
    $('#dt-rows').addEventListener('input', function (e) {
      var inp = e.target.closest('input[data-f]'); if (!inp) return;
      var i = Number(inp.closest('.dt-grid').getAttribute('data-i'));
      ev.datas[i][inp.getAttribute('data-f')] = inp.value;
    });
    $('#dt-add').addEventListener('click', function () {
      ev.datas.push({ id: D.gerarId('d'), dia: '', mesAno: '', mes: '', semana: '', cidade: ev.cidade || '', local: ev.local || '' });
      rows();
    });
    $('#dt-salvar').addEventListener('click', function () {
      var ok = true;
      ev.datas.forEach(function (d) { if (!String(d.dia || '').trim() || !String(d.mesAno || '').trim() || !String(d.mes || '').trim()) ok = false; });
      if (!ok) { toast('Preencha Dia, Mês (ex.: Dez 2026) e Mês por extenso em todas as datas.', 'err'); return; }
      commit(); toast('Datas salvas! A página do evento já está atualizada.'); renderTopo();
    });
  }

  /* ============ TIPOS E CATEGORIAS ============ */
  function renderIngressos() {
    var ev = evAtual();
    $('#content').innerHTML =
      '<div class="card"><div class="card-head"><div><h3>Tipos de ingresso e valores</h3><p class="hint">Defina o valor e a taxa de serviço (em R$) de cada tipo de ingresso do evento <strong>' + D.esc(ev.nome) + '</strong>. Na página de seleção o cliente vê “R$ valor + R$ taxa taxa e tributos = R$ total”. Tipo com valor R$ 0,00 aparece como <strong>Indisponível</strong>.</p></div>' +
      '<div class="head-actions"><button class="btn btn-primary btn-sm" id="tp-salvar">Salvar valores</button></div></div><div class="card-body">' +
        '<div class="tp-grid tp-head"><span>Tipo de ingresso</span><span>Valor (R$)</span><span>Taxa e tributos (R$)</span><span>Total</span><span></span></div>' +
        '<div id="tp-rows"></div>' +
        '<div class="add-row"><input class="input" id="tp-novo" placeholder="Ex.: Camarote, Pista Premium…"><button class="btn btn-primary btn-sm" id="tp-add">Adicionar</button></div>' +
        '<p class="hint" style="margin-top:10px">A taxa é somada ao valor para formar o total (ex.: R$ 354,00 + R$ 35,00 = R$ 389,00). Depois de editar os valores, clique em <strong>Salvar valores</strong>. Eventos sem valor próprio por tipo usam o valor do anúncio + taxa de serviço da aba Checkout.</p>' +
      '</div></div>' +
      '<div class="card"><div class="card-head"><div><h3>Valores por categoria</h3><p class="hint">Valor e taxa (em R$) de cada tipo em cada categoria. Ex.: Pista · Inteira e Pista · Meia-entrada podem ter preços diferentes. Sem valor próprio, a categoria usa o valor do tipo.</p></div></div><div class="card-body">' +
        '<div class="tp-grid tp-head"><span>Tipo · Categoria</span><span>Valor (R$)</span><span>Taxa e tributos (R$)</span><span>Total</span><span></span></div>' +
        '<div id="cv-rows"></div>' +
        '<p class="hint" style="margin-top:10px">Depois de editar, clique em <strong>Salvar valores</strong> (botão da aba Tipos de ingresso).</p>' +
      '</div></div>' +
      '<div class="grid-2">' +
        '<div class="card"><div class="card-head"><div><h3>Categorias</h3><p class="hint">Opções do campo <strong>Categoria</strong> na página de seleção.</p></div></div><div class="card-body">' +
          '<div class="chips" id="ct-chips"></div>' +
          '<div class="add-row"><input class="input" id="ct-novo" placeholder="Ex.: Inteira, Meia-entrada, VIP…"><button class="btn btn-primary btn-sm" id="ct-add">Adicionar</button></div>' +
        '</div></div>' +
        '<div class="card"><div class="card-head"><div><h3>Como funciona</h3></div></div><div class="card-body"><p class="hint">Na página do evento o cliente escolhe um <strong>Tipo</strong> (cada um com seu valor e taxa) e uma <strong>Categoria</strong>; o botão <strong>Comprar</strong> mostra o total do tipo escolhido e só é liberado depois que os dois forem preenchidos. Na Sacola (checkout) ele também escolhe a <strong>quantidade de ingressos</strong> (de 1 a 10) e o valor do tipo escolhido é multiplicado por ela. As opções adicionadas aqui ficam disponíveis na hora para o evento <strong>' + D.esc(ev.nome) + '</strong>.</p></div></div>' +
      '</div>';

    function chipsCats() {
      var arr = ev.categorias;
      $('#ct-chips').innerHTML = arr.length ? arr.map(function (v, i) { return '<span class="chip">' + D.esc(v) + '<button data-action="chip-del" data-campo="categorias" data-i="' + i + '" title="Remover">✕</button></span>'; }).join('') : '<span class="hint">Nenhum item cadastrado.</span>';
    }
    function round2(v) { return Math.round(Number(v || 0) * 100) / 100; }
    function taxaPadrao(p) { return p.porTipo ? round2(p.taxa) : round2(p.valor * p.taxaPct / 100); }
    function tiposRows() {
      var arr = ev.tipos || [];
      if (!arr.length) { $('#tp-rows').innerHTML = '<div class="empty"><strong>Nenhum tipo cadastrado</strong>Adicione um tipo de ingresso abaixo.</div>'; return; }
      $('#tp-rows').innerHTML = arr.map(function (t, i) {
        var p = D.valorDoTipo(ev, t);
        var taxa = taxaPadrao(p);
        return '<div class="tp-grid tp-row" data-i="' + i + '">' +
          '<span class="tp-name">' + D.esc(t) + '</span>' +
          '<input class="input" data-tf="valor" type="number" step="0.01" min="0" value="' + round2(p.valor) + '" aria-label="Valor de ' + D.esc(t) + '">' +
          '<input class="input" data-tf="taxa" type="number" step="0.01" min="0" value="' + taxa + '" aria-label="Taxa de ' + D.esc(t) + '">' +
          '<span class="tp-total">' + (p.valor > 0 ? 'R$ ' + D.fmtBRL(p.valor + taxa) : 'Indisponível') + '</span>' +
          '<button class="icon-btn danger" data-action="chip-del" data-campo="tipos" data-i="' + i + '" title="Remover tipo">✕</button>' +
        '</div>';
      }).join('');
    }
    function lerTipos() {
      var tv = {};
      $$('#tp-rows .tp-row').forEach(function (row) {
        var i = Number(row.getAttribute('data-i'));
        var t = ev.tipos[i]; if (t == null) return;
        var vi = row.querySelector('[data-tf="valor"]'), ti = row.querySelector('[data-tf="taxa"]');
        var valor = Number(String(vi ? vi.value : '').replace(',', '.'));
        var taxa = Number(String(ti ? ti.value : '').replace(',', '.'));
        if (isNaN(valor) || valor < 0) valor = 0;
        if (isNaN(taxa) || taxa < 0) taxa = 0;
        tv[t] = { valor: round2(valor), taxa: round2(taxa) };
      });
      ev.tiposValores = tv;
      return tv;
    }
    function cvRows() {
      var tipos = ev.tipos || [], cats = ev.categorias || [];
      if (!tipos.length || !cats.length) { $('#cv-rows').innerHTML = '<div class="empty"><strong>Sem combinações</strong>Cadastre tipos e categorias para definir valores por categoria.</div>'; return; }
      var h = '';
      tipos.forEach(function (t, ti) {
        cats.forEach(function (c, ci) {
          var p = D.valorDoIngresso(ev, t, c);
          var taxa = taxaPadrao(p);
          h += '<div class="tp-grid tp-row" data-ti="' + ti + '" data-ci="' + ci + '">' +
            '<span class="tp-name">' + D.esc(t) + ' · ' + D.esc(c) + '</span>' +
            '<input class="input" data-cf="valor" type="number" step="0.01" min="0" value="' + round2(p.valor) + '" aria-label="Valor de ' + D.esc(t + ' ' + c) + '">' +
            '<input class="input" data-cf="taxa" type="number" step="0.01" min="0" value="' + taxa + '" aria-label="Taxa de ' + D.esc(t + ' ' + c) + '">' +
            '<span class="tp-total">' + (p.valor > 0 ? 'R$ ' + D.fmtBRL(p.valor + taxa) : 'Indisponível') + '</span>' +
            '<span></span></div>';
        });
      });
      $('#cv-rows').innerHTML = h;
    }
    function lerCategorias() {
      var cv = {};
      var tipos = ev.tipos || [], cats = ev.categorias || [];
      $$('#cv-rows .tp-row').forEach(function (row) {
        var t = tipos[Number(row.getAttribute('data-ti'))], c = cats[Number(row.getAttribute('data-ci'))];
        if (t == null || c == null) return;
        var vi = row.querySelector('[data-cf="valor"]'), ti = row.querySelector('[data-cf="taxa"]');
        var valor = Number(String(vi ? vi.value : '').replace(',', '.'));
        var taxa = Number(String(ti ? ti.value : '').replace(',', '.'));
        if (isNaN(valor) || valor < 0) valor = 0;
        if (isNaN(taxa) || taxa < 0) taxa = 0;
        if (!cv[t]) cv[t] = {};
        cv[t][c] = { valor: round2(valor), taxa: round2(taxa) };
      });
      ev.categoriasValores = cv;
      return cv;
    }
    tiposRows(); chipsCats(); cvRows();

    $('#tp-rows').addEventListener('input', function (e) {
      var inp = e.target.closest('input[data-tf]'); if (!inp) return;
      var row = inp.closest('.tp-row'); if (!row) return;
      var vi = Number(row.querySelector('[data-tf="valor"]').value) || 0;
      var ti = Number(row.querySelector('[data-tf="taxa"]').value) || 0;
      var tot = row.querySelector('.tp-total');
      if (tot) tot.textContent = vi > 0 ? 'R$ ' + D.fmtBRL(vi + ti) : 'Indisponível';
    });
    $('#cv-rows').addEventListener('input', function (e) {
      var inp = e.target.closest('input[data-cf]'); if (!inp) return;
      var row = inp.closest('.tp-row'); if (!row) return;
      var vi = Number(row.querySelector('[data-cf="valor"]').value) || 0;
      var ti = Number(row.querySelector('[data-cf="taxa"]').value) || 0;
      var tot = row.querySelector('.tp-total');
      if (tot) tot.textContent = vi > 0 ? 'R$ ' + D.fmtBRL(vi + ti) : 'Indisponível';
    });
    $('#tp-salvar').addEventListener('click', function () {
      lerTipos(); lerCategorias(); commit(); tiposRows(); cvRows(); toast('Valores de tipos e categorias salvos!');
    });
    function addTipo() {
      var inp = $('#tp-novo'); var v = inp.value.trim();
      if (!v) { toast('Digite um nome antes de adicionar.', 'warn'); return; }
      if (ev.tipos.indexOf(v) >= 0) { toast('Esse tipo já existe.', 'warn'); return; }
      lerTipos();
      var base = Number(ev.vendedor && ev.vendedor.valorAnuncio) || 0;
      var pct = Number(ev.vendedor && ev.vendedor.taxaPct) || 0;
      ev.tipos.push(v);
      ev.tiposValores[v] = { valor: round2(base), taxa: round2(base * pct / 100) };
      lerCategorias();
      commit(); inp.value = ''; tiposRows(); cvRows(); toast('Tipo adicionado! Ajuste o valor e a taxa e clique em Salvar valores.');
    }
    function addCat() {
      var inp = $('#ct-novo'); var v = inp.value.trim();
      if (!v) { toast('Digite um nome antes de adicionar.', 'warn'); return; }
      if (ev.categorias.indexOf(v) >= 0) { toast('Esse item já existe.', 'warn'); return; }
      lerTipos(); lerCategorias();
      ev.categorias.push(v); commit(); inp.value = ''; chipsCats(); cvRows(); toast('Categoria adicionada!');
    }
    $('#tp-add').addEventListener('click', addTipo);
    $('#ct-add').addEventListener('click', addCat);
    $('#tp-novo').addEventListener('keydown', function (e) { if (e.key === 'Enter') addTipo(); });
    $('#ct-novo').addEventListener('keydown', function (e) { if (e.key === 'Enter') addCat(); });
  }

  /* ============ CHECKOUT E VENDEDOR ============ */
  function renderCheckout() {
    var ev = evAtual(), v = ev.vendedor || {};
    $('#content').innerHTML =
      '<div class="grid-2">' +
        '<div class="card"><div class="card-head"><div><h3>Vendedor e valores</h3><p class="hint">Tudo aqui aparece na Sacola (checkout) do evento <strong>' + D.esc(ev.nome) + '</strong>.</p></div></div><div class="card-body">' +
          '<div class="row-2">' +
            '<div class="field"><label for="co-nome">Nome do vendedor</label><input class="input" id="co-nome" value="' + D.esc(v.nome || '') + '"></div>' +
            '<div class="field"><label for="co-membro">Membro desde</label><input class="input" id="co-membro" value="' + D.esc(v.membroDesde || '') + '" placeholder="ex.: dez/2026"></div>' +
          '</div>' +
          '<div class="row-3">' +
            '<div class="field"><label for="co-preco">Preço pago pelo vendedor (R$)</label><input class="input" id="co-preco" type="number" step="0.01" min="0" value="' + Number(v.precoVendedorPago || 0) + '"></div>' +
            '<div class="field"><label for="co-valor">Valor padrão do ingresso (R$)</label><input class="input" id="co-valor" type="number" step="0.01" min="0" value="' + Number(v.valorAnuncio || 0) + '"></div>' +
            '<div class="field"><label for="co-taxa">Taxa padrão (%)</label><input class="input" id="co-taxa" type="number" step="0.1" min="0" value="' + Number(v.taxaPct || 0) + '"></div>' +
          '</div>' +
          '<p class="hint" style="margin:-4px 0 14px">O valor e a taxa padrão são usados nos tipos de ingresso que ainda não têm valor próprio. Para definir valor e taxa em R$ de cada tipo (ex.: Cadeira Inferior, Pista, Pista Premium), use a aba <strong>Ingressos</strong>.</p>' +
          '<div class="field"><label for="co-tick">Ticketeira do evento</label><input class="input" id="co-tick" value="' + D.esc(ev.ticketeira || '') + '" placeholder="Ingresse"></div>' +
          '<div class="form-actions"><button class="btn btn-primary" id="co-salvar">Salvar alterações</button></div>' +
        '</div></div>' +
        '<div class="card"><div class="card-head"><div><h3>Prévia da Sacola</h3><p class="hint">Atualiza conforme você digita os valores.</p></div></div><div class="card-body">' +
          '<div class="preview-card" id="co-prev"></div>' +
        '</div></div>' +
      '</div>' +
      '<div class="card"><div class="card-head"><div><h3>Cupons de desconto</h3><p class="hint">Cupons aceitos no checkout deste evento. O desconto é aplicado sobre o valor dos ingressos do pedido (já multiplicado pela quantidade).</p></div><div class="head-actions"><button class="btn btn-ghost btn-sm" id="cu-add">+ Adicionar cupom</button><button class="btn btn-primary btn-sm" id="cu-salvar">Salvar cupons</button></div></div><div class="card-body"><div id="cu-rows"></div></div></div>';

    function prev() {
      var base = Number($('#co-valor').value) || 0, pct = Number($('#co-taxa').value) || 0;
      var taxaPadrao = Math.round(base * pct) / 100;
      var temTipos = (ev.tipos || []).length > 0 && Object.keys(ev.tiposValores || {}).length > 0;
      var html = '';
      if (temTipos) {
        ev.tipos.forEach(function (t) {
          var p = D.valorDoTipo(ev, t);
          var taxa = p.porTipo ? p.taxa : base * pct / 100;
          var total = p.valor + taxa;
          html += '<div class="pv-row"><span>' + D.esc(t) + '</span><span class="v">' + (total > 0 ? 'R$ ' + D.fmtBRL(p.valor) + ' + R$ ' + D.fmtBRL(taxa) + ' = R$ ' + D.fmtBRL(total) : 'Indisponível') + '</span></div>';
        });
      } else {
        html += '<div class="pv-row"><span>Ingresso</span><span class="v">R$ ' + D.fmtBRL(base) + '</span></div>' +
          '<div class="pv-row"><span>Taxa de serviço (' + pct + '%)</span><span class="v">R$ ' + D.fmtBRL(taxaPadrao) + '</span></div>' +
          '<div class="pv-row total"><span>Valor total</span><span class="v">R$ ' + D.fmtBRL(base + taxaPadrao) + '</span></div>';
      }
      $('#co-prev').innerHTML = html +
        '<div class="pv-row"><span>Faixa de aviso do vendedor</span><span class="v">R$ ' + D.fmtBRL(Number($('#co-preco').value) || 0) + '</span></div>' +
        '<div class="pv-note">' + (temTipos ? 'Prévia dos valores definidos por tipo de ingresso (aba Ingressos).' : 'Prévia baseada em 1 ingresso, no valor do anúncio e na taxa de serviço.') + ' No checkout o cliente pode escolher de 1 a 10 ingressos (os valores são multiplicados pela quantidade) e aplicar cupons.</div>';
    }
    ['#co-valor', '#co-taxa', '#co-preco'].forEach(function (id) { $(id).addEventListener('input', prev); });
    prev();

    $('#co-salvar').addEventListener('click', function () {
      var nome = $('#co-nome').value.trim();
      if (!nome) { toast('Informe o nome do vendedor.', 'err'); return; }
      function num(id) { var x = Number(String($(id).value).replace(',', '.')); return isNaN(x) || x < 0 ? 0 : x; }
      var tick = $('#co-tick').value.trim() || 'Ingresse';
      ev.vendedor = { nome: nome, membroDesde: $('#co-membro').value.trim(), ticketeira: tick, precoVendedorPago: num('#co-preco'), valorAnuncio: num('#co-valor'), taxaPct: num('#co-taxa') };
      ev.ticketeira = tick;
      commit(); toast('Checkout salvo!'); render();
    });

    function cuRows() {
      var arr = ev.cupons || [];
      $('#cu-rows').innerHTML = arr.length
        ? '<div class="cup-row dt-head" style="margin-bottom:6px"><span>Código</span><span>Desconto (%)</span><span></span></div>' +
          arr.map(function (c, i) {
            return '<div class="cup-row" data-i="' + i + '"><input class="input" data-cf="codigo" value="' + D.esc(c.codigo || '') + '" placeholder="Ex.: BUY10" style="text-transform:uppercase"><input class="input" data-cf="descontoPct" type="number" min="0" max="100" step="1" value="' + Number(c.descontoPct || 0) + '"><button class="icon-btn danger" data-action="cu-del" data-i="' + i + '" title="Remover cupom">✕</button></div>';
          }).join('')
        : '<div class="empty"><strong>Nenhum cupom</strong>Clique em “Adicionar cupom” para criar um código de desconto.</div>';
    }
    cuRows();
    $('#cu-rows').addEventListener('input', function (e) {
      var inp = e.target.closest('input[data-cf]'); if (!inp) return;
      var i = Number(inp.closest('.cup-row').getAttribute('data-i'));
      ev.cupons[i][inp.getAttribute('data-cf')] = inp.getAttribute('data-cf') === 'descontoPct' ? (Number(inp.value) || 0) : inp.value;
    });
    $('#cu-add').addEventListener('click', function () { ev.cupons = ev.cupons || []; ev.cupons.push({ codigo: '', descontoPct: 10 }); cuRows(); });
    $('#cu-salvar').addEventListener('click', function () {
      ev.cupons = (ev.cupons || []).filter(function (c) { return String(c.codigo || '').trim() !== ''; }).map(function (c) { return { codigo: String(c.codigo).trim().toUpperCase(), descontoPct: Math.max(0, Math.min(100, Number(c.descontoPct) || 0)) }; });
      commit(); cuRows(); toast('Cupons salvos!');
    });
  }

  /* ============ PAGAMENTOS ============ */
  function campo(id, label, val, type, hint) {
    return '<div class="field"><label for="' + id + '">' + label + '</label><input class="input" id="' + id + '" type="' + (type || 'text') + '" value="' + D.esc(val || '') + '" autocomplete="off" spellcheck="false">' + (hint ? '<p class="hint">' + hint + '</p>' : '') + '</div>';
  }
  function gwCard(id, nome, desc, corpo) {
    return '<div class="card"><div class="card-head"><div><h3>' + nome + '</h3><p class="hint">' + desc + '</p></div><span class="badge muted" id="gw-st-' + id + '">—</span></div><div class="card-body">' + corpo +
      '<div class="gw-foot"><button class="btn btn-ghost btn-sm" data-action="gw-salvar" data-gw="' + id + '">Salvar credenciais</button><button class="btn btn-soft btn-sm" data-action="gw-test" data-gw="' + id + '">Testar conexão</button><span class="gw-res" id="gw-res-' + id + '"></span></div></div></div>';
  }
  function renderPagamentos() {
    var ev = evAtual(), g = ST.gateways;
    var opts = [['mercadopago', 'Mercado Pago'], ['stripe', 'Stripe'], ['asaas', 'Asaas'], ['pagseguro', 'PagSeguro (link de pagamento)'], ['link', 'Link de pagamento personalizado'], ['simulado', 'Simulado (sem gateway)']];
    var avisoServidor = '';
    if (usaNuvem()) {
      var mp = NUVEM.mp || {};
      avisoServidor = '<div class="card"><div class="card-head"><div><h3>Pagamento no servidor (nuvem)</h3><p class="hint">Em produção o checkout do Mercado Pago é processado pelo servidor (Vercel) ou pelo PHP + MySQL (Hostinger): o Access Token não fica no navegador.</p></div><span class="badge ' + (mp.configurado ? 'ok' : 'err') + '">' + (mp.configurado ? ('Mercado Pago conectado' + (mp.ambiente ? ' (' + mp.ambiente + ')' : '')) : 'Mercado Pago não configurado') + '</span></div><div class="card-body">' +
        (mp.configurado
          ? '<p class="hint">Mercado Pago ativo no servidor (MP_ACCESS_TOKEN). Cartão direto no site: <strong>' + (NUVEM.mpPublicKey ? 'sim (MP_PUBLIC_KEY configurada)' : 'não — usa o Checkout do Mercado Pago') + '</strong>. Webhook: <code>' + D.esc((NUVEM.webhook && NUVEM.webhook.url) || '') + '</code>' + (NUVEM.webhook && NUVEM.webhook.segredoConfigurado ? ' (assinatura verificada)' : '') + '.</p>'
          : '<p class="hint" style="color:#b45309;font-weight:600">Defina MP_ACCESS_TOKEN (e, se quiser cartão direto no site, MP_PUBLIC_KEY) nas variáveis de ambiente da Vercel ou no segredos.php da Hostinger para ativar o pagamento no servidor. Enquanto não configurar, o checkout usa as credenciais locais abaixo (modo offline).</p>') +
        '<p class="hint">As credenciais locais abaixo só valem no modo offline (site aberto por arquivo ou cópia estática sem PHP/banco no servidor).</p>' +
        '</div></div>';
    }
    $('#content').innerHTML = avisoServidor +
      '<div class="card"><div class="card-head"><div><h3>Gateway do evento selecionado</h3><p class="hint">Escolha qual gateway será usado quando o cliente pagar uma compra do evento <strong>' + D.esc(ev.nome) + '</strong>. Cada evento pode usar um gateway diferente.</p></div></div><div class="card-body"><div class="field" style="max-width:340px;margin-bottom:0"><label for="gw-ev">Gateway</label><select class="input" id="gw-ev">' + opts.map(function (o) { return '<option value="' + o[0] + '"' + (ev.gateway === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></div></div></div>' +
      '<div class="gw-grid">' +
        gwCard('mercadopago', 'Mercado Pago', 'Integração real: Pix com QR Code (API de pagamentos), cartão de crédito (tokenização + pagamento) e fallback para o Checkout do Mercado Pago.',
          campo('mp-public', 'Public Key', g.mercadopago.publicKey, 'text', 'Usada para tokenizar o cartão (APP_USR-... ou TEST-...).') +
          campo('mp-token', 'Access Token', g.mercadopago.accessToken, 'text', 'Criar em mercadopago.com.br/developers → Suas integrações → Credenciais.') +
          '<p class="hint">⚠️ Em site estático o Access Token fica no navegador; para produção o ideal é gerar a preferência/token em um servidor.</p>') +
        gwCard('stripe', 'Stripe', 'Redireciona o cliente para o Stripe Checkout com o valor total (cartão internacional, Apple/Google Pay).',
          campo('st-pub', 'Publishable Key', g.stripe.publishableKey, 'text', 'pk_test_... ou pk_live_...') +
          campo('st-secret', 'Secret Key', g.stripe.secretKey, 'text', 'sk_test_... ou sk_live_... (dashboard.stripe.com/apikeys)')) +
        gwCard('asaas', 'Asaas', 'Pix, cartão e boleto — cria o cliente e a cobrança e redireciona para a fatura do Asaas.',
          campo('as-key', 'API Key', g.asaas.apiKey, 'text', 'Criada em asaas.com → Integrações → Chave de API.') +
          '<div class="field"><label><input type="checkbox" id="as-sandbox"' + (g.asaas.sandbox ? ' checked' : '') + '> Usar sandbox (testes)</label></div>') +
        gwCard('pagseguro', 'PagSeguro / Link de pagamento', 'Para PagSeguro ou qualquer outro gateway que forneça um link de pagamento: o cliente é direcionado ao link configurado.',
          campo('pg-link', 'Link de pagamento', g.pagseguro.link, 'text', 'Ex.: https://pag.ae/... ou link do seu gateway.')) +
      '</div>';
    function status() {
      function set(id, on) { var el = $('#gw-st-' + id); if (!el) return; el.textContent = on ? 'Credenciais salvas' : 'Não configurado'; el.className = 'badge ' + (on ? 'ok' : 'muted'); }
      set('mercadopago', !!g.mercadopago.accessToken);
      set('stripe', !!g.stripe.secretKey);
      set('asaas', !!g.asaas.apiKey);
      set('pagseguro', !!g.pagseguro.link);
    }
    status();
    $('#gw-ev').addEventListener('change', function () { ev.gateway = this.value; commit(); renderTopo(); toast('Gateway do evento: ' + D.gwNome(ev.gateway)); });
    // referencia para a delegacao
    window.__gwStatus = status;
  }
  function gwCfgFromDom(gw) {
    if (gw === 'mercadopago') return { publicKey: $('#mp-public').value.trim(), accessToken: $('#mp-token').value.trim() };
    if (gw === 'stripe') return { publishableKey: $('#st-pub').value.trim(), secretKey: $('#st-secret').value.trim() };
    if (gw === 'asaas') return { apiKey: $('#as-key').value.trim(), sandbox: $('#as-sandbox').checked };
    if (gw === 'pagseguro') return { link: $('#pg-link').value.trim() };
    return {};
  }

  /* ============ COMPRAS ============ */
  function renderCompras() {
    var statusOpts = ['', 'Pago', 'Confirmada', 'Aguardando pagamento', 'Em análise', 'Pendente', 'Recusada', 'Falhou', 'Cancelada'];
    $('#content').innerHTML =
      '<div class="card"><div class="card-head"><div><h3>Compras realizadas</h3><p class="hint">Todas as compras finalizadas no site, com método, gateway e status do pagamento.</p></div>' +
      '<div class="head-actions">' + (usaNuvem() ? '<button class="btn btn-soft btn-sm" id="cp-atualizar">↻ Atualizar do banco</button>' : '') + '<button class="btn btn-ghost btn-sm" id="cp-export">⬇ Exportar CSV</button><button class="btn btn-danger-soft btn-sm" id="cp-limpar">Limpar tudo</button></div></div>' +
      '<div class="card-body">' +
        '<div class="cp-filters">' +
          '<input class="input" id="cp-busca" placeholder="Buscar por nome, e-mail, pedido…">' +
          '<select class="input" id="cp-evento"><option value="">Todos os eventos</option>' + ST.eventos.map(function (e) { return '<option value="' + D.esc(e.slug) + '">' + D.esc(e.nome) + '</option>'; }).join('') + '</select>' +
          '<select class="input" id="cp-status">' + statusOpts.map(function (s) { return '<option value="' + D.esc(s) + '">' + (s || 'Todos os status') + '</option>'; }).join('') + '</select>' +
        '</div>' +
        '<div id="cp-table"></div>' +
      '</div></div>';
    $('#cp-busca').addEventListener('input', function () { filtro.busca = this.value.toLowerCase(); tabela(); });
    $('#cp-evento').addEventListener('change', function () { filtro.ev = this.value; tabela(); });
    $('#cp-status').addEventListener('change', function () { filtro.status = this.value; tabela(); });
    $('#cp-export').addEventListener('click', exportarCSV);
    var btnAtualizar = $('#cp-atualizar');
    if (btnAtualizar) btnAtualizar.addEventListener('click', function () {
      btnAtualizar.disabled = true; btnAtualizar.textContent = 'Atualizando…';
      recarregarCompras().then(function (ok) {
        btnAtualizar.disabled = false; btnAtualizar.textContent = '↻ Atualizar do banco';
        if (ok) { tabela(); contarCompras(); toast('Compras atualizadas do banco!'); }
        else toast('Não foi possível atualizar as compras.', 'err');
      });
    });
    $('#cp-limpar').addEventListener('click', function () {
      if (!confirm('Apagar TODAS as compras registradas?' + (usaNuvem() ? ' Isso também apaga as compras no banco de dados.' : ''))) return;
      if (usaNuvem()) {
        adminPost('limpar-compras', {}).then(function (r) {
          if (r.ok && r.body && r.body.ok) { D.limparCompras(); tabela(); contarCompras(); toast('Compras apagadas no banco.'); }
          else toast('Não foi possível limpar no banco: ' + ((r.body && r.body.erro) || ('erro ' + r.status)), 'err');
        }, function (e) { toast('Falha ao limpar no banco: ' + e.message, 'err'); });
        return;
      }
      D.limparCompras(); tabela(); contarCompras(); toast('Compras apagadas.');
    });
    function tabela() {
      var cs = D.compras().slice().reverse();
      if (filtro.ev) cs = cs.filter(function (c) { return c.eventoSlug === filtro.ev; });
      if (filtro.status) cs = cs.filter(function (c) { return (c.status || '') === filtro.status; });
      if (filtro.busca) cs = cs.filter(function (c) { return ((c.id || '') + ' ' + (c.nome || '') + ' ' + (c.emailRecebimento || '') + ' ' + (c.evento || '')).toLowerCase().indexOf(filtro.busca) >= 0; });
      if (!cs.length) { $('#cp-table').innerHTML = '<div class="empty"><strong>Nenhuma compra encontrada</strong>As compras aparecem aqui quando o cliente finaliza o checkout.</div>'; return; }
      $('#cp-table').innerHTML = '<div class="table-wrap"><table class="table"><thead><tr><th>Pedido</th><th>Evento</th><th>Comprador</th><th>Ingresso</th><th>Total</th><th>Pagamento</th><th>Status</th><th></th></tr></thead><tbody>' +
        cs.map(function (c) {
          return '<tr>' +
            '<td><div class="cell-main">' + D.esc(c.id) + '</div><div class="cell-sub">' + D.esc(c.quando || '') + '</div></td>' +
            '<td>' + D.esc(c.evento || '') + '<div class="cell-sub">' + D.esc(c.dataEvento || '') + '</div></td>' +
            '<td><div class="cell-main">' + D.esc(c.nome || '') + '</div><div class="cell-sub">' + D.esc(c.emailRecebimento || '') + '</div></td>' +
            '<td>' + D.esc(((Number(c.quantidade) || 1) > 1 ? (Number(c.quantidade) || 1) + 'x · ' : '') + ([c.tipo, c.categoria].filter(Boolean).join(' · ') || '—')) + '</td>' +
            '<td class="num">R$ ' + D.fmtBRL(c.valorTotal) + '</td>' +
            '<td>' + D.esc(c.metodo || '') + '<div class="cell-sub">' + D.esc(c.gateway || '') + '</div></td>' +
            '<td>' + statusBadge(c.status) + '</td>' +
            '<td><button class="btn btn-ghost btn-sm" data-action="compra-det" data-id="' + D.esc(c.id) + '">Detalhes</button></td>' +
          '</tr>';
        }).join('') + '</tbody></table></div>';
    }
    tabela();
  }
  function exportarCSV() {
    var lista = D.compras();
    if (!lista.length) { toast('Nenhuma compra para exportar.', 'warn'); return; }
    var cols = ['id', 'quando', 'evento', 'eventoSlug', 'dataEvento', 'tipo', 'categoria', 'quantidade', 'valorUnitario', 'valorTotal', 'cupom', 'desconto', 'metodo', 'gateway', 'status', 'nome', 'cpf', 'emailRecebimento', 'endereco', 'cartaoNumero', 'cartaoNome', 'cartaoValidade', 'cartaoParcelas'];
    var csv = cols.join(';') + '\r\n';
    lista.forEach(function (c) {
      var flat = {};
      cols.forEach(function (k) { flat[k] = k.indexOf('cartao') === 0 ? (c.cartao ? c.cartao[k.replace('cartao', '').charAt(0).toLowerCase() + k.slice(7)] : '') : (c[k] == null ? '' : c[k]); });
      csv += cols.map(function (k) { return '"' + String(flat[k] == null ? '' : flat[k]).replace(/"/g, '""') + '"'; }).join(';') + '\r\n';
    });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
    a.download = 'compras-buyticket.csv';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    toast('CSV exportado!');
  }
  function abrirDetalhesCompra(id) {
    var c = D.compras().filter(function (x) { return x.id === id; })[0]; if (!c) return;
    function row(k, v) { return v ? '<dt>' + k + '</dt><dd>' + D.esc(v) + '</dd>' : ''; }
    abrirModal(
      '<div class="modal-head"><h3>Pedido ' + D.esc(c.id) + '</h3><button class="icon-btn" data-action="modal-fechar">✕</button></div>' +
      '<div class="modal-body"><dl class="det-grid">' +
        row('Status', c.status) + row('Data da compra', c.quando) + row('Evento', c.evento) + row('Data do evento', c.dataEvento) +
        row('Tipo', c.tipo) + row('Categoria', c.categoria) +
        row('Quantidade', c.quantidade != null ? (Number(c.quantidade) || 1) + ((Number(c.quantidade) || 1) > 1 ? ' ingressos' : ' ingresso') + (c.valorUnitario ? ' · unitário R$ ' + D.fmtBRL(c.valorUnitario) : '') : '') +
        row('Valor total', 'R$ ' + D.fmtBRL(c.valorTotal)) +
        row('Cupom', c.cupom ? c.cupom + ' (' + (c.desconto ? 'R$ ' + D.fmtBRL(c.desconto) : '') + ')' : '') +
        row('Método', c.metodo) + row('Gateway', c.gateway) + row('Comprador', c.nome) + row('CPF', c.cpf) +
        row('E-mail de recebimento', c.emailRecebimento) + row('Endereço', c.endereco) +
        row('Cartão', c.cartao ? [c.cartao.numero, c.cartao.nome, c.cartao.validade ? 'val ' + c.cartao.validade : '', c.cartao.parcelas ? c.cartao.parcelas + 'x' : ''].filter(Boolean).join(' · ') : '') +
        row('ID Mercado Pago', c.mpPaymentId) + row('ID Stripe', c.stripeSessionId) + row('ID Asaas', c.asaasPaymentId) +
      '</dl></div>' +
      '<div class="modal-foot"><button class="btn btn-ghost" data-action="modal-fechar">Fechar</button></div>', 560);
  }

  /* ============ CONFIGURAÇÕES ============ */
  function renderConfig() {
    var u = ST.usuario;
    $('#content').innerHTML =
      '<div class="grid-2">' +
        '<div class="card"><div class="card-head"><div><h3>Usuário logado</h3><p class="hint">Nome exibido no site (no lugar do botão “Entrar”) e dados usados no checkout.</p></div></div><div class="card-body">' +
          '<div class="field"><label for="cf-primeiro">Nome curto (cabeçalho)</label><input class="input" id="cf-primeiro" value="' + D.esc(u.primeiroNome) + '"></div>' +
          '<div class="field"><label for="cf-nome">Nome completo (checkout)</label><input class="input" id="cf-nome" value="' + D.esc(u.nomeCompleto) + '"></div>' +
          '<div class="row-2">' +
            '<div class="field"><label for="cf-cpf">CPF</label><input class="input" id="cf-cpf" value="' + D.esc(u.cpf) + '"></div>' +
            '<div class="field"><label for="cf-email">E-mail</label><input class="input" id="cf-email" type="email" value="' + D.esc(u.email || '') + '" placeholder="voce@email.com"></div>' +
          '</div>' +
          '<div class="form-actions"><button class="btn btn-primary" id="cf-salvar">Salvar alterações</button></div>' +
        '</div></div>' +
        '<div class="card"><div class="card-head"><div><h3>Backup e dados</h3><p class="hint">Os dados ficam no localStorage deste navegador. Exporte um backup para levar tudo para outro computador/navegador.</p></div></div><div class="card-body">' +
          '<div class="backup-actions">' +
            '<button class="btn btn-primary" id="cf-backup">⬇ Baixar backup (.json)</button>' +
            '<label class="btn btn-ghost" for="cf-import">⬆ Importar backup<input type="file" id="cf-import" accept="application/json,.json" hidden></label>' +
            '<button class="btn btn-danger-soft" id="cf-reset">↺ Restaurar padrão</button>' +
          '</div>' +
          '<p class="hint" style="margin-top:14px">O backup inclui eventos, datas, tipos, categorias, vendedores, cupons, gateways, usuário e as compras registradas.</p>' +
        '</div></div>' +
      '</div>';
    $('#cf-salvar').addEventListener('click', function () {
      var nomeCurto = $('#cf-primeiro').value.trim(), nomeCompleto = $('#cf-nome').value.trim();
      if (!nomeCurto || !nomeCompleto) { toast('Informe o nome curto e o nome completo.', 'err'); return; }
      ST.usuario.primeiroNome = nomeCurto; ST.usuario.nomeCompleto = nomeCompleto;
      ST.usuario.cpf = $('#cf-cpf').value.trim(); ST.usuario.email = $('#cf-email').value.trim();
      commit(); toast('Usuário atualizado!');
      if (usaNuvem()) adminPost('salvar-config', { usuario: ST.usuario }).then(function (r) {
        if (r.ok && r.body && r.body.ok) toast('Usuário salvo no banco de dados também!');
        else toast('Salvo localmente, mas houve erro no banco: ' + ((r.body && r.body.erro) || ('erro ' + r.status)), 'err');
      }, function (e) { toast('Salvo localmente, mas sem conexão com o banco: ' + e.message, 'err'); });
    });
    $('#cf-backup').addEventListener('click', function () {
      var pack = { app: 'buyticket-local', quando: new Date().toISOString(), painel: ST, compras: D.compras() };
      var a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(pack, null, 2)], { type: 'application/json' }));
      a.download = 'backup-buyticket.json';
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      toast('Backup baixado!');
    });
    $('#cf-import').addEventListener('change', function (e) {
      var f = e.target.files && e.target.files[0]; if (!f) return;
      var r = new FileReader();
      r.onload = function () {
        try {
          var j = JSON.parse(r.result);
          if (!j || !j.painel || !Array.isArray(j.painel.eventos)) throw new Error('Arquivo inválido');
          D.salvarEstado(j.painel);
          if (Array.isArray(j.compras)) localStorage.setItem('bt_painel_compras', JSON.stringify(j.compras));
          toast('Backup importado! Recarregando…');
          setTimeout(function () { location.reload(); }, 700);
        } catch (err) { toast('Não foi possível importar: ' + err.message, 'err'); }
      };
      r.readAsText(f);
    });
    $('#cf-reset').addEventListener('click', function () {
      if (!confirm('Restaurar configurações padrão? Eventos, datas, ingressos e gateways voltam ao padrão (as compras são mantidas).')) return;
      localStorage.removeItem('bt_admin_v2');
      location.reload();
    });
  }

  /* ============ delegacao de cliques ============ */
  document.addEventListener('click', function (e) {
    var t = e.target.closest('[data-action]'); if (!t) return;
    var a = t.getAttribute('data-action');
    if (a === 'ir') { ir(t.getAttribute('data-view')); return; }
    if (a === 'modal-fechar') { fecharModal(); return; }
    if (a === 'ev-novo') { abrirEventoModal(null); return; }
    if (a === 'ev-sync') { sincronizarEventos(); return; }
    if (a === 'ev-editar') { abrirEventoModal(t.getAttribute('data-id')); return; }
    if (a === 'ev-duplicar') { duplicarEvento(t.getAttribute('data-id')); return; }
    if (a === 'ev-excluir') { excluirEvento(t.getAttribute('data-id')); return; }
    if (a === 'dt-del') {
      var ev1 = evAtual(); ev1.datas.splice(Number(t.getAttribute('data-i')), 1); commit(); render(); return;
    }
    if (a === 'chip-del') {
      var ev2 = evAtual(), campo = t.getAttribute('data-campo'), ci = Number(t.getAttribute('data-i'));
      var nome = ev2[campo][ci];
      ev2[campo].splice(ci, 1);
      if (campo === 'tipos' && ev2.tiposValores) delete ev2.tiposValores[nome];
      if (campo === 'tipos' && ev2.categoriasValores) delete ev2.categoriasValores[nome];
      if (campo === 'categorias' && ev2.categoriasValores) { for (var tk in ev2.categoriasValores) if (ev2.categoriasValores[tk]) delete ev2.categoriasValores[tk][nome]; }
      commit(); render(); return;
    }
    if (a === 'cu-del') {
      var ev3 = evAtual(); ev3.cupons.splice(Number(t.getAttribute('data-i')), 1); commit(); render(); return;
    }
    if (a === 'compra-det') { abrirDetalhesCompra(t.getAttribute('data-id')); return; }
    if (a === 'gw-salvar') {
      var gw = t.getAttribute('data-gw');
      ST.gateways[gw] = gwCfgFromDom(gw); commit();
      if (window.__gwStatus) window.__gwStatus();
      toast('Credenciais do gateway salvas!'); return;
    }
    if (a === 'gw-test') {
      var gw2 = t.getAttribute('data-gw');
      var res = $('#gw-res-' + gw2);
      res.className = 'gw-res load'; res.textContent = 'Testando conexão…';
      t.disabled = true;
      D.testarGateway(gw2, gwCfgFromDom(gw2)).then(function (r) {
        res.className = 'gw-res ' + (r.ok ? 'ok' : 'err');
        res.textContent = (r.ok ? '✓ ' : '✗ ') + r.msg;
        t.disabled = false;
      });
      return;
    }
  });
  document.addEventListener('mousedown', function (e) { if (e.target.classList && e.target.classList.contains('modal')) fecharModal(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') fecharModal(); });
  $('#ev-select').addEventListener('change', function () { evSelId = this.value; renderTopo(); render(); });

  /* ============ nuvem (banco de dados) ============ */
  function carregarDadosNuvem() {
    $('#content').innerHTML = '<div class="empty"><strong>Carregando dados do banco…</strong>Aguarde um instante.</div>';
    Promise.all([adminGet('eventos'), adminGet('compras'), adminGet('config')]).then(function (rs) {
      var re = rs[0], rc = rs[1], rcfg = rs[2];
      if (!re.ok) toast('Erro ao carregar eventos: ' + ((re.body && re.body.erro) || re.status), 'err');
      else if (re.body && Array.isArray(re.body.eventos) && re.body.eventos.length) {
        ST.eventos = re.body.eventos;
        NUVEM.bancoVazio = false;
        if (!ST.eventos.some(function (e) { return e.id === evSelId; })) evSelId = ST.eventos[0].id;
      } else {
        NUVEM.bancoVazio = true;
        if (!ST.eventos.length) ST.eventos = D.estadoPadrao().eventos;
      }
      if (rc.ok && rc.body && Array.isArray(rc.body.compras)) {
        try { localStorage.setItem('bt_painel_compras', JSON.stringify(rc.body.compras)); } catch (e) {}
      }
      if (rcfg.ok && rcfg.body) {
        if (rcfg.body.usuario) { for (var k in rcfg.body.usuario) if (rcfg.body.usuario[k]) ST.usuario[k] = rcfg.body.usuario[k]; }
        NUVEM.mp = rcfg.body.mercadopago || NUVEM.mp;
        NUVEM.mpPublicKey = !!(rcfg.body.mercadopago && rcfg.body.mercadopago.publicKeyConfigurada);
        NUVEM.webhook = rcfg.body.webhook || null;
      }
      D.salvarEstado(ST);
      modoTexto();
      indicador('Banco conectado', 'ok');
      view = 'visao';
      renderTopo(); render();
      if (NUVEM.bancoVazio) toast('Banco conectado, mas ainda está vazio: publique os eventos em “Eventos → Publicar eventos no banco”.', 'warn');
      else toast('Conectado ao banco de dados!');
    }, function (e) {
      indicador('Sem conexão', 'err');
      toast('Falha ao carregar dados do banco: ' + e.message, 'err');
      renderTopo(); render();
    });
  }

  function entrarNuvem() {
    $('#content').innerHTML = '<div class="empty"><strong>Conectando ao banco…</strong>Aguarde um instante.</div>';
    D.api('admin?acao=login', { headers: cabecalhoAdmin() }, 8000).then(function (r) {
      if (r.status === 401) {
        NUVEM.senha = '';
        try { sessionStorage.removeItem('bt_admin_pw'); sessionStorage.removeItem('bt_admin_user'); } catch (e) {}
        renderLogin('Usuário ou senha incorretos. Confira ADMIN_USER e ADMIN_PASSWORD no servidor.');
        return;
      }
      if (!r.ok) { renderLogin((r.body && r.body.erro) || ('Erro ' + r.status + ' ao conectar no banco.')); return; }
      NUVEM.ativo = true; NUVEM.logado = true;
      try { sessionStorage.setItem('bt_admin_pw', NUVEM.senha); sessionStorage.setItem('bt_admin_user', NUVEM.usuario); } catch (e) {}
      carregarDadosNuvem();
    }, function (e) { renderLogin('Falha de conexão com o servidor: ' + e.message); });
  }

  function renderLogin(erro) {
    view = '';
    $('#view-title').textContent = 'Painel administrativo';
    $('#ev-select-wrap').style.display = 'none';
    $('#btn-ver-site').style.display = 'none';
    $$('.nav-item').forEach(function (n) { n.classList.remove('active'); });
    $('#content').innerHTML =
      '<div class="card" style="max-width:480px;margin:48px auto"><div class="card-head"><div><h3>Entrar no painel</h3><p class="hint">Banco de dados conectado. Digite o usuário e a senha configurados em <strong>ADMIN_USER</strong> e <strong>ADMIN_PASSWORD</strong> no servidor (usuário padrão: admin).</p></div></div><div class="card-body">' +
        '<div class="field"><label for="adm-user">Usuário</label><input class="input" id="adm-user" autocomplete="username" value="' + D.esc(NUVEM.usuario || 'admin') + '"></div>' +
        '<div class="field"><label for="adm-pw">Senha do painel</label><input class="input" id="adm-pw" type="password" autocomplete="current-password" placeholder="••••••••"></div>' +
        (erro ? '<p class="hint" style="color:#dc2626;font-weight:600">' + D.esc(erro) + '</p>' : '') +
        '<div class="form-actions"><button class="btn btn-primary" id="adm-entrar">Entrar</button></div>' +
      '</div></div>';
    var inp = $('#adm-pw'); if (inp) inp.focus();
    function tentar() {
      var pw = $('#adm-pw').value;
      var us = $('#adm-user').value.trim();
      if (!us) { $('#adm-user').focus(); return; }
      if (!pw) { $('#adm-pw').focus(); return; }
      NUVEM.usuario = us;
      NUVEM.senha = pw;
      entrarNuvem();
    }
    $('#adm-entrar').addEventListener('click', tentar);
    if (inp) inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') tentar(); });
  }

  function iniciarLocal() {
    NUVEM.ativo = false; NUVEM.logado = false;
    modoTexto();
    indicador('Modo local (sem banco)', 'muted');
    renderTopo(); render();
  }

  function detectarModo() {
    indicador('verificando banco…', 'muted');
    D.api('config', {}, 3500).then(function (r) {
      var c = r.ok && r.body && r.body.nuvem ? r.body : null;
      if (!c) return iniciarLocal();
      NUVEM.disponivel = true;
      NUVEM.mp = c.mercadopago || NUVEM.mp;
      var pwSalva = '', userSalvo = '';
      try { pwSalva = sessionStorage.getItem('bt_admin_pw') || ''; userSalvo = sessionStorage.getItem('bt_admin_user') || ''; } catch (e) {}
      if (pwSalva) { NUVEM.senha = pwSalva; NUVEM.usuario = userSalvo || 'admin'; entrarNuvem(); }
      else { indicador('nuvem: faça login', 'warn'); renderLogin(''); }
    }, function () { iniciarLocal(); });
  }

  /* ============ boot ============ */
  detectarModo();
})();
