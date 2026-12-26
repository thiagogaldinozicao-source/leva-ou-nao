// Service worker do "Leva ou não?": o site abre mesmo sem sinal no mercado.
// Só roda no site (quem registra é offline.js); no app Android os arquivos já vêm no APK.
//
// Estratégia (o app é um CONJUNTO: index.html novo com regras.js velho quebra):
//  - páginas, *.js, *.css e manifest do app: ao abrir, confere o conjunto inteiro na rede (304 é barato). Chegou tudo
//    em 3 s => abre já no novo. Caiu, demorou ou veio arquivo com erro => abre INTEIRO na última versão boa; se o
//    conjunto terminar de chegar depois, entra na próxima abertura. Nunca mistura versão, nunca apaga a boa.
//  - lib/, fonts/, icons/: cache primeiro (não mudam; o .js e o .wasm do ZXing ficam sempre do mesmo par).
//  - Open Food Facts, API e qualquer outro domínio: o SW não toca, vai direto pra rede.
//
// Trocou algo em lib/, fonts/ ou icons/ (ou as listas abaixo)? Suba a VERSAO: o cache velho só sai depois que o novo tá completo.
// O prefixo é só deste app porque o domínio *.github.io é dividido com outros sites do mesmo dono.
const PREFIXO = "levaounao-";
const VERSAO = PREFIXO + "v8";
const PROX = VERSAO + "-prox";   // conjunto novo chegando; só vale com o marcador PRONTO
const PRONTO = "__pronto";
const PRAZO_REDE_MS = 3000; // rede mais lenta que isso => cópia guardada

// Conjunto do app: ou entra inteiro, ou não entra.
const APP = [
  "./",
  "index.html",
  "criterios.html",
  "privacidade.html",
  "termos.html",
  "paginas.css",
  "regras.js",
  "rotulo.js",
  "categorias.js",
  "troca.js",
  "dados.js",
  "offline.js",
  "sons.js",
  "manifest.webmanifest",
];
// Sem o leitor não tem app offline: também é obrigatório pra instalar.
const LEITOR = [
  "lib/zxing-reader.js",
  "lib/zxing_reader.wasm",
];
// Enfeite: se um falhar, instala assim mesmo (e herda a cópia do cache anterior, se tiver).
const EXTRA = [
  "favicon.svg",
  "fonts/bebas-neue-latin-400-normal.woff2",
  "fonts/barlow-latin-400-normal.woff2",
  "fonts/barlow-latin-500-normal.woff2",
  "fonts/barlow-latin-600-normal.woff2",
  "fonts/barlow-latin-700-normal.woff2",
  "icons/apple-touch-icon.png",
  "icons/favicon-32.png",
  "icons/icon-maskable-512.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
];

const DO_APP = new Set(APP.map(u => new URL(u, self.location).href));
const ESTATICO = /\/(lib|fonts|icons)\/|\/favicon\.svg$/;   // favicon.svg também: offline não pode dar erro de rede

const boa = res => res.ok && res.type === "basic" && !res.redirected;
const TIPO_DE = [[/\.js$/, /javascript/], [/\.css$/, /css/], [/(\/|\.html)$/, /html/]];
// Portal de wi-fi devolve 200 com HTML no lugar do .js: o tipo tem que bater.
const confere = (url, res) => { const t = TIPO_DE.find(([re]) => re.test(new URL(url).pathname)); return boa(res) && (!t || t[1].test(res.headers.get("content-type") || "")); };
const abs = u => new URL(u, self.location).href;
async function baixaTudo(lista, modo) {   // tudo ou nada
  return Promise.all(lista.map(async (u) => {
    const url = abs(u), res = await fetch(new Request(url, { cache: modo }));
    if (!confere(url, res)) throw new Error("ruim: " + u);
    const corpo = await res.blob();   // corpo inteiro na mão: conexão que cai no meio do arquivo falha aqui
    const h = new Headers(res.headers); h.delete("content-encoding"); h.delete("content-length");   // o corpo já tá descompactado
    return [url, new Response(corpo, { status: 200, headers: h })];
  }));
}

self.addEventListener("install", (ev) => {
  ev.waitUntil((async () => {
    const obrigatorio = await baixaTudo([...APP, ...LEITOR], "reload");   // falhou um => a instalação falha e o SW/cache atual segue valendo
    const cache = await caches.open(VERSAO);
    await Promise.all(obrigatorio.map(([u, r]) => cache.put(u, r)));
    await Promise.allSettled(EXTRA.map(async (u) => {
      const novo = await fetch(new Request(abs(u), { cache: "reload" })).catch(() => null);
      const r = novo && boa(novo) ? novo : await velho(abs(u));
      if (r) await cache.put(abs(u), r);
    }));
    await self.skipWaiting();
  })());
});
async function velho(url) {
  for (const n of await caches.keys()) if (n.startsWith(PREFIXO) && n !== VERSAO) { const r = await (await caches.open(n)).match(url, { ignoreVary: true, ignoreSearch: true }); if (r) return r; }
  return null;
}

self.addEventListener("activate", (ev) => {
  ev.waitUntil((async () => {
    const nomes = await caches.keys();
    await Promise.all(nomes.filter((n) => n.startsWith(PREFIXO) && n !== VERSAO && n !== PROX).map((n) => caches.delete(n)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (ev) => {
  const req = ev.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Open Food Facts / API: sem cache do SW
  // Cache quebrado (caches.open recusa: cota, armazenamento bloqueado, Safari privado) => vai à rede direto,
  // em vez de o respondWith rejeitar e a página nem abrir.
  if (ESTATICO.test(url.pathname)) { ev.respondWith(cachePrimeiro(req).catch(() => fetch(req))); return; }
  if (req.mode === "navigate") { ev.respondWith(abre(ev, req, url).catch(() => fetch(req))); return; }
  if (DO_APP.has(url.origin + url.pathname)) ev.respondWith(doConjunto(req, url).catch(() => fetch(req)));
  // O resto do mesmo domínio passa direto, sem cache.
});

async function cachePrimeiro(req) {
  const cache = await caches.open(VERSAO);
  const achou = await cache.match(req, { ignoreVary: true, ignoreSearch: true });   // "?v=2" do index: a cópia guardada é sem query
  if (achou) return achou;
  const res = await fetch(req);
  if (res.ok && res.type === "basic") cache.put(req, res.clone()).catch(() => {});
  return res;
}

let baixando = null;   // uma conferência por vez (duas abas abrindo juntas dividem a mesma)
function atualiza() {
  return baixando = baixando || (async () => {
    const novos = await baixaTudo(APP, "no-cache");
    await caches.delete(PROX);
    const c = await caches.open(PROX);
    await Promise.all(novos.map(([u, r]) => c.put(u, r)));
    await c.put(abs(PRONTO), new Response("ok"));   // por último: sem ele, PROX é resto de download interrompido
  })().finally(() => { baixando = null; });
}
// Passa o conjunto pronto pro cache em uso. Interrompido no meio? O marcador continua lá e a próxima abertura refaz.
async function promove() {
  if (!(await caches.has(PROX))) return;
  const de = await caches.open(PROX);
  if (!(await de.match(abs(PRONTO)))) return;
  const para = await caches.open(VERSAO);
  await Promise.all(APP.map(async (u) => { const r = await de.match(abs(u)); if (r) await para.put(abs(u), r); }));
  await caches.delete(PROX);
}

async function abre(ev, req, url) {
  if (!baixando) await promove();   // o que terminou de chegar depois da última abertura
  const rede = atualiza();
  try { ev.waitUntil(rede.catch(() => {})); } catch (e) { /* evento já encerrado: segue sem a garantia de vida */ }
  const deu = await Promise.race([rede.then(() => true, () => false), new Promise(r => setTimeout(r, PRAZO_REDE_MS, false))]);
  if (deu) await promove();
  const cache = await caches.open(VERSAO);
  const pagina = await cache.match(url.origin + url.pathname, { ignoreVary: true });
  if (pagina) return pagina;
  if (DO_APP.has(url.origin + url.pathname)) return fetch(req);
  return fetch(req).catch(async () => (await cache.match(abs("./"), { ignoreVary: true })) || Response.error());
}
async function doConjunto(req, url) {
  const r = await (await caches.open(VERSAO)).match(url.origin + url.pathname, { ignoreVary: true });
  return r || fetch(req);
}
