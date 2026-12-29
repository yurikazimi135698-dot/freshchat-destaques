// Roda DENTRO da página do ADM (mundo da página), antes de tudo.
// Só OBSERVA as respostas de dados (JSON) que o próprio ADM pede ao servidor, sem alterar nada.
// Serve para a extensão aprender qual pedido traz a lista de clientes e, depois,
// consultar a data "Desde" direto, sem abrir janela nem mexer na tela.
// IMPORTANTE: só liga nas abas que a própria extensão abriu:
// - janelinha de consulta da data (__fcConsulta): observa os dados e "finge" que está visível;
// - aba do "Buscar no ADM" (__fcGravar): só observa os dados (para aprender a consulta rápida).
// Nas SUAS abas do ADM não faz nada.
(() => {
  let consulta = false, gravar = false;
  // a marca fica no sessionStorage e também no window.name (o ADM pode apagar o sessionStorage)
  const noNome = (m) => { try { return (window.name.match(/__fc:([\w,]*)/) || [, ''])[1].split(',').includes(m); } catch (_) { return false; } };
  const noStorage = (m) => { try { return sessionStorage.getItem('__fc' + m) === '1'; } catch (_) { return false; } };
  consulta = noStorage('Consulta') || noNome('Consulta');
  gravar = consulta || noStorage('Gravar') || noNome('Gravar');
  if (!gravar) return;

  // A janelinha de consulta fica ATRÁS da janela do Chrome. Coberta, o Chrome a trata como invisível e
  // pausa a montagem da tela (requestAnimationFrame) -> a pesquisa "parava" até alguém entrar nela.
  // Aqui o ADM passa a enxergar a página como visível e as animações continuam rodando.
  if (consulta && !window.__fcVisivel) {
    window.__fcVisivel = true;
    try {
      const desc = Object.getOwnPropertyDescriptor(Document.prototype, 'hidden');
      const escondidaDeVerdade = () => { try { return desc.get.call(document); } catch (_) { return false; } };
      Object.defineProperty(Document.prototype, 'hidden', { configurable: true, get() { return false; } });
      Object.defineProperty(Document.prototype, 'visibilityState', { configurable: true, get() { return 'visible'; } });
      document.hasFocus = () => true;
      document.addEventListener('visibilitychange', (e) => e.stopImmediatePropagation(), true);
      window.addEventListener('blur', (e) => e.stopImmediatePropagation(), true);
      const rafOriginal = window.requestAnimationFrame.bind(window);
      const cafOriginal = window.cancelAnimationFrame.bind(window);
      window.requestAnimationFrame = (cb) => {
        if (!escondidaDeVerdade()) return rafOriginal(cb);
        return -setTimeout(() => cb(performance.now()), 16); // id negativo = temporizador
      };
      window.cancelAnimationFrame = (id) => (id < 0 ? clearTimeout(-id) : cafOriginal(id));
    } catch (_) {}
  }

  if (window.__fcRede) return;
  const registro = [];
  window.__fcRede = registro;
  const MAX = 40, MAX_TEXTO = 3000000;

  const chave = (e) => {
    let u = e.url;
    try { u = decodeURIComponent(e.url); } catch (_) {}
    return (u + ' ' + (e.body || '')).toLowerCase().slice(0, 600);
  };
  const guardar = (e) => {
    registro.push(e);
    if (registro.length > MAX) registro.shift();
    try {
      // sinal para a parte da extensão que lê a tela: "a resposta da pesquisa chegou"
      document.documentElement.setAttribute('data-fc-rede', JSON.stringify(registro.slice(-10).map(chave)));
    } catch (_) {}
  };
  const corpoTexto = (b) => {
    if (typeof b === 'string') return b;
    if (b instanceof URLSearchParams) return b.toString();
    return null;
  };

  // ---- fetch ----
  const fetchOriginal = window.fetch;
  if (fetchOriginal) {
    window.fetch = function (input, init) {
      const p = fetchOriginal.apply(this, arguments);
      try {
        const req = input instanceof Request ? input : null;
        const url = new URL(req ? req.url : String(input), location.href).href;
        const method = String((init && init.method) || (req && req.method) || 'GET').toUpperCase();
        const headers = {};
        new Headers((init && init.headers) || (req && req.headers) || undefined).forEach((v, k) => { headers[k] = v; });
        const body = init ? corpoTexto(init.body) : null;
        const cred = (init && init.credentials) || (req && req.credentials) || 'same-origin';
        p.then((r) => {
          if (!/json/i.test(r.headers.get('content-type') || '')) return;
          r.clone().text().then((t) => {
            guardar({ url, method, headers, body, cred, status: r.status, t: t.length < MAX_TEXTO ? t : null, ts: Date.now() });
          }).catch(() => {});
        }).catch(() => {});
      } catch (_) {}
      return p;
    };
  }

  // ---- XMLHttpRequest (axios usa este) ----
  const X = XMLHttpRequest.prototype;
  const abrir = X.open, enviar = X.send, cabecalho = X.setRequestHeader;
  X.open = function (m, u) {
    try { this.__fc = { method: String(m).toUpperCase(), url: new URL(String(u), location.href).href, headers: {} }; } catch (_) { this.__fc = null; }
    return abrir.apply(this, arguments);
  };
  X.setRequestHeader = function (k, v) {
    try { if (this.__fc) this.__fc.headers[String(k).toLowerCase()] = String(v); } catch (_) {}
    return cabecalho.apply(this, arguments);
  };
  X.send = function (b) {
    try {
      const info = this.__fc;
      if (info) {
        info.body = corpoTexto(b);
        if (b instanceof URLSearchParams && !info.headers['content-type']) info.headers['content-type'] = 'application/x-www-form-urlencoded;charset=UTF-8';
        this.addEventListener('loadend', () => {
          try {
            if (!/json/i.test(this.getResponseHeader('content-type') || '')) return;
            let t = null;
            if (this.responseType === '' || this.responseType === 'text') t = this.responseText;
            else if (this.responseType === 'json') t = JSON.stringify(this.response);
            if (t && t.length < MAX_TEXTO) guardar({ ...info, cred: this.withCredentials ? 'include' : 'same-origin', status: this.status, t, ts: Date.now() });
          } catch (_) {}
        });
      }
    } catch (_) {}
    return enviar.apply(this, arguments);
  };
})();
