// Regressões da auditoria de dez/2026: cada caso aqui já deu uma resposta perigosa (indicar produto ruim,
// selo verde em texto que não é lista, vencedor por falta de dado). Mudou o motor? Estes não podem voltar.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const raiz = new URL("../", import.meta.url);
for (const f of ["categorias", "regras", "rotulo"]) vm.runInThisContext(readFileSync(new URL(`www/${f}.js`, raiz), "utf8"), { filename: `www/${f}.js` });
const { analisarProduto, avaliar, comparar } = globalThis.Regras, { ler, qualidade } = globalThis.Rotulo, C = globalThis.Categorias;

const base = (ing, extra = {}) => ({ product_name_pt: "Teste", nutriments: {}, ingredients_text_pt: ing, ...extra });
const lido = (ing, conferido, extra = {}) => base(ing, { _lido: true, _conferido: conferido, ...extra });
const RUIM = base("Açúcar, xarope de glicose, corante tartrazina, aspartame");
const PIOR = base("Açúcar, gordura hidrogenada, corante artificial, sucralose, benzoato, sorbato");
const BOM = base("Leite, fermento lácteo"), BOM2 = base("Arroz, feijão, sal"), MEDIO = base("Leite, cacau, sal, açúcar");
const SEM = base(""), PARTE = lido("Arroz, feijão", false), PARTE_RUIM = lido("Açúcar, aspartame, corante artificial", false);
const ILEGIVEL = { legivel: false, resumo: "não li" };
const GL = { gluten: true }, SELO = { labels_tags: ["en:no-gluten"] };
const an = (d, bebe = false, perfis = null) => d.legivel === false ? d : analisarProduto(d, bebe, perfis);

test("comparar: tabela de casos, dos dois lados", () => {
  const casos = [
    // [nome, A, B, esperado, perfis]
    ["ambos evitar", RUIM, PIOR, "nenhum"],
    ["ambos evitar, iguais", RUIM, RUIM, "nenhum"],
    ["ambos sem ingredientes", SEM, SEM, "incompleto"],
    ["um ilegível, outro bom", BOM, ILEGIVEL, "incompleto"],
    ["dois ilegíveis", ILEGIVEL, ILEGIVEL, "incompleto"],
    ["sem ingredientes × conhecido ruim", RUIM, SEM, "incompleto"],
    ["sem ingredientes × conhecido bom", BOM, SEM, "incompleto"],
    ["leitura parcial limpa × conhecido ruim", RUIM, PARTE, "incompleto"],
    ["leitura parcial já reprovada × bom", BOM, PARTE_RUIM, "a"],
    ["empate de verdade", BOM, BOM, "empate"],
    ["bom × ruim", BOM, RUIM, "a"],
    ["bom × médio", BOM, MEDIO, "a"],
    ["médio × ruim", MEDIO, RUIM, "a"],
    ["glúten: selo ganha de quem não confirma, mesmo com mais ingrediente", base("arroz, sal", SELO), base("arroz"), "a", GL],
    ["glúten: ninguém confirma", base("arroz"), base("arroz, sal"), "nenhum", GL],
    ["glúten: um não confirma, outro tem trigo", base("arroz"), base("farinha de trigo"), "nenhum", GL],
    ["glúten: os dois com trigo", base("farinha de trigo"), base("trigo, sal"), "nenhum", GL],
    ["glúten: os dois com selo empatam", base("arroz", SELO), base("arroz", SELO), "empate", GL],
  ];
  const vira = { a: "b", b: "a" };
  for (const [nome, a, b, quer, perfis] of casos) {
    const ra = an(a, false, perfis), rb = an(b, false, perfis);
    assert.equal(comparar(ra, rb, false, perfis).melhor, quer, nome);
    assert.equal(comparar(rb, ra, false, perfis).melhor, vira[quer] || quer, nome + " (invertido)");
  }
});

test("comparar: ambos ruins mostram o relativo, sem endosso; modo bebê e perfil não dizem 'ok'", () => {
  const c = comparar(an(RUIM, true), an(PIOR, true), true);
  assert.ok(["a", "b"].includes(c.relativo));
  assert.match(c.comentario, /não é indicação de compra/);
  assert.equal(c.bebeEstado, "nao");
  assert.equal(comparar(an(SEM, true), an(BOM, true), true).bebeEstado, "atencao");
  const g = comparar(an(base("arroz"), false, GL), an(base("arroz, sal"), false, GL), false, GL);
  assert.equal(g.perfis.estado, "atencao");
});

test("texto de embalagem não é lista de ingredientes: nada verde, conferido ou não", () => {
  for (const t of ["FABRICADO NO BRASIL", "Indústria Brasileira", "Validade: ver na tampa", "Peso líquido 500 g", "CNPJ 00.000.000/0001-00", "xpto zzz"]) {
    for (const conf of [false, true]) {
      const r = an(lido(t, conf), true, { gluten: true, lactose: true, acucar: true });
      assert.equal(r.dados, "nenhuma", t);
      assert.notEqual(r.veredito, "comprar", t);
      assert.equal(r.incerto, true, t);
      assert.equal(r.bebe.serve, false, t);
      assert.ok(r.perfis.every(p => p.estado !== "ok"), t);
      assert.ok(!r.pontos_bons.some(x => /^Sem /.test(x)), t);
      const cos = C.avaliar({ ...lido(t, conf), _categoria: "cosmetico" });
      assert.equal(cos.incerto, true, "cosmético: " + t);
    }
    if (t !== "xpto zzz") assert.equal(ler(t).ingredientes, null, t);
  }
  assert.equal(an(base("FABRICADO NO BRASIL")).dados, "nenhuma", "vindo da base aberta também");
  assert.equal(avaliar("FABRICADO NO BRASIL", true, true, { lactose: true }).legivel, false);
  assert.equal(avaliar("Ingredientes: FABRICADO NO BRASIL", false).legivel, false);
});

test("leitura não conferida acusa o que achou, mas nunca libera; conferida libera", () => {
  const p = { lactose: true }, t = "Arroz, feijão, sal";
  const parte = an(lido(t, false), true, p), toda = an(lido(t, true), true, p);
  assert.deepEqual([parte.dados, parte.veredito, parte.incerto, parte.bebe.serve, parte.perfis[0].estado], ["parcial", "moderacao", true, false, "atencao"]);
  assert.deepEqual([toda.dados, toda.veredito, toda.incerto, toda.bebe.serve, toda.perfis[0].estado], ["ok", "comprar", undefined, true, "ok"]);
  assert.equal(an(PARTE_RUIM).veredito, "evitar");
  assert.equal(an(lido("Leite, cacau", false), false, p).perfis[0].estado, "nao", "achou leite: vale mesmo na leitura parcial");
  assert.equal(an(lido("Arroz. Não contém glúten.", false), false, GL).perfis[0].estado, "atencao", "frase em leitura não conferida não é declaração");
  assert.equal(an(lido("Arroz. Não contém glúten.", true), false, GL).perfis[0].estado, "ok");
});

test("lactose deduzida da lista não é declaração; bebê manda conferir com pediatra", () => {
  const l = x => an(base(x), false, { lactose: true }).perfis[0];
  assert.equal(l("Arroz, sal").porLista, true);
  assert.equal(l("Leite, enzima lactase. Zero lactose").porLista, undefined);
  assert.match(l("Arroz, sal. Pode conter leite.").motivo, /pode ter traços/);
  assert.match(an(BOM, true).bebe.motivo, /pediatra/);
});

test("qualidade: comida de um item só vale; cosmético usa outro vocabulário", () => {
  for (const x of ["mel", "ovo", "sal", "Castanha do Brasil", "Tâmaras desidratadas", "INS 330"]) assert.equal(qualidade(x), "ok", x);
  assert.equal(qualidade("arroz, xpto, zzz, yyy", { lido: true, conferido: true }), "parcial", "maioria sem sentido = leitura ruim");
  assert.equal(qualidade("Aqua, Glycerin, Parfum", { lido: true, conferido: true, quimica: true }), "ok");
});

test("rótulo inteiro: separa a lista e guarda as frases de alérgeno", () => {
  const r = ler("BISCOITO\nINGREDIENTES: FARINHA DE TRIGO, SAL. ALÉRGICOS: CONTÉM TRIGO. PODE CONTER LEITE. CONTÉM GLÚTEN. INFORMAÇÃO NUTRICIONAL porção 30 g. FABRICADO NO BRASIL");
  assert.equal(r.ingredientes, "Farinha de trigo, sal.");
  assert.equal(r.avisos, "Alérgicos: contém trigo. Pode conter leite. Contém glúten");
});
