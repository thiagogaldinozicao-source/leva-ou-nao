// Regressões de fluxo da auditoria de dez/2026: respostas atrasadas (OCR, câmera, busca), veredito velho na tela,
// abrir sem internet, migração do que já tava guardado e troca de versão do service worker.
// ML Kit e câmera são SIMULADOS aqui: nada disto prova Android/iPhone de verdade.
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";
import { sobe } from "./servidor.mjs";
import { mockOff, fx } from "./mock-off.mjs";

const OUT = process.env.E2E_OUT || path.join(os.tmpdir(), "leva-e2e");
mkdirSync(OUT, { recursive: true });
const AXE = createRequire(import.meta.url).resolve("axe-core/axe.min.js");
const T = { timeout: 40000 };
const CEL = { viewport: { width: 375, height: 740 }, isMobile: true, hasTouch: true };
const NOVO = "7890000000024", NOVO2 = "7890000000031";   // sem cadastro em nenhuma base
const ROTULO = "INGREDIENTES: ARROZ, FEIJÃO, SAL. NÃO CONTÉM GLÚTEN. FABRICADO NO BRASIL";

let browser, srv;
before(async () => { [browser, srv] = await Promise.all([chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] }), sobe()]); });
after(async () => { await browser?.close(); await srv?.desce(); });

async function abre(t, { ctxOpts = {}, init = null, arg = null, url = srv.url } = {}) {
  const ctx = await browser.newContext({ locale: "pt-BR", ...CEL, ...ctxOpts });
  t.after(() => ctx.close());
  const off = await mockOff(ctx), page = await ctx.newPage(), erros = [];
  page.on("pageerror", e => erros.push(e.message));
  if (init) await page.addInitScript(init, arg);
  await page.goto(url, { waitUntil: "load" });
  return { ctx, page, off, fim: () => assert.deepEqual(erros, [], "exceção na página") };
}
const digita = async (page, code, k = "A") => { await page.fill(`[data-code="${k}"]`, code); await page.click(`[data-ok="${k}"]`); };
const slot = (page, k = "A") => page.locator(`[data-found="${k}"]`);
const pronto = (page, k = "A") => page.waitForFunction(k => { const n = document.querySelector(`[data-found="${k}"] .nm`); return n && n.textContent !== "Buscando…"; }, k);
const carimbo = page => page.locator("#result:not(.hidden) .stamp").first();
const analisa = async (page, code) => { await digita(page, code); await pronto(page); await page.click("#go"); await carimbo(page).waitFor(); return carimbo(page).textContent(); };
const vazio = async page => { assert.equal(await page.locator("#result").isHidden(), true); assert.equal(await page.locator("#result").innerHTML(), "", "resultado velho esvaziado"); };

// App "nativo" de mentira: cada foto espera window.__ocr[i]() pra responder.
const nativo = () => {
  window.__ocr = [];
  window.Capacitor = { isNativePlatform: () => true, Plugins: { App: { addListener() {} }, CapacitorPluginMlKitTextRecognition: {
    detectText: () => new Promise((ok, erro) => window.__ocr.push({ ok: text => ok({ text }), erro: () => erro(new Error("x")) })) } } };
};
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const fotografa = (page, k = "A") => page.setInputFiles(`[data-found="${k}"] .ler input[type=file]`, { name: "r.png", mimeType: "image/png", buffer: PNG });
const ocr = (page, i, texto) => page.waitForFunction(i => window.__ocr.length > i, i).then(() => page.evaluate(([i, x]) => window.__ocr[i].ok(x), [i, texto]));
const guardado = (page, k) => page.evaluate(k => JSON.parse(localStorage.getItem("levaounao:" + k)), k);

describe("auditoria: fluxos", { concurrency: 2 }, () => {
  it("OCR atrasado: trocou de produto no meio → o rótulo não gruda no código novo", T, async t => {
    const { page, fim } = await abre(t, { init: nativo });
    await digita(page, NOVO); await pronto(page); await fotografa(page);
    await page.waitForFunction(() => window.__ocr.length === 1);
    await slot(page).locator('[aria-label="Trocar produto"]').click();
    await digita(page, NOVO2); await pronto(page);
    await ocr(page, 0, ROTULO);
    await page.waitForTimeout(300);
    assert.match(await slot(page).innerText(), new RegExp(NOVO2));
    assert.equal(await slot(page).locator(".ler-ta").count(), 0, "texto do produto velho não aparece");
    assert.equal(await guardado(page, "base"), null, "nada salvo");
    assert.equal(await page.locator("#status").textContent(), "");
    await fim();
  });

  it("duas fotos rápidas: vale a última, mesmo se a 1ª responder depois; nada salvo antes de confirmar", T, async t => {
    const { page, fim } = await abre(t, { init: nativo });
    await digita(page, NOVO); await pronto(page);
    await fotografa(page); await page.waitForFunction(() => window.__ocr.length === 1);
    await fotografa(page); await page.waitForFunction(() => window.__ocr.length === 2);
    await ocr(page, 1, ROTULO);
    await slot(page).locator(".ler-ta").waitFor();
    await ocr(page, 0, "INGREDIENTES: AÇÚCAR, CORANTE, ASPARTAME, SUCRALOSE, BENZOATO");
    await page.waitForTimeout(300);
    assert.equal(await slot(page).locator(".ler-ta").inputValue(), "Arroz, feijão, sal. Não contém glúten");
    assert.equal(await guardado(page, "base"), null, "só salva depois de conferir");
    // sem dizer o que é, não analisa (não chuta "comida")
    await slot(page).getByText("Tá completo, analisar").click();
    assert.match(await page.locator("#status").textContent(), /Toca no que é/);
    await page.click('.tipo label:has([value="alimento"])');
    await slot(page).getByText("Tá completo, analisar").click();
    await carimbo(page).waitFor();
    assert.equal(await carimbo(page).textContent(), "Pode levar");
    const b = await guardado(page, "base");
    assert.deepEqual([b[NOVO]._categoria, b[NOVO]._conferido], ["alimento", true]);
    assert.ok(!JSON.stringify(b).includes("data:image"), "sem foto");
    await fim();
  });

  it("OCR sem lista (FABRICADO NO BRASIL) avisa e não analisa; erro do leitor não trava e dá pra digitar", T, async t => {
    const { page, fim } = await abre(t, { init: nativo });
    await digita(page, NOVO); await pronto(page); await fotografa(page);
    for (let i = 0; i < 4; i++) await ocr(page, i, "FABRICADO NO BRASIL");   // tenta as 4 rotações
    await page.waitForFunction(() => /Não achei a lista/.test(document.querySelector("#status").textContent));
    await vazio(page);
    await fotografa(page); await page.waitForFunction(() => window.__ocr.length === 5);
    await page.evaluate(() => window.__ocr[4].erro());
    await page.waitForFunction(() => /Preparando o leitor/.test(document.querySelector("#status").textContent));
    await slot(page).getByText("Prefiro digitar").click();
    await page.click('.tipo label:has([value="alimento"])');
    await slot(page).locator(".ler-ta").fill("FABRICADO NO BRASIL");
    await slot(page).getByText("Tá completo, analisar").click();
    assert.match(await page.locator("#status").textContent(), /não parece lista/);
    await vazio(page);
    await fim();
  });

  it("'Só li um pedaço' não dá verde; Completar rótulo reabre a caixa e aí sim libera", T, async t => {
    const { page, fim } = await abre(t);
    await page.click("label:has(#baby)");
    await digita(page, NOVO); await pronto(page);
    await page.click('.tipo label:has([value="alimento"])');
    await slot(page).locator(".ler-ta").fill("Arroz, feijão");
    await slot(page).getByText("Só li um pedaço").click();
    await carimbo(page).waitFor();
    assert.equal(await carimbo(page).textContent(), "Faltam dados");
    const txt = await page.locator("#result").innerText();
    assert.match(txt, /leitura parcial/); assert.match(txt, /👶 Faltam dados/); assert.doesNotMatch(txt, /Sem açúcar adicionado|Passa no modo/);
    await page.getByText("Completar rótulo").click();
    await vazio(page);
    assert.equal(await page.evaluate(() => document.activeElement.className), "ler-ta", "foco na caixa");
    assert.equal(await slot(page).locator(".ler-ta").inputValue(), "Arroz, feijão");
    await slot(page).getByText("Tá completo, analisar").click();
    await carimbo(page).waitFor();
    assert.equal(await carimbo(page).textContent(), "Pode levar");
    await fim();
  });

  it("corrigir rótulo de produto da base: a correção vale depois de recarregar", T, async t => {
    const { page, fim } = await abre(t);
    assert.equal(await analisa(page, fx["iogurte-natural"].code), "Pode levar");
    await page.getByText("Corrigir rótulo").click();
    await slot(page).locator(".ler-ta").fill("Açúcar, xarope de glicose, aspartame, corante artificial");
    await slot(page).getByText("Tá completo, analisar").click();
    await carimbo(page).waitFor();
    assert.equal(await carimbo(page).textContent(), "Deixa na prateleira");
    await page.reload({ waitUntil: "load" });
    assert.equal(await analisa(page, fx["iogurte-natural"].code), "Deixa na prateleira");
    await fim();
  });

  // câmera: getUserMedia só responde quando o teste manda
  const camera = () => {
    window.__cam = []; window.__tracks = [];
    navigator.mediaDevices.getUserMedia = () => new Promise(ok => window.__cam.push(() => {
      const c = document.createElement("canvas"); c.width = c.height = 16; c.getContext("2d").fillRect(0, 0, 16, 16);
      const s = c.captureStream(5); window.__tracks.push(...s.getTracks()); ok(s);
    }));
  };
  const vivas = page => page.evaluate(() => window.__tracks.map(x => x.readyState));
  it("câmera que abre atrasada: fechada no meio não religa, e a trilha tardia é parada", T, async t => {
    const { page, fim } = await abre(t, { init: camera });
    await page.click('[data-scan="A"]'); await page.click("#scanClose");
    assert.equal(await page.evaluate(() => document.activeElement.dataset.scan), "A", "foco volta pro botão de escanear");
    await page.evaluate(() => window.__cam[0]());
    await page.waitForFunction(() => window.__tracks[0]?.readyState === "ended");
    assert.equal(await page.locator("#scanner").isHidden(), true);
    // abre de novo com a 1ª ainda pendente: só a 2ª fica
    await page.click('[data-scan="A"]'); await page.click("#scanClose"); await page.click('[data-scan="A"]');
    await page.evaluate(() => { window.__cam[2](); });
    await page.waitForFunction(() => window.__tracks.length === 2 && document.querySelector("#cam").srcObject);
    await page.evaluate(() => window.__cam[1]());
    await page.waitForFunction(() => window.__tracks.length === 3 && window.__tracks[2].readyState === "ended");
    assert.deepEqual(await vivas(page), ["ended", "live", "ended"]);
    // foi pro fundo: para tudo
    await page.evaluate(() => { Object.defineProperty(document, "hidden", { value: true, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); });
    assert.deepEqual(await vivas(page), ["ended", "ended", "ended"]);
    // pro fundo ENQUANTO abre
    await page.evaluate(() => Object.defineProperty(document, "hidden", { value: false, configurable: true }));
    await page.click('[data-scan="A"]');
    await page.evaluate(() => { Object.defineProperty(document, "hidden", { value: true, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); window.__cam[3](); });
    await page.waitForFunction(() => window.__tracks[3]?.readyState === "ended");
    assert.equal(await page.locator("#scanner").isHidden(), true);
    await page.evaluate(() => Object.defineProperty(document, "hidden", { value: false, configurable: true }));
    await page.click('[data-scan="A"]'); await page.keyboard.press("Escape");
    assert.equal(await page.locator("#scanner").isHidden(), true, "Esc fecha");
    await fim();
  });

  it("dois códigos seguidos: a resposta lenta do 1º não entra no lugar do 2º", T, async t => {
    const { page, fim } = await abre(t);
    let solta; const espera = new Promise(ok => { solta = ok; });
    await page.route(new RegExp("/product/" + fx.nescau.code), async r => { await espera; await r.fallback(); });
    await digita(page, fx.nescau.code);
    await slot(page).locator('[aria-label="Cancelar"]').click();
    await digita(page, fx.agua.code); await pronto(page);
    solta(); await page.waitForTimeout(300);
    assert.match(await slot(page).innerText(), /Água mineral/);
    await fim();
  });

  it("veredito velho some: produto novo, remover, erro, modo; perfil/bebê refazem na hora", T, async t => {
    const { page, fim } = await abre(t);
    assert.equal(await analisa(page, fx["iogurte-natural"].code), "Pode levar");
    await page.click('label:has([data-perfil="lactose"])');
    assert.equal(await carimbo(page).textContent(), "Deixa na prateleira", "perfil ligado refaz sem tocar em Analisar");
    await page.click('label:has([data-perfil="lactose"])');
    assert.equal(await carimbo(page).textContent(), "Pode levar");
    await slot(page).locator('[aria-label="Trocar produto"]').click();
    await vazio(page);
    await analisa(page, fx.agua.code);
    await page.click("#tabTwo"); await vazio(page);
    assert.match(await page.locator("#slotATitle").textContent(), /Produto A · pronto/);
    assert.match(await page.locator("#slotBTitle").textContent(), /Produto B · falta ler/);
    await digita(page, fx.nescau.code, "B"); await pronto(page, "B");
    await page.click("#go"); await page.locator("#result .crown").waitFor();
    await slot(page, "B").locator('[aria-label="Trocar produto"]').click();
    await vazio(page);
    await digita(page, fx.nescau.code, "B"); await pronto(page, "B");
    await page.click("#tabOne"); await page.click("#tabTwo");
    assert.equal(await slot(page, "B").innerHTML(), "", "B antigo não reaparece");
    assert.equal(await page.locator('[data-code="B"]').inputValue(), "");
    await fim();
  });

  it("comparar: dois reprovados → 'Nenhum dos dois'; sem dados → 'Faltam dados'", T, async t => {
    const { page, fim } = await abre(t);
    await page.click("#tabTwo");
    await digita(page, fx.nescau.code, "A"); await digita(page, fx.toddy.code, "B"); await pronto(page, "A"); await pronto(page, "B");
    await page.click("#go");
    assert.equal(await page.locator("#result .crown").textContent(), "Nenhum dos dois");
    assert.doesNotMatch(await page.locator("#result").innerText(), /Leva o/);
    await page.locator("#result").screenshot({ path: path.join(OUT, "comparar-nenhum.png") });
    await page.route(/\/product\/7890000000048/, r => r.fulfill({ status: 200, headers: { "access-control-allow-origin": "*" }, contentType: "application/json", body: JSON.stringify({ status: 1, product: { product_name: "Mistério" } }) }));
    await slot(page, "B").locator('[aria-label="Trocar produto"]').click();
    await digita(page, "7890000000048", "B"); await pronto(page, "B");
    await page.click("#go");
    assert.equal(await page.locator("#result .crown").textContent(), "Faltam dados");
    await fim();
  });

  it("base com erro não é 'não cadastrado': 500 diz fora do ar, ↻ resolve; irmã fora do ar avisa; miss fica em cache", T, async t => {
    const { page, off, fim } = await abre(t);
    let quebra = true, n = 0;
    await page.route(/openfoodfacts\.org\/api\/v2\/product/, r => { n++; return quebra ? r.fulfill({ status: 500, headers: { "access-control-allow-origin": "*" }, body: "" }) : r.fallback(); });
    await digita(page, fx.agua.code); await pronto(page);
    assert.match(await slot(page).innerText(), /Base fora do ar/);
    assert.equal(n, 2, "1 tentativa + 1 repetição, e para");
    quebra = false;
    await slot(page).locator('[aria-label="Tentar de novo"]').click();
    await page.waitForFunction(() => /Água mineral/.test(document.querySelector('[data-found="A"]').innerText));
    await slot(page).locator('[aria-label="Trocar produto"]').click();
    await page.route(/openbeautyfacts/, r => r.abort());
    await digita(page, NOVO); await pronto(page);
    assert.match(await slot(page).innerText(), /base fora do ar/);
    await page.unroute(/openbeautyfacts/);
    await slot(page).locator('[aria-label="Tentar de novo"]').click();
    await page.waitForFunction(() => /não cadastrado/.test(document.querySelector('[data-found="A"]').innerText));
    const antes = off.produto;
    await slot(page).locator('[aria-label="Trocar produto"]').click();
    await digita(page, NOVO); await pronto(page);
    assert.equal(off.produto, antes, "'não tem' não consulta de novo dentro do prazo");
    await fim();
  });

  it("sem internet: histórico reabre com o mesmo veredito e diz de quando é, sem foto guardada", T, async t => {
    const { ctx, page, fim } = await abre(t);
    await page.evaluate(() => navigator.serviceWorker.ready);
    const vered = {};
    for (const p of ["nescau", "iogurte-natural", "biscoito-recheado"]) {
      vered[p] = await analisa(page, fx[p].code);
      await page.click("#result .again"); await page.click("#scanClose");
    }
    assert.ok(!JSON.stringify(await guardado(page, "cache")).match(/image|data:/), "sem foto nem endereço de foto");
    await page.reload({ waitUntil: "load" });
    await ctx.setOffline(true);
    await page.route(/world\.open/, r => r.abort("internetdisconnected"));
    await page.reload({ waitUntil: "load" });   // o app em si também abre
    for (const p of ["nescau", "iogurte-natural", "biscoito-recheado"]) {
      const nome = fx[p].product_name_pt || fx[p].product_name;
      await page.locator("#histList button", { hasText: nome }).click();
      await page.waitForFunction(n => document.querySelector("#result:not(.hidden) .pname")?.textContent.includes(n), nome);
      assert.equal(await carimbo(page).textContent(), vered[p], p);
      assert.match(await page.locator("#result .src").textContent(), /dados salvos em \d\d\/\d\d\/\d{4}/);
    }
    await page.locator("#result").screenshot({ path: path.join(OUT, "offline.png") });
    await fim();
  });

  it("migração: copia o que era do app, ignora o de outro site, não apaga nada; apagar é um por um", T, async t => {
    const velho = { hist: [{ name: "Água", v: "comprar", code: "7891910000197" }], fav: [{ nome: "de outro site" }],
      perfis: { lactose: true }, base: { [NOVO]: { ingredients_text_pt: "FABRICADO NO BRASIL", product_name: "Produto X", _lido: true, salvoEm: 1 } } };
    const { page, fim } = await abre(t, { arg: velho, init: v => { if (localStorage.getItem("__ja")) return; localStorage.setItem("__ja", "1"); for (const k in v) localStorage.setItem(k, JSON.stringify(v[k])); } });
    assert.deepEqual(await guardado(page, "hist"), velho.hist);
    assert.equal(await guardado(page, "fav"), null, "lista de outro site não entra");
    for (const k in velho) assert.deepEqual(await page.evaluate(k => JSON.parse(localStorage.getItem(k)), k), velho[k], k + " original intacto");
    assert.equal(await page.locator('[data-perfil="lactose"]').isChecked(), true);
    // leitura antiga sem categoria: abre pra conferir, não vira comida "Pode levar"
    await digita(page, NOVO); await pronto(page);
    assert.equal(await slot(page).locator(".ler-ta").inputValue(), "FABRICADO NO BRASIL");
    assert.equal(await page.locator("#go").isDisabled(), true);
    await page.click("#sobreBtn"); await page.click("#guardado summary");
    const b = page.locator(".limpa", { hasText: "Recentes" });
    await b.click(); assert.equal((await guardado(page, "hist")).length, 1, "1 toque só pergunta");
    await b.click(); assert.equal(await guardado(page, "hist"), null);
    assert.equal(await page.evaluate(() => localStorage.getItem("hist")), null, "cópia antiga deste app sai junto quando a pessoa manda");
    assert.ok(await guardado(page, "base"), "o resto fica");
    assert.ok(await page.evaluate(() => localStorage.getItem("fav")), "de outro site: intocado");
    await page.screenshot({ path: path.join(OUT, "guardado.png") });
    await page.reload({ waitUntil: "load" });
    assert.equal(await guardado(page, "hist"), null, "não volta depois de apagar");
    await fim();
  });

  it("SW: conexão cai no meio da atualização → abre inteiro na versão boa; completa → entra; troca de versão do SW idem", T, async t => {
    let versao = 1, quebrado = null, lento = null;
    const s2 = await sobe({
      falhar: p => p === quebrado ? 500 : null,
      trocar: (p, corpo) => versao === 1 ? null : p === "/" || p === "/index.html" ? String(corpo).replace("<h1>Leva ou não?</h1>", `<h1>V${versao}</h1>`)
        : p === "/regras.js" ? `${corpo}\nglobalThis.VREGRAS=${versao};` : p === "/sw.js" && versao >= 3 ? String(corpo).replace(/"v8"/, '"v9"') : null,
    });
    t.after(() => s2.desce().catch(() => {}));
    const { page, fim } = await abre(t, { url: s2.url });
    const estado = () => page.evaluate(() => [document.querySelector("h1").textContent, globalThis.VREGRAS ?? 1]);
    const caches_ = () => page.evaluate(async () => (await caches.keys()).filter(n => n.startsWith("levaounao-")).sort());
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    versao = 2; quebrado = "/regras.js";
    await page.reload({ waitUntil: "load" });
    assert.deepEqual(await estado(), ["Leva ou não?", 1], "não mistura index novo com regras velhas");
    quebrado = null;
    await page.reload({ waitUntil: "load" });
    assert.deepEqual(await estado(), ["V2", 2]);
    // SW novo que não consegue baixar tudo: o v8 continua no comando, com o cache inteiro
    versao = 3; quebrado = "/lib/zxing_reader.wasm";
    await page.reload({ waitUntil: "load" });
    await page.waitForTimeout(1500);
    assert.ok((await caches_()).includes("levaounao-v8"), "última versão boa continua");
    quebrado = null;
    await page.evaluate(() => navigator.serviceWorker.getRegistration().then(r => r.update()));
    await page.waitForFunction(async () => { const k = (await caches.keys()).filter(n => n.startsWith("levaounao-")); return k.length === 1 && k[0] === "levaounao-v9"; });
    await s2.desce();
    await page.reload({ waitUntil: "load" });
    assert.deepEqual(await estado(), ["V3", 3], "sem servidor, abre no v9 completo");
    await fim();
  });

  for (const [nome, vp] of [["320", [320, 568]], ["360", [360, 740]], ["390", [390, 844]], ["430", [430, 932]], ["deitado", [740, 360]], ["zoom200", [188, 370]]]) {
    it(`tela ${nome}: sem rolagem lateral, toque ≥ 44 px, axe zero (início, cartão, comparar, rótulo)`, T, async t => {
      const { page, fim } = await abre(t, { ctxOpts: { viewport: { width: vp[0], height: vp[1] }, reducedMotion: "reduce" } });
      const mede = async onde => {
        const m = await page.evaluate(() => ({ rolagem: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          pequenos: [...document.querySelectorAll("button, .perfis label, .tipo label, .alt label, summary")].filter(e => e.offsetParent !== null && !e.closest("dialog:not([open])"))
            .map(e => [e.textContent.trim().slice(0, 25), e.getBoundingClientRect()]).filter(([, r]) => r.height > 0 && r.height < 43.5).map(([x, r]) => x + " " + r.height),
          fora: [...document.querySelectorAll("button, h1, .stamp, .crown, .nav span, input:not([type=file])")].filter(e => e.offsetParent !== null && !e.closest("dialog:not([open])"))
            .filter(e => { const r = e.getBoundingClientRect(); return r.width > 1 && (r.left < -1 || r.right > innerWidth + 1 || e.scrollWidth > e.clientWidth + 2 && e.tagName === "BUTTON"); }).map(e => e.textContent.trim().slice(0, 25) || e.placeholder),
          campo: Math.min(999, ...[...document.querySelectorAll("[data-code]")].filter(e => e.offsetParent).map(e => e.clientWidth)) < 95,
          anima: document.getAnimations().filter(a => a.playState === "running").length }));
        assert.deepEqual(m, { rolagem: 0, pequenos: [], fora: [], campo: false, anima: 0 }, onde);
        await page.addScriptTag({ path: AXE });
        const v = await page.evaluate(() => axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"] }).then(r => r.violations.map(v => v.id + " " + v.nodes.map(n => n.target.join(" ")).slice(0, 3).join("|"))));
        assert.deepEqual(v, [], "axe: " + onde);
        await page.screenshot({ path: path.join(OUT, `aud-${nome}-${onde}.png`) });
      };
      await mede("inicio");
      await page.click('[data-scan="A"]'); await page.waitForFunction(() => document.querySelector("#cam").videoWidth > 0);
      await mede("camera");
      await page.click("#scanClose");
      await page.click("label:has(#baby)"); await page.click('label:has([data-perfil="gluten"])');
      await analisa(page, fx.nescau.code); await mede("cartao");
      await page.click("#tabTwo"); await digita(page, fx.toddy.code, "B"); await pronto(page, "B"); await page.click("#go"); await page.locator("#result .crown").waitFor(); await mede("comparar");
      await page.click("#tabOne"); await slot(page).locator('[aria-label="Trocar produto"]').click();
      await digita(page, NOVO); await pronto(page); await mede("rotulo");
      await fim();
    });
  }

  it("teclado: Tab chega em tudo, Enter analisa e o foco vai pro resultado", T, async t => {
    const { page, fim } = await abre(t, { ctxOpts: { isMobile: false, hasTouch: false } });
    await page.focus('[data-code="A"]'); await page.keyboard.type(fx.agua.code); await page.keyboard.press("Enter"); await pronto(page);
    await page.focus("#go"); await page.keyboard.press("Enter"); await carimbo(page).waitFor();
    assert.equal(await page.evaluate(() => document.activeElement.id), "result");
    await page.waitForFunction(() => /Pode levar\. .*Água/.test(document.querySelector("#aviso").textContent));   // o que o leitor de tela anuncia
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement.textContent), "Analisar outro");
    await fim();
  });
});
