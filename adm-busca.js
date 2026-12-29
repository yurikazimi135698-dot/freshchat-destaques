// Painel ADM Next Fit: preenche "Pesquisa geral" com o email vindo do Freshchat
(() => {
  'use strict';

  const VALIDADE_MS = 2 * 60 * 1000;
  const normalizar = (s) =>
    (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
  const visivel = (el) => !!el && el.getClientRects().length > 0 && !el.disabled;
  const SELETOR_INPUT = 'input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit])';

  // Se o script já está ativo nesta aba, só confere se há busca pendente
  if (window.__fcAdmBusca) { window.__fcAdmBusca.verificar(); return; }

  function acharCampo() {
    // 1) pelo rótulo "Pesquisa geral"
    const rotulos = [...document.querySelectorAll('label, legend, mat-label, span, div, p')]
      .filter((el) => normalizar(el.textContent).replace(/\*$/, '').trim() === 'pesquisa geral');
    for (const lb of rotulos) {
      const idFor = lb.getAttribute('for') || lb.closest('label')?.getAttribute('for');
      if (idFor) {
        const i = document.getElementById(idFor);
        if (i && visivel(i)) return i;
      }
      let c = lb.parentElement;
      for (let k = 0; k < 6 && c; k++, c = c.parentElement) {
        const i = c.querySelector(SELETOR_INPUT);
        if (i && visivel(i)) return i;
      }
    }
    // 2) por placeholder / aria-label / name
    for (const i of document.querySelectorAll(SELETOR_INPUT)) {
      const t = normalizar([i.placeholder, i.getAttribute('aria-label'), i.name, i.id].join(' '));
      if ((t.includes('pesquisa') || t.includes('search') || t.includes('busca')) && visivel(i)) return i;
    }
    // 3) primeiro campo de texto visível da tela de clientes
    if (location.pathname.includes('/cliente')) {
      for (const i of document.querySelectorAll(SELETOR_INPUT)) if (visivel(i)) return i;
    }
    return null;
  }

  function preencher(input, valor) {
    input.focus();
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, '');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    setter.call(input, valor);
    input.dispatchEvent(new InputEvent('input', { bubbles: true, data: valor, inputType: 'insertText' }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function aviso(txt, erro) {
    let el = document.getElementById('fc-adm-aviso');
    if (!el) {
      el = document.createElement('div');
      el.id = 'fc-adm-aviso';
      el.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;padding:10px 14px;border-radius:8px;font:13px system-ui;color:#fff;box-shadow:0 4px 14px rgba(0,0,0,.25);max-width:360px';
      document.body.appendChild(el);
    }
    el.style.background = erro ? '#c62828' : '#2e7d32';
    el.textContent = txt;
    clearTimeout(el._t);
    el._t = setTimeout(() => el.remove(), erro ? 8000 : 4000);
  }

  let rodando = false;
  let proximo = null;
  // Só abre e cola o email na "Pesquisa geral". Não aperta Enter nem clica em nada.
  async function buscar(email) {
    if (rodando) { proximo = email; return; }
    rodando = true;
    try {
      let input = null;
      const inicio = Date.now();
      while (!input && Date.now() - inicio < 25000) {
        input = acharCampo();
        if (!input) await esperar(300);
      }
      if (!input) {
        aviso('Não achei o campo "Pesquisa geral". Você está logado no ADM?', true);
        return;
      }
      // o ADM pode limpar o campo enquanto carrega: cola de novo se precisar (até 4 vezes)
      await esperar(800);
      for (let tentativa = 1; tentativa <= 4; tentativa++) {
        input = acharCampo() || input;
        preencher(input, email);
        await esperar(1200);
        if (proximo) return;
        const atual = acharCampo() || input;
        if (normalizar(atual.value) === normalizar(email)) {
          atual.focus();
          aviso('Email colado: ' + email);
          return;
        }
      }
      aviso('Colei o email, mas o ADM apagou o campo. Me envie um print desta tela.', true);
    } finally {
      rodando = false;
      if (proximo) { const e = proximo; proximo = null; buscar(e); }
    }
  }

  function verificar() {
    chrome.storage.local.get('admBusca', (r) => {
      const item = r.admBusca;
      if (!item) return;
      if (!item.email || Date.now() - item.ts > VALIDADE_MS) { chrome.storage.local.remove('admBusca'); return; }
      chrome.storage.local.remove('admBusca');
      buscar(item.email);
    });
  }

  window.__fcAdmBusca = { verificar };
  verificar();
  chrome.storage.onChanged.addListener((mud, area) => {
    if (area === 'local' && mud.admBusca?.newValue) verificar();
  });
})();
