/* Tudo que o app guarda no aparelho (localStorage), num lugar só. Script clássico → globalThis.Dados. Nenhuma foto.
   O endereço *.github.io é dividido com outros sites do mesmo dono: toda chave leva o prefixo "levaounao:".
   As chaves antigas (sem prefixo) são COPIADAS uma vez e nunca apagadas sozinhas: podem ser de outro site
   (e uma versão antiga do app ainda as lê). Só entram se tiverem a forma que este app gravava.
     hist      últimos 12 lidos [{name, v, code?, t?}]          fav     listas [{name, v, code?, manual?, t?}]
     base      rótulo lido por código (texto conferido)          cache   produto já consultado, pra abrir sem internet
     baby2, perfis, som, vibrar = escolhas */
(() => {
  "use strict";
  const PRE = "levaounao:";
  const DIA = 86400000, VALIDADE = 30 * DIA, MAX_CACHE = 300;
  const obj = x => !!x && typeof x === "object" && !Array.isArray(x);
  const lista = x => Array.isArray(x) && x.every(i => obj(i) && typeof i.name === "string" && ("v" in i));
  const FORMA = {
    hist: lista, fav: lista,
    base: x => obj(x) && Object.entries(x).every(([k, v]) => /^\d{8,14}$/.test(k) && obj(v)),
    perfis: x => obj(x) && Object.keys(x).every(k => ["gluten", "lactose", "acucar"].includes(k)),
    baby2: x => typeof x === "boolean", vibrar: x => typeof x === "boolean",
    som: x => ["mercado", "gota", "duplo", "off"].includes(x),
  };
  const cru = k => { try { const s = localStorage.getItem(k); return s === null ? undefined : JSON.parse(s); } catch (e) { return undefined; } };
  const ler = k => { const v = cru(PRE + k); return v === undefined ? null : v; };
  function gravar(k, v) {
    try { localStorage.setItem(PRE + k, JSON.stringify(v)); return true; }
    catch (e) {   // cheio: o cache de consulta é o único que dá pra refazer, então é o que sai
      if (k === "cache") return false;
      try { localStorage.removeItem(PRE + "cache"); localStorage.setItem(PRE + k, JSON.stringify(v)); return true; } catch (e2) { return false; }
    }
  }
  function migrar() {
    if (ler("migrado")) return;
    const veio = [];
    for (const k of Object.keys(FORMA)) {
      const velho = cru(k);
      if (velho === undefined || !FORMA[k](velho)) continue;
      if (ler(k) === null && !gravar(k, velho)) return;   // não coube: tenta de novo na próxima
      veio.push(k);
    }
    gravar("migrado", { t: Date.now(), veio });
  }
  // Limpeza pedida pela pessoa: aí sim a cópia antiga (se foi deste app) também sai.
  function limpar(k) {
    try {
      localStorage.removeItem(PRE + k);
      const m = ler("migrado"), velho = cru(k);
      if (m && Array.isArray(m.veio) && m.veio.includes(k) && velho !== undefined && FORMA[k](velho)) localStorage.removeItem(k);
    } catch (e) {}
  }

  /* produto consultado: só o que o veredito usa (sem foto, sem endereço de foto) */
  const CAMPOS = ["product_name", "product_name_pt", "generic_name_pt", "brands", "quantity", "ingredients_text_pt", "ingredients_text", "ingredients_text_en",
    "additives_tags", "nova_group", "nutriscore_grade", "categories_tags", "allergens_tags", "traces_tags", "labels_tags", "_categoria", "_fonte", "_rotulo", "_lido", "_conferido", "_corrigido",
    "principio_ativo", "apresentacao", "laboratorio", "pmc", "pmc_icms"];
  const NUTRI = ["sugars_100g", "added-sugars_100g", "saturated-fat_100g", "salt_100g", "sodium_100g"];
  const pega = (d, ks) => Object.fromEntries(ks.filter(k => d[k] != null && d[k] !== "").map(k => [k, d[k]]));
  const enxuga = d => ({ ...pega(d, CAMPOS), nutriments: pega(d.nutriments || {}, NUTRI) });
  const produto = {
    get(code) { const x = (ler("cache") || {})[code]; return obj(x) && obj(x.d) ? { ...x.d, _salvoEm: x.t, _vencido: Date.now() - x.t > VALIDADE } : null; },
    set(code, d) {
      let c = ler("cache"); if (!obj(c)) c = {};
      c[code] = { t: Date.now(), d: enxuga(d) };
      let ks = Object.keys(c).sort((a, b) => c[b].t - c[a].t);
      for (let n = MAX_CACHE; n >= 1; n = Math.floor(n / 2)) {   // passou do teto ou não coube: saem os mais velhos
        ks.slice(n).forEach(k => delete c[k]); ks = ks.slice(0, n);
        if (gravar("cache", c)) return true;
      }
      return false;
    },
  };
  const rotulo = {
    get(code) { const x = (ler("base") || {})[code]; return obj(x) ? { ...x, _salvoEm: x.salvoEm } : null; },
    set(code, d) { let b = ler("base"); if (!obj(b)) b = {}; b[code] = { ...enxuga(d), salvoEm: Date.now() }; return gravar("base", b); },
  };
  const conta = k => { const v = ler(k); return Array.isArray(v) ? v.length : obj(v) ? Object.keys(v).length : 0; };

  migrar();
  globalThis.Dados = { PRE, ler, gravar, limpar, migrar, conta, produto, rotulo, enxuga };
})();
