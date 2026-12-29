// ===================== Padrões =====================
const REGRA_NOVA = () => ({
  id: 'r' + Date.now(), nome: 'Nova regra', ativa: true, texto: '', modoTexto: 'palavra', minutos: '',
  filtro: '', cor: '#ff8c00', piscar: false
});
const REGRAS_PADRAO = [{
  id: 'r1', nome: 'LIGA 20', ativa: true, texto: 'LIGA 20', modoTexto: 'palavra', minutos: 20,
  filtro: 'Maior tempo de espera; Caixa prioritária', cor: '#d00000', piscar: true
}];
const AVISO_NOVO = () => ({
  id: 'a' + Date.now(), nome: 'Novo aviso', ativo: true, hora: '17:30', dias: [1, 2, 3, 4, 5],
  cor: '#d00000', mensagem: '', notificacao: true
});

let regras = [];
let avisos = [];
const boxRegras = document.getElementById('regras');
const boxAvisos = document.getElementById('avisos');
const tplRegra = document.getElementById('tpl-regra');
const tplAviso = document.getElementById('tpl-aviso');

// ===================== Abas =====================
function abrirAba(nome) {
  document.querySelectorAll('.aba').forEach((b) => b.classList.toggle('ativa', b.dataset.aba === nome));
  document.querySelectorAll('.painel').forEach((p) => p.classList.toggle('ativo', p.id === 'painel-' + nome));
  // a aba Recursos é só informativa: sem Salvar/Exportar
  const soInfo = nome === 'recursos';
  ['salvar', 'ok'].forEach((id) => { const el = document.getElementById(id); if (el) el.style.display = soInfo ? 'none' : ''; });
  const bk = document.querySelector('.backup'); if (bk) bk.style.display = soInfo ? 'none' : '';
  try { localStorage.setItem('abaAtual', nome); } catch (e) { /* ignora */ }
}
document.querySelectorAll('.aba').forEach((b) => (b.onclick = () => abrirAba(b.dataset.aba)));
try {
  const salva = localStorage.getItem('abaAtual');
  if (salva) abrirAba(salva === 'destaques' ? 'conversas' : salva); // nome antigo da aba
} catch (e) { /* ignora */ }

// ===================== Conversas (cores por regra) =====================
function lerRegras() {
  regras = [...boxRegras.children].map((el, i) => ({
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

function desenharRegras() {
  boxRegras.innerHTML = '';
  regras.forEach((r, i) => {
    const el = tplRegra.content.firstElementChild.cloneNode(true);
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
    el.querySelector('.up').onclick = () => moverRegra(i, -1);
    el.querySelector('.down').onclick = () => moverRegra(i, 1);
    el.querySelector('.del').onclick = () => { lerRegras(); regras.splice(i, 1); desenharRegras(); };
    boxRegras.appendChild(el);
  });
}

function moverRegra(i, d) {
  lerRegras();
  const j = i + d;
  if (j < 0 || j >= regras.length) return;
  [regras[i], regras[j]] = [regras[j], regras[i]];
  desenharRegras();
}

document.getElementById('addRegra').onclick = () => { lerRegras(); regras.push(REGRA_NOVA()); desenharRegras(); };

// ===================== Avisos =====================
function lerAvisos() {
  avisos = [...boxAvisos.querySelectorAll('.cartao')].map((el, i) => ({
    id: avisos[i]?.id || 'a' + Date.now() + i,
    ativo: el.querySelector('.a-ativo').checked,
    nome: el.querySelector('.a-nome').value.trim() || 'Aviso ' + (i + 1),
    hora: el.querySelector('.a-hora').value || '00:00',
    dias: [...el.querySelectorAll('.dias input:checked')].map((c) => Number(c.value)),
    cor: el.querySelector('.a-cor').value,
    mensagem: el.querySelector('.a-msg').value.trim(),
    notificacao: el.querySelector('.a-notif').checked
  }));
}

function desenharAvisos() {
  boxAvisos.innerHTML = '';
  if (!avisos.length) {
    boxAvisos.innerHTML = '<div class="vazio">Nenhum aviso ainda. Clique em <b>+ Novo aviso</b>.</div>';
    return;
  }
  avisos.forEach((a, i) => {
    const el = tplAviso.content.firstElementChild.cloneNode(true);
    el.style.setProperty('--cor', a.cor);
    el.querySelector('.a-ativo').checked = a.ativo !== false;
    el.querySelector('.a-nome').value = a.nome;
    el.querySelector('.a-hora').value = a.hora || '';
    el.querySelectorAll('.dias input').forEach((c) => (c.checked = (a.dias || []).includes(Number(c.value))));
    el.querySelector('.a-cor').value = a.cor || '#d00000';
    el.querySelector('.a-msg').value = a.mensagem || '';
    el.querySelector('.a-notif').checked = a.notificacao !== false;
    el.querySelector('.a-cor').addEventListener('input', (e) => el.style.setProperty('--cor', e.target.value));
    el.querySelector('.del').onclick = () => { lerAvisos(); avisos.splice(i, 1); desenharAvisos(); };
    el.querySelector('.testar').onclick = () => {
      lerAvisos();
      chrome.runtime.sendMessage({ tipo: 'testarAviso', aviso: avisos[i] }, (r) => {
        if (chrome.runtime.lastError || !r) return avisar('Não consegui testar agora.', '#b00');
        avisar(r.abas
          ? 'Aviso mostrado em ' + r.abas + ' aba(s) do Freshchat/ADM.'
          : 'Nenhuma aba do Freshchat aberta: abra o Freshchat para ver o popup na tela.' + (avisos[i].notificacao ? ' A notificação do Windows foi enviada.' : ''),
        r.abas ? '#1a7f37' : '#b26b00');
      });
    };
    boxAvisos.appendChild(el);
  });
}

document.getElementById('addAviso').onclick = () => { lerAvisos(); avisos.push(AVISO_NOVO()); desenharAvisos(); };

function atualizarRelogio() {
  const d = new Date();
  const dias = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
  document.getElementById('relogio').textContent =
    '🕒 Relógio do computador: ' + dias[d.getDay()] + ', ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}
atualizarRelogio();
setInterval(atualizarRelogio, 15000);

// ===================== Carregar / Salvar =====================
chrome.storage.sync.get(null, (cfg) => {
  document.getElementById('ativo').checked = cfg.ativo !== false;
  document.getElementById('mostrarSelo').checked = cfg.mostrarSelo !== false;
  document.getElementById('debug').checked = !!cfg.debug;
  regras = Array.isArray(cfg.regras) ? cfg.regras : REGRAS_PADRAO;
  avisos = Array.isArray(cfg.avisos) ? cfg.avisos : [];
  desenharRegras();
  desenharAvisos();
});

function avisar(txt, cor) {
  const ok = document.getElementById('ok');
  ok.style.color = cor || '#1a7f37';
  ok.textContent = txt;
  clearTimeout(ok._t);
  ok._t = setTimeout(() => (ok.textContent = ''), 6000);
}

document.getElementById('salvar').onclick = () => {
  lerRegras();
  lerAvisos();
  const semCondicao = regras.filter((r) => !r.texto && r.minutos === '');
  const semDia = avisos.filter((a) => a.ativo && !a.dias.length);
  chrome.storage.sync.set({
    ativo: document.getElementById('ativo').checked,
    mostrarSelo: document.getElementById('mostrarSelo').checked,
    debug: document.getElementById('debug').checked,
    regras,
    avisos
  }, () => {
    if (chrome.runtime.lastError) return avisar('Erro ao salvar: ' + chrome.runtime.lastError.message, '#b00');
    const alertas = [];
    if (semCondicao.length) alertas.push('a regra "' + semCondicao.map((r) => r.nome).join('", "') + '" não tem texto nem minutos');
    if (semDia.length) alertas.push('o aviso "' + semDia.map((a) => a.nome).join('", "') + '" não tem nenhum dia marcado');
    avisar(alertas.length ? 'Salvo. Atenção: ' + alertas.join('; ') + ' e não vai disparar.' : 'Salvo!', alertas.length ? '#b26b00' : '#1a7f37');
  });
};

// ===================== Versão =====================
document.getElementById('versao').textContent = 'v' + chrome.runtime.getManifest().version;

// ===================== Exportar / Importar =====================
const CHAVES = ['ativo', 'mostrarSelo', 'debug', 'regras', 'avisos'];

document.getElementById('exportar').onclick = () => {
  chrome.storage.sync.get(CHAVES, (cfg) => {
    if (!Array.isArray(cfg.regras)) cfg.regras = regras;
    if (!Array.isArray(cfg.avisos)) cfg.avisos = avisos;
    const dados = {
      app: 'configurador-nextfit',
      versao: chrome.runtime.getManifest().version,
      exportadoEm: new Date().toISOString(),
      config: cfg
    };
    const blob = new Blob([JSON.stringify(dados, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'configurador-nextfit-' + new Date().toISOString().slice(0, 10) + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    avisar('Arquivo exportado (' + cfg.regras.length + ' regras e ' + cfg.avisos.length + ' avisos).');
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
  avisar('Clique em "Importar configurações" para escolher o arquivo.', '#8b24a0');
}

const COR_OK = (c, padrao) => (/^#[0-9a-f]{6}$/i.test(c) ? c : padrao);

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
    cor: COR_OK(r.cor, '#d00000'),
    piscar: !!r.piscar
  };
}

function validarAviso(a, i) {
  if (!a || typeof a !== 'object') throw new Error('aviso ' + (i + 1) + ' inválido');
  return {
    id: String(a.id || 'a' + Date.now() + i),
    nome: String(a.nome || 'Aviso ' + (i + 1)),
    ativo: a.ativo !== false,
    hora: /^\d{2}:\d{2}$/.test(a.hora) ? a.hora : '00:00',
    dias: Array.isArray(a.dias) ? a.dias.map(Number).filter((d) => d >= 0 && d <= 6) : [1, 2, 3, 4, 5],
    cor: COR_OK(a.cor, '#d00000'),
    mensagem: String(a.mensagem || ''),
    notificacao: a.notificacao !== false
  };
}

document.getElementById('arquivo').onchange = async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    const dados = JSON.parse(await f.text());
    const cfg = dados.config || dados;
    if (!Array.isArray(cfg.regras) && !Array.isArray(cfg.avisos)) throw new Error('o arquivo não tem regras nem avisos');
    const novo = {
      ativo: cfg.ativo !== false,
      mostrarSelo: cfg.mostrarSelo !== false,
      debug: !!cfg.debug,
      regras: (cfg.regras || []).map(validarRegra),
      avisos: (cfg.avisos || []).map(validarAviso)
    };
    if (!confirm('Importar ' + novo.regras.length + ' regra(s) e ' + novo.avisos.length + ' aviso(s)?\nIsso substitui as configurações atuais.')) return;
    chrome.storage.sync.set(novo, () => {
      if (chrome.runtime.lastError) return avisar('Erro ao salvar: ' + chrome.runtime.lastError.message, '#b00');
      regras = novo.regras;
      avisos = novo.avisos;
      document.getElementById('ativo').checked = novo.ativo;
      document.getElementById('mostrarSelo').checked = novo.mostrarSelo;
      document.getElementById('debug').checked = novo.debug;
      desenharRegras();
      desenharAvisos();
      avisar('Importado: ' + novo.regras.length + ' regra(s) e ' + novo.avisos.length + ' aviso(s). Já está valendo.');
    });
  } catch (err) {
    avisar('Arquivo inválido: ' + err.message, '#b00');
  }
};

// ===================== Atualização =====================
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
