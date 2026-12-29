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
// A extensão usa uma aba do ADM só dela, para não mexer na aba que você está usando.
// 1º clique: cria essa aba (copiando uma aba do ADM já logada, para entrar logada). Depois: reaproveita.
// Se você fechar essa aba, no próximo clique ela cria outra.
async function abaDaBusca() {
  const { abaBuscaId } = await chrome.storage.session.get('abaBuscaId');
  if (abaBuscaId) {
    try {
      const t = await chrome.tabs.get(abaBuscaId);
      if (t && /^https:\/\/adm\.nextfit\.com\.br\//.test(t.url || t.pendingUrl || '')) return { aba: t, nova: false };
    } catch (e) { /* aba foi fechada */ }
  }
  const admAbertas = (await chrome.tabs.query({ url: 'https://adm.nextfit.com.br/*' }))
    .filter((a) => !abasDeConsulta.has(a.id) && !/\/login/.test(a.url || ''));
  const origem = admAbertas.find((a) => (a.url || '').includes('/cliente')) || admAbertas[0];
  let aba;
  if (origem) {
    aba = await chrome.tabs.duplicate(origem.id); // a cópia leva o login junto
    await esperarCarregar(aba.id);
  } else {
    aba = await chrome.tabs.create({ url: ADM_LISTA, active: true }); // sem ADM aberto: abre um novo (pode pedir login)
  }
  await chrome.storage.session.set({ abaBuscaId: aba.id });
  return { aba: await chrome.tabs.get(aba.id), nova: true };
}

chrome.tabs.onRemoved.addListener(async (id) => {
  const { abaBuscaId } = await chrome.storage.session.get('abaBuscaId');
  if (abaBuscaId === id) await chrome.storage.session.remove('abaBuscaId');
});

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
  if (estado.temNova) await chrome.action.setBadgeBackgroundColor({ color: '#1a7f37' });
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
  const admAbertas = (await chrome.tabs.query({ url: 'https://adm.nextfit.com.br/*' }))
    .filter((a) => !abasDeConsulta.has(a.id) && !/\/login/.test(a.url || ''));
  const origem = admAbertas.find((a) => (a.url || '').includes('/cliente')) || admAbertas[0];
  let aba;
  if (origem) {
    aba = await chrome.tabs.duplicate(origem.id); // a cópia leva o login junto
    abaEmUso = aba;
    abasDeConsulta.add(aba.id);
    await criarJanela({ tabId: aba.id });
    if (ativaAntes) await chrome.tabs.update(ativaAntes.id, { active: true }).catch(() => {});
    if (janelaAtual) await chrome.windows.update(janelaAtual.id, { focused: true }).catch(() => {});
    await esperarCarregar(aba.id);
    await chrome.tabs.update(aba.id, { url: ADM_LISTA });
    await new Promise((r) => setTimeout(r, 400));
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
      await new Promise((r) => setTimeout(r, 1200));
      res = await rodarNaAba(aba.id, (e) => window.__fcAdmBusca.lerResultado(e), [email], true);
      if (!res || res.erro !== 'filtro-perdido') break;
    }
    res = res || { ok: false, erro: 'sem resposta' };
    if (!res.ok) { res.url = atual.url; res.duplicada = duplicada; }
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
  if (!forcar && c && Date.now() - c.ts < VALIDADE_DESDE) return { ...c.res, doCache: true };
  if (emAndamento.has(chave)) return emAndamento.get(chave);
  // uma consulta por vez (cada uma usa sua própria aba)
  const p = (filaDesde = filaDesde.then(() => executarConsultaDesde(email))).then(async (res) => {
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
