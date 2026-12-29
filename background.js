const ADM_LISTA = 'https://adm.nextfit.com.br/cliente/lista';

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

chrome.runtime.onMessage.addListener((msg, _sender, responder) => {
  if (msg?.tipo !== 'abrirAdm' || !msg.email) return;
  (async () => {
    try {
      const abas = await chrome.tabs.query({ url: 'https://adm.nextfit.com.br/*' });
      let aba = abas.find((a) => a.url && new URL(a.url).pathname === '/cliente/lista') ||
                abas.find((a) => a.url && a.url.includes('/cliente/lista')) || abas[0];
      if (aba) {
        await chrome.windows.update(aba.windowId, { focused: true });
        const naLista = aba.url && new URL(aba.url).pathname === '/cliente/lista';
        if (naLista) {
          await chrome.tabs.update(aba.id, { active: true });
        } else {
          // está em outra tela do ADM (ex.: popup/detalhe do cliente): volta para a lista
          await chrome.tabs.update(aba.id, { active: true, url: ADM_LISTA });
          await new Promise((r) => setTimeout(r, 300));
          await esperarCarregar(aba.id);
        }
      } else {
        aba = await chrome.tabs.create({ url: ADM_LISTA, active: true });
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
