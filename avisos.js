// AVISOS: cobre a tela com a cor escolhida e mostra um popup com a mensagem.
// Roda no Freshchat e no ADM. Quem decide a hora é o background (relógio do computador).
(() => {
  'use strict';
  if (window.__fcAvisos) return;
  window.__fcAvisos = true;

  const ID = 'fc-aviso-overlay';

  function rgba(hex, a) {
    const n = parseInt(String(hex || '#d00000').slice(1), 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
  }

  function fechar() {
    const el = document.getElementById(ID);
    if (el) el.remove();
  }

  function mostrar(aviso, horaDisparo) {
    fechar();
    const cor = aviso.cor || '#d00000';
    const host = document.createElement('div');
    host.id = ID;
    host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;';
    const raiz = host.attachShadow({ mode: 'open' });
    raiz.innerHTML = `
      <style>
        .fundo { position: fixed; inset: 0; display: flex; align-items: center; justify-content: center;
                 background: ${rgba(cor, 0.45)}; box-shadow: inset 0 0 0 10px ${cor};
                 animation: pulsa 1.4s ease-in-out infinite; font-family: system-ui, -apple-system, Segoe UI, sans-serif; }
        @keyframes pulsa { 0%,100% { background: ${rgba(cor, 0.38)}; } 50% { background: ${rgba(cor, 0.6)}; } }
        .caixa { background: #fff; color: #1f2328; width: min(520px, 90vw); border-radius: 14px; overflow: hidden;
                 box-shadow: 0 20px 60px rgba(0,0,0,.35); animation: entra .25s ease-out; }
        @keyframes entra { from { transform: scale(.92); opacity: 0; } to { transform: scale(1); opacity: 1; } }
        .topo { background: ${cor}; color: #fff; padding: 14px 20px; display: flex; align-items: center; gap: 10px; }
        .topo .icone { font-size: 26px; line-height: 1; }
        .topo h2 { margin: 0; font-size: 19px; font-weight: 700; flex: 1; }
        .topo .hora { font-size: 14px; opacity: .9; font-weight: 600; }
        .msg { padding: 20px; font-size: 17px; line-height: 1.5; white-space: pre-wrap; word-break: break-word; }
        .msg:empty { display: none; }
        .rodape { padding: 0 20px 18px; display: flex; justify-content: flex-end; }
        button { background: ${cor}; color: #fff; border: 0; border-radius: 8px; padding: 10px 22px; font-size: 15px;
                 font-weight: 700; cursor: pointer; }
        button:hover { filter: brightness(.9); }
      </style>
      <div class="fundo">
        <div class="caixa" role="alertdialog" aria-modal="true">
          <div class="topo"><span class="icone">⏰</span><h2></h2><span class="hora"></span></div>
          <div class="msg"></div>
          <div class="rodape"><button type="button">OK, entendi</button></div>
        </div>
      </div>`;
    raiz.querySelector('h2').textContent = aviso.nome || 'Aviso';
    raiz.querySelector('.hora').textContent = horaDisparo || aviso.hora || '';
    raiz.querySelector('.msg').textContent = aviso.mensagem || '';
    const ok = raiz.querySelector('button');
    ok.addEventListener('click', () => {
      fechar();
      try { chrome.runtime.sendMessage({ tipo: 'fecharAviso', id: aviso.id }); } catch (e) { /* extensão recarregada */ }
    });
    (document.body || document.documentElement).appendChild(host);
    setTimeout(() => ok.focus(), 50);
  }

  chrome.runtime.onMessage.addListener((msg, _s, responder) => {
    if (msg?.tipo === 'mostrarAviso') { mostrar(msg.aviso, msg.hora); responder({ ok: true }); }
    else if (msg?.tipo === 'fecharAviso') { fechar(); responder({ ok: true }); }
  });
})();
