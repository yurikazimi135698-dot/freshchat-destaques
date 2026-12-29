const ADM_LISTA = 'https://adm.nextfit.com.br/cliente/lista';

chrome.runtime.onMessage.addListener((msg, _sender, responder) => {
  if (msg?.tipo !== 'abrirAdm' || !msg.email) return;
  (async () => {
    // Guarda a busca pendente; o script do ADM lê e executa
    await chrome.storage.local.set({ admBusca: { email: msg.email, ts: Date.now() } });

    const abas = await chrome.tabs.query({ url: 'https://adm.nextfit.com.br/*' });
    if (abas.length) {
      const aba = abas.find((a) => a.url && a.url.includes('/cliente/lista')) || abas[0];
      const jaNaLista = aba.url && aba.url.includes('/cliente/lista');
      await chrome.windows.update(aba.windowId, { focused: true });
      if (jaNaLista) {
        await chrome.tabs.update(aba.id, { active: true });
        // Garante o script na aba (ela pode ter sido aberta antes da extensão ser instalada/recarregada)
        try {
          await chrome.scripting.executeScript({ target: { tabId: aba.id }, files: ['adm-busca.js'] });
        } catch (e) {
          // se não deu para injetar, recarrega a página da lista
          await chrome.tabs.update(aba.id, { url: ADM_LISTA });
        }
      } else {
        await chrome.tabs.update(aba.id, { active: true, url: ADM_LISTA });
      }
    } else {
      await chrome.tabs.create({ url: ADM_LISTA, active: true });
    }
    responder({ ok: true });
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
