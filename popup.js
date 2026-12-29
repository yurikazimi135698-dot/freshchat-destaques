const REGRA_NOVA = () => ({
  id: 'r' + Date.now(), nome: 'Nova regra', ativa: true, texto: '', modoTexto: 'palavra', minutos: '',
  filtro: '', cor: '#ff8c00', piscar: false
});
const REGRAS_PADRAO = [{
  id: 'r1', nome: 'LIGA 20', ativa: true, texto: 'LIGA 20', modoTexto: 'palavra', minutos: 20,
  filtro: 'Maior tempo de espera; Caixa prioritária', cor: '#d00000', piscar: true
}];

let regras = [];
const box = document.getElementById('regras');
const tpl = document.getElementById('tpl');

function lerTela() {
  regras = [...box.children].map((el, i) => ({
    id: regras[i]?.id || 'r' + Date.now() + i,
    ativa: el.querySelector('.f-ativa').checked,
    nome: el.querySelector('.f-nome').value.trim() || 'Regra ' + (i + 1),
    texto: el.querySelector('.f-texto').value.trim(),
    modoTexto: el.querySelector('.f-modo').value,
    minutos: el.querySelector('.f-minutos').value === '' ? '' : Number(el.querySelector('.f-minutos').value),
    filtro: el.querySelector('.f-filtro').value.trim(),
    cor: el.querySelector('.f-cor').value,
    piscar: el.querySelector('.f-piscar').checked
  }));
}

function desenhar() {
  box.innerHTML = '';
  regras.forEach((r, i) => {
    const el = tpl.content.firstElementChild.cloneNode(true);
    el.style.setProperty('--cor', r.cor);
    el.querySelector('.f-ativa').checked = r.ativa;
    el.querySelector('.f-nome').value = r.nome;
    el.querySelector('.f-texto').value = r.texto ?? '';
    el.querySelector('.f-modo').value = r.modoTexto || 'palavra';
    el.querySelector('.f-minutos').value = r.minutos ?? '';
    el.querySelector('.f-filtro').value = r.filtro ?? '';
    el.querySelector('.f-cor').value = r.cor || '#d00000';
    el.querySelector('.f-piscar').checked = !!r.piscar;
    el.querySelector('.f-cor').addEventListener('input', (e) => el.style.setProperty('--cor', e.target.value));
    el.querySelector('.up').onclick = () => mover(i, -1);
    el.querySelector('.down').onclick = () => mover(i, 1);
    el.querySelector('.del').onclick = () => { lerTela(); regras.splice(i, 1); desenhar(); };
    box.appendChild(el);
  });
}

function mover(i, d) {
  lerTela();
  const j = i + d;
  if (j < 0 || j >= regras.length) return;
  [regras[i], regras[j]] = [regras[j], regras[i]];
  desenhar();
}

chrome.storage.sync.get(null, (cfg) => {
  document.getElementById('ativo').checked = cfg.ativo !== false;
  document.getElementById('mostrarSelo').checked = cfg.mostrarSelo !== false;
  document.getElementById('debug').checked = !!cfg.debug;
  regras = Array.isArray(cfg.regras) ? cfg.regras : REGRAS_PADRAO;
  desenhar();
});

document.getElementById('add').onclick = () => { lerTela(); regras.push(REGRA_NOVA()); desenhar(); };

document.getElementById('salvar').onclick = () => {
  lerTela();
  const semCondicao = regras.filter((r) => !r.texto && r.minutos === '');
  chrome.storage.sync.set({
    ativo: document.getElementById('ativo').checked,
    mostrarSelo: document.getElementById('mostrarSelo').checked,
    debug: document.getElementById('debug').checked,
    regras
  }, () => {
    const ok = document.getElementById('ok');
    ok.style.color = semCondicao.length ? '#b26b00' : '#1a7f37';
    ok.textContent = semCondicao.length
      ? 'Salvo. Atenção: "' + semCondicao.map((r) => r.nome).join('", "') + '" não tem texto nem minutos e não vai disparar.'
      : 'Salvo!';
    setTimeout(() => (ok.textContent = ''), 4000);
  });
};

// ---------- Versão ----------
document.getElementById('versao').textContent = 'v' + chrome.runtime.getManifest().version;

// ---------- Exportar / Importar ----------
const CHAVES = ['ativo', 'mostrarSelo', 'debug', 'regras'];

function avisar(txt, cor) {
  const ok = document.getElementById('ok');
  ok.style.color = cor || '#1a7f37';
  ok.textContent = txt;
  setTimeout(() => (ok.textContent = ''), 5000);
}

document.getElementById('exportar').onclick = () => {
  chrome.storage.sync.get(CHAVES, (cfg) => {
    if (!Array.isArray(cfg.regras)) cfg.regras = regras;
    const dados = {
      app: 'freshchat-destaques',
      versao: chrome.runtime.getManifest().version,
      exportadoEm: new Date().toISOString(),
      config: cfg
    };
    const blob = new Blob([JSON.stringify(dados, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const hoje = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = 'freshchat-destaques-config-' + hoje + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    avisar('Arquivo exportado (' + (cfg.regras || []).length + ' regras).');
  });
};

// No popup, o seletor de arquivo fecha a janela; por isso a importação abre em uma aba
document.getElementById('importar').onclick = () => {
  chrome.tabs.getCurrent((aba) => {
    if (aba) document.getElementById('arquivo').click();
    else chrome.tabs.create({ url: chrome.runtime.getURL('popup.html#importar') });
  });
};
if (location.hash === '#importar') {
  avisar('Clique em "Importar configurações" para escolher o arquivo.', '#1f6feb');
}

function validarRegra(r, i) {
  if (!r || typeof r !== 'object') throw new Error('regra ' + (i + 1) + ' inválida');
  return {
    id: String(r.id || 'r' + Date.now() + i),
    nome: String(r.nome || 'Regra ' + (i + 1)),
    ativa: r.ativa !== false,
    texto: String(r.texto || ''),
    modoTexto: ['palavra', 'exato', 'contem'].includes(r.modoTexto) ? r.modoTexto : 'palavra',
    minutos: r.minutos === '' || r.minutos === null || r.minutos === undefined || isNaN(Number(r.minutos)) ? '' : Number(r.minutos),
    filtro: String(r.filtro || ''),
    cor: /^#[0-9a-f]{6}$/i.test(r.cor) ? r.cor : '#d00000',
    piscar: !!r.piscar
  };
}

document.getElementById('arquivo').onchange = async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    const dados = JSON.parse(await f.text());
    const cfg = dados.config || dados;
    if (!Array.isArray(cfg.regras)) throw new Error('o arquivo não tem regras');
    const novo = {
      ativo: cfg.ativo !== false,
      mostrarSelo: cfg.mostrarSelo !== false,
      debug: !!cfg.debug,
      regras: cfg.regras.map(validarRegra)
    };
    if (!confirm('Importar ' + novo.regras.length + ' regra(s)?\nIsso substitui as regras atuais.')) return;
    chrome.storage.sync.set(novo, () => {
      if (chrome.runtime.lastError) return avisar('Erro ao salvar: ' + chrome.runtime.lastError.message, '#b00');
      regras = novo.regras;
      document.getElementById('ativo').checked = novo.ativo;
      document.getElementById('mostrarSelo').checked = novo.mostrarSelo;
      document.getElementById('debug').checked = novo.debug;
      desenhar();
      avisar('Importado: ' + novo.regras.length + ' regra(s). Já está valendo no Freshchat.');
    });
  } catch (err) {
    avisar('Arquivo inválido: ' + err.message, '#b00');
  }
};

// ---------- Atualização ----------
function mostrarAtualizacao(e) {
  const box = document.getElementById('atualiza');
  if (!e) { box.style.display = 'none'; return; }
  box.style.display = 'block';
  const quando = e.verificadoEm ? new Date(e.verificadoEm).toLocaleString('pt-BR') : '-';
  if (e.temNova) {
    box.className = 'nova';
    box.innerHTML = '<b>Nova versão disponível: v' + e.remota + '</b> (você está na v' + e.atual + ')<br>' +
      '1. Na pasta da extensão, dê dois cliques em <b>atualizar.bat</b>.<br>' +
      '2. Quando ele terminar, clique em <b>Recarregar extensão</b> aqui embaixo.';
  } else if (e.erro) {
    box.className = 'erro';
    box.textContent = 'Verificação de atualização: ' + e.erro + '.';
  } else {
    box.className = 'ok';
    box.textContent = 'Você está na versão mais recente (v' + e.atual + '). Última verificação: ' + quando + '.';
  }
  const bts = document.createElement('div');
  bts.className = 'bts';
  const ver = document.createElement('button');
  ver.textContent = '🔄 Verificar agora';
  ver.onclick = () => {
    ver.textContent = 'Verificando...';
    chrome.runtime.sendMessage({ tipo: 'verificarAtualizacao' }, (r) => mostrarAtualizacao(r));
  };
  const rec = document.createElement('button');
  rec.textContent = '♻ Recarregar extensão';
  rec.className = e.temNova ? 'prim' : '';
  rec.title = 'Aplica os arquivos novos da pasta (depois de rodar o atualizar.bat)';
  rec.onclick = () => chrome.runtime.reload();
  bts.append(ver, rec);
  box.appendChild(bts);
}
chrome.storage.local.get('atualizacao', (r) => {
  if (r.atualizacao) mostrarAtualizacao(r.atualizacao);
  else chrome.runtime.sendMessage({ tipo: 'verificarAtualizacao' }, (x) => mostrarAtualizacao(x));
});
