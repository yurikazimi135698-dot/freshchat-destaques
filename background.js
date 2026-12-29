const ADM_LISTA = 'https://adm.nextfit.com.br/cliente/lista';
const abasDeConsulta = new Set(); // abas abertas só para consultar a data "Desde"

// Espera a aba estar no ADM e terminar de carregar (ou desiste depois de 30 s)
function esperarCarregar(tabId) {
  return new Promise((ok) => {
    let feito = false;
    const pronta = (aba) => aba && aba.status === 'complete' && !aba.pendingUrl && /^https:\/\/adm\.nextfit\.com\.br\//.test(aba.url || '');
    const fim = () => { if (feito) return; feito = true; chrome.tabs.onUpdated.removeListener(ouvir); clearTimeout(t); ok(); };
    const ouvir = (id, _info, aba) => { if (id === tabId && pronta(aba)) fim(); };
    const t = setTimeout(fim, 30000);
    chrome.tabs.onUpdated.addListener(ouvir);
    chrome.tabs.get(tabId, (aba) => { if (!chrome.runtime.lastError && pronta(aba)) fim(); });
  });
}

// Entrega o email direto para a página da lista (tenta algumas vezes se a página ainda estiver trocando)
async function entregarEmail(tabId, email) {
  let erro;
  for (let i = 0; i < 6; i++) {
    try {
      await chrome.scripting.executeScript({ target: { tabId }, files: ['adm-busca.js'] });
      await chrome.scripting.executeScript({
        target: { tabId },
        func: (e) => { if (!window.__fcAdmBusca) throw new Error('script não carregou'); window.__fcAdmBusca.buscar(e); },
        args: [email]
      });
      return;
    } catch (e) {
      erro = e;
      await new Promise((r) => setTimeout(r, 700));
      await esperarCarregar(tabId);
    }
  }
  throw erro;
}

// ---------- Aba própria do "Buscar no ADM" ----------
// A extensão usa UMA aba do ADM só dela (não mexe na aba que você está usando) e SEMPRE reaproveita essa aba.
// Como ela reconhece essa aba (em ordem):
//   1) pelo número da aba guardado pela extensão (vale mesmo depois de atualizar a extensão);
//   2) por uma marca dentro da aba — em dois lugares (sessionStorage e window.name), porque o ADM
//      pode apagar o sessionStorage ao carregar;
//   3) abas que sobraram de versões antigas: se houver mais de uma aba do ADM, adota a mais nova.
// Só cria uma aba nova quando você tem apenas a sua aba do ADM aberta (ou nenhuma).

// Marcas dentro da aba (mundo da página): sessionStorage + window.name
function fcMarcar(marcas) {
  try { for (const m of marcas) sessionStorage.setItem('__fc' + m, '1'); } catch (_) {}
  try {
    const atuais = (window.name.match(/__fc:([\w,]*)/) || [, ''])[1].split(',').filter(Boolean);
    for (const m of marcas) if (!atuais.includes(m)) atuais.push(m);
    window.name = '__fc:' + atuais.join(',');
  } catch (_) {}
}
function fcLerMarcas() {
  const r = {};
  for (const m of ['AbaBusca', 'Gravar', 'Consulta']) {
    let ok = false;
    try { ok = sessionStorage.getItem('__fc' + m) === '1'; } catch (_) {}
    try { ok = ok || (window.name.match(/__fc:([\w,]*)/) || [, ''])[1].split(',').includes(m); } catch (_) {}
    r[m] = ok;
  }
  return r;
}

async function lerMarcas(tabId) {
  try {
    const [r] = await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func: fcLerMarcas });
    return (r && r.result) || {};
  } catch (_) { return {}; }
}
const abaMarcada = async (tabId) => { const m = await lerMarcas(tabId); return !!m.AbaBusca && !m.Consulta; };

async function marcarAba(tabId, marcas) {
  // tenta até a marca "pegar" (logo depois de criar, a aba ainda pode estar em branco/carregando)
  for (let i = 0; i < 8; i++) {
    try {
      await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func: fcMarcar, args: [marcas] });
      await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', files: ['adm-rede.js'] });
      const m = await lerMarcas(tabId);
      if (marcas.every((x) => m[x])) return true;
    } catch (_) {}
    await new Promise((r) => setTimeout(r, 700));
    await esperarCarregar(tabId);
  }
  return false;
}
const marcarAbaDaBusca = (tabId) => marcarAba(tabId, ['AbaBusca', 'Gravar']);

async function abaDaBusca() {
  // abas do ADM em janelas normais (as janelinhas de consulta ficam de fora)
  const admNormais = (await chrome.tabs.query({ url: 'https://adm.nextfit.com.br/*', windowType: 'normal' }))
    .filter((a) => !abasDeConsulta.has(a.id));
  const usar = async (a) => {
    await chrome.storage.local.set({ abaBuscaId: a.id });
    marcarAbaDaBusca(a.id).catch(() => {}); // reforça a marca sem atrasar o clique
    return { aba: a, nova: false };
  };
  // 1) o número guardado
  const { abaBuscaId } = await chrome.storage.local.get('abaBuscaId');
  const guardada = admNormais.find((a) => a.id === abaBuscaId);
  if (guardada) return usar(guardada);
  // 2) marca dentro da aba (a usada por último primeiro)
  const ordem = admNormais.slice().sort((x, y) => (y.lastAccessed || 0) - (x.lastAccessed || 0));
  for (const a of ordem) if (await abaMarcada(a.id)) return usar(a);
  // 3) sobras de versões antigas: com 2 ou mais abas do ADM, adota a mais nova (a sua é a mais antiga)
  if (admNormais.length >= 2) {
    const maisNova = admNormais.slice().sort((x, y) => y.id - x.id)[0];
    return usar(maisNova);
  }
  // 4) só existe a sua aba (ou nenhuma): cria a aba do botão, copiando a sua (a cópia leva o login junto)
  const logadas = admNormais.filter((a) => !/\/login/.test(a.url || ''));
  const origem = logadas.find((a) => (a.url || '').includes('/cliente')) || logadas[0];
  let aba;
  if (origem) {
    aba = await chrome.tabs.duplicate(origem.id);
    await esperarCarregar(aba.id);
  } else {
    aba = await chrome.tabs.create({ url: ADM_LISTA, active: true }); // sem ADM aberto: abre um novo (pode pedir login)
    await esperarCarregar(aba.id);
  }
  await chrome.storage.local.set({ abaBuscaId: aba.id });
  await marcarAbaDaBusca(aba.id);
  return { aba: await chrome.tabs.get(aba.id), nova: true };
}

chrome.tabs.onRemoved.addListener(async (id) => {
  const { abaBuscaId } = await chrome.storage.local.get('abaBuscaId');
  if (abaBuscaId === id) await chrome.storage.local.remove('abaBuscaId');
});

// Depois do "Buscar no ADM": se VOCÊ aplicar a pesquisa na aba do botão, a extensão aproveita para
// aprender a consulta rápida da data (sem precisar da janelinha). Só enquanto ela ainda não aprendeu.
async function aprenderNaAbaDoBotao(tabId, email) {
  const { admReceita } = await chrome.storage.local.get('admReceita');
  if (admReceita) return;
  for (let i = 0; i < 60; i++) { // até ~3 minutos
    await new Promise((r) => setTimeout(r, 3000));
    try {
      const [r] = await chrome.scripting.executeScript({
        target: { tabId }, func: (e) => (window.__fcAdmBusca && window.__fcAdmBusca.estado ? window.__fcAdmBusca.estado(e) : null), args: [email]
      });
      const st = r && r.result;
      if (!st || !st.noFiltro || !st.respondeu || st.carregando || !st.linhas || !st.linhas.length) continue;
      const ap = await aprenderReceita(tabId, email, st.linhas);
      if (ap.ok) return;
    } catch (_) {
      if (!(await chrome.tabs.get(tabId).catch(() => null))) return; // aba fechada
    }
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, responder) => {
  if (msg?.tipo !== 'abrirAdm' || !msg.email) return;
  (async () => {
    try {
      const { aba } = await abaDaBusca();
      await chrome.windows.update(aba.windowId, { focused: true });
      const naLista = aba.url && new URL(aba.url).pathname === '/cliente/lista';
      if (naLista) {
        await chrome.tabs.update(aba.id, { active: true });
      } else {
        await chrome.tabs.update(aba.id, { active: true, url: ADM_LISTA });
        await new Promise((r) => setTimeout(r, 300));
        await esperarCarregar(aba.id);
      }
      await entregarEmail(aba.id, msg.email);
      responder({ ok: true });
      marcarAbaDaBusca(aba.id).catch(() => {}); // reforça a marca (a página já está carregada aqui)
      aprenderNaAbaDoBotao(aba.id, msg.email).catch(() => {});
    } catch (e) {
      console.warn('[Buscar no ADM]', e);
      responder({ ok: false, erro: String(e) });
    }
  })();
  return true;
});

// ================= Verificação de atualização (GitHub) =================
// O repositório fica no arquivo repo.txt (formato: usuario/repositorio)

async function lerRepo() {
  try {
    const t = (await (await fetch(chrome.runtime.getURL('repo.txt'))).text()).trim();
    return /^[\w.-]+\/[\w.-]+$/.test(t) && !t.startsWith('SEU-USUARIO/') ? t : null;
  } catch (e) {
    return null;
  }
}

function versaoMaior(a, b) {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0, y = pb[i] || 0;
    if (x !== y) return x > y;
  }
  return false;
}

async function verificarAtualizacao() {
  const atual = chrome.runtime.getManifest().version;
  const repo = await lerRepo();
  const estado = { verificadoEm: Date.now(), atual, repo, remota: null, erro: null, temNova: false };
  if (!repo) {
    estado.erro = 'Repositório não configurado no arquivo repo.txt';
  } else {
    try {
      const r = await fetch(`https://raw.githubusercontent.com/${repo}/main/manifest.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!r.ok) throw new Error('GitHub respondeu ' + r.status);
      estado.remota = (await r.json()).version;
      estado.temNova = versaoMaior(estado.remota, atual);
    } catch (e) {
      estado.erro = 'Não consegui consultar o GitHub (' + e.message + ')';
    }
  }
  await chrome.storage.local.set({ atualizacao: estado });
  await chrome.action.setBadgeText({ text: estado.temNova ? 'NOVO' : '' });
  if (estado.temNova) await chrome.action.setBadgeBackgroundColor({ color: '#8b24a0' });
  return estado;
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create('verificarAtualizacao', { periodInMinutes: 180 });
  verificarAtualizacao();
});
chrome.runtime.onStartup.addListener(verificarAtualizacao);
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'verificarAtualizacao') verificarAtualizacao(); });
chrome.runtime.onMessage.addListener((msg, _s, responder) => {
  if (msg?.tipo !== 'verificarAtualizacao') return;
  verificarAtualizacao().then(responder);
  return true;
});

// ================= AVISOS (relógio do computador) =================
const URLS_AVISOS = ['https://*.freshchat.com/*', 'https://*.myfreshworks.com/*', 'https://adm.nextfit.com.br/*'];
const JANELA_MIN = 3; // se o Chrome "acordar" atrasado, ainda dispara até 3 min depois do horário
const dois = (n) => String(n).padStart(2, '0');

function garantirRelogio() {
  chrome.alarms.get('relogioAvisos', (a) => {
    if (!a) chrome.alarms.create('relogioAvisos', { periodInMinutes: 1, when: Date.now() + 1000 });
  });
}
garantirRelogio();
chrome.runtime.onStartup.addListener(garantirRelogio);
chrome.runtime.onInstalled.addListener(garantirRelogio);

async function enviarParaAbas(msg) {
  const abas = await chrome.tabs.query({ url: URLS_AVISOS });
  let mostradas = 0;
  for (const aba of abas) {
    try {
      await chrome.tabs.sendMessage(aba.id, msg, { frameId: 0 });
      mostradas++;
    } catch (e) {
      // aba aberta antes da extensão ser carregada: coloca o script e tenta de novo
      try {
        await chrome.scripting.executeScript({ target: { tabId: aba.id }, files: ['avisos.js'] });
        await chrome.tabs.sendMessage(aba.id, msg, { frameId: 0 });
        mostradas++;
      } catch (e2) { /* aba sem acesso (ex.: carregando): ignora */ }
    }
  }
  return mostradas;
}

async function dispararAviso(aviso, horaTexto) {
  const abas = await enviarParaAbas({ tipo: 'mostrarAviso', aviso, hora: horaTexto });
  if (aviso.notificacao !== false) {
    chrome.notifications.create('aviso-' + aviso.id + '-' + Date.now(), {
      type: 'basic',
      iconUrl: 'icon128.png',
      title: '⏰ ' + (aviso.nome || 'Aviso'),
      message: aviso.mensagem || ('Aviso das ' + (horaTexto || aviso.hora)),
      priority: 2,
      requireInteraction: true
    });
  }
  return abas;
}

async function checarAvisos() {
  const { avisos = [] } = await chrome.storage.sync.get('avisos');
  if (!avisos.length) return;
  const agora = new Date();
  const hoje = agora.getFullYear() + '-' + dois(agora.getMonth() + 1) + '-' + dois(agora.getDate());
  const { avisosDisparados = {} } = await chrome.storage.local.get('avisosDisparados');
  let mudou = false;
  for (const a of avisos) {
    if (a.ativo === false || !/^\d{2}:\d{2}$/.test(a.hora || '')) continue;
    if (!(a.dias || []).includes(agora.getDay())) continue;
    const [h, m] = a.hora.split(':').map(Number);
    const alvo = new Date(agora);
    alvo.setHours(h, m, 0, 0);
    const atraso = agora - alvo;
    if (atraso < 0 || atraso > JANELA_MIN * 60000) continue;
    const chave = hoje + ' ' + a.hora;
    if (avisosDisparados[a.id] === chave) continue; // já disparou hoje neste horário
    avisosDisparados[a.id] = chave;
    mudou = true;
    await dispararAviso(a, a.hora);
  }
  if (mudou) await chrome.storage.local.set({ avisosDisparados });
}

chrome.alarms.onAlarm.addListener((al) => { if (al.name === 'relogioAvisos') checarAvisos(); });

chrome.runtime.onMessage.addListener((msg, _s, responder) => {
  if (msg?.tipo === 'testarAviso' && msg.aviso) {
    const d = new Date();
    dispararAviso(msg.aviso, dois(d.getHours()) + ':' + dois(d.getMinutes())).then((abas) => responder({ abas }));
    return true;
  }
  if (msg?.tipo === 'fecharAviso') {
    enviarParaAbas({ tipo: 'fecharAviso', id: msg.id }).then(() => responder({ ok: true }));
    return true;
  }
});


// ================= Data de início do cliente ("Desde" no ADM) =================
const VALIDADE_DESDE = 12 * 60 * 60 * 1000; // guarda o resultado por 12 h
let filaDesde = Promise.resolve();
const emAndamento = new Map();

// Abre a consulta numa JANELA PEQUENA no canto da tela (visível, sem roubar o foco).
// Precisa estar visível: com a aba escondida, o ADM não termina de montar a tela.
// Se você já tem o ADM aberto e logado, a janela é uma CÓPIA dessa aba (a cópia leva o login junto).
async function abrirAbaDeConsulta() {
  const janelaAtual = await chrome.windows.getLastFocused({ windowTypes: ['normal'] }).catch(() => null);
  const ativaAntes = janelaAtual ? (await chrome.tabs.query({ active: true, windowId: janelaAtual.id }))[0] : null;
  const L = 760, A = 520;
  const pos = janelaAtual && janelaAtual.width
    ? { left: Math.max(0, janelaAtual.left + janelaAtual.width - L - 20), top: Math.max(0, janelaAtual.top + janelaAtual.height - A - 20) }
    : {};
  // tenta abrir no canto; se o Chrome recusar a posição (tela pequena), abre onde ele quiser
  const criarJanela = async (base) => {
    try {
      return await chrome.windows.create({ ...base, type: 'popup', focused: false, width: L, height: A, ...pos });
    } catch (e) {
      try { return await chrome.windows.create({ ...base, type: 'popup', focused: false, width: L, height: A }); }
      catch (e2) { return await chrome.windows.create({ ...base, type: 'popup', focused: false }); }
    }
  };
  const { abaBuscaId: idDoBotao } = await chrome.storage.local.get('abaBuscaId');
  const admAbertas = (await chrome.tabs.query({ url: 'https://adm.nextfit.com.br/*', windowType: 'normal' }))
    .filter((a) => !abasDeConsulta.has(a.id) && !/\/login/.test(a.url || ''))
    .sort((x, y) => (x.id === idDoBotao) - (y.id === idDoBotao)); // a aba do botão por último
  const origem = admAbertas.find((a) => (a.url || '').includes('/cliente')) || admAbertas[0];
  let aba;
  if (origem) {
    aba = await chrome.tabs.duplicate(origem.id); // a cópia leva o login junto
    abaEmUso = aba;
    abasDeConsulta.add(aba.id);
    await criarJanela({ tabId: aba.id });
    if (ativaAntes) await chrome.tabs.update(ativaAntes.id, { active: true }).catch(() => {});
    if (janelaAtual) await chrome.windows.update(janelaAtual.id, { focused: true }).catch(() => {});
    // se a sua aba já estava na lista de clientes, a cópia já serve; senão vai direto para a lista
    // (sem esperar a cópia carregar: o login já foi copiado junto)
    let naLista = false;
    try { const u = new URL(origem.url); naLista = u.pathname.replace(/\/$/, '') === '/cliente/lista' && !u.search && !u.hash.includes('?'); } catch (_) {}
    if (!naLista) {
      await chrome.tabs.update(aba.id, { url: ADM_LISTA });
      await new Promise((r) => setTimeout(r, 150));
    }
  } else {
    const jan = await criarJanela({ url: 'about:blank' });
    aba = jan.tabs[0];
    abaEmUso = aba;
    abasDeConsulta.add(aba.id);
    if (janelaAtual) await chrome.windows.update(janelaAtual.id, { focused: true }).catch(() => {});
    await new Promise((r) => setTimeout(r, 300));
    await chrome.tabs.update(aba.id, { url: ADM_LISTA });
    await new Promise((r) => setTimeout(r, 300));
  }
  return { aba, duplicada: !!origem };
}

const paginaTrocou = (e) => /Frame with ID|was removed|showing error page|No frame|Cannot access|tab was closed|navigat/i.test(String((e && e.message) || e));

// Roda uma função na aba do ADM; se a página recarregar no meio, espera carregar e tenta de novo
async function rodarNaAba(tabId, func, args, repetirSeTrocar) {
  for (let i = 0; i < 5; i++) {
    try {
      await esperarCarregar(tabId);
      await chrome.scripting.executeScript({ target: { tabId }, files: ['adm-busca.js'] });
      const [r] = await chrome.scripting.executeScript({ target: { tabId }, func, args });
      return r ? r.result : null;
    } catch (e) {
      if (!repetirSeTrocar || !paginaTrocou(e)) throw e;
      await new Promise((r) => setTimeout(r, 800));
    }
  }
  throw new Error('a página do ADM recarregou várias vezes seguidas');
}

let abaEmUso = null; // aba de consulta aberta agora (para fechar mesmo se der erro no meio)

// ================= Consulta RÁPIDA (direto nos dados do ADM, sem abrir janela) =================
// Na primeira consulta pela tela, a extensão anota qual pedido do ADM trouxe a lista de clientes
// ("receita"). Daí em diante pede esses dados direto, de dentro de uma aba do ADM já aberta e logada,
// sem mexer na tela dela. Se algo mudar no ADM, volta sozinha para o jeito antigo e reaprende.

// Roda na página do ADM (mundo da página). Monta a receita a partir do que o ADM pediu.
function fcAprenderReceita(email, linhas) {
  const em = email.trim().toLowerCase();
  const pegar = (o, c) => c.reduce((a, k) => (a == null ? a : a[k]), o);
  const andar = (o, cam, f, prof) => {
    if (prof > 8 || o == null) return;
    if (typeof o !== 'object') return f(o, cam);
    for (const k of Object.keys(o)) andar(o[k], cam.concat(Array.isArray(o) ? Number(k) : k), f, (prof || 0) + 1);
  };
  const dois = (n) => String(n).padStart(2, '0');
  const formas = (v) => {
    const r = {};
    if (typeof v === 'string') {
      let m = v.match(/^(\d{2}\/\d{2}\/\d{4})/); if (m) r.texto = m[1];
      m = v.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) r.iso = m[3] + '/' + m[2] + '/' + m[1];
      if (m && /T\d/.test(v)) { const d = new Date(v); if (!isNaN(d)) r.local = dois(d.getDate()) + '/' + dois(d.getMonth() + 1) + '/' + d.getFullYear(); }
    } else if (typeof v === 'number' && v > 1e11 && v < 1e13) {
      const d = new Date(v); r.local = dois(d.getDate()) + '/' + dois(d.getMonth() + 1) + '/' + d.getFullYear();
    }
    return r;
  };
  const trocar = (s, alvo, marca) => {
    if (s == null) return s;
    const baixo = s.toLowerCase(), a = alvo.toLowerCase();
    let out = '', i = 0, j;
    while ((j = baixo.indexOf(a, i)) >= 0) { out += s.slice(i, j) + marca; i = j + a.length; }
    return out + s.slice(i);
  };
  const datas = linhas.map((l) => l.desde);
  const reg = (window.__fcRede || []).slice().reverse();
  for (const e of reg) {
    if (e.status < 200 || e.status >= 300 || !e.t) continue;
    let urlDec = e.url; try { urlDec = decodeURIComponent(e.url); } catch (_) {}
    if (!urlDec.toLowerCase().includes(em) && !(e.body || '').toLowerCase().includes(em)) continue;
    let json; try { json = JSON.parse(e.t); } catch (_) { continue; }
    const caminhosEmail = [];
    andar(json, [], (v, c) => { if (typeof v === 'string' && v.trim().toLowerCase() === em) caminhosEmail.push(c); }, 0);
    for (const ce of caminhosEmail) {
      const idxs = ce.map((k, i) => (typeof k === 'number' ? i : -1)).filter((i) => i >= 0);
      for (const iArr of idxs) {
        const registro = pegar(json, ce.slice(0, iArr + 1));
        let caminhoData = null, modo = null;
        andar(registro, [], (v, c) => {
          if (caminhoData) return;
          const f = formas(v);
          for (const m of ['texto', 'iso', 'local']) if (f[m] && datas.includes(f[m])) { caminhoData = c; modo = m; return; }
        }, 0);
        if (!caminhoData) continue;
        const desde = formas(pegar(registro, caminhoData))[modo];
        const linha = linhas.find((l) => l.desde === desde) || {};
        let caminhoCod = null, caminhoEmp = null;
        andar(registro, [], (v, c) => {
          const s = String(v).trim();
          if (!caminhoCod && linha.codigo && s === String(linha.codigo).trim()) caminhoCod = c;
          if (!caminhoEmp && linha.empresa && s.toLowerCase() === String(linha.empresa).trim().toLowerCase()) caminhoEmp = c;
        }, 0);
        // de onde vem o login (token) de cada cabeçalho, para usar sempre o atual
        const fontes = {};
        for (const [k, v] of Object.entries(e.headers || {})) {
          const tok = String(v).replace(/^bearer\s+/i, '');
          if (tok.length < 16) continue;
          for (const st of ['sessionStorage', 'localStorage']) {
            const s = window[st];
            for (let i = 0; i < s.length && !fontes[k]; i++) {
              const key = s.key(i), bruto = s.getItem(key) || '';
              if (bruto === tok) fontes[k] = { st, key, cam: null, prefixo: String(v).slice(0, String(v).length - tok.length) };
              else if (bruto.includes(tok)) {
                try {
                  let achou = null;
                  andar(JSON.parse(bruto), [], (x, c) => { if (!achou && x === tok) achou = c; }, 0);
                  if (achou) fontes[k] = { st, key, cam: achou, prefixo: String(v).slice(0, String(v).length - tok.length) };
                } catch (_) {}
              }
            }
          }
        }
        let url = trocar(e.url, encodeURIComponent(email), '__FC_EMAIL_ENC__');
        url = trocar(url, email, '__FC_EMAIL__');
        return {
          ok: true,
          receita: {
            method: e.method, url, body: trocar(e.body, email, '__FC_EMAIL__'), headers: e.headers || {}, cred: e.cred,
            fontes, lista: ce.slice(0, iArr), email: ce.slice(iArr + 1), data: caminhoData, modo, cod: caminhoCod, emp: caminhoEmp
          }
        };
      }
    }
  }
  return { ok: false, erro: 'não achei o pedido da lista entre ' + reg.length + ' respostas' };
}

// Roda na página do ADM (mundo da página). Consulta direto com a receita.
async function fcConsultaRapida(R, email) {
  const pegar = (o, c) => (c || []).reduce((a, k) => (a == null ? a : a[k]), o);
  const dois = (n) => String(n).padStart(2, '0');
  const formas = (v) => {
    const r = {};
    if (typeof v === 'string') {
      let m = v.match(/^(\d{2}\/\d{2}\/\d{4})/); if (m) r.texto = m[1];
      m = v.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) r.iso = m[3] + '/' + m[2] + '/' + m[1];
      if (m && /T\d/.test(v)) { const d = new Date(v); if (!isNaN(d)) r.local = dois(d.getDate()) + '/' + dois(d.getMonth() + 1) + '/' + d.getFullYear(); }
    } else if (typeof v === 'number' && v > 1e11 && v < 1e13) {
      const d = new Date(v); r.local = dois(d.getDate()) + '/' + dois(d.getMonth() + 1) + '/' + d.getFullYear();
    }
    return r;
  };
  if (/\/login/.test(location.pathname)) return { ok: false, erro: 'login' };
  const preencher = (s) => (s == null ? s : s.split('__FC_EMAIL_ENC__').join(encodeURIComponent(email)).split('__FC_EMAIL__').join(email));
  const headers = { ...R.headers };
  for (const [k, f] of Object.entries(R.fontes || {})) {
    try {
      const bruto = window[f.st].getItem(f.key);
      if (bruto == null) return { ok: false, erro: 'login' };
      const v = f.cam ? pegar(JSON.parse(bruto), f.cam) : bruto;
      if (typeof v === 'string' && v) headers[k] = f.prefixo + v;
    } catch (_) {}
  }
  // Filtros que a lista do ADM manda por padrão (ex.: só algumas situações) escondem clientes novos,
  // em implantação, inativos... Se a pesquisa pelo email vier vazia, tenta de novo SEM esses filtros.
  const FILTRO = /situa|status|ativ|arquiv|exclu|cancel|bloque|suspen|etapa|fase/i;
  const temEmail = (v) => /__FC_EMAIL/.test(typeof v === 'string' ? v : JSON.stringify(v));
  const semFiltros = () => {
    const removidos = [];
    let url = R.url, body = R.body;
    try {
      const u = new URL(R.url.split('__FC_EMAIL_ENC__').join('FCEMAILENC').split('__FC_EMAIL__').join('FCEMAIL'));
      for (const k of [...new Set([...u.searchParams.keys()])]) {
        if (FILTRO.test(k) && !u.searchParams.getAll(k).some((v) => /FCEMAIL/.test(v))) { u.searchParams.delete(k); removidos.push(k); }
      }
      url = u.href.split('FCEMAILENC').join('__FC_EMAIL_ENC__').split('FCEMAIL').join('__FC_EMAIL__');
    } catch (_) {}
    if (body) {
      try {
        const o = JSON.parse(body);
        const limpar = (x, cam) => {
          if (!x || typeof x !== 'object') return;
          for (const k of Object.keys(x)) {
            if (!Array.isArray(x) && FILTRO.test(k) && !temEmail(x[k])) { delete x[k]; removidos.push(cam + k); }
            else limpar(x[k], cam + k + '.');
          }
        };
        limpar(o, '');
        body = JSON.stringify(o);
      } catch (_) {
        try {
          const f = new URLSearchParams(body);
          for (const k of [...new Set([...f.keys()])]) if (FILTRO.test(k) && !f.getAll(k).some(temEmail)) { f.delete(k); removidos.push(k); }
          body = f.toString().split('__FC_EMAIL_ENC__').join('__FC_EMAIL_ENC__');
        } catch (_) {}
      }
    }
    return removidos.length ? { url, body, removidos } : null;
  };
  const em = email.trim().toLowerCase();
  const converter = (x) => ({
    codigo: R.cod ? String(pegar(x, R.cod) ?? '') : '',
    empresa: R.emp ? String(pegar(x, R.emp) ?? '') : '',
    desde: formas(pegar(x, R.data))[R.modo] || ''
  });
  const tentar = async (url, body) => {
    const ctrl = new AbortController();
    const tempo = setTimeout(() => ctrl.abort(), 12000);
    try {
      const r = await fetch(preencher(url), {
        method: R.method, headers, credentials: R.cred || 'same-origin', signal: ctrl.signal,
        body: R.method === 'GET' || R.method === 'HEAD' ? undefined : preencher(body)
      });
      if (!r.ok) return { ok: false, erro: 'api-' + r.status };
      const json = await r.json();
      const lista = R.lista.length ? pegar(json, R.lista) : json;
      if (!Array.isArray(lista)) return { ok: false, erro: 'api-formato' };
      let linhas = lista.filter((x) => String(pegar(x, R.email) || '').trim().toLowerCase() === em).map(converter).filter((l) => l.desde);
      // o email pode estar em outro campo (email da unidade, do responsável...): se a pesquisa
      // pelo email devolveu poucos clientes e nenhum bate no campo de sempre, usa o que veio (igual à tela)
      let outroCampo = false;
      if (!linhas.length && lista.length && lista.length <= 10) {
        const achados = lista.filter((x) => JSON.stringify(x).toLowerCase().includes(em));
        linhas = achados.map(converter).filter((l) => l.desde); // só quem tem esse email em algum campo
        outroCampo = linhas.length > 0;
      }
      return { ok: true, linhas, rapida: true, brutos: lista.length, outroCampo };
    } catch (e) {
      return { ok: false, erro: 'api-' + String(e.name || e) };
    } finally { clearTimeout(tempo); }
  };
  const tentativas = [];
  let res = await tentar(R.url, R.body);
  tentativas.push({ filtros: 'padrão', brutos: res.brutos, erro: res.erro });
  if (res.ok && !res.linhas.length) {
    const v = semFiltros();
    if (v) {
      const r2 = await tentar(v.url, v.body);
      tentativas.push({ filtros: 'sem ' + v.removidos.join(', '), brutos: r2.brutos, erro: r2.erro });
      if (r2.ok && r2.linhas.length) res = { ...r2, semFiltroPadrao: v.removidos };
    }
  }
  return { ...res, tentativas };
}

async function rodarNaPagina(tabId, func, args) {
  const [r] = await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func, args });
  return r ? r.result : null;
}

// Tenta a consulta rápida numa aba do ADM já aberta e logada (sem mexer na tela dela).
async function consultaRapida(email) {
  const { admReceita } = await chrome.storage.local.get('admReceita');
  if (!admReceita) return null;
  const abas = (await chrome.tabs.query({ url: 'https://adm.nextfit.com.br/*' }))
    .filter((a) => !abasDeConsulta.has(a.id) && a.status === 'complete' && !/\/login/.test(a.url || ''));
  for (const a of abas.slice(0, 3)) {
    try {
      const r = await rodarNaPagina(a.id, fcConsultaRapida, [admReceita, email]);
      if (r && r.ok) return r;
      if (r && r.erro === 'api-formato') { await chrome.storage.local.remove('admReceita'); return null; }
    } catch (_) {}
  }
  return null;
}

// Depois de uma consulta pela tela que deu certo: aprende a receita e confere se ela dá o mesmo resultado.
async function aprenderReceita(tabId, email, linhas) {
  try {
    const a = await rodarNaPagina(tabId, fcAprenderReceita, [email, linhas]);
    if (!a || !a.ok) return { ok: false, erro: a && a.erro };
    const teste = await rodarNaPagina(tabId, fcConsultaRapida, [a.receita, email]);
    const igual = teste && teste.ok && teste.linhas.length === linhas.length &&
      teste.linhas.every((l) => linhas.some((x) => x.desde === l.desde));
    if (!igual) return { ok: false, erro: 'conferência falhou', teste };
    await chrome.storage.local.set({ admReceita: a.receita });
    return { ok: true };
  } catch (e) {
    return { ok: false, erro: String(e.message || e) };
  }
}

// Confere as linhas lidas da tela com os dados que o ADM mandou (gravados pelo adm-rede.js):
// a "Pesquisa geral" pode trazer clientes parecidos; só ficam os que têm ESSE email no cadastro.
function fcConferirLinhas(email, linhas) {
  const reg = window.__fcRede || [];
  const em = email.trim().toLowerCase();
  const arrays = (o, out) => {
    if (Array.isArray(o)) { if (o.some((x) => x && typeof x === 'object')) out.push(o); o.forEach((x) => arrays(x, out)); }
    else if (o && typeof o === 'object') Object.values(o).forEach((v) => arrays(v, out));
    return out;
  };
  for (let i = reg.length - 1; i >= 0; i--) {
    const e = reg[i];
    let u = e.url; try { u = decodeURIComponent(u); } catch (_) {}
    if (!e.t || !(u + ' ' + (e.body || '')).toLowerCase().includes(em)) continue;
    let j; try { j = JSON.parse(e.t); } catch (_) { continue; }
    const itens = arrays(j, []).flat().filter((x) => x && typeof x === 'object');
    if (!itens.length) continue; // ex.: só a contagem
    if (!itens.some((x) => /@/.test(JSON.stringify(x)))) return { conferido: false, linhas }; // a lista não traz emails: não dá para conferir
    const comEmail = itens.map((x) => JSON.stringify(x)).filter((t) => t.toLowerCase().includes(em));
    const ok = linhas.filter((l) => {
      const cod = String(l.codigo || '').replace(/\D/g, '');
      if (!cod) return comEmail.length > 0;
      const re = new RegExp('(^|\\D)' + cod + '(\\D|$)');
      return comEmail.some((t) => re.test(t));
    });
    return { conferido: true, linhas: ok, descartados: linhas.length - ok.length };
  }
  return { conferido: false, linhas };
}

async function executarConsultaDesde(email) {
  let aba = null, duplicada = false;
  abaEmUso = null;
  try {
    ({ aba, duplicada } = await abrirAbaDeConsulta());
    await esperarCarregar(aba.id);
    const atual = await chrome.tabs.get(aba.id);
    if (!/^https:\/\/adm\.nextfit\.com\.br\//.test(atual.url || '') || /\/login/.test(atual.url || '')) {
      return { ok: false, erro: 'login', detalhe: duplicada ? 'o ADM pediu login até na cópia da sua aba' : 'nenhuma aba do ADM aberta e logada', url: atual.url };
    }
    // marca SÓ esta janelinha de consulta para observar os dados do ADM (e liga o observador já nesta página)
    try {
      await chrome.scripting.executeScript({ target: { tabId: aba.id }, world: 'MAIN', func: fcMarcar, args: [['Consulta', 'Gravar']] });
      await chrome.scripting.executeScript({ target: { tabId: aba.id }, world: 'MAIN', files: ['adm-rede.js'] });
    } catch (_) {}
    // etapa 1 (colar + aplicar) e etapa 2 (ler), aguentando o ADM recarregar a página no meio
    let res = null;
    for (let rodada = 0; rodada < 3; rodada++) {
      let r1;
      try {
        r1 = await rodarNaAba(aba.id, (e) => window.__fcAdmBusca.aplicarBusca(e), [email], false);
      } catch (e) {
        if (!paginaTrocou(e)) throw e;
        r1 = { ok: true, aplicado: true }; // a página recarregou ao aplicar: normal
      }
      if (!r1 || !r1.ok) { res = r1 || { ok: false, erro: 'sem resposta' }; break; }
      await new Promise((r) => setTimeout(r, 400));
      res = await rodarNaAba(aba.id, (e) => window.__fcAdmBusca.lerResultado(e), [email], true);
      if (!res || res.erro !== 'filtro-perdido') break;
    }
    res = res || { ok: false, erro: 'sem resposta' };
    if (!res.ok) { res.url = atual.url; res.duplicada = duplicada; }
    else if (res.linhas && res.linhas.length) {
      try {
        const c = await rodarNaPagina(aba.id, fcConferirLinhas, [email, res.linhas]);
        if (c && c.conferido && c.descartados) { res.linhas = c.linhas; res.descartados = c.descartados; }
      } catch (_) {}
    }
    if (res.ok && res.linhas && res.linhas.length) {
      const ap = await aprenderReceita(aba.id, email, res.linhas);
      if (!ap.ok) console.warn('[Configurador Next Fit] não deu para ativar a consulta rápida:', ap);
    }
    return res;
  } catch (e) {
    return { ok: false, erro: String(e.message || e) };
  } finally {
    const fechar = aba || abaEmUso;
    abaEmUso = null;
    if (fechar) {
      abasDeConsulta.delete(fechar.id);
      chrome.tabs.remove(fechar.id).catch(() => {});
    }
  }
}

async function consultarDesde(email, forcar) {
  const chave = email.toLowerCase();
  const { desdeCache = {} } = await chrome.storage.local.get('desdeCache');
  const c = desdeCache[chave];
  const validade = c && c.res && (c.res.linhas || []).length ? VALIDADE_DESDE : 2 * 60 * 1000; // "não encontrado": só 2 min
  if (!forcar && c && Date.now() - c.ts < validade) return { ...c.res, doCache: true };
  if (emAndamento.has(chave)) return emAndamento.get(chave);
  // 1º tenta a consulta rápida; se não der (ou não achar ninguém), confirma pela tela.
  // As consultas pela tela vão uma por vez (cada uma usa sua própria janela).
  const comLimite = () => Promise.race([
    executarConsultaDesde(email),
    new Promise((r) => setTimeout(() => r({ ok: false, erro: 'tempo esgotado: o ADM demorou demais para responder' }), 50000))
  ]).finally(() => {
    // se estourou o tempo, fecha a janelinha que ficou aberta
    for (const id of abasDeConsulta) chrome.tabs.remove(id).catch(() => {});
    abasDeConsulta.clear();
  });
  const pelaTela = () => (filaDesde = filaDesde.then(comLimite));
  const p = consultaRapida(email).catch(() => null)
    // só aceita a consulta rápida quando ela ACHA o cliente; se vier vazia, confirma pela tela
    .then((r) => (r && r.ok && r.linhas.length ? r : pelaTela().then((t) => ({ ...t, diagRapida: r ? { brutos: r.brutos, tentativas: r.tentativas, erro: r.erro } : 'sem receita' }))))
    .then(async (res) => {
    if (res.ok) {
      const { desdeCache: atual = {} } = await chrome.storage.local.get('desdeCache');
      atual[chave] = { ts: Date.now(), res };
      // limpa entradas velhas
      for (const k of Object.keys(atual)) if (Date.now() - atual[k].ts > VALIDADE_DESDE) delete atual[k];
      await chrome.storage.local.set({ desdeCache: atual });
    }
    return res;
  }).finally(() => emAndamento.delete(chave));
  emAndamento.set(chave, p);
  return p;
}

chrome.runtime.onMessage.addListener((msg, _s, responder) => {
  if (msg?.tipo !== 'consultarDesde' || !msg.email) return;
  consultarDesde(msg.email, !!msg.forcar).then(responder, (e) => responder({ ok: false, erro: String(e) }));
  return true;
});
