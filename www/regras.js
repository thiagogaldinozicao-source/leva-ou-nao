/* Leva ou não? — motor de regras: funções puras, sem DOM, sem rede.
   Script clássico (sem import/export): carrega antes do script da página, então tudo aqui
   fica global pro index.html. `globalThis.Regras` no fim é a porta pro teste em Node
   (tests/regras.test.mjs). Usa globalThis.Rotulo.qualidade (rotulo.js) na hora de analisar. Mudou regra? Atualize o esperado do teste junto. */
const nrm = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const nomeProd = d => { const n = d.product_name_pt || d.product_name || d.generic_name_pt || "Produto", m = d.brands && d.brands.split(",")[0].trim(); return m && !nrm(n).includes(nrm(m)) ? n + " · " + m : n; };
function ingredientesDe(raw, limpo){
  const t = nrm(raw).replace(/\s+/g, " ");
  const i = t.search(/ingredientes?\s*[:.;]?/);
  if (i < 0) {
    const hits = (t.match(/(acucar|xarope|sucralose|esulfame|aspartame|conservador|corante|aromatizante|aroma|espessante|estabilizante|acidulante|farinha|soro de leite|gordura)/g) || []).length;
    if (limpo && t.length >= 2) {   /* "mel", "sal", "ovo": 1 ingrediente só também é lista */ const seg = t.split(/(?:alergicos|contem gluten|nao contem gluten|informacao nutricional|porcao|[.;]\s*(?:podem? conter|(?:nao )?contem(?![a-z])|(?:sem|zero) (?:gluten|lactose)))/)[0]; return { achou: true, texto: seg.trim(), lista: seg.split(/[,;]|\se\s(?=[^,]*$)/).map(x => x.trim()).filter(x => x.length > 1) }; }
    if (hits >= 3) return { achou: true, semOrdem: true, texto: t.slice(0, 1500), lista: [] };
  }
  let seg = i >= 0 ? t.slice(i).replace(/^ingredientes?\s*[:.;]?\s*/, "") : t;
  seg = seg.replace(/(fabricado e distribuido por|fabricado por|distribuido por|fabricado|embalado por)/g, " ");
  const stop = seg.search(/(alergicos|alergenicos|contiene|contem gluten|nao contem gluten|no contiene|contem lactose|informacao nutricional|conservar|conservacao|validade|produzido por|porcao)/);
  if (stop > 20) seg = seg.slice(0, stop);
  seg = seg.slice(0, 700);
  return { achou: i >= 0, texto: seg.trim(), lista: seg.split(/[,;]/).map(x => x.trim()).filter(x => x.length > 1) };
}
const TIPOS = [
  [/bebida lactea/, "Bebida láctea"], [/achocolatado/, "Achocolatado"], [/refrigerante/, "Refrigerante"],
  [/agua de coco/, "Água de coco"], [/nectar|refresco/, "Refresco/néctar"], [/suco/, "Suco"], [/ricota/, "Ricota"],
  [/iogurte/, "Iogurte"], [/requeijao/, "Requeijão"], [/queijo/, "Queijo"], [/biscoito|bolacha/, "Biscoito"],
  [/barra|castanha|tamara/, "Barrinha"], [/azeite/, "Azeite"], [/cereal|aveia/, "Cereal"], [/salsicha|presunto|mortadela|linguica/, "Embutido"],
  [/cafe/, "Café"], [/leite/, "Leite/derivado"], [/pao/, "Pão"], [/macarrao|massa/, "Massa"], [/molho/, "Molho"]
];

/* Perfis alimentares (🌾 sem glúten · 🥛 sem lactose · 🍬 pouco açúcar): só alimento, só os ligados.
   Nenhum ligado = resultado idêntico ao de antes (nem a chave `perfis` aparece).
   Glúten NUNCA dá "ok" por falta de dado (falso "sem glúten" machuca celíaco): "ok" só com selo ou
   "não contém glúten" escrito (Lei 10.674/2003); na dúvida, "atencao".
   Lactose (RDC 136/2017 "CONTÉM LACTOSE"): traço de leite não conta, intolerância é por dose.
   Pouco açúcar: adoçante não penaliza; no perfil vale sempre a régua do sólido (só a lupa separa líquido: ehLiquido). */
const PERFIS = ["gluten", "lactose", "acucar"];
const NEG = "(?:nao cont[e3]m|sem|zero|isent[oa] de|livre de|sin) ?(?:de )?";
const TRACOS = /(?<![a-z])(?:podem? conter|tracos? de)(?:(?!(?<![a-z])(?:nao )?cont[e3]m(?![a-z])|alergic)[^.;]){0,160}/g;
const GL_NEG = new RegExp("(?<![a-z])" + NEG + "glute[nm](?![a-z])|glute[nm][ -]free", "g");
const GL_SIM = /(?<![a-z])cont[e3]m ?glute[nm](?![a-z])/;
const GL_GRAO = /(?<![a-z])(trigo(?![ -]sarraceno)|centeio|cevada|malte|aveia|espelta|semolina(?! de (?:milho|arroz))|glute[nm]|centeno|cebada|avena|wheat|barley|rye|oats?|malt|spelt)(?![a-z])/;
const LC_NEG = new RegExp("(?<![a-z])(?:" + NEG + "|(?<![\\d.,])0(?:[.,]0+)? ?% ?(?:de )?)lactose(?![a-z])|lactose[ -]free", "g");
const LC_SIM = /(?<![a-z])cont[e3]m ?lactose(?![a-z])/;
const LEITE_NEG = /(?<![a-z])(?:nao cont[e3]m|sem|isent[oa] de|livre de) (?:leite|derivados de leite|lacteos)(?![a-z])/g;
const LEITE_TRACO = /(?<![a-z])(?:leites?|lacteos?|milk|lactose)(?![a-z])/;
const LACTEO = /(?<![a-z])(soro de leite|creme de leite|leites?(?![ -]de[ -](?:coco|amendoas?|soja|aveia|arroz|castanhas?|caju|amendoim))(?! vegeta)|lactose|manteiga(?! de (?:cacau|amendoim|karite|castanhas?))|queijos?|requeijao|iogurtes?|leitelho|whey|composto lacteo|solidos (?:lacteos|de leite)|nata|(?<!\b(?:coconut|almond|soy|soya|oat|rice|cashew|hazelnut|peanut|pea|hemp|nut|plant) )milks?|buttermilk|cheeses?|(?<!\b(?:cocoa|cacao|peanut|shea|almond|nut|cashew|coconut) )butter|(?<!\bcoconut )cream(?! of (?:tartar|coconut))|yogh?urts?)(?![a-z])/;
const ACU_ADD = /(a[cg]ucar|azucar|xarope|jarabe|sacarose|glicose|glucosa|frutose|fructosa|maltodextrina|dextrose|melado|melaco|rapadura|(?<![a-z])mel(?![a-z])|(?<![a-z])(?:sugars?|syrups?|honey|glucose|fructose|maltodextrin|sucrose|molasses)(?![a-z]))/;
// Negação e tabela não são açúcar adicionado: "não contém açúcar", "sem adição de açúcares", "no added sugar", "sugar free", "açúcares totais 0 g".
const ACU_NEG = new RegExp("(?<![a-z])(?:" + NEG + "(?:adicao de )?a[cgz]ucar(?:es)?(?: adicionados?)?|(?:no|without|zero|free of) (?:added )?sugars?|sugars?[ -]free)(?![a-z])|a[cg]ucares totais", "g");
const acucarAdicionado = txt => ACU_ADD.test(nrm(txt).replace(ACU_NEG, " "));
const NOME_ING = { gluten: "glúten", glutem: "glúten", centeno: "centeio", cebada: "cevada", avena: "aveia", wheat: "trigo", barley: "cevada", rye: "centeio", oat: "aveia", oats: "aveia",
  malt: "malte", spelt: "espelta", milk: "leite", milks: "leite", cheese: "queijo", cheeses: "queijo", butter: "manteiga", cream: "creme", buttermilk: "leitelho",
  yogurt: "iogurte", yoghurt: "iogurte", yogurts: "iogurte", yoghurts: "iogurte", leites: "leite", queijos: "queijo", iogurtes: "iogurte", requeijao: "requeijão", "composto lacteo": "composto lácteo", "solidos lacteos": "sólidos lácteos", "solidos de leite": "sólidos de leite" };
/* Quanto dá pra confiar no que o app sabe do produto (campo `dados` de todo resultado):
   "ok" = lista com ingrediente identificável (da base, ou lida do rótulo E conferida pela pessoa);
   "parcial" = leitura incompleta/não conferida: o que achou de ruim vale, a ausência não prova nada;
   "nenhuma" = sem lista. Fora do "ok" nunca sai "Pode levar", "passa no modo bebê" nem perfil "ok" por dedução. */
const qualidadeDe = (texto, op) => globalThis.Rotulo.qualidade(texto, op);
const soAusencia = x => /^(Sem |Lista curt)/.test(x);
function seguraIncerto(out, dados){   // antes dos perfis
  out.dados = dados;
  if (dados === "ok") return;
  if (out.veredito === "comprar") out.veredito = "moderacao";
  out.pontos_bons = out.pontos_bons.filter(x => !soAusencia(x));
  if (out.veredito === "moderacao") {
    out.incerto = dados === "nenhuma" || !out._pts;   // a tela mostra "Faltam dados" no lugar de "Com moderação"
    out.resumo = dados === "nenhuma" ? "Sem a lista de ingredientes não dá pra cravar." : out.incerto ? "Li só uma parte do rótulo. Confere na embalagem." : "Tem ressalvas, e li só uma parte do rótulo.";
  }
}
const estadoPerfil = (estado, motivo) => ({ estado, motivo });
function perfilGluten(c){
  const lim = c.sem.replace(GL_NEG, " ");
  if (c.dito.gluten === true || GL_SIM.test(lim)) return estadoPerfil("nao", "O rótulo diz: contém glúten");
  if (c.al.includes("en:gluten") || c.alerg.some(a => /^(trigo|centeio|cevada|aveia)$/.test(a))) return estadoPerfil("nao", "Glúten está nos alérgenos");
  const selo = c.lb.some(x => /^en:(no-gluten|gluten-free)$/.test(x)), diz = c.dito.gluten === false || c.t.search(GL_NEG) >= 0;
  const g = lim.match(GL_GRAO);
  // Grão vence o "não contém" (trigo escrito = protege o celíaco), MENOS aveia: existe aveia certificada sem glúten, e aí o selo/frase manda
  if (g && !(/^(aveia|avena|oats?)$/.test(g[1]) && (selo || diz))) return estadoPerfil("nao", "Tem " + (NOME_ING[g[1]] || g[1]) + " nos ingredientes");
  if (c.tr.includes("en:gluten") || GL_GRAO.test(c.tracos)) return estadoPerfil("atencao", "Pode ter traços de glúten");
  if (selo) return estadoPerfil("ok", "Selo de sem glúten");
  if (diz) return estadoPerfil("ok", "O rótulo diz: não contém glúten");
  return estadoPerfil("atencao", c.t || c.al.length ? "Não achei glúten, mas a embalagem não confirma" : "Não deu pra confirmar");
}
function perfilLactose(c){
  const lim = c.sem.replace(LC_NEG, " ").replace(LEITE_NEG, " ");
  if (c.dito.lactose === true || LC_SIM.test(lim)) return estadoPerfil("nao", "O rótulo diz: contém lactose");
  if (c.lb.some(x => /^en:(no-lactose|lactose-free)$/.test(x))) return estadoPerfil("ok", "Selo de sem lactose");
  if (c.dito.lactose === false || c.t.search(LC_NEG) >= 0) return estadoPerfil("ok", "O rótulo diz: sem lactose");
  if (c.al.includes("en:milk") || c.alerg.includes("leite")) return estadoPerfil("nao", "Leite está nos alérgenos");
  const m = lim.match(LACTEO);
  if (m) return estadoPerfil("nao", "Tem " + (NOME_ING[m[1]] || m[1]) + " nos ingredientes");
  // deduzido da lista (ninguém declarou): a tela não escreve "Sem lactose", escreve "Sem leite na lista"
  return c.temIng ? { ...estadoPerfil("ok", LEITE_TRACO.test(c.tracos) ? "Sem leite nos ingredientes, mas pode ter traços" : "Sem leite nos ingredientes"), porLista: true } : estadoPerfil("atencao", "Não deu pra confirmar");
}
function perfilAcucar(c){
  const s = c.n.sugars_100g, g = s == null || s === "" || !isFinite(+s) ? null : +s, q = g == null ? "" : g.toFixed(0) + " g em 100 g";
  if (c.add) return estadoPerfil("nao", "Tem açúcar adicionado");
  if (g != null && g >= 15) return estadoPerfil("nao", c.temIng ? "Muito açúcar, mesmo sendo natural (" + q + ")" : "Muito açúcar (" + q + ")");
  if (!c.temIng) return estadoPerfil("atencao", "Não deu pra confirmar");
  return g == null ? estadoPerfil("atencao", "Sem açúcar adicionado, mas não sei o total") : estadoPerfil("ok", "Sem açúcar adicionado (" + q + ")");
}
/* d = produto no formato OFF (tags, nutriments, _rotulo da API); texto = onde procurar; temIng = achou a lista;
   add = o motor achou açúcar adicionado. Qualquer "nao" → evitar; "atencao" → no máximo moderação. */
function aplicarPerfis(out, perfis, d, texto, temIng, add){
  const lig = PERFIS.filter(k => perfis && perfis[k]);
  if (!lig.length) return;
  const t = nrm(texto).replace(/\s+/g, " ").trim(), rot = d._rotulo || {}, tags = k => Array.isArray(d[k]) ? d[k].map(String) : [];
  const c = { t, temIng, add, dito: rot.contem || {}, alerg: (rot.alergenos || []).map(nrm), al: tags("allergens_tags"), tr: tags("traces_tags"), lb: tags("labels_tags"),
    tracos: (t.match(TRACOS) || []).join(" "), sem: t.replace(TRACOS, " "), n: d.nutriments || {} };
  out.perfis = lig.map(id => ({ id, ...(id === "gluten" ? perfilGluten(c) : id === "lactose" ? perfilLactose(c) : perfilAcucar(c)) }));
  // Leitura parcial: "ok" só vale com o selo que veio da base; frase lida pela metade não confirma
  if (out.dados === "parcial") out.perfis.forEach(p => { if (p.estado === "ok" && !/^Selo/.test(p.motivo)) { p.estado = "atencao"; p.motivo = "Li só uma parte do rótulo: confere na embalagem"; delete p.porLista; } });
  const v0 = out.veredito;
  if (out.perfis.some(p => p.estado === "nao")) out.veredito = "evitar";
  else if (v0 === "comprar" && out.perfis.some(p => p.estado === "atencao")) out.veredito = "moderacao";
  if (out.veredito === "evitar") out.incerto = false;
  if (out.veredito !== v0) out.resumo = out.veredito === "evitar" ? "Não serve pro seu perfil." : "Pelo rótulo tá bom, mas confira pro seu perfil.";
}

/* 👶 é calculado DEPOIS dos perfis: "passa" só se o veredito final é comprar e a lista é confiável. v0 = veredito antes dos perfis.
   É o critério do app, não liberação médica: o texto manda conferir idade e alergia com o pediatra. */
function bebeDe(out, v0){
  const serve = out.veredito === "comprar" && out.dados === "ok";
  if (!serve && out.incerto) return { serve, semDados: true, motivo: "Faltam dados do rótulo pra dizer." };
  return { serve, motivo: serve ? "A lista não tem açúcar adicionado, adoçante nem corante artificial. Idade e alergia: confirma com o pediatra."
    : out.veredito !== v0 ? (out.veredito === "evitar" ? "Não serve pro seu perfil alimentar." : "Confira o rótulo pro seu perfil alimentar.") : "Tem ponto de atenção no rótulo." };
}
function avaliar(raw, isBaby, limpo, perfis){
  const ing = ingredientesDe(raw, limpo); const t = ing.texto; const full = nrm(raw);
  const vdAdd = full.match(/acucares adicionados[^%]{0,30}?(\d{1,3})\s*%/);
  const soTabela = !ing.achou && !!vdAdd;
  if (!ing.achou && !vdAdd) return { legivel: false, resumo: "Não achei a lista de ingredientes na foto. Tira mais de perto a parte escrita \"Ingredientes\", com luz e sem reflexo." };
  const dados = soTabela || ing.semOrdem ? "parcial" : qualidadeDe(ing.texto);
  if (dados === "nenhuma") return { legivel: false, resumo: "Isso não parece uma lista de ingredientes. Procura no rótulo a parte escrita \"Ingredientes\"." };
  const L = ing.lista, top3 = L.slice(0, 3).join(" | ");
  const bons = [], ruins = [], dicas = []; let pts = 0;
  const bad = (p, msg, dica) => { pts += p; ruins.push(msg); if (dica) dicas.push(dica); };

  // Mesma régua do perfil (acucarAdicionado): "não contém açúcar" / "sem adição de açúcares" não é açúcar adicionado.
  const acucarCedo = acucarAdicionado(top3), temAcucar = acucarAdicionado(t);
  const vd = vdAdd ? parseInt(vdAdd[1]) : null;
  if (vd != null && vd >= 20) bad(2, "Muito açúcar adicionado (" + vd + "% do dia numa porção)", "Uma porção já leva " + vd + "% do açúcar adicionado que dá pra comer no dia todo.");
  else if (vd != null && vd >= 8) bad(1, "Açúcar adicionado: " + vd + "% do dia por porção");
  // Mel/melado/rapadura como ÚNICO açúcar dos primeiros (granola, barrinha): conta, mas pesa menos que açúcar refinado/xarope.
  const soNatural = acucarCedo && !ACU_ADD.test(nrm(top3).replace(ACU_NEG, " ").replace(/(?<![a-z])(mel|melado|melaco|rapadura)(?![a-z])/g, " "));
  if (soTabela) {} else if (soNatural) bad(1, "Mel/melado entre os primeiros ingredientes", "Mel e melado são açúcar também: no começo da lista, é um dos ingredientes que mais tem.");
  else if (acucarCedo) bad(2, "Açúcar/xarope entre os primeiros ingredientes", "Quando o açúcar aparece no começo da lista, ele é um dos ingredientes que mais tem.");
  else if (temAcucar) { if (vd == null) bad(1, "Tem açúcar adicionado"); }
  else if (vd == null || vd === 0) bons.push("Sem açúcar adicionado");

  const ado = ["aspartame","sucralose","acessulfame","acesulfame","esulfame","neotame","ciclamato","sacarina"].filter(x => t.includes(x));
  if (ado.length || /edulcorante/.test(t)) bad(2, "Adoçante artificial" + (ado.length ? " (" + [...new Set(ado.map(x => x === "esulfame" || x === "acesulfame" ? "acessulfame" : x))].join(", ") + ")" : ""), ado.includes("aspartame") ? "Aspartame é o adoçante mais ligado a queixa de dor de cabeça." : "Adoçante artificial deixa doce sem açúcar, mas o app prefere produto sem ele.");
  else bons.push("Sem adoçante artificial");

  const cor = ["tartrazina","amarelo crepusculo","vermelho 40","bordeaux","ponceau","azul brilhante","azorrubina","eritrosina","caramelo iv","caramelo iii","indigotina"].filter(x => t.includes(x));
  if (cor.length || /corante artificial/.test(t)) bad(2, "Corante artificial" + (cor.length ? " (" + cor.join(", ") + ")" : ""), "Tartrazina e amarelo crepúsculo são corantes que em alguns países exigem alerta pra criança.");
  else if (/corante/.test(t)) ruins.push("Tem corante (parece natural)");

  const cons = ["benzoato","sorbato","nitrito","nitrato","dicarbonato","metabissulfito","propionato","bissulfito"].filter(x => t.includes(x));
  if (!cons.length && /conservador|conservante/.test(t)) cons.push("conservador");
  if (cons.length >= 2) bad(2, "Vários conservantes (" + cons.join(", ") + ")");
  else if (cons.length === 1) bad(1, cons[0] === "conservador" ? "Tem conservante" : "Tem conservante (" + cons[0] + ")");
  else bons.push("Sem conservante");

  if (/hidrogenada/.test(t)) bad(2, "Gordura hidrogenada", "Gordura hidrogenada pode ter gordura trans, que é melhor evitar.");
  else if (/gordura vegetal|oleo de palma|aceite vegetal|aceite de palma/.test(t)) bad(1, "Gordura vegetal/palma");

  // "artificial" tem que estar NO item do aroma: "aroma natural, corante artificial" não é aroma artificial
  if ((L.length ? L : t.split(/[,;]/)).some(x => /arom/.test(x) && /(artificial|identico ao natural)/.test(x))) bad(1, "Aromatizante artificial", "Aroma artificial reproduz o sabor; não vem da fruta.");
  if (/glutamato|realcador de sabor/.test(t)) bad(1, "Realçador de sabor (glutamato)");
  if (/^.{0,12}soro de le/.test(L[0] || "")) bad(2, "Soro de leite é o 1º ingrediente", "Soro de leite em 1º lugar é o que se vê em bebida láctea, que é uma categoria diferente do leite.");

  const suco = t.match(/suco[^%]{0,40}?\(?\s*(\d+[.,]?\d*)\s*%/);
  if (suco && parseFloat(suco[1].replace(",", ".")) < 10) bad(2, "Pouquíssima fruta (" + suco[1] + "%)", "O rótulo declara só " + suco[1] + "% de suco: o resto da lista é água e outros ingredientes.");

  // Cada família conta 1 vez: leite UHT traz tri/mono/difosfato (3 "fosfato") e não é "muitos estabilizantes"
  const aditivos = new Set(t.match(/(goma|carragena|carboximetilcelulose|polifosfato|edta|fosfato|citrato trissodico|lecitina|espessante|estabilizante|emulsificante|amido modificado)/g) || []).size;
  if (aditivos >= 4) bad(1, "Muitos espessantes/estabilizantes (" + aditivos + ")");

  if (/cafeina|guarana/.test(t) && isBaby) bad(2, "Tem cafeína");

  const n = L.length;
  if (soTabela) { ruins.push("Não consegui ler os ingredientes, só a tabela"); dicas.push("Pra análise completa, tira foto da lista de ingredientes também."); }
  if (!soTabela && n && n <= 5 && pts === 0) { bons.unshift("Lista curtinha (" + n + " ingredientes), comida de verdade"); dicas.unshift("Lista curta com tudo que dá pra reconhecer: esse é o tipo que vale levar."); }
  // Lista longa só pesa quando tem aditivo no meio: granola com 14 itens de verdade (castanha, semente, fruta) não é "industrial"
  else if (!soTabela && n >= 14 && /(corante|conserv|aromat|espessante|estabilizante|emulsificante|acidulante|edulcorante|realcador|antioxidante|regulador de acidez|antiumectante)/.test(t)) bad(1, "Lista longa (" + n + " ingredientes)");

  let v = pts >= 3 ? "evitar" : pts >= 1 ? "moderacao" : "comprar";
  if (isBaby && pts >= 2) v = "evitar";
  const tipo = (TIPOS.find(([re]) => re.test(full)) || [0, "Produto"])[1];
  const resumo = v === "comprar" ? "Rótulo sem pontos de atenção, pode levar." : v === "moderacao" ? "Tem ressalvas. De vez em quando tá ok." : "Tem vários pontos de atenção no rótulo. Melhor deixar na prateleira.";
  const comentario = (dicas.length ? dicas.slice(0, 2).join(" ") : "Nada que chame atenção no rótulo.") + (tipo !== "Produto" ? "" : "");
  const out = { legivel: true, produto: tipo, veredito: v, resumo, comentario, pontos_bons: bons.slice(0, 4), pontos_ruins: ruins.slice(0, 5), ingredientes: (soTabela || ing.semOrdem) ? "" : ing.texto.slice(0, 600), _pts: pts, _n: n };
  seguraIncerto(out, dados);
  v = out.veredito;
  aplicarPerfis(out, perfis, {}, raw, dados === "ok", (!soTabela && acucarAdicionado(t)) || (vd != null && vd > 0));
  if (isBaby) out.bebe = bebeDe(out, v);
  return out;
}
/* Comparar 2. `melhor`:
     "a" | "b"    = os dois têm dados e ESTE atende (não é "evitar" e passa em todo perfil ligado);
     "empate"     = os dois atendem e ficaram iguais;
     "nenhum"     = nenhum atende: sem indicação de compra (`relativo` diz quem tem menos pontos, sem endosso);
     "incompleto" = falta dado de um deles: não se compara conhecido com desconhecido.
   Ordem: dados → perfil → veredito → pontos → tamanho da lista. */
const NOTA_V = { comprar: 2, moderacao: 1, evitar: 0 };
function comparar(a, b, isBaby, perfis){
  const lg = x => !!x && x.legivel !== false;
  const pf = PERFIS.some(k => perfis && perfis[k]);
  const estados = x => pf && x && x.perfis ? x.perfis.map(p => p.estado) : [];
  const falha = x => estados(x).includes("nao"), confirma = x => estados(x).every(e => e === "ok");
  // Leitura parcial que JÁ deu "evitar" conta: o que falta ler só pode piorar.
  const sabe = x => lg(x) && ((x.dados || "ok") === "ok" || (x.dados === "parcial" && x.veredito === "evitar"));
  const atende = x => x.veredito !== "evitar" && confirma(x);
  const ordem = (x, y) => (NOTA_V[y.veredito] - NOTA_V[x.veredito]) || (x._pts - y._pts) || (x._n - y._n);
  let melhor, motivo, relativo = null, porPerfil = false;
  if (!sabe(a) || !sabe(b)) {
    melhor = "incompleto";
    const f = !sabe(a) && !sabe(b) ? "dos dois" : !sabe(a) ? "do A" : "do B";
    motivo = "Faltam dados " + f + " pra comparar.";
  } else {
    const va = atende(a), vb = atende(b);
    if (va && vb) { const o = ordem(a, b); melhor = o < 0 ? "a" : o > 0 ? "b" : "empate"; motivo = o ? "Rótulo mais limpo, com menos coisa industrial." : "Os dois ficaram parecidos pelo rótulo."; }
    else if (va || vb) {
      const o = va ? b : a;
      melhor = va ? "a" : "b"; porPerfil = pf && !confirma(o);
      motivo = !porPerfil ? "O outro tem vários pontos de atenção." : falha(o) ? "O outro não serve pro seu perfil." : "O outro não confirma o seu perfil no rótulo.";
    } else {
      melhor = "nenhum";
      motivo = pf && !confirma(a) && !confirma(b) ? (falha(a) && falha(b) ? "Nenhum dos dois serve pro seu perfil." : "Nenhum dos dois confirma o seu perfil no rótulo.") : "Nenhum dos dois passou.";
      if (a._pts !== b._pts) relativo = a._pts < b._pts ? "a" : "b";
    }
  }
  const w = melhor === "a" ? a : melhor === "b" ? b : null, l = melhor === "a" ? b : melhor === "b" ? a : null;
  const dif = [], baixa = x => x.charAt(0).toLowerCase() + x.slice(1);
  if (porPerfil) l.perfis.filter(p => p.estado !== "ok").slice(0, 1).forEach(p => dif.push("O outro: " + baixa(p.motivo)));
  if (w) l.pontos_ruins.filter(x => !w.pontos_ruins.includes(x)).slice(0, 3).forEach(x => dif.push("O outro: " + baixa(x)));
  const lado = x => ({ legivel: lg(x), produto: x && x.produto, veredito: x && x.veredito, resumo: x && x.resumo, incerto: !!(x && x.incerto) });
  const passaBebe = !!(w && w.bebe && w.bebe.serve);
  const res = {
    a: lado(a), b: lado(b), melhor, relativo, motivo,
    comentario: relativo ? "O " + relativo.toUpperCase() + " tem menos pontos de atenção, mas isso não é indicação de compra." : w ? w.comentario : null,
    diferencas: dif.slice(0, 3),
    bebe: !isBaby ? null : passaBebe ? "O escolhido passa no modo bebê. Idade e alergia: confirma com o pediatra."
      : melhor === "incompleto" ? "Faltam dados do rótulo pra dizer." : melhor === "empate" && a.bebe && a.bebe.serve && b.bebe && b.bebe.serve ? "Os dois passam no modo bebê. Idade e alergia: confirma com o pediatra." : "Nenhum dos dois passa no modo bebê."
  };
  if (isBaby) res.bebeEstado = passaBebe || /^Os dois/.test(res.bebe) ? "ok" : melhor === "incompleto" ? "atencao" : "nao";
  if (pf) {
    res.perfis = melhor === "incompleto" ? estadoPerfil("atencao", "Faltam dados pra conferir o seu perfil.")
      : w ? estadoPerfil("ok", "Pelo rótulo, o escolhido passa no seu perfil.")
      : melhor === "empate" ? estadoPerfil("ok", "Pelo rótulo, os dois passam no seu perfil.")
      : falha(a) && falha(b) ? estadoPerfil("nao", "Nenhum dos dois serve pro seu perfil.")
      : confirma(a) || confirma(b) ? estadoPerfil("atencao", "Só o " + (confirma(a) ? "A" : "B") + " passa no seu perfil, mas ele tem vários pontos de atenção.")
      : estadoPerfil("atencao", "Nenhum dos dois confirma o seu perfil no rótulo.");
  }
  return res;
}

/* Lupa frontal "ALTO EM" (RDC 429/2020 + IN 75/2020, Anexo XV):
   https://www.in.gov.br/en/web/dou/-/instrucao-normativa-in-n-75-de-8-de-outubro-de-2020-282071143
   Limite = [sólido/semissólido por 100 g, líquido por 100 ml], "maior ou igual" (limite exato conta). Sódio em mg, o resto em g.
   Açúcar: só o `added-sugars_100g` do OFF (total não vira adicionado: chute acusaria fruta e leite). */
const LUPA_LIM = { acucar: [15, 7.5], gordura: [6, 3], sodio: [600, 300] };
const LUPA_NOME = { acucar: "açúcar adicionado", gordura: "gordura saturada", sodio: "sódio" };
const LUPA_ROT = { acucar_adicionado: "acucar", gordura_saturada: "gordura", sodio: "sodio" };   // ids do rotulo.js → os daqui
/* Líquido pelo que o OFF traz: unidade da `quantity` (ml/l) manda; g/kg = sólido; sem unidade, categoria de bebida (sem pó).
   Sem nada = sólido, que é o limite MAIOR: na dúvida a lupa não acusa a mais. */
function ehLiquido(d){
  const q = nrm(d.quantity);
  if (/\d\s*(?:ml|cl|dl|l|lt|lts|litros?|litres?|liters?)(?![a-z])/.test(q)) return true;
  if (/\d\s*(?:kg|g|gr|grs|gramas?|mg)(?![a-z])/.test(q)) return false;
  const tags = (Array.isArray(d.categories_tags) ? d.categories_tags : []).join(" ");
  return /en:(?:beverages|waters|sodas|juices-and-nectars|drinkable-yogurts|dairy-drinks|milks|plant-based-milks)(?:\s|$)/.test(tags) && !/powder|instant|preparation|dry|mix/.test(tags);
}
/* IN 75, Anexo XVI: nestes alimentos a lupa é VEDADA (desde que sem ingrediente que agregue açúcar adicionado, gordura saturada ou sódio):
   in natura (NOVA 1), leites e leite em pó, leites fermentados, queijos, ovos, farinhas, azeite/óleos, sal, fórmulas infantis, suplementos, bebida alcoólica.
   O OFF não diz "sem adição": NOVA 1 já é isso; pelas categorias, só vale sem açúcar na lista. Só cala, nunca acusa. */
const LUPA_VEDADA = /en:(?:cheeses|milks|dried-milks|powdered-milks|fermented-milks|yogurts|eggs|flours|olive-oils|vegetable-oils|salts|infant-formulas|dietary-supplements|alcoholic-beverages)(?:\s|$)/;
// lista inteira: ingredientesDe corta e o açúcar sumia. Vale pra lupa E pra "Muito sal" (queijo e manteiga não levam ponto por sal).
const lupaVedada = (d, ing) => +d.nova_group === 1 || (LUPA_VEDADA.test((Array.isArray(d.categories_tags) ? d.categories_tags : []).join(" ")) && !(ing && acucarAdicionado(ing)));
function lupaDe(d, ing){
  const n = d.nutriments || {}, num = k => { const v = n[k]; return v == null || v === "" || !isFinite(+v) ? null : +v; };
  const na = num("sodium_100g"), sal = num("salt_100g");
  const dado = { acucar: num("added-sugars_100g"), gordura: num("saturated-fat_100g"), sodio: na != null ? na * 1000 : sal != null ? sal / 2.5 * 1000 : null };
  const vedada = lupaVedada(d, ing);
  const lido = (d._rotulo && Array.isArray(d._rotulo.altoEm) ? d._rotulo.altoEm : []).map(k => LUPA_ROT[k]);
  const liq = ehLiquido(d), un = liq ? "100 ml" : "100 g", res = [];
  for (const id of ["acucar", "gordura", "sodio"]) {
    const v = dado[id];
    if (v == null) { if (lido.includes(id)) res.push({ id, txt: "Alto em " + LUPA_NOME[id] + " (lido no rótulo)" }); continue; }   // sem o nutriente no OFF, vale a lupa que o rótulo mostra
    if (!vedada && v >= LUPA_LIM[id][liq ? 1 : 0] - 1e-9) res.push({ id, txt: "Alto em " + LUPA_NOME[id] + ": " + +v.toFixed(id === "sodio" ? 0 : 1) + (id === "sodio" ? " mg" : " g") + " em " + un });
  }
  return res;
}

const ENUM = { e951:"aspartame", e955:"sucralose", e950:"acessulfame", e961:"neotame", e952:"ciclamato", e954:"sacarina",
  e102:"tartrazina", e110:"amarelo crepusculo", e129:"vermelho 40", e124:"ponceau", e133:"azul brilhante", e150c:"caramelo iii", e150d:"caramelo iv", e122:"azorrubina", e127:"eritrosina", e132:"indigotina",
  e211:"benzoato", e212:"benzoato", e202:"sorbato", e200:"sorbato", e250:"nitrito", e252:"nitrato", e251:"nitrato", e242:"dicarbonato", e223:"metabissulfito", e282:"propionato", e621:"glutamato" };
function analisarProduto(d, isBaby, perfis){
  const ing = d.ingredients_text_pt || d.ingredients_text || "";
  const extras = (d.additives_tags || []).map(t => ENUM[t.replace(/^en:/, "")]).filter(Boolean);
  const texto = (ing + (extras.length ? ", " + extras.join(", ") : "")).trim();
  const dados = ing ? qualidadeDe(ing, { lido: !!d._lido, conferido: !!d._conferido }) : "nenhuma";
  let r;
  if (dados !== "nenhuma") r = avaliar(texto, isBaby, true);
  if (!r || r.legivel === false) r = { legivel: true, veredito: "moderacao", pontos_bons: [], pontos_ruins: ["A base não tem a lista de ingredientes desse produto"], comentario: "", _pts: 1, _n: 0, ingredientes: "" };
  const bons = r.pontos_bons || [], ruins = r.pontos_ruins || [];
  let pts = r._pts || 0;
  const nova = +d.nova_group || 0;
  if (nova === 4){ pts += 2; ruins.unshift("Ultraprocessado (NOVA 4)"); }
  else if (nova === 3){ pts += 1; ruins.unshift("Processado (NOVA 3)"); }
  else if (nova === 1){ bons.unshift("Alimento in natura ou minimamente processado (NOVA 1)"); }
  const n = d.nutriments || {};
  const acu = n.sugars_100g, sal = n.salt_100g;
  // mesma régua do perfil: "sem açúcar" não conta. Texto inteiro do OFF (já é a lista): ingredientesDe corta antes
  // de "ingrediente" e em 700 chars, e o açúcar sumia
  const temLista = dados !== "nenhuma", addIng = temLista && acucarAdicionado(ing);
  const acucarAdd = !temLista || addIng;
  // Lupa (Anvisa) no lugar da linha antiga do mesmo nutriente: 1 ponto cada, sem contar 2x. Sem lupa, "Muito açúcar"/"Muito sal" seguem valendo.
  // A gordura saturada só fala pela lupa (era um limite próprio de 5 g, sem ponto): 6 g/100 g sólido, 3 g/100 ml líquido.
  const lupa = lupaDe(d, ing), temLupa = id => lupa.some(x => x.id === id);
  if (acu != null && acu >= 22.5 && acucarAdd && !temLupa("acucar")){ pts += 1; ruins.push("Muito açúcar: " + (+acu).toFixed(0) + " g em 100 g"); }
  if (sal != null && sal >= 1.5 && !temLupa("sodio") && !lupaVedada(d, ing)){ pts += 1; ruins.push("Muito sal: " + (+sal).toFixed(1) + " g em 100 g"); }
  pts += lupa.length; ruins.unshift(...lupa.map(x => x.txt));
  let v = pts >= 3 ? "evitar" : pts >= 1 ? "moderacao" : "comprar";
  if (isBaby && pts >= 2) v = "evitar";
  const coment = [];
  if (nova === 4) coment.push("NOVA 4 é a classificação de ultraprocessado: feito na indústria com ingredientes que você não tem em casa.");
  if (nova === 1) coment.push("NOVA 1 é comida de verdade, do jeito que vem da natureza ou quase.");
  if (r.comentario && r.comentario !== "Nada que chame atenção no rótulo.") coment.push(r.comentario);
  const resumo = v === "comprar" ? "Pode levar tranquilo." : v === "moderacao" ? "Tem ressalvas. De vez em quando tá ok." : "Tem vários pontos de atenção no rótulo. Melhor deixar na prateleira.";
  const out = { legivel: true, produto: nomeProd(d), imagem: d.image_front_small_url || "", veredito: v, resumo,
    comentario: coment.slice(0, 2).join(" ") || (dados === "ok" ? "Rótulo sem nada que chame atenção." : ""), pontos_bons: bons.slice(0, 4), pontos_ruins: [...new Set(ruins)].slice(0, 6),
    ingredientes: ing.slice(0, 700), lupa: lupa.map(x => x.id), _pts: pts, _n: r._n || 0 };
  seguraIncerto(out, dados);
  v = out.veredito;
  aplicarPerfis(out, perfis, d, ing, dados === "ok", addIng);
  if (isBaby) out.bebe = bebeDe(out, v);
  return out;
}

globalThis.Regras = { ingredientesDe, avaliar, comparar, analisarProduto };
