/* ---------- leitura do rótulo por REGRAS (sem IA) ----------
   Entra o texto que o aparelho leu (ML Kit no Android, "Escanear Texto" do iOS ou digitado)
   e sai: ingredientes limpos, alérgenos, lupa "ALTO EM" e se contém glúten/lactose.
   Script clássico (sem import/export): o app carrega com <script src="rotulo.js"> e a API
   (Worker) com `import "../../www/rotulo.js"`. Os dois usam globalThis.Rotulo.ler(texto).
   Tudo dentro da função pra não colidir com nomes do index.html. */
(function () {
  "use strict";

  /* minúsculas e sem acento, UM caractere por caractere: os índices batem com o texto original */
  function dobra(s) {
    let out = "";
    for (let i = 0; i < s.length; i++) {
      const f = s[i].normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
      out += f.length === 1 ? f : (f[0] || " ");
    }
    return out;
  }

  /* limpeza do texto inteiro: caracteres invisíveis, traços/aspas tortos, hifenização e quebras de linha */
  function preLimpa(bruto) {
    let t = String(bruto == null ? "" : bruto).normalize("NFC");
    t = t.replace(/\r\n?/g, "\n")
      .replace(/[​-‍⁠﻿­]/g, "")
      .replace(/[\t\f\v  -   　]/g, " ")
      .replace(/[‐-―−]/g, "-")
      .replace(/[‘’‛´`]/g, "'")
      .replace(/[“”«»]/g, '"')
      .replace(/[•●▪■◦]/g, ",");
    // "EMULSIFI-\nCANTE" → "EMULSIFICANTE"; "castanha-\nde-caju" mantém o hífen
    t = t.replace(/(\p{L})-[ ]*\n[ ]*(?=(\p{L}+))/gu, (m, a, prox) => /^(de|do|da|dos|das|e)$/i.test(prox) ? a + "-" : a);
    return t.replace(/[ ]*\n+[ ]*/g, " ").replace(/ {2,}/g, " ").trim();
  }

  /* cabeçalho "INGREDIENTES:" (com os erros comuns do OCR: I↔1↔l↔|) */
  const RE_INGR = /(?<![a-z0-9])[i1l|]ngred[i1l|]en?t[e3]?s?(?![a-z])/g;
  const RE_PULA = /^[\s:;.\-\/]*(?:[i1l|]ngred[i1l|]en?t[e3]?s?(?![a-z])[\s:;.\-]*)?/; // "Ingredientes/Ingredients:"

  /* onde a lista acaba. [regex no texto dobrado, "local"] — local = não corta se estiver dentro de parênteses,
     ex.: "chocolate (contém leite)" */
  const FIM = [
    [/(?<![a-z])alerg[i1l]c|(?<![a-z])alergen/g, true],
    [/(?<![a-z])podem? conter(?![a-z])/g, true],
    [/(?<![a-z])(?:nao )?cont[e3]m(?![a-z])/g, true],
    [/(?<![a-z0-9])[i1l|]ngred[i1l|]ent/g, false], // a lista de novo, em outro idioma
    [/informacao nutricional|tabela nutricional|nutrition facts|informacion nutricional/g, false],
    [/(?<![a-z])porcao(?![a-z])|(?<![a-z])porcion(?![a-z])|valor(?:es)? energetic|valores? diarios?|%\s?vd(?![a-z])|(?<![a-z])kcal(?![a-z])/g, false],
    [/(?<![a-z])alto ?em(?![a-z])/g, false],
    [/(?<![a-z])modo de (?:preparo|preparar|usar|uso|conservar|conservacao)|(?<![a-z])(?:conservar|conserve|conservacao|validade|consumir)(?![a-z])|(?<![a-z])apos aberto/g, false],
    [/(?<![a-z])(?:fabricad[oa]|produzid[oa]|distribuid[oa]|embalad[oa]|importad[oa]) (?:por|e)(?![a-z])|(?<![a-z])(?:fabricacao|lote|sac|cnpj|cep)(?![a-z])|industria brasileira|(?<![a-z])peso liquido/g, false],
    [/(?<![a-z])(?:colorido|aromatizado) artificialmente/g, false],
    [/(?<![a-z])www\.|https?:/g, false],
  ];

  /* true se a posição i está dentro de um "( ... )" próximo */
  function dentroParenteses(f, i) {
    const antes = f.slice(Math.max(0, i - 80), i), depois = f.slice(i, i + 80);
    if (antes.lastIndexOf("(") <= antes.lastIndexOf(")")) return false;
    const fecha = depois.indexOf(")"), abre = depois.indexOf("(");
    return fecha >= 0 && (abre < 0 || fecha < abre);
  }

  function achaFim(f, ini) {
    let fim = f.length;
    for (const [re, local] of FIM) {
      re.lastIndex = ini;
      let m;
      while ((m = re.exec(f)) && m.index < fim) {
        if (!(local && dentroParenteses(f, m.index))) { fim = m.index; break; }
      }
    }
    return fim;
  }

  /* lixo de OCR, espaços e pontuação; rótulo TODO EM MAIÚSCULA vira frase normal */
  function limpaLista(s) {
    s = s.replace(/[^\p{L}\p{N}\s,.;:()\[\]%\/\-'&+*]/gu, " ");
    s = s.split(/\s+/).filter(w => w && (/[\p{L}\p{N}]/u.test(w) || /^[,;.:()%&]+$/.test(w))).join(" ");
    s = s.replace(/\s+([,.;:)\]%])/g, "$1")
      .replace(/([(\[])\s+/g, "$1")
      .replace(/,(?=\S)/g, (m, i, str) => /\d/.test(str[i - 1] || "") && /\d/.test(str[i + 1] || "") ? "," : ", ")
      .replace(/;(?=\S)/g, "; ")
      .replace(/([,;:.])(?:\s*[,;:])+/g, "$1")
      .replace(/\(\s*\)/g, "")
      .replace(/\s{2,}/g, " ")
      .replace(/^[\s,.;:\-)\]]+/, "")
      .replace(/[\s,;:\-(\[]+$/, "")
      .trim();
    const up = (s.match(/\p{Lu}/gu) || []).length, lo = (s.match(/\p{Ll}/gu) || []).length;
    if (up + lo > 10 && up > 0.7 * (up + lo)) {
      s = s.toLowerCase()
        .replace(/(?<![\p{L}])ins(?![\p{L}])/gu, "INS")
        .replace(/(?<![\p{L}])(vitaminas?) ([abcdek])(\d{0,2})(?![\p{L}\d])/gu, (m, v, l, n) => v + " " + l.toUpperCase() + n)
        .replace(/^\P{L}*\p{L}/u, c => c.toUpperCase());
    }
    return s;
  }

  function achaIngredientes(t, f) {
    RE_INGR.lastIndex = 0;
    const m = RE_INGR.exec(f);
    let ini = 0;
    if (m) { ini = m.index + m[0].length; ini += RE_PULA.exec(f.slice(ini))[0].length; }
    const s = limpaLista(t.slice(ini, achaFim(f, ini)));
    if (s.replace(/\P{L}/gu, "").length < 3) return null;
    // sem o cabeçalho, só aceita se tem cara de lista (vírgula) ou é curto ("leite integral")
    if (!m && !/,/.test(s) && s.length > 60) return null;
    if (qualidade(s, { quimica: true }) === "nenhuma") return null;   // só frase de embalagem ("Fabricado no Brasil")
    return s;
  }

  /* alérgenos da lista oficial (RDC 26/2015), só do "CONTÉM"; "PODE CONTER" (traços) fica de fora */
  const ALERG = [
    ["trigo", /(?<![a-z])trigo(?![a-z])/], ["centeio", /(?<![a-z])centeio/], ["cevada", /(?<![a-z])cevada/],
    ["aveia", /(?<![a-z])aveia/], ["crustáceos", /(?<![a-z])crustace/], ["ovos", /(?<![a-z])ovos?(?![a-z])/],
    ["peixes", /(?<![a-z])peixes?(?![a-z])/], ["amendoim", /(?<![a-z])amendoi[mn]/], ["soja", /(?<![a-z])soja(?![a-z])/],
    ["leite", /(?<![a-z])leites?(?![a-z])/], ["amêndoa", /(?<![a-z])amendoas?(?![a-z])/], ["avelã", /(?<![a-z])avelas?(?![a-z])/],
    ["castanha-de-caju", /(?<![a-z])caju(?![a-z])/], ["castanha-do-pará", /castanhas?[- ]d[oa][- ](?:para|brasil)(?![a-z])/],
    ["macadâmia", /(?<![a-z])macadamia/], ["nozes", /(?<![a-z])noz(?:es)?(?![a-z])/], ["pecã", /(?<![a-z])pecas?(?![a-z])/],
    ["pistache", /(?<![a-z])pistache/], ["pinoli", /(?<![a-z])(?:pinoli|pinhao|pinhoes)/], ["látex natural", /(?<![a-z])latex(?![a-z])/],
  ];
  function achaAlergenos(f) {
    const segs = [];
    const re = /(?<![a-z])alerg[i1l]c[a-z]*|(?<![a-z])alergen[a-z]*|(?<!nao )(?<![a-z])cont[e3]m(?![a-z])/g;
    let m;
    while ((m = re.exec(f))) {
      const ini = m.index + m[0].length;
      let fim = Math.min(f.length, ini + 200);
      const corte = f.slice(ini, fim).search(/\.(?:\s|$)|[()]|(?<![a-z])podem? conter|(?<![a-z])tracos?(?![a-z])/);
      if (corte >= 0) fim = ini + corte;
      segs.push(f.slice(ini, Math.min(fim, achaFim(f, ini))));
    }
    const txt = segs.join(" | ");
    const achou = ALERG.filter(([, re2]) => re2.test(txt)).map(([nome]) => nome);
    if (/(?<![a-z])castanhas?(?![a-z])/.test(txt) && !achou.some(a => a.startsWith("castanha"))) achou.push("castanhas");
    return achou;
  }

  /* lupa frontal: "ALTO EM AÇÚCAR ADICIONADO / GORDURA SATURADA / SÓDIO" */
  function achaAltoEm(f) {
    const achou = new Set();
    const re = /(?<![a-z])alto ?em(?![a-z])/g;
    let m;
    while ((m = re.exec(f))) {
      const palavras = f.slice(m.index + m[0].length, m.index + m[0].length + 80).split(/[^a-z0-9]+/).filter(Boolean);
      for (const w of palavras) {
        if (/^a[cs]uca/.test(w)) achou.add("acucar_adicionado");
        else if (/^g[o0]rdur/.test(w)) achou.add("gordura_saturada");
        else if (/^s[o0]di/.test(w)) achou.add("sodio");
        else if (!(w === "e" || w === "em" || w === "alto" || /^adicionad/.test(w) || /^saturad/.test(w))) break;
      }
    }
    return ["acucar_adicionado", "gordura_saturada", "sodio"].filter(k => achou.has(k));
  }

  /* "CONTÉM GLÚTEN" → true · "NÃO CONTÉM GLÚTEN" / "sem"/"zero" → false · nada escrito → null */
  function simNao(f, palavra) {
    const neg = new RegExp("(?<![a-z])(?:nao cont[e3]m|sem|zero|isent[oa] de|livre de) ?" + palavra + "(?![a-z])", "g");
    const pos = new RegExp("(?<![a-z])cont[e3]m ?" + palavra + "(?![a-z])");
    const temNeg = neg.test(f);
    if (pos.test(f.replace(neg, " "))) return true;
    return temNeg ? false : null;
  }

  /* ---------- qualidade da lista ----------
     Texto lido não é lista só porque existe: "FABRICADO NO BRASIL" não tem ingrediente nenhum.
     Cada item é útil (não é frase de embalagem) e conhecido (palavra de comida/aditivo; `quimica` = cosmético, pet e limpeza).
     Volta: "nenhuma" = não dá pra analisar · "parcial" = só acusa, nunca libera · "ok".
     Lido do rótulo (lido) só chega a "ok" quando a pessoa confirmou que a lista tá inteira (conferido). */
  const EMBALAGEM = /(?<![a-z])(?:fabricad|distribuid|embalad[oa] (?:por|em)|produzid[oa] (?:por|no|na|em)|industria(?:lizado)? (?:brasil|e comerc|por)|cnpj|validade|lote(?![a-z])|peso liq|conteudo liq|informac|tabela nutri|porc(?:ao|oes)|kcal|valor(?:es)? (?:energ|diar)|www|https?:|ligue|telefone|atendimento|sac(?![a-z])|cep(?![a-z])|registro|ministerio|anvisa|conserv(?:ar|e)(?![a-z])|consumir|mante[rn]h?a?(?![a-z]) (?:em|sob|refrig)|modo de|apos abert|agite|recicl|codigo de barras|made in|manufactured|best before)|^(?:n[oa] |d[oa] )?brasil$/;
  const COMIDA = new RegExp("(?<![a-z])(?:" + ("agua|sal(?![a-z])|a[cg]ucar|azucar|mel(?![a-z])|melado|melaco|rapadura|xarope|glicose|glucose|frutose|sacarose|lactose|lactase|maltodextrina|dextrose|caramelo|" +
    "leite|soro|nata|creme|manteiga|margarina|queijo|requeij|iogurte|ricota|whey|caseina|coalho|quimosina|ferment|levedura|cultura|lactobac|streptoc|bifido|" +
    "farinha|farelo|trigo|milho|arroz|aveia|cevada|centeio|malte|quinoa|amaranto|linhaca|chia|gergelim|sorgo|amido|fecula|fuba|polvilho|tapioca|semola|semolina|cereal|cereais|granola|flocos|fibra|inulina|polidextrose|psyllium|gluten|massa|pao|biscoito|" +
    "ovo|gema|clara|albumina|carne|bovin|suin|frango|peru(?![a-z])|peixe|atum|sardinha|salmao|bacalhau|camarao|figado|toucinho|bacon|presunto|colageno|gelatina|proteina|" +
    "feijao|feijoes|soja|ervilha|lentilha|grao de bico|graos?|amendoim|castanha|noz(?:es)?(?![a-z])|amendoa|avela|macadamia|pistache|semente|girassol|" +
    "oleo|azeite|azeitona|gordura|palma|canola|algodao|vinagre|cacau|chocolate|cafe|cafeina|cha(?![a-z])|mate(?![a-z])|guarana|coco(?![a-z])|" +
    "fruta|suco|polpa|pure|nectar|maca(?:s)?(?![a-z])|banana|uva|laranja|limao|limoes|manga|mamao|morango|goiaba|maracuja|abacaxi|abacate|acai|acerola|caju|pera(?:s)?(?![a-z])|pessego|ameixa|tamara|figo|damasco|melancia|melao|framboesa|mirtilo|amora|cereja|cranberry|tangerina|kiwi|passas?|" +
    "tomate|cebola|alho|cenoura|batata|mandioca|aipim|inhame|abobora|beterraba|espinafre|couve|brocolis|repolho|alface|pepino|pimentao|pimenta|palmito|cogumelo|champignon|vegeta|legume|hortalica|verdura|" +
    "salsa|cebolinha|oregano|manjericao|louro|coentro|cominho|curcuma|acafrao|canela|cravo|gengibre|mostarda|paprica|noz-moscada|urucum|alecrim|tempero|especiaria|condimento|erva|baunilha|menta|hortela|" +
    "ins ?\\d|e ?\\d{3}|aroma|aromatizante|corante|conserva(?:dor|nte)|acidulante|antioxidante|espessante|estabilizante|emulsificante|emulsionante|edulcorante|umectante|antiumectante|realcador|regulador|melhorador|gelificante|sequestrante|glaceante|espumante|" +
    "acido|citric|ascorb|lecitina|goma|pectina|carragena|celulose|xantana|guar(?![a-z])|sorbato|benzoato|nitrito|nitrato|propionato|bissulfito|metabissulfito|fosfato|difosfato|trifosfato|polifosfato|citrato|carbonato|bicarbonato|lactato|acetato|cloreto|sulfato|glutamato|inosinato|guanilato|" +
    "aspartame|sucralose|acessulfame|acesulfame|sacarina|ciclamato|neotame|estevia|stevia|esteviol|eritritol|xilitol|sorbitol|maltitol|taumatina|tartrazina|eritrosina|betacaroteno|carmim|cochonilha|" +
    "vitamina|mineral|minerais|calcio|ferro(?![a-z])|zinco|sodio|potassio|magnesio|extrato|concentrado|alcool|vinho|lupulo|" +
    "water|salt|sugar|syrup|honey|milk|cream|butter|cheese|yogh?urt|flour|wheat|corn|maize|rice|oats?(?![a-z])|barley|rye|starch|egg|beef|pork|chicken|fish|tuna|soy|bean|pea(?:s|nut)|nuts?(?![a-z])|almond|cashew|seed|oil|vinegar|cocoa|coffee|tea(?![a-z])|fruit|juice|apple|orange|lemon|grape|strawberr|tomato|onion|garlic|carrot|potato|vegetable|spice|pepper|yeast|flavou?r|colou?r|preservative|lecithin|gum(?![a-z])|acid|extract|vitamin|protein|" +
    "harina|trigo|maiz|leche|huevo|aceite|jarabe|levadura|almidon|zumo|jugo|manzana|naranja|avena|cebada|centeno|conservante|colorante|saborizante") + ")");
  const QUIMICA = /(?<![a-z])(?:aqua|glycer|glicer|sodium|disodium|potassium|cetea|cetyl|stear|estear|laur|cocam|coco|parfum|perfume|fragran|phenox|fenox|benz|paraben|metil|methyl|etil|ethyl|propil|propyl|butyl|dimethic|dimetic|silic|cera(?![a-z])|wax|parafin|petrolat|vaselin|tensoativ|surfact|sulf|clor|chlor|hipoclor|hidrox|hydrox|perox|quatern|enzima|alcali|branqueador|opacificant|veiculo|sequestr|edta|titan|mica(?![a-z])|zinc|allant|alanto|panth|pant[eo]n|toco|limonene|linalool|citronell|geraniol|subproduto|by-?product|visceras|meal|taurin|dl-|metionin|lisin|bht|bha|etoxiquin|quirera|poliquat|polyquat|carbomer|acryl|acril|peg-?\d|ci ?\d{5})/;
  function qualidade(texto, op) {
    const o = op || {};
    const itens = dobra(preLimpa(texto)).split(/[,;:()\[\]|]|\.(?=\s|$)|\s(?:e|and|y)\s/).map(x => x.trim())
      .filter(x => x.replace(/[^a-z]/g, "").length >= 3 && !/^ingred/.test(x));
    const uteis = itens.filter(x => !EMBALAGEM.test(x));
    if (!uteis.length) return "nenhuma";
    const sabe = uteis.filter(x => COMIDA.test(x) || (o.quimica && QUIMICA.test(x))).length;
    if (o.lido) return !sabe ? "nenhuma" : o.conferido && sabe * 2 >= uteis.length ? "ok" : "parcial";
    return sabe || o.quimica ? "ok" : "parcial";   // base aberta em língua que as regras não leem: não dá pra dizer que tá limpo
  }

  /* frases de alérgeno/traço/glúten/lactose que vêm fora da lista: sem elas o perfil perderia o "CONTÉM GLÚTEN" */
  function achaAvisos(t, f) {
    const re = /(?<![a-z])(?:alerg[i1l]c[a-z]*|alergen[a-z]*|podem? conter|(?:nao )?cont[e3]m(?![a-z])|(?:sem|zero|livre de|isent[oa] de) (?:glute[nm]|lactose))/g;
    const out = [];
    let m, ate = 0;
    while ((m = re.exec(f))) {
      if (m.index < ate || dentroParenteses(f, m.index)) continue;
      const resto = f.slice(m.index, m.index + 220);
      let fim = resto.search(/\.(?:\s|$)/);
      const corte = resto.slice(1).search(/informacao nutricional|tabela nutricional|(?<![a-z])porcao|(?<![a-z])ingred|(?<![a-z])(?:conservar|validade|lote|fabricad|produzid|distribuid|cnpj|sac)(?![a-z])/);
      if (corte >= 0 && (fim < 0 || corte + 1 < fim)) fim = corte + 1;
      if (fim < 0) fim = resto.length;
      ate = m.index + fim;
      out.push(limpaLista(t.slice(m.index, ate)));
    }
    return [...new Set(out.filter(Boolean))].join(". ");
  }

  function ler(texto) {
    const t = preLimpa(texto), f = dobra(t);
    return {
      ingredientes: achaIngredientes(t, f),
      avisos: achaAvisos(t, f),
      alergenos: achaAlergenos(f),
      altoEm: achaAltoEm(f),
      contem: { gluten: simNao(f, "glute[nm]"), lactose: simNao(f, "lactose") },
    };
  }

  globalThis.Rotulo = { ler, qualidade };
})();
