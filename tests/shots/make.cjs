// Generates the tutorial screenshots (src/tuto/img/*.jpg) by driving the built app.
// Usage: npm run build && NODE_PATH=$(npm root -g) node tests/shots/make.cjs [filter]
const L = require("./lib.cjs");
const fs = require("fs");
const path = require("path");
const boxStl = require("./stlbox.cjs");
const { T, settle, click, setParam, snap, screenOf, tapWorld, newProject, addBox, addCylinder } = L;

const only = process.argv[2] || "";
const failures = [];
let page;

async function scenario(name, fn) {
  if (only && !name.includes(only)) return;
  try {
    await fn(page);
    console.log("  ok  ", name);
  } catch (e) {
    failures.push(name);
    console.log(" FAIL ", name, "->", String(e.message).split("\n").slice(0, 8).join(" | "));
    // get back to a clean state
    try { await page.reload(); await page.waitForFunction(() => window.__app && window.__app.engineReady, null, { timeout: 120000 }); await settle(page); } catch { /* ignore */ }
  }
}

const sk = (p, pt) => p.evaluate((q) => window.__sketch.toScreen(q), pt);
const skClick = async (p, pt) => { const s = await sk(p, pt); await p.mouse.click(s.x, s.y); await p.waitForTimeout(160); };
async function openSketch(p, plane = "top") {
  await click(p, "tool-sketch"); await click(p, "plane-" + plane);
  await p.waitForSelector(T("sketch-editor")); await p.waitForTimeout(500);
}
async function drawRect(p, a = [-15, -10], b = [15, 10]) { await click(p, "tool-rect"); await skClick(p, a); await skClick(p, b); }
async function drawCircle(p, c = [0, 0], q = [6, 0]) { await click(p, "tool-circle"); await skClick(p, c); await skClick(p, q); }
/** Box with a hole in its top face. */
async function demoPart(p) {
  await addBox(p);
  await tapWorld(p, [10, 5, 20]);
  await click(p, "act-hole"); await settle(p);
  await setParam(p, "p-dia", 8);
  await click(p, "edit-ok"); await settle(p);
}
async function tapEdgeMid(p, mid) { await tapWorld(p, mid); }

async function main() {
  const server = await L.startServer();
  const { browser, ctx } = await L.launch();
  try {
    page = await L.freshPage(ctx);
    const p0 = page;

    // ------------------------------------------------------------------ prise en main
    await scenario("ecran", async (p) => { await newProject(p, "Support"); await demoPart(p); await snap(p, "ecran-1"); });
    await scenario("gestes", async (p) => { await snap(p, "gestes-1", ["fit"]); });
    await scenario("vues", async (p) => { await click(p, "views-btn"); await snap(p, "vues-1", ["css:[data-testid=views-sheet] .tile"].slice(0, 0)); await p.keyboard.press("Escape"); });
    await scenario("ortho", async (p) => { await snap(p, "ortho-1", ["ortho"]); });
    await scenario("selection", async (p) => {
      await tapWorld(p, [-10, 5, 20]); await snap(p, "selection-1", ["context-menu"]);
      await p.keyboard.press("Escape"); await tapWorld(p, [0, -50, 0].map((v, i) => [0, -15, 20][i])); await snap(p, "selection-2", ["context-menu"]);
    });
    await scenario("annuler", async (p) => { await tapWorld(p, [-40, 40, 0]); await snap(p, "annuler-1", ["undo", "redo"]); });
    await scenario("hors-ligne", async () => {
      const c2 = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 1, locale: "fr-FR" });
      const p = await L.freshPage(c2);
      await click(p, "menu-btn"); await p.locator(T("menu-update")).scrollIntoViewIfNeeded(); await snap(p, "hors-ligne-1", ["menu-update"]); await c2.close();
    });

    // ------------------------------------------------------------------ formes
    const shapeShot = (id, shape, name, prep) => scenario(name, async (p) => {
      await newProject(p); await click(p, "tool-shapes"); await click(p, "shape-" + shape); await settle(p);
      if (prep) await prep(p);
      await snap(p, id);
      await click(p, "edit-cancel"); await settle(p);
    });
    await shapeShot("forme-cube-1", "box", "forme-cube", async (p) => { await setParam(p, "p-w", 40); await setParam(p, "p-d", 30); await setParam(p, "p-h", 20); });
    await shapeShot("forme-cylindre-1", "cylinder", "forme-cylindre", async (p) => { await setParam(p, "p-r", 20); await setParam(p, "p-h", 30); });
    await shapeShot("forme-sphere-1", "sphere", "forme-sphere");
    await shapeShot("forme-cone-1", "cone", "forme-cone");
    await shapeShot("forme-prisme-1", "prism", "forme-prisme");
    await shapeShot("forme-trapeze-1", "trapezoid", "forme-trapeze");
    await shapeShot("forme-tige-1", "screw", "forme-tige", async (p) => { await p.locator(T("screw-fit-extra")).scrollIntoViewIfNeeded(); });
    await scenario("formes-noel", async (p) => {
      await newProject(p); await click(p, "tool-shapes"); await p.locator(T("shape-cane")).scrollIntoViewIfNeeded(); await p.waitForTimeout(300);
      await snap(p, "formes-noel-1", ["shape-star"]);
      await click(p, "shape-star"); await settle(p); await snap(p, "formes-noel-2", ["p-n"]); await click(p, "edit-cancel"); await settle(p);
    });
    await scenario("forme-position", async (p) => {
      await newProject(p); await click(p, "tool-shapes"); await click(p, "shape-cylinder"); await settle(p);
      await p.evaluate(() => { document.querySelector("details.more").open = true; }); await p.waitForTimeout(300);
      await snap(p, "forme-position-1", ["css:details.more summary", "axis"]); await click(p, "edit-cancel"); await settle(p);
    });
    await scenario("formes-modes", async (p) => {
      await newProject(p); await addBox(p); await click(p, "tool-shapes"); await click(p, "shape-cylinder"); await settle(p);
      await snap(p, "formes-modes-1", ["mode"]); await click(p, "edit-cancel"); await settle(p);
    });

    // ------------------------------------------------------------------ esquisse
    await scenario("esquisse-plan", async (p) => { await newProject(p); await click(p, "tool-sketch"); await snap(p, "esquisse-plan-1", ["plane-top"]); await p.keyboard.press("Escape"); });
    await scenario("esquisse-face", async (p) => {
      await newProject(p); await addBox(p); await tapWorld(p, [-10, 5, 20]);
      await snap(p, "esquisse-face-1", ["act-sketch-face"]);
      await click(p, "act-sketch-face"); await p.waitForSelector(T("sketch-editor")); await p.waitForTimeout(500);
      await drawRect(p, [2, 2], [18, 12]); await click(p, "tool-select"); await snap(p, "esquisse-face-2");
      await click(p, "sketch-cancel"); await p.waitForTimeout(300);
      const d = p.locator(T("confirm-discard")); if (await d.count()) await d.click();
      await settle(p);
    });
    const sketchShot = (name, img, draw, hl = []) => scenario(name, async (p) => {
      await newProject(p); await openSketch(p); await draw(p); await snap(p, img, hl);
      await p.keyboard.press("Escape"); await p.waitForTimeout(250);
      if (!(await p.locator(T("sketch-cancel")).isVisible())) throw new Error("sketch closed");
      await click(p, "sketch-cancel"); await p.waitForTimeout(300);
      const d = p.locator(T("confirm-discard")); if (await d.count()) await d.click();
      await settle(p);
    });
    await sketchShot("outil-selection", "outil-selection-1", async (p) => { await drawRect(p); await click(p, "tool-select"); await skClick(p, [0, 10]); await p.waitForTimeout(300); }, ["sketch-inspector"]);
    await sketchShot("outil-ligne", "outil-ligne-1", async (p) => {
      await click(p, "tool-line"); for (const q of [[-15, -10], [15, -10], [10, 12], [-15, 8]]) await skClick(p, q); await skClick(p, [-15, -10]);
    }, ["tool-line"]);
    await sketchShot("outil-rectangle", "outil-rectangle-1", async (p) => { await drawRect(p); }, ["tool-rect"]);
    await sketchShot("outil-cercle", "outil-cercle-1", async (p) => { await drawCircle(p, [0, 0], [10, 0]); }, ["tool-circle"]);
    await sketchShot("outil-arc", "outil-arc-1", async (p) => { await click(p, "tool-arc"); await skClick(p, [-15, 0]); await skClick(p, [15, 0]); await skClick(p, [0, 12]); }, ["tool-arc"]);
    await sketchShot("outil-polygone", "outil-polygone-1", async (p) => { await click(p, "tool-polygon"); await skClick(p, [0, 0]); await skClick(p, [12, 0]); }, ["tool-polygon", "polygon-sides"]);
    await sketchShot("outil-ellipse", "outil-ellipse-1", async (p) => { await click(p, "tool-ellipse"); await skClick(p, [0, 0]); await skClick(p, [16, 9]); }, ["tool-ellipse"]);
    await sketchShot("conge-2d", "conge-2d-1", async (p) => { await drawRect(p); await click(p, "tool-corner"); await skClick(p, [15, 10]); await p.waitForTimeout(300); }, ["tool-corner"]);
    await sketchShot("accroches", "accroches-1", async (p) => { await drawRect(p); await click(p, "snap-options"); await p.waitForTimeout(300); }, ["snap-sheet"]);
    await sketchShot("cotes", "cotes-1", async (p) => { await drawRect(p); await click(p, "tool-select"); await skClick(p, [0, 10]); await p.waitForTimeout(300); }, ["sketch-inspector"]);
    await sketchShot("aide-forme", "aide-forme-1", async (p) => {
      await drawRect(p, [-20, -12], [20, 12]); await click(p, "tool-select"); await skClick(p, [0, 12]); await click(p, "sketch-construction");
      await drawCircle(p, [0, 0], [6, 0]); await click(p, "tool-select"); await p.waitForTimeout(200);
    }, ["sketch-construction"]);
    await sketchShot("contraintes", "contraintes-1", async (p) => {
      await click(p, "tool-line"); for (const q of [[-15, -10], [14, -8], [12, 10]]) await skClick(p, q); await click(p, "line-finish");
      await click(p, "sketch-constraints"); await p.waitForTimeout(400);
    }, ["constraints-sheet"]);
    await scenario("extrusion", async (p) => {
      await newProject(p); await openSketch(p); await drawRect(p); await click(p, "sketch-done"); await settle(p);
      await setParam(p, "p-dist", 15); await snap(p, "extrusion-1", ["mode", "symmetric"]);
      await click(p, "edit-ok"); await settle(p);
      // reopen the sketch on the same plane
      await openSketch(p); await click(p, "tool-select"); await snap(p, "esquisse-rouvrir-1", ["sketch-profile-state"]);
      await click(p, "sketch-cancel"); await p.waitForTimeout(300);
      const d = p.locator(T("confirm-discard")); if (await d.count()) await d.click();
      await settle(p);
    });
    await scenario("revolution", async (p) => {
      await newProject(p); await openSketch(p, "front"); await drawRect(p, [4, 0], [12, 20]); await click(p, "sketch-done"); await settle(p);
      await click(p, "edit-cancel"); await settle(p);
      await click(p, "tool-history"); await click(p, "hist-revolve"); await settle(p);
      await snap(p, "revolution-1", ["rev-axis"]); await click(p, "edit-cancel"); await settle(p);
    });

    // ------------------------------------------------------------------ opérations 3D
    await scenario("trou", async (p) => {
      await newProject(p); await addBox(p); await tapWorld(p, [10, 5, 20]); await click(p, "act-hole"); await settle(p);
      await setParam(p, "p-dia", 8); await snap(p, "trou-1", ["hole-type"]); await click(p, "edit-cancel"); await settle(p);
    });
    await scenario("conge", async (p) => {
      await newProject(p); await addBox(p); await tapEdgeMid(p, [0, -15, 20]); await click(p, "act-fillet"); await settle(p);
      await setParam(p, "p-r", 4); await snap(p, "conge-1"); await click(p, "edit-cancel"); await settle(p);
    });
    await scenario("chanfrein", async (p) => {
      await newProject(p); await addBox(p); await tapEdgeMid(p, [0, -15, 20]); await click(p, "act-chamfer"); await settle(p);
      await click(p, "chamfer-two"); await settle(p); await setParam(p, "p-d2", 2); await snap(p, "chanfrein-1", ["chamfer-two", "chamfer-angle"]);
      await click(p, "edit-cancel"); await settle(p);
    });
    await scenario("coque", async (p) => {
      await newProject(p); await addBox(p); await tapWorld(p, [-10, 5, 20]); await click(p, "act-shell"); await settle(p);
      await snap(p, "coque-1", ["p-shell-t", "shell-both"]); await click(p, "edit-cancel"); await settle(p);
    });
    await scenario("extrusion-interieure", async (p) => {
      await newProject(p); await click(p, "tool-shapes"); await click(p, "shape-star"); await settle(p); await setParam(p, "p-h", 10); await click(p, "edit-ok"); await settle(p);
      await tapWorld(p, [0, 0, 10]); await click(p, "act-pocket"); await settle(p);
      await snap(p, "extrusion-interieure-1", ["pocket-t"]); await click(p, "edit-cancel"); await settle(p);
    });
    await scenario("texte", async (p) => {
      await newProject(p); await addBox(p, 80, 30, 6); await tapWorld(p, [30, 10, 6]); await click(p, "act-text"); await settle(p);
      await p.fill(T("p-text"), "Atelier de Cyril : bois, métal et impression 3D"); await p.locator(T("p-text")).blur(); await settle(p);
      await snap(p, "texte-1", ["p-text", "text-zone", "text-auto"]);
      await p.locator(T("text-fil")).scrollIntoViewIfNeeded(); await snap(p, "texte-couleur-1", ["text-fil"]); await click(p, "edit-cancel"); await settle(p);
    });
    await scenario("texture", async (p) => {
      await newProject(p); await addBox(p, 60, 40, 15); await tapWorld(p, [20, 10, 15]); await click(p, "act-texture"); await settle(p);
      await click(p, "tex-brique"); await settle(p);
      await snap(p, "texture-1", ["tex-brique", "p-tex-pitch", "p-tex-depth"]); await click(p, "edit-cancel"); await settle(p);
    });
    const patternShot = (name, kind, img, prep, hl) => scenario(name, async (p) => {
      await newProject(p); await demoPart(p); await click(p, "tool-history"); await p.waitForTimeout(300);
      await click(p, "hist-pattern-" + kind); await settle(p); if (prep) await prep(p);
      await snap(p, img, hl); await click(p, "edit-cancel"); await settle(p);
    });
    await patternShot("motif-lineaire", "linear", "motif-lineaire-1", async (p) => { await setParam(p, "pat-count", 3); }, ["pat-count"]);
    await patternShot("motif-circulaire", "circular", "motif-circulaire-1", async (p) => { await setParam(p, "pat-count", 4); }, ["pat-count", "pat-axis"]);
    await patternShot("motif-miroir", "mirror", "motif-miroir-1", null, ["pat-mirror-axis"]);

    // ------------------------------------------------------------------ vis, filets, trous
    await scenario("vis-metriques", async (p) => {
      await newProject(p); await addBox(p); await tapWorld(p, [10, 5, 20]); await click(p, "act-hole"); await settle(p);
      await click(p, "screw-tap-M5"); await settle(p); await snap(p, "vis-metriques-1", ["screw-chips"]); await click(p, "edit-cancel"); await settle(p);
    });
    await scenario("trou-taraude", async (p) => {
      await newProject(p); await addBox(p); await tapWorld(p, [10, 5, 20]); await click(p, "act-hole"); await settle(p);
      await setParam(p, "p-dia", 9); await click(p, "hole-custom-tap"); await p.waitForTimeout(300); await setParam(p, "p-hpitch", 2);
      await p.waitForFunction(() => !window.__app.computing, null, { timeout: 120000 });
      await snap(p, "trou-taraude-1", ["custom-tap-note", "hole-custom-off"]); await click(p, "edit-cancel"); await settle(p);
    });
    await scenario("trou-existant", async (p) => {
      await newProject(p); await addBox(p, 40, 40, 20); await click(p, "tool-shapes"); await click(p, "shape-cylinder"); await settle(p);
      await p.locator(`${T("mode")} button[data-value=cut]`).click();
      await setParam(p, "p-r", 9); await setParam(p, "p-h", 12);
      await p.evaluate(() => { document.querySelector("details.more").open = true; }); await p.waitForTimeout(300);
      await setParam(p, "pos-Z", 8); await setParam(p, "pos-X", 0); await setParam(p, "pos-Y", 0);
      await click(p, "edit-ok"); await settle(p);
      let found = false;
      for (let k = 0; k < 36 && !found; k++) {
        const ang = ((k % 12) * Math.PI) / 6, z = [18.5, 17, 15][Math.floor(k / 12)];
        const sp = await screenOf(p, [4.5 * Math.cos(ang), 4.5 * Math.sin(ang), z]);
        await p.mouse.click(sp.x, sp.y); await p.waitForTimeout(250);
        found = (await p.locator(T("act-bore-tap")).count()) === 1;
      }
      if (!found) throw new Error("paroi du trou introuvable");
      await snap(p, "trou-existant-1", ["act-bore-tap"]);
      await click(p, "act-bore-tap"); await settle(p); await setParam(p, "p-hpitch", 1.5);
      await p.waitForFunction(() => !window.__app.computing, null, { timeout: 120000 });
      await snap(p, "trou-existant-2", ["bore-note", "p-hpitch"]); await click(p, "edit-cancel"); await settle(p);
    });
    await scenario("filet-tige", async (p) => {
      await newProject(p); await addCylinder(p, 10, 12); await tapWorld(p, [3.3, -3.7, 5]); await snap(p, "filet-tige-0", ["act-thread"]);
      await click(p, "act-thread"); await p.waitForFunction(() => !window.__app.computing, null, { timeout: 120000 });
      await snap(p, "filet-tige-1", ["thread-specs", "thread-profile"]); await click(p, "edit-cancel"); await settle(p);
    });
    await scenario("pas-photo", async (p) => {
      await newProject(p); await addCylinder(p, 6.35, 14); await tapWorld(p, [2.2, -2.3, 6]); await click(p, "act-thread");
      await p.waitForFunction(() => !window.__app.computing, null, { timeout: 120000 });
      await snap(p, "pas-photo-1", ["thread-specs"]); await click(p, "edit-cancel"); await settle(p);
    });
    await scenario("filet-apparier", async (p) => {
      await newProject(p); await addBox(p, 40, 30, 20); await tapWorld(p, [15, 10, 20]); await click(p, "act-hole"); await settle(p);
      await setParam(p, "p-dia", 9); await click(p, "hole-custom-tap"); await p.waitForTimeout(300); await setParam(p, "p-hpitch", 2);
      await p.waitForFunction(() => !window.__app.computing, null, { timeout: 120000 }); await click(p, "edit-ok"); await settle(p);
      await click(p, "tool-shapes"); await click(p, "shape-cylinder"); await settle(p); await setParam(p, "p-r", 8); await setParam(p, "p-h", 12);
      await click(p, "edit-ok"); await settle(p);
      await tapWorld(p, [2.7, -2.9, 26]); await click(p, "act-thread"); await p.waitForFunction(() => !window.__app.computing, null, { timeout: 120000 });
      await snap(p, "filet-apparier-1", ["pair-holes"]); await click(p, "edit-cancel"); await settle(p);
    });
    await scenario("tetes-vis", async (p) => {
      await newProject(p); await addCylinder(p, 10, 12); await tapWorld(p, [0, 0, 12]);
      await snap(p, "tetes-vis-1", ["act-head-round", "act-head-hexmale", "act-head-hexfemale"]); await p.keyboard.press("Escape");
    });
    await scenario("jeux-filets", async (p) => {
      await newProject(p); await addCylinder(p, 10, 12); await tapWorld(p, [3.3, -3.7, 5]); await click(p, "act-thread");
      await p.waitForFunction(() => !window.__app.computing, null, { timeout: 120000 });
      await p.locator(T("thread-fit-note")).scrollIntoViewIfNeeded(); await snap(p, "jeux-filets-1", ["thread-fit-pos", "thread-fit-pct", "thread-fit-note"]);
      await click(p, "edit-cancel"); await settle(p);
      await click(p, "menu-btn"); await click(p, "menu-settings"); await p.waitForTimeout(300);
      await p.locator(T("threadpct")).scrollIntoViewIfNeeded(); await snap(p, "jeux-filets-2", ["threadpct", "threadfit-ext", "threadfit-int"]); await p.keyboard.press("Escape");
    });

    // ------------------------------------------------------------------ organiser
    await scenario("historique", async (p) => { await newProject(p); await demoPart(p); await click(p, "tool-history"); await p.waitForTimeout(300); await snap(p, "historique-1", ["feature-rename", "feature-up", "feature-toggle", "feature-delete"].slice(0, 4)); });
    await scenario("masse", async (p) => { await p.fill(T("density-input"), "1,24"); await p.locator(T("density-input")).blur(); await settle(p); await snap(p, "masse-1", ["density-input", "part-mass"]); });
    await scenario("variables", async (p) => {
      await click(p, "tool-history"); await click(p, "menu-btn"); await click(p, "menu-variables"); await click(p, "var-add"); await p.waitForTimeout(200);
      const inputs = p.locator(`${T("variables-dialog")} input`); await inputs.nth(0).fill("largeur"); await inputs.nth(1).fill("40");
      await snap(p, "variables-1", ["var-add"]); await p.keyboard.press("Escape");
    });
    await scenario("mesurer", async (p) => {
      await newProject(p); await addBox(p); await click(p, "tool-measure"); await p.waitForTimeout(300);
      await tapWorld(p, [-20, -15, 20]); await tapWorld(p, [20, -15, 20]); await p.waitForTimeout(300); await snap(p, "mesurer-1", ["measure-mode"]);
      await click(p, "tool-measure");
    });

    // ------------------------------------------------------------------ bibliothèque
    await scenario("ouvrir-stl", async (p) => {
      await newProject(p);
      await click(p, "menu-btn");
      const file = path.join(require("os").tmpdir(), "support.stl");
      fs.writeFileSync(file, boxStl(40, 30, 12));
      await p.setInputFiles(T("menu-open-stl-file"), file);
      await p.waitForTimeout(800); await settle(p);
      await click(p, "tool-history"); await p.waitForTimeout(300);
      await p.locator(".feature-main").first().click(); await p.waitForTimeout(600); await settle(p);
      await snap(p, "ouvrir-stl-1", ["mesh-scale"]);
    });
    await scenario("bibliotheque", async (p) => { await click(p, "menu-btn"); await click(p, "menu-library"); await p.waitForTimeout(300); await snap(p, "bibliotheque-1", ["lib-cats", "lib-add"]); });
    await scenario("fixations", async (p) => { await click(p, "lib-cat-fixations"); await p.waitForTimeout(300); await snap(p, "fixations-1", ["lib-cats"]); });
    await scenario("charnieres", async (p) => { await click(p, "lib-cat-charnieres"); await p.waitForTimeout(300); await snap(p, "charnieres-1", ["lib-cats"]); });
    await scenario("stl-reference", async (p) => { await p.locator(T("stl-import")).scrollIntoViewIfNeeded(); await snap(p, "stl-reference-1", ["stl-import"]); await p.keyboard.press("Escape"); });

    // ------------------------------------------------------------------ projets, export, réglages
    await scenario("projets", async () => {
      const c2 = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 1, locale: "fr-FR" });
      const p = await L.freshPage(c2);
      await newProject(p, "Support"); await demoPart(p); await newProject(p, "Boîtier"); await addBox(p);
      await click(p, "menu-btn"); await p.waitForTimeout(300);
      await snap(p, "projets-1", ["open-projects", "menu-new-project", "menu-close-project", "menu-delete-project"]);
      await click(p, "menu-projects"); await p.waitForTimeout(300); await snap(p, "projets-2", ["project-new", "project-import", "project-backups"]);
      await click(p, "menu-btn").catch(() => {}); // close the list, then change the part so that a copy of the previous version exists
      await p.keyboard.press("Escape"); await p.waitForTimeout(200);
      await addBox(p); await p.evaluate(() => window.__saveNow(true));
      await click(p, "menu-btn"); await click(p, "menu-projects");
      await click(p, "project-backups"); await p.waitForTimeout(600);
      await snap(p, "sauvegardes-1", ["backup-restore", "backup-now", "storage-info"]);
      await c2.close();
    });
    await scenario("liaisons", async () => {
      const c2 = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 1, locale: "fr-FR" });
      const p = await L.freshPage(c2);
      await newProject(p, "Plaque A");
      await p.evaluate(() => {
        const d = window.__app.doc;
        const body = { id: "fb", kind: "primitive", shape: "box", p: { w: 40, d: 40, h: 10 }, pos: [0, 0, 0], axis: "z", mode: "union" };
        const sk = { id: "fs", kind: "sketch", plane: { origin: [0, 0, 10], xDir: [1, 0, 0], normal: [0, 0, 1] }, entities: [[-10, 0], [10, 0]].map((c, i) => ({ id: `fe${i}`, type: "circle", c, r: 5, anchor: true })) };
        window.__app.doc = { ...d, name: "Plaque A", features: [body, sk], updatedAt: Date.now() };
      });
      await p.evaluate(() => window.__saveNow());
      await newProject(p, "Plaque B");
      await openSketch(p);
      const mark = async (c, q) => {
        await drawCircle(p, c, q);
        if (!(await p.locator(T("sketch-inspector")).count())) { await click(p, "tool-select"); await skClick(p, q); }
        await click(p, "sketch-anchor");
      };
      await mark([0, -10], [5, -10]); // grid snap: use multiples of 5 mm
      await mark([0, 10], [5, 10]);
      await snap(p, "aide-fixation-1", ["sketch-anchor"]);
      await click(p, "tool-select"); await click(p, "sketch-done"); await settle(p);
      await click(p, "menu-btn"); await click(p, "menu-links"); await p.waitForSelector(T("link-project"));
      await p.locator(`${T("link-project")}:has-text("Plaque A")`).first().click(); await p.waitForSelector(T("link-match")); await p.waitForTimeout(400);
      await click(p, "link-type-pin"); await p.waitForTimeout(300);
      await p.waitForTimeout(3500); // let the toast of the sketch go
      await snap(p, "liaisons-1", ["link-match", "link-type-pin"]);
      await p.locator(T("link-apply")).scrollIntoViewIfNeeded();
      await snap(p, "liaisons-2", ["link-role-here", "link-param-H", "link-apply"]);
      await c2.close();
    });
    await scenario("export", async (p) => {
      await click(p, "menu-btn"); await click(p, "menu-export"); await p.waitForTimeout(400);
      await snap(p, "export-stl-1", ["export-stl", "export-info"]);
      await snap(p, "export-autres-1", ["export-3mf", "export-obj", "export-png"]);
      await p.locator(T("export-project")).scrollIntoViewIfNeeded(); await snap(p, "export-projet-1", ["export-project"]); await p.keyboard.press("Escape");
    });
    await scenario("reglages", async (p) => { await click(p, "menu-btn"); await click(p, "menu-settings"); await p.waitForTimeout(300); await snap(p, "reglages-1"); await p.keyboard.press("Escape"); });
    await scenario("aide", async (p) => { await click(p, "menu-btn"); await click(p, "menu-help"); await p.waitForTimeout(300); await snap(p, "aide-1"); await p.keyboard.press("Escape"); });
  } finally { await browser.close(); server.kill(); }
  console.log(failures.length ? `\n${failures.length} scénario(s) en échec : ${failures.join(", ")}` : "\nToutes les captures sont générées.");
}
main().catch((e) => { console.error(e); process.exit(1); });
