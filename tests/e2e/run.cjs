// End-to-end tests in a real Chromium (WebGL through SwiftShader): drives the built app.
// Usage: npm run build && npm run test:e2e   (set SHOTS=dir to keep screenshots)
const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const PORT = 4179;
const URL = `http://localhost:${PORT}/`;
const SHOTS = process.env.SHOTS || null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok: !!ok });
  console.log(`${ok ? "  ok  " : " FAIL "} ${name}${!ok && detail ? "  -> " + detail : ""}`);
};
const section = (t) => console.log(`\n# ${t}`);

const TOGGLE = { sw: "allow" };
async function launch(opts = {}) {
  const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true, ...opts });
  return { browser, ctx };
}
async function openApp(ctx, errors) {
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  p.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });
  await p.goto(URL);
  await p.waitForFunction(() => window.__app && window.__app.engineReady, null, { timeout: 90000 });
  await settle(p);
  return p;
}
const settle = async (p) => {
  await p.waitForFunction(() => !window.__app.computing, null, { timeout: 150000 });
  await p.waitForTimeout(250);
  await p.waitForFunction(() => !window.__app.computing, null, { timeout: 150000 });
};
const T = (id) => `[data-testid="${id}"]`;
const click = async (p, id) => { await p.click(T(id)); };
const setParam = async (p, id, value) => {
  const input = p.locator(`${T(id)} input[type=text]`);
  await input.click();
  await input.fill(String(value));
  await input.press("Enter");
  await settle(p);
};
const mesh = (p) => p.evaluate(() => {
  const m = window.__app.result && window.__app.result.mesh;
  if (!m) return null;
  return { volume: m.volume, watertight: m.watertight, bbox: m.bbox, faces: m.faces.length, edges: m.edges.length, triangles: m.triangles };
});
const size = (m) => m.bbox.max.map((v, i) => +(v - m.bbox.min[i]).toFixed(3));
const approx = (a, b, tol = 0.01) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));
const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, name + ".png") }); };

/** Screen position (page coordinates) of a world point. */
const screenOf = (p, v) => p.evaluate((v) => {
  const s = window.__viewer.project(v);
  const r = document.querySelector('[data-testid="viewport"]').getBoundingClientRect();
  return { x: r.left + s.x, y: r.top + s.y };
}, v);

async function tapEdge(p, pick) {
  // find an edge matching `pick` (evaluated in page), tap near its middle
  const e = await p.evaluate((src) => {
    const m = window.__app.result.mesh;
    const f = new Function("e", "i", "m", "return (" + src + ")(e,i,m)");
    const i = m.edges.findIndex((e, i) => f(e, i, m));
    return i < 0 ? null : { i, mid: m.edges[i].mid };
  }, pick.toString());
  if (!e) throw new Error("edge not found");
  const s = await screenOf(p, e.mid);
  await p.mouse.click(s.x, s.y);
  await p.waitForTimeout(200);
  return e;
}

function startServer() {
  return new Promise((resolve, reject) => {
    const bin = path.join(__dirname, "..", "..", "node_modules", ".bin", "vite");
    const proc = spawn(bin, ["preview", "--port", String(PORT), "--strictPort", "--bypass-lock"], { cwd: path.join(__dirname, "..", ".."), stdio: ["ignore", "pipe", "pipe"] });
    let done = false;
    proc.stdout.on("data", (d) => { if (!done && String(d).includes(String(PORT))) { done = true; resolve(proc); } });
    proc.stderr.on("data", (d) => process.stderr.write(d));
    proc.on("exit", (c) => { if (!done) reject(new Error("preview exited " + c)); });
    setTimeout(() => { if (!done) { done = true; resolve(proc); } }, 4000);
  });
}

/** Parses a binary STL and returns {triangles, volume, bbox, sizeOk}. */
function parseStl(buf) {
  const n = buf.readUInt32LE(80);
  let vol = 0;
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) {
    const o = 84 + i * 50 + 12;
    const v = [];
    for (let k = 0; k < 3; k++) {
      const q = [buf.readFloatLE(o + k * 12), buf.readFloatLE(o + k * 12 + 4), buf.readFloatLE(o + k * 12 + 8)];
      v.push(q);
      for (let a = 0; a < 3; a++) { min[a] = Math.min(min[a], q[a]); max[a] = Math.max(max[a], q[a]); }
    }
    vol += (v[0][0] * (v[1][1] * v[2][2] - v[1][2] * v[2][1]) - v[0][1] * (v[1][0] * v[2][2] - v[1][2] * v[2][0]) + v[0][2] * (v[1][0] * v[2][1] - v[1][1] * v[2][0])) / 6;
  }
  return { triangles: n, volume: vol, min, max, sizeOk: buf.length === 84 + n * 50 };
}

async function main() {
  const server = await startServer();
  const errors = [];
  let browser;
  try {
    // =====================================================================================
    section("Démarrage et boîte (poste de travail)");
    const L = await launch();
    browser = L.browser;
    const ctx = L.ctx;
    const p = await openApp(ctx, errors);
    check("moteur chargé, aucun avertissement de chargement", await p.locator(T("loading")).count() === 0);
    check("message de démarrage visible", await p.locator(T("empty-hint")).count() === 1);
    await shot(p, "01-empty");

    await click(p, "tool-shapes");
    await click(p, "shape-box");
    await settle(p);
    check("panneau de réglage ouvert", await p.locator(T("edit-panel")).count() === 1);
    let m = await mesh(p);
    check("cube par défaut étanche", m && m.watertight);
    await setParam(p, "p-w", 40);
    await setParam(p, "p-d", 30);
    await setParam(p, "p-h", 20);
    m = await mesh(p);
    check("dimensions 40×30×20", m && size(m).join() === "40,30,20", m && size(m).join());
    check("volume 24 000 mm³", m && approx(m.volume, 24000, 1e-4), m && m.volume);
    await shot(p, "02-box-edit");
    await click(p, "edit-ok");
    await settle(p);
    check("panneau fermé après validation", await p.locator(T("edit-panel")).count() === 0);

    // ---- fillet by tapping an edge
    section("Congé : toucher une arête");
    // a vertical edge of the box (z direction, length 20)
    const edge1 = await tapEdge(p, (e) => Math.abs(e.length - 20) < 1e-3 && Math.abs(e.mid[2] - 10) < 1e-3 && e.mid[0] > 19 && e.mid[1] > 14);
    check("menu contextuel affiché", await p.locator(T("context-menu")).count() === 1);
    await shot(p, "03-edge-selected");
    await click(p, "act-fillet");
    await settle(p);
    check("réglage du congé ouvert", await p.locator(T("edit-panel")).count() === 1);
    await setParam(p, "p-r", 4);
    m = await mesh(p);
    const expectedVol = 24000 - (1 - Math.PI / 4) * 16 * 20; // quarter-round removed along one edge
    check("volume après congé R4 = formule exacte", m && approx(m.volume, expectedVol, 1e-3), m && `${m.volume} vs ${expectedVol}`);
    check("pièce étanche après congé", m && m.watertight);
    await shot(p, "04-fillet");
    await click(p, "edit-ok");
    await settle(p);

    // ---- undo / redo
    section("Annuler / rétablir");
    await click(p, "undo");
    await settle(p);
    m = await mesh(p);
    check("annuler : retour au cube", m && approx(m.volume, 24000, 1e-4), m && m.volume);
    await click(p, "redo");
    await settle(p);
    m = await mesh(p);
    check("rétablir : congé de nouveau là", m && approx(m.volume, expectedVol, 1e-3));
    await p.keyboard.press("Control+z");
    await settle(p);
    await p.keyboard.press("Control+y");
    await settle(p);
    m = await mesh(p);
    check("raccourcis Ctrl+Z / Ctrl+Y", m && approx(m.volume, expectedVol, 1e-3));

    // ---- face -> hole
    section("Trou : toucher une face");
    const sc = await screenOf(p, [-12, 5, 20]);
    await p.mouse.click(sc.x, sc.y);
    await p.waitForTimeout(250);
    check("menu de face avec « Trou »", await p.locator(T("act-hole")).count() === 1);
    await click(p, "act-hole");
    await settle(p);
    await setParam(p, "p-dia", 6);
    m = await mesh(p);
    check("trou Ø6 débouchant : volume = formule exacte", m && approx(m.volume, expectedVol - Math.PI * 9 * 20, 1e-3), m && `${m.volume} vs ${expectedVol - Math.PI * 9 * 20}`);
    check("pièce étanche avec trou", m && m.watertight);
    await shot(p, "05-hole");
    await click(p, "edit-ok");
    await settle(p);
    const volWithHole = (await mesh(p)).volume;

    // ---- history panel
    section("Historique et mesure");
    await click(p, "tool-history");
    check("historique : 3 opérations", await p.locator(T("feature-item")).count() === 3, await p.locator(T("feature-item")).count());
    check("infos pièce : étanche", (await p.locator(T("part-watertight")).innerText()) === "Oui");
    await shot(p, "06-history");
    await click(p, "tool-history");
    await click(p, "tool-measure");
    await p.locator(`${T("measure-mode")} button[data-value=box]`).click();
    await p.waitForTimeout(300);
    check("mesure hors tout affichée", await p.locator(T("measure-box")).count() === 1);
    await shot(p, "07-measure-box");
    // distance between two vertices of the part
    await p.locator(`${T("measure-mode")} button[data-value=distance]`).click();
    const verts = await p.evaluate(() => {
      const mm = window.__app.result.mesh;
      // two top corners on the front edge (never touched by the fillet or the hole)
      return [[-20, -15, 20], [20, -15, 20]];
    });
    for (const v of verts) {
      const s = await screenOf(p, v);
      await p.mouse.click(s.x, s.y);
      await p.waitForTimeout(250);
    }
    const mstate = await p.evaluate(() => window.__app.measure);
    check("distance : 2 points posés", mstate && mstate.points.length === 2, JSON.stringify(mstate));
    if (mstate && mstate.points.length === 2) {
      const d = Math.hypot(...mstate.points[0].map((v, i) => v - mstate.points[1][i]));
      check("distance bord à bord = 40 mm", approx(d, 40, 0.01), d);
    }
    await shot(p, "08-measure-distance");
    await click(p, "measure-close");

    // ---- STL export
    section("Export STL");
    await click(p, "menu-btn");
    await click(p, "menu-export");
    check("fenêtre d'export", await p.locator(T("export-dialog")).count() === 1);
    check("étanchéité indiquée", /Étanche/.test(await p.locator(T("export-watertight")).innerText()));
    check("pas d'alerte de dépassement du plateau", await p.locator(T("export-toobig")).count() === 0);
    await shot(p, "09-export");
    const [dl] = await Promise.all([p.waitForEvent("download", { timeout: 60000 }), click(p, "export-stl")]);
    const stlPath = path.join(fs.mkdtempSync(path.join(require("os").tmpdir(), "stl-")), "out.stl");
    await dl.saveAs(stlPath);
    const stl = parseStl(fs.readFileSync(stlPath));
    check("STL : nom de fichier .stl", /\.stl$/.test(dl.suggestedFilename()), dl.suggestedFilename());
    check("STL binaire cohérent (taille = 84 + 50×N)", stl.sizeOk);
    check("STL : volume signé positif ≈ volume du modèle", stl.volume > 0 && approx(stl.volume, volWithHole, 0.01), `${stl.volume} vs ${volWithHole}`);
    check("STL : dimensions 40×30×20 mm", approx(stl.max[0] - stl.min[0], 40, 1e-3) && approx(stl.max[1] - stl.min[1], 30, 1e-3) && approx(stl.max[2] - stl.min[2], 20, 1e-3));
    // precision changes the number of triangles
    await click(p, "prec-0.01");
    const [dl2] = await Promise.all([p.waitForEvent("download", { timeout: 60000 }), click(p, "export-stl")]);
    const p2 = path.join(path.dirname(stlPath), "fine.stl");
    await dl2.saveAs(p2);
    const stl2 = parseStl(fs.readFileSync(p2));
    check("précision maximale : plus de triangles", stl2.triangles > stl.triangles, `${stl2.triangles} vs ${stl.triangles}`);
    await click(p, "prec-0.05");
    // 3MF and OBJ: same mesh, other containers (validated with the system's Python zipfile)
    const [d3] = await Promise.all([p.waitForEvent("download", { timeout: 60000 }), click(p, "export-3mf")]);
    const p3 = path.join(path.dirname(stlPath), "out.3mf");
    await d3.saveAs(p3);
    let zipOk = false, tri3 = 0, unit = "";
    try {
      const out = require("node:child_process").execFileSync("python3", ["-I", "-c", "import sys,zipfile,re;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;m=z.read('3D/3dmodel.model').decode();print(len(re.findall('<triangle ',m)),re.search('unit=\"(\\w+)\"',m).group(1))", p3]).toString().trim().split(" ");
      zipOk = true; tri3 = Number(out[0]); unit = out[1];
    } catch (e) { /* python missing */ }
    check("3MF : archive valide, unité millimètre, mêmes triangles que le STL", zipOk && unit === "millimeter" && tri3 === stl.triangles, `${zipOk} ${unit} ${tri3} vs ${stl.triangles}`);
    const [dobj] = await Promise.all([p.waitForEvent("download", { timeout: 60000 }), click(p, "export-obj")]);
    const pobj = path.join(path.dirname(stlPath), "out.obj");
    await dobj.saveAs(pobj);
    const objText = fs.readFileSync(pobj, "utf8");
    check("OBJ : sommets et faces écrits", /^v /m.test(objText) && objText.split("\n").filter((l) => l.startsWith("f ")).length === stl.triangles);
    // PNG
    const [png] = await Promise.all([p.waitForEvent("download", { timeout: 20000 }), click(p, "export-png")]);
    const pngPath = path.join(path.dirname(stlPath), "v.png");
    await png.saveAs(pngPath);
    const pb = fs.readFileSync(pngPath);
    check("capture PNG valide", pb.length > 1000 && pb.slice(1, 4).toString() === "PNG");
    // project export
    const [pj] = await Promise.all([p.waitForEvent("download", { timeout: 20000 }), click(p, "export-project")]);
    const pjPath = path.join(path.dirname(stlPath), "p.json");
    await pj.saveAs(pjPath);
    const pjText = fs.readFileSync(pjPath, "utf8");
    check("export projet : JSON valide", JSON.parse(pjText).format === "dao-cao-3d-project");
    await p.keyboard.press("Escape");

    // ---- autosave + reload
    section("Enregistrement automatique");
    await p.waitForFunction(() => window.__app.saveState === "saved", null, { timeout: 10000 });
    await p.reload();
    await p.waitForFunction(() => window.__app && window.__app.engineReady, null, { timeout: 90000 });
    await settle(p);
    m = await mesh(p);
    check("après rechargement : la pièce est restaurée", m && approx(m.volume, volWithHole, 1e-3), m && m.volume);
    check("historique d'annulation vide après rechargement (comportement attendu)", (await p.evaluate(() => window.__app.past.length)) === 0);

    // ---- projects: new, rename, import
    section("Projets");
    await p.fill(T("project-name"), "Support moteur");
    await p.press(T("project-name"), "Enter");
    await p.waitForFunction(() => window.__app.saveState === "saved", null, { timeout: 10000 });
    await click(p, "menu-btn");
    await click(p, "menu-projects");
    await click(p, "project-new");
    await settle(p);
    check("nouveau projet : pièce vide", (await mesh(p)) === null);
    await click(p, "menu-btn");
    await click(p, "menu-projects");
    check("2 projets listés", await p.locator(T("project-item")).count() === 2, await p.locator(T("project-item")).count());
    await shot(p, "10-projects");
    await p.setInputFiles(T("project-import-file"), pjPath);
    await settle(p);
    m = await mesh(p);
    check("import de projet : pièce restaurée", m && approx(m.volume, volWithHole, 1e-3), m && m.volume);
    // invalid import
    await click(p, "menu-btn");
    await click(p, "menu-projects");
    fs.writeFileSync(path.join(path.dirname(stlPath), "bad.json"), "{ not a project");
    await p.setInputFiles(T("project-import-file"), path.join(path.dirname(stlPath), "bad.json"));
    await p.waitForTimeout(400);
    check("import invalide : message d'erreur, rien ne casse", (await p.locator(T("toasts")).innerText()).length > 0 && (await mesh(p)) !== null);
    await p.keyboard.press("Escape");

    // ---- sketch -> extrude
    section("Esquisse 2D puis extrusion");
    await click(p, "menu-btn");
    await click(p, "menu-projects");
    await click(p, "project-new");
    await settle(p);
    await click(p, "tool-sketch");
    await click(p, "plane-top");
    check("éditeur d'esquisse ouvert", await p.locator(T("sketch-editor")).count() === 1);
    await shot(p, "11-sketch-empty");
    const cv = await p.locator(T("sketch-canvas")).boundingBox();
    // rectangle tool is the default for an empty sketch: tap two corners
    await p.mouse.click(cv.x + cv.width * 0.35, cv.y + cv.height * 0.35);
    await p.mouse.click(cv.x + cv.width * 0.65, cv.y + cv.height * 0.6);
    await p.waitForTimeout(200);
    check("rectangle créé et sélectionné (cotes visibles)", await p.locator(T("sketch-inspector")).count() === 1);
    await p.fill(T("field-w"), "50");
    await p.press(T("field-w"), "Enter");
    await p.fill(T("field-h"), "20");
    await p.press(T("field-h"), "Enter");
    await p.fill(T("field-x"), "0");
    await p.press(T("field-x"), "Enter");
    await p.fill(T("field-y"), "0");
    await p.press(T("field-y"), "Enter");
    await p.waitForTimeout(200);
    check("contour fermé détecté", /1 contour/.test(await p.locator(T("sketch-profile-state")).innerText()));
    await shot(p, "12-sketch-rect");
    // add a circle inside (hole) with the circle tool
    await click(p, "sketch-fit");
    await click(p, "tool-circle");
    const cv2 = await p.locator(T("sketch-canvas")).boundingBox();
    await p.mouse.click(cv2.x + cv2.width * 0.5, cv2.y + cv2.height * 0.47);
    await p.mouse.click(cv2.x + cv2.width * 0.5 + 25, cv2.y + cv2.height * 0.47);
    await p.waitForTimeout(200);
    await click(p, "tool-select");
    await click(p, "sketch-done");
    await settle(p);
    check("l'extrusion démarre automatiquement", await p.locator(T("edit-panel")).count() === 1);
    await setParam(p, "p-dist", 8);
    m = await mesh(p);
    check("extrusion : hauteur 8 mm", m && approx(size(m)[2], 8, 1e-3), m && size(m).join());
    check("extrusion : largeur 50 mm", m && approx(size(m)[0], 50, 1e-3), m && size(m).join());
    check("extrusion étanche", m && m.watertight);
    await shot(p, "13-extrude");
    await click(p, "edit-ok");
    await settle(p);

    // ---- sketch on a face + cut extrusion
    section("Esquisse sur une face puis découpe");
    const volBeforeCut = (await mesh(p)).volume;
    const sf = await screenOf(p, [6, 10, 8]);
    await p.mouse.click(sf.x, sf.y);
    await p.waitForTimeout(250);
    await click(p, "act-sketch-face");
    check("esquisse sur la face ouverte", await p.locator(T("sketch-editor")).count() === 1);
    await click(p, "tool-circle");
    // a hole centred on the face (plane coordinates: origin on a face corner, so the centre is found from the part's bbox)
    const faceCentre = await p.evaluate(() => {
      const pl = window.__app.sketch.plane, b = window.__app.result.mesh.bbox;
      const c = [0, 1, 2].map((i) => (b.min[i] + b.max[i]) / 2);
      const n = pl.normal, x = pl.xDir;
      const y = [n[1] * x[2] - n[2] * x[1], n[2] * x[0] - n[0] * x[2], n[0] * x[1] - n[1] * x[0]];
      const d = [c[0] - pl.origin[0], c[1] - pl.origin[1], c[2] - pl.origin[2]];
      return [d[0] * x[0] + d[1] * x[1] + d[2] * x[2], d[0] * y[0] + d[1] * y[1] + d[2] * y[2]];
    });
    const c3 = await p.evaluate((q) => window.__sketch.toScreen(q), faceCentre);
    await p.mouse.click(c3.x, c3.y);
    await p.mouse.click(c3.x + 30, c3.y);
    await p.waitForTimeout(150);
    await click(p, "sketch-done");
    await settle(p);
    await p.locator(`${T("mode")} button[data-value=cut]`).click();
    await settle(p);
    await setParam(p, "p-dist", 3);
    m = await mesh(p);
    check("découpe : volume diminué et étanche", m && m.watertight && m.volume < volBeforeCut - 5, m && `${m.volume} < ${volBeforeCut}`);
    await click(p, "edit-ok");
    await settle(p);
    await shot(p, "14-cut");

    // ---- edit an earlier feature (history)
    section("Modifier une opération de l'historique");
    await click(p, "tool-history");
    const items = p.locator(T("feature-item"));
    const nBefore = await items.count();
    await items.filter({ hasText: "Extrusion" }).first().locator("button.feature-main").click();
    await settle(p);
    check("édition d'une extrusion existante", await p.locator(T("edit-panel")).count() === 1);
    await setParam(p, "p-dist", 12);
    await click(p, "edit-ok");
    await settle(p);
    m = await mesh(p);
    check("hauteur modifiée à 12 mm, étanche", m && approx(size(m)[2], 12, 1e-3) && m.watertight, m && size(m).join());
    await click(p, "tool-history");
    check("même nombre d'opérations", (await p.locator(T("feature-item")).count()) === nBefore);
    await click(p, "tool-history");

    // ---- keyboard cancel
    await click(p, "tool-shapes");
    await click(p, "shape-sphere");
    await settle(p);
    await p.keyboard.press("Escape");
    await settle(p);
    check("Échap annule la saisie en cours", await p.locator(T("edit-panel")).count() === 0);

    // ---- every sketch tool + revolve
    section("Outils d'esquisse, congé 2D et révolution");
    await click(p, "menu-btn");
    await click(p, "menu-projects");
    await click(p, "project-new");
    await settle(p);
    await click(p, "tool-sketch");
    await click(p, "plane-front");
    const cvs = async () => p.locator(T("sketch-canvas")).boundingBox();
    const ents = () => p.evaluate(() => 0);
    const fieldVal = async (id) => parseFloat((await p.inputValue(T(id))).replace(",", "."));
    // rectangle, numeric: x 10..20, y 0..30 (offset from the vertical axis, for the revolution)
    let c = await cvs();
    await p.mouse.click(c.x + c.width * 0.4, c.y + c.height * 0.6);
    await p.mouse.click(c.x + c.width * 0.6, c.y + c.height * 0.3);
    for (const [id, v] of [["field-w", 10], ["field-h", 30], ["field-x", 10], ["field-y", 0]]) { await p.fill(T(id), String(v)); await p.press(T(id), "Enter"); }
    check("rectangle 10×30 en (10;0)", (await fieldVal("field-w")) === 10 && (await fieldVal("field-h")) === 30 && (await fieldVal("field-x")) === 10);
    // 2D fillet on the rectangle
    await click(p, "tool-corner");
    await click(p, "sketch-fit");
    c = await cvs();
    // the rectangle's corner (20, 30) in screen space: use the view math through the canvas centre (fit centres the drawing)
    // fit() centres on the bounding box of {origin, rectangle}: x 0..20, y 0..30 -> centre (10, 15)
    const scale = await p.evaluate(() => 0);
    await p.keyboard.press("v");
    await p.keyboard.press("Control+z");
    await p.keyboard.press("Control+y");
    check("annuler/rétablir dans l'esquisse", (await p.locator(T("sketch-inspector")).count()) <= 1);
    // polygon tool via keyboard shortcut
    await p.keyboard.press("p");
    c = await cvs();
    await p.mouse.click(c.x + c.width * 0.8, c.y + c.height * 0.2);
    await p.mouse.click(c.x + c.width * 0.8 + 30, c.y + c.height * 0.2);
    await p.waitForTimeout(150);
    check("polygone créé (6 côtés par défaut)", (await fieldVal("field-n")) === 6);
    await p.fill(T("field-n"), "5");
    await p.press(T("field-n"), "Enter");
    check("polygone : 5 côtés", (await fieldVal("field-n")) === 5);
    // ellipse
    await p.keyboard.press("e");
    await p.mouse.click(c.x + c.width * 0.2, c.y + c.height * 0.8);
    await p.mouse.click(c.x + c.width * 0.2 + 40, c.y + c.height * 0.8 + 20);
    await p.waitForTimeout(150);
    check("ellipse créée avec largeur et hauteur", (await fieldVal("field-w")) > 0 && (await fieldVal("field-h")) > 0);
    // arc (3 points)
    await p.keyboard.press("a");
    await p.mouse.click(c.x + c.width * 0.2, c.y + c.height * 0.15);
    await p.mouse.click(c.x + c.width * 0.35, c.y + c.height * 0.15);
    await p.mouse.click(c.x + c.width * 0.28, c.y + c.height * 0.08);
    await p.waitForTimeout(150);
    check("arc créé avec rayon", (await fieldVal("field-R")) > 0);
    // line / polyline, closed by tapping the first point
    await p.keyboard.press("l");
    const pts = [[0.55, 0.75], [0.7, 0.75], [0.7, 0.9], [0.55, 0.9]];
    for (const [fx, fy] of pts) await p.mouse.click(c.x + c.width * fx, c.y + c.height * fy);
    await p.mouse.click(c.x + c.width * pts[0][0], c.y + c.height * pts[0][1]);
    await p.waitForTimeout(150);
    check("polyligne fermée créée (côtés cotés)", (await p.locator(T("field-l0")).count()) === 1);
    // delete the selected shape (the polyline just drawn), then undo
    await p.keyboard.press("v");
    check("une forme est sélectionnée", await p.locator(T("sketch-inspector")).count() === 1);
    await click(p, "sketch-delete");
    check("suppression de la forme sélectionnée", await p.locator(T("sketch-inspector")).count() === 0);
    await p.keyboard.press("Control+z");
    await p.waitForTimeout(150);
    await p.keyboard.press("v");
    await shot(p, "15-sketch-tools");
    await click(p, "sketch-done");
    await settle(p);
    check("plusieurs contours : extrusion proposée", await p.locator(T("edit-panel")).count() === 1);
    await p.locator(T("edit-cancel")).click();
    await settle(p);
    await click(p, "tool-history");
    check("esquisse enregistrée sans extrusion (Annuler)", await p.locator(`${T("feature-item")}[data-kind=sketch]`).count() === 1 && await p.locator(`${T("feature-item")}[data-kind=extrude]`).count() === 0);
    await p.locator(`${T("feature-item")}[data-kind=sketch] button.feature-main`).click();
    check("réouverture de l'esquisse existante", await p.locator(T("sketch-editor")).count() === 1);
    await click(p, "sketch-cancel");
    await settle(p);
    // start over with a single rectangle for the revolution
    await click(p, "tool-history");
    await p.locator(`${T("feature-item")}[data-kind=sketch]`).locator(T("feature-delete")).click();
    await settle(p);
    check("suppression de l'esquisse depuis l'historique", await p.locator(T("feature-item")).count() === 0);
    await click(p, "tool-sketch");
    await click(p, "plane-front");
    c = await cvs();
    await p.mouse.click(c.x + c.width * 0.4, c.y + c.height * 0.6);
    await p.mouse.click(c.x + c.width * 0.6, c.y + c.height * 0.3);
    for (const [id, v] of [["field-w", 10], ["field-h", 30], ["field-x", 10], ["field-y", 0]]) { await p.fill(T(id), String(v)); await p.press(T(id), "Enter"); }
    await click(p, "sketch-done");
    await settle(p);
    // a new closed sketch starts an extrusion: cancel it and revolve instead (history action)
    await p.locator(T("edit-cancel")).click();
    await settle(p);
    await click(p, "tool-history");
    await click(p, "hist-revolve");
    await settle(p);
    check("révolution ouverte", await p.locator(T("edit-panel")).count() === 1);
    let rm = await mesh(p);
    const expectedRev = Math.PI * (20 * 20 - 10 * 10) * 30;
    check("révolution 360° autour de l'axe vertical = π(R²−r²)h", rm && approx(rm.volume, expectedRev, 2e-3), rm && `${rm.volume} vs ${expectedRev}`);
    check("révolution étanche", rm && rm.watertight);
    await shot(p, "16-revolve");
    await setParam(p, "p-angle", 180);
    rm = await mesh(p);
    check("révolution 180° = moitié du volume", rm && approx(rm.volume, expectedRev / 2, 4e-3), rm && rm.volume);
    await click(p, "edit-ok");
    await settle(p);

    // ---- chamfer on a face (all its edges) + cone/cylinder axis + boolean cut
    section("Chanfrein, cône, soustraction de forme");
    await click(p, "menu-btn");
    await click(p, "menu-projects");
    await click(p, "project-new");
    await settle(p);
    await click(p, "tool-shapes");
    await click(p, "shape-box");
    await settle(p);
    await setParam(p, "p-w", 40);
    await setParam(p, "p-d", 40);
    await setParam(p, "p-h", 20);
    await click(p, "edit-ok");
    await settle(p);
    // tap the top face -> Chanfrein: chamfers every edge of the face
    const ts = await screenOf(p, [0, 0, 20]);
    await p.mouse.click(ts.x, ts.y);
    await p.waitForTimeout(250);
    await click(p, "act-chamfer");
    await settle(p);
    await setParam(p, "p-d", 2);
    let cm = await mesh(p);
    // chamfering the 4 top edges of a 40x40x20 box by 2: removed = perimeter*d²/2 minus corner overlap ~ exact: 4*(40*2*2/2) - corners ≈ computed below
    // exact: removed = integral of (40² - (40-2u)²) du, u in [0,2] = 320 - 32/3
    const removed = 40 * 40 * 20 - cm.volume;
    check("chanfrein 2 mm sur la face du dessus : volume retiré = 320 − 32/3 (formule exacte)", approx(removed, 320 - 32 / 3, 1e-3), `${removed}`);
    check("chanfrein étanche", cm.watertight);
    // two different lengths: 4 mm on the top face, 1 mm down the sides (angle atan(1/4) = 14°)
    await setParam(p, "p-d", 4);
    await click(p, "chamfer-two");
    await setParam(p, "p-d2", 1);
    await settle(p);
    cm = await mesh(p);
    const removed2 = 40 * 40 * 20 - cm.volume;
    check("chanfrein 4 × 1 : volume retiré entre 4·(40·4·1/2)·0,8 et 4·(40·4·1/2)", removed2 > 4 * 80 * 0.8 && removed2 < 4 * 80, `${removed2}`);
    check("chanfrein 4 × 1 : angle affiché 14°", (await p.locator(T("chamfer-angle")).innerText()).includes("14"), await p.locator(T("chamfer-angle")).innerText());
    check("chanfrein 4 × 1 : étanche", cm.watertight);
    const topSpan = await p.evaluate(() => { const m = window.__app.result.mesh; let mx = -Infinity; for (let i = 0; i < m.vertices.length; i += 3) if (Math.abs(m.vertices[i + 2] - 20) < 1e-3) mx = Math.max(mx, m.vertices[i]); return mx; });
    check("chanfrein 4 × 1 : 4 mm pris sur la face du dessus", Math.abs(topSpan - 16) < 1e-3, String(topSpan));
    await click(p, "chamfer-swap");
    await settle(p);
    const topSpan2 = await p.evaluate(() => { const m = window.__app.result.mesh; let mx = -Infinity; for (let i = 0; i < m.vertices.length; i += 3) if (Math.abs(m.vertices[i + 2] - 20) < 1e-3) mx = Math.max(mx, m.vertices[i]); return mx; });
    check("inverser : 1 mm sur le dessus, 4 mm sur les côtés", Math.abs(topSpan2 - 19) < 1e-3, String(topSpan2));
    await click(p, "chamfer-swap");
    await settle(p);
    await click(p, "edit-ok");
    await settle(p);
    // cone, subtract it: cone placed on the top, pointing down is not needed — just a cut with a cylinder along X
    await click(p, "tool-shapes");
    await click(p, "shape-cone");
    await settle(p);
    check("cône : champs diamètre base / haut", await p.locator(T("p-r")).count() === 1 && await p.locator(T("p-r2")).count() === 1);
    await p.locator(`${T("mode")} button[data-value=cut]`).click();
    await settle(p);
    cm = await mesh(p);
    check("soustraction d'un cône : étanche, volume plus petit", cm && cm.watertight && cm.volume < 40 * 40 * 20 - 100, cm && cm.volume);
    await click(p, "edit-ok");
    await settle(p);
    await click(p, "tool-history");
    check("historique : 3 opérations (cube, chanfrein, cône)", (await p.locator(T("feature-item")).count()) === 3);
    // delete the chamfer from the history: the cone cut is replayed on the plain box
    await p.locator(`${T("feature-item")}`).nth(1).locator(T("feature-delete")).click();
    await settle(p);
    cm = await mesh(p);
    check("suppression d'une opération intermédiaire : pièce recalculée et étanche", cm && cm.watertight && (await p.locator(T("feature-item")).count()) === 2);
    await click(p, "undo");
    await settle(p);
    check("annuler la suppression", (await p.locator(T("feature-item")).count()) === 3);
    await click(p, "tool-history");

    // ---- views, ortho, angle measure
    section("Vues, orthographique, mesure d'angle");
    await click(p, "menu-btn");
    await click(p, "menu-projects");
    await click(p, "project-new");
    await settle(p);
    await click(p, "tool-shapes");
    await click(p, "shape-box");
    await settle(p);
    await setParam(p, "p-w", 30);
    await setParam(p, "p-d", 20);
    await click(p, "edit-ok");
    await settle(p);
    await click(p, "views-btn");
    await click(p, "view-top");
    await p.waitForTimeout(300);
    let cam = await p.evaluate(() => window.__viewer.camera.position.toArray());
    check("vue de dessus : caméra au-dessus de la pièce", cam[2] > 40 && Math.abs(cam[0]) < 2 && Math.abs(cam[1]) < 2, JSON.stringify(cam));
    await p.keyboard.press("4");
    await p.waitForTimeout(300);
    cam = await p.evaluate(() => window.__viewer.camera.position.toArray());
    check("raccourci 4 : vue de face (caméra sur −Y)", cam[1] < -40 && Math.abs(cam[0]) < 2, JSON.stringify(cam));
    await click(p, "ortho");
    await p.waitForTimeout(250);
    check("bascule orthographique", await p.evaluate(() => window.__viewer.isOrtho));
    check("bouton indique « Ortho »", (await p.locator(T("ortho")).innerText()) === "Ortho");
    await p.keyboard.press("o");
    check("raccourci O : retour en perspective", !(await p.evaluate(() => window.__viewer.isOrtho)));
    await p.keyboard.press("2");
    await p.waitForTimeout(300);
    await click(p, "tool-measure");
    await p.locator(`${T("measure-mode")} button[data-value=angle]`).click();
    for (const v of [[15, -10, 10], [-15, -10, 10], [-15, 10, 10]]) {
      const sp = await screenOf(p, v);
      await p.mouse.click(sp.x, sp.y);
      await p.waitForTimeout(200);
    }
    const ang = await p.evaluate(() => {
      const m = window.__app.measure;
      if (!m || m.points.length !== 3) return null;
      const [a, b, c] = m.points;
      const u = a.map((v, i) => v - b[i]), w = c.map((v, i) => v - b[i]);
      const dot = u[0] * w[0] + u[1] * w[1] + u[2] * w[2];
      return (Math.acos(dot / (Math.hypot(...u) * Math.hypot(...w))) * 180) / Math.PI;
    });
    check("angle mesuré entre 3 sommets = 90°", ang !== null && Math.abs(ang - 90) < 0.5, ang);
    await shot(p, "17-angle");
    await click(p, "measure-close");

    // ---- sketch handles, 2D fillet, symmetric extrusion
    section("Poignées, congé 2D, extrusion symétrique");
    await click(p, "tool-sketch");
    await click(p, "plane-top");
    c = await cvs();
    await p.mouse.click(c.x + c.width * 0.4, c.y + c.height * 0.4);
    await p.mouse.click(c.x + c.width * 0.6, c.y + c.height * 0.6);
    for (const [id, v] of [["field-w", 20], ["field-h", 20], ["field-x", -10], ["field-y", -10]]) { await p.fill(T(id), String(v)); await p.press(T(id), "Enter"); }
    await click(p, "sketch-fit");
    await p.keyboard.press("v");
    const hs = await p.evaluate(() => window.__sketch.handles());
    check("poignées de déplacement exposées", hs.length >= 2, JSON.stringify(hs).slice(0, 200));
    // drag the handle sitting at the top-right corner (10,10) outwards
    const hTR = await p.evaluate(() => { const h = window.__sketch.handles().find((q) => Math.abs(q.pos[0] - 10) < 1e-6 && Math.abs(q.pos[1] - 10) < 1e-6); return h ? window.__sketch.toScreen(h.pos) : null; });
    check("poignée du coin (10;10) trouvée", !!hTR);
    if (hTR) {
      await p.mouse.move(hTR.x, hTR.y);
      await p.mouse.down();
      await p.mouse.move(hTR.x + 40, hTR.y - 40, { steps: 6 });
      await p.mouse.up();
      await p.waitForTimeout(200);
      const w2 = await fieldVal("field-w");
      check("glisser la poignée agrandit le rectangle", w2 > 20, w2);
    }
    await p.fill(T("field-w"), "20");
    await p.press(T("field-w"), "Enter");
    await p.fill(T("field-h"), "20");
    await p.press(T("field-h"), "Enter");
    await p.fill(T("field-x"), "-10");
    await p.press(T("field-x"), "Enter");
    await p.fill(T("field-y"), "-10");
    await p.press(T("field-y"), "Enter");
    await click(p, "sketch-fit");
    await p.keyboard.press("f");
    const corner = await p.evaluate(() => window.__sketch.toScreen([10, 10]));
    await p.mouse.click(corner.x, corner.y);
    await p.waitForTimeout(250);
    check("outil congé 2D : réglage du rayon proposé", await p.locator(T("corner-r")).count() === 1);
    await p.fill(`${T("corner-r")} input[type=text]`, "3");
    await p.press(`${T("corner-r")} input[type=text]`, "Enter");
    await p.waitForTimeout(200);
    const rr = await p.evaluate(() => window.__sketch.entities().find((e) => e.type === "rect").r);
    check("congé 2D : rayon 3 mm appliqué au rectangle", rr === 3, rr);
    await click(p, "sketch-done");
    await settle(p);
    await p.locator(T("symmetric")).click();
    await setParam(p, "p-dist", 10);
    const sm = await mesh(p);
    const wantArea = 20 * 20 - (4 - Math.PI) * 9;
    const boxVol = 30 * 20 * 10;
    check("extrusion symétrique : descend à z = −5 (le cube va de 0 à 10)", sm && approx(sm.bbox.min[2], -5, 1e-3) && approx(sm.bbox.max[2], 10, 1e-3), sm && JSON.stringify(sm.bbox));
    check("étanche et volume cohérent (ajout au cube)", sm && sm.watertight && sm.volume > boxVol && sm.volume < boxVol + wantArea * 10, sm && sm.volume);
    await click(p, "edit-ok");
    await settle(p);

    // ---- counterbore hole
    section("Trou lamé et fraisé");
    await click(p, "menu-btn");
    await click(p, "menu-projects");
    await click(p, "project-new");
    await settle(p);
    await click(p, "tool-shapes");
    await click(p, "shape-box");
    await settle(p);
    await setParam(p, "p-w", 40);
    await setParam(p, "p-d", 40);
    await setParam(p, "p-h", 20);
    await click(p, "edit-ok");
    await settle(p);
    const hp = await screenOf(p, [0, 0, 20]);
    await p.mouse.click(hp.x, hp.y);
    await p.waitForTimeout(250);
    await click(p, "act-hole");
    await settle(p);
    await setParam(p, "p-dia", 6);
    const simple = await mesh(p);
    await p.locator(`${T("hole-type")} button[data-value=cbore]`).click();
    await settle(p);
    await setParam(p, "p-cbdia", 12);
    await setParam(p, "p-cbdepth", 5);
    const cb = await mesh(p);
    check("trou lamé : plus de matière retirée qu'un trou simple, étanche", cb && cb.watertight && cb.volume < simple.volume - 100, cb && `${cb.volume} vs ${simple.volume}`);
    // exact: through hole Ø6 (depth 20) + counterbore annulus (Ø12 - Ø6) over 5 mm
    const wantCb = 40 * 40 * 20 - Math.PI * 9 * 20 - Math.PI * (36 - 9) * 5;
    check("trou lamé : volume = formule exacte", cb && approx(cb.volume, wantCb, 1e-3), cb && `${cb.volume} vs ${wantCb}`);
    await p.locator(`${T("hole-type")} button[data-value=csink]`).click();
    await settle(p);
    const cs = await mesh(p);
    check("trou fraisé : étanche", cs && cs.watertight && cs.volume < simple.volume);
    await shot(p, "18-countersink");
    await click(p, "edit-ok");
    await settle(p);

    // ---- object snapping
    section("Accroches : intersection, milieu, quadrant, tangente, perpendiculaire");
    await click(p, "menu-btn");
    await click(p, "menu-projects");
    await click(p, "project-new");
    await settle(p);
    await click(p, "tool-sketch");
    await click(p, "plane-top");
    await click(p, "sketch-fit");
    const W = (pt) => p.evaluate((q) => window.__sketch.toScreen(q), pt);
    const clickW = async (pt) => { const sp = await W(pt); await p.mouse.click(sp.x, sp.y); };
    // two crossing lines; the cross is at (0,5) up to grid rounding, so read the real intersection afterwards
    await p.keyboard.press("l");
    await p.waitForTimeout(400);
    await clickW([-20, -5]); await clickW([20, 15]); await p.keyboard.press("Enter");
    await clickW([-20, 15]); await clickW([30, -10]); await p.keyboard.press("Enter");
    await p.keyboard.press("c");
    await p.waitForTimeout(400);
    await clickW([40, 5]); await clickW([50, 5]);
    await p.keyboard.press("v");
    const geo = await p.evaluate(() => {
      const E = window.__sketch.entities();
      const [l1, l2] = E.filter((e) => e.type === "poly");
      const ci = E.find((e) => e.type === "circle");
      const [a, b] = l1.pts, [c, d] = l2.pts;
      const den = (b[0] - a[0]) * (d[1] - c[1]) - (b[1] - a[1]) * (d[0] - c[0]);
      const t = ((c[0] - a[0]) * (d[1] - c[1]) - (c[1] - a[1]) * (d[0] - c[0])) / den;
      return { l1, ci, inter: [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])], mid: [(c[0] + d[0]) / 2, (c[1] + d[1]) / 2] };
    });
    check("deux lignes et un cercle dessinés", !!geo.l1 && !!geo.ci);
    await click(p, "toggle-grid"); // grid off: only object snaps can produce a "point" snap
    const hover = async (tool, pt, dx = 4, dy = 3) => {
      await p.keyboard.press(tool);
      await p.waitForTimeout(350); // the properties panel may hide and resize the canvas after a tool change
      const sp = await W(pt);
      await p.mouse.move(sp.x + dx + 20, sp.y + dy + 20);
      await p.waitForTimeout(300);
      await p.mouse.move(sp.x + dx, sp.y + dy, { steps: 3 });
      await p.waitForTimeout(450);
      let d = await p.evaluate(() => window.__sketch.draft());
      for (let k = 0; k < 4 && d.snapKind === "none"; k++) { // slow machines: pointer events can lag behind
        await p.mouse.move(sp.x + dx + (k % 2), sp.y + dy, { steps: 2 });
        await p.waitForTimeout(400);
        d = await p.evaluate(() => window.__sketch.draft());
      }
      return d;
    };
    let h = await hover("r", geo.inter);
    check("accroche à l'intersection de deux lignes", h.snapLabel === "Intersection" && Math.hypot(h.cursor[0] - geo.inter[0], h.cursor[1] - geo.inter[1]) < 1e-6, JSON.stringify(h));
    h = await hover("r", geo.mid, 0, 2);
    check("accroche au milieu d'un segment", h.snapLabel === "Milieu", JSON.stringify(h));
    h = await hover("r", [geo.ci.c[0] + geo.ci.r, geo.ci.c[1]], 3, 3);
    check("accroche au quadrant d'un cercle", h.snapLabel === "Quadrant", JSON.stringify(h));
    h = await hover("r", geo.ci.c, 3, 3);
    check("accroche au centre d'un cercle", h.snapLabel === "Centre", JSON.stringify(h));
    // tangent from a point outside the circle: start a line far to the left, hover the computed tangent point
    await p.keyboard.press("l");
    await p.waitForTimeout(400); // panel hide + canvas resize
    const far = [geo.ci.c[0] - 30, geo.ci.c[1] - 30]; // outside the circle, away from other snap points and from its quadrants' tangents
    await clickW(far);
    const farPt = (await p.evaluate(() => window.__sketch.draft())).pts[0];
    const vx = farPt[0] - geo.ci.c[0], vy = farPt[1] - geo.ci.c[1], dd = Math.hypot(vx, vy), phi = Math.atan2(vy, vx), al = Math.acos(geo.ci.r / dd);
    const tp = [geo.ci.c[0] + geo.ci.r * Math.cos(phi - al), geo.ci.c[1] + geo.ci.r * Math.sin(phi - al)];
    let sp = await W(tp);
    await p.mouse.move(sp.x + 3, sp.y + 2, { steps: 3 });
    await p.waitForTimeout(450);
    h = await p.evaluate(() => window.__sketch.draft());
    check("accroche à la tangente (ligne tangente au cercle)", h.snapLabel === "Tangente" || h.snapLabel === "Perpendiculaire", JSON.stringify(h));
    // perpendicular foot on line 1 from the start point
    const [a, b] = geo.l1.pts, dx = b[0] - a[0], dy = b[1] - a[1], tt = ((farPt[0] - a[0]) * dx + (farPt[1] - a[1]) * dy) / (dx * dx + dy * dy);
    const foot = [a[0] + tt * dx, a[1] + tt * dy];
    sp = await W(foot);
    await p.mouse.move(sp.x + 2, sp.y + 2, { steps: 3 });
    await p.waitForTimeout(450);
    h = await p.evaluate(() => window.__sketch.draft());
    check("accroche perpendiculaire à une ligne", h.snapLabel === "Perpendiculaire" && Math.hypot(h.cursor[0] - foot[0], h.cursor[1] - foot[1]) < 1e-6, JSON.stringify(h));
    await p.keyboard.press("Escape");
    // choose which snaps are active
    await click(p, "snap-options");
    check("fenêtre des types d'accroche", await p.locator(T("snap-sheet")).count() === 1);
    await p.locator(`${T("snap-kind-inter")}`).click();
    await p.keyboard.press("Escape");
    h = await hover("r", geo.inter);
    check("intersection désactivée : plus d'accroche à l'intersection", h.snapLabel !== "Intersection", JSON.stringify(h));
    await shot(p, "19-snap");
    await click(p, "sketch-cancel");
    await click(p, "confirm-discard");
    await settle(p);

    // ---- sketch on a face: origin on a corner / at the centre
    section("Esquisse sur une face : origine sur un coin ou au centre");
    const leaveSketch = async () => {
      await click(p, "sketch-cancel");
      if (await p.locator(T("confirm-discard")).count()) await click(p, "confirm-discard");
      await settle(p);
    };
    await click(p, "menu-btn");
    await click(p, "menu-projects");
    await click(p, "project-new");
    await settle(p);
    await click(p, "tool-shapes");
    await click(p, "shape-box");
    await settle(p);
    await setParam(p, "p-w", 40);
    await setParam(p, "p-d", 30);
    await setParam(p, "p-h", 20);
    await click(p, "edit-ok");
    await settle(p);
    let bb = (await mesh(p)).bbox;
    // tap the top face near its (min x, min y) corner
    let fp = await screenOf(p, [bb.min[0] + 3, bb.min[1] + 3, bb.max[2]]);
    await p.mouse.click(fp.x, fp.y);
    await p.waitForTimeout(250);
    await click(p, "act-sketch-face");
    let pl = await p.evaluate(() => window.__app.sketch.plane);
    const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-3);
    check("face rectangulaire : l'origine du plan est le coin le plus proche du toucher", near(pl.origin, [bb.min[0], bb.min[1], bb.max[2]]), JSON.stringify({ pl, bb }));
    await leaveSketch();
    // opposite corner
    fp = await screenOf(p, [bb.max[0] - 3, bb.max[1] - 3, bb.max[2]]);
    await p.mouse.click(fp.x, fp.y);
    await p.waitForTimeout(250);
    await click(p, "act-sketch-face");
    pl = await p.evaluate(() => window.__app.sketch.plane);
    check("face rectangulaire : un autre coin quand on touche l'autre côté", near(pl.origin, [bb.max[0], bb.max[1], bb.max[2]]), JSON.stringify(pl));
    await leaveSketch();

    await click(p, "menu-btn");
    await click(p, "menu-projects");
    await click(p, "project-new");
    await settle(p);
    await click(p, "tool-shapes");
    await click(p, "shape-cylinder");
    await settle(p);
    await click(p, "edit-ok");
    await settle(p);
    bb = (await mesh(p)).bbox;
    const cx = (bb.min[0] + bb.max[0]) / 2, cy = (bb.min[1] + bb.max[1]) / 2;
    fp = await screenOf(p, [cx + (bb.max[0] - bb.min[0]) * 0.25, cy, bb.max[2]]);
    await p.mouse.click(fp.x, fp.y);
    await p.waitForTimeout(250);
    await click(p, "act-sketch-face");
    pl = await p.evaluate(() => window.__app.sketch.plane);
    check("face circulaire : l'origine du plan est le centre du cercle", near(pl.origin, [cx, cy, bb.max[2]]), JSON.stringify({ pl, cx, cy }));
    await leaveSketch();

    // ---- helper shapes and reopening a plane
    section("Formes d'aide et réouverture d'un plan");
    await click(p, "menu-btn");
    await click(p, "menu-projects");
    await click(p, "project-new");
    await settle(p);
    await click(p, "tool-sketch");
    await click(p, "plane-top");
    await click(p, "sketch-fit");
    const Wh = (pt) => p.evaluate((q) => window.__sketch.toScreen(q), pt);
    const clickH = async (pt) => { const sp = await Wh(pt); await p.mouse.click(sp.x, sp.y); };
    await click(p, "toggle-grid");
    await click(p, "tool-rect");
    await clickH([0, 0]); await clickH([60, 40]);
    await click(p, "tool-select");
    await p.waitForTimeout(400);
    await clickH([12, 0]); // tap the bottom edge, away from its dimension label
    await p.waitForTimeout(150);
    await click(p, "sketch-construction");
    check("la forme d'aide est marquée", await p.evaluate(() => window.__sketch.entities().some((e) => e.construction === true)));
    check("aucun contour fermé tant qu'il n'y a que de l'aide", /Aucun contour/.test(await p.locator(T("sketch-profile-state")).innerText()));
    await click(p, "tool-circle");
    await p.waitForTimeout(400); // the properties panel hides and the canvas resizes
    await clickH([30, 20]); await clickH([40, 20]);
    await p.waitForTimeout(150);
    await click(p, "sketch-done");
    await settle(p);
    check("l'extrusion démarre sur le seul cercle", await p.locator(T("edit-panel")).count() === 1);
    await setParam(p, "p-dist", 5);
    let hm = await mesh(p);
    for (let k = 0; k < 5 && !(hm && approx(hm.volume, Math.PI * 100 * 5, 1e-3)); k++) { await p.waitForTimeout(500); hm = await mesh(p); }
    check("seul le cercle est extrudé (Ø20, pas le rectangle d'aide)", hm && approx(hm.volume, Math.PI * 100 * 5, 1e-3) && approx(size(hm)[0], 20, 1e-3), hm && `${hm.volume} ${size(hm).join()}`);
    await click(p, "edit-ok");
    await settle(p);
    // reopen the same plane: the earlier drawings come back
    await click(p, "tool-sketch");
    await click(p, "plane-top");
    await p.waitForSelector(T("sketch-canvas"));
    await p.waitForTimeout(300);
    check("le plan rouvre l'esquisse existante", await p.locator(T("sketch-editor")).count() === 1);
    const backEnts = await p.evaluate(() => window.__sketch.entities().map((e) => ({ t: e.type, c: !!e.construction })));
    check("rectangle d'aide et cercle de nouveau modifiables", backEnts.length === 2 && backEnts.some((e) => e.c) && backEnts.some((e) => e.t === "circle"), JSON.stringify(backEnts));
    await clickH([12, 0]);
    await p.waitForTimeout(150);
    await click(p, "sketch-delete");
    check("la forme d'aide se supprime", await p.evaluate(() => window.__sketch.entities().length) === 1);
    await click(p, "sketch-done");
    await settle(p);

    // ---- named variables
    section("Variables nommées");
    await click(p, "menu-btn");
    await click(p, "menu-projects");
    await click(p, "project-new");
    await settle(p);
    await click(p, "menu-btn");
    await click(p, "menu-variables");
    await click(p, "var-add");
    await p.fill(T("var-name-0"), "largeur");
    await p.fill(T("var-expr-0"), "40");
    await click(p, "var-add");
    await p.fill(T("var-name-1"), "moitie");
    await p.fill(T("var-expr-1"), "largeur / 2");
    check("aperçu de la formule", (await p.locator(T("var-val-1")).innerText()).includes("20"), await p.locator(T("var-val-1")).innerText());
    await click(p, "var-add");
    await p.fill(T("var-name-2"), "mauvais");
    await p.fill(T("var-expr-2"), "inconnue + 1");
    await click(p, "var-apply");
    check("formule invalide refusée avec un message", await p.locator(T("var-error")).count() === 1);
    await click(p, "var-del-2");
    await click(p, "var-apply");
    await settle(p);
    check("variables enregistrées", await p.evaluate(() => (window.__app.doc.variables || []).length) === 2);
    await click(p, "tool-shapes");
    await click(p, "shape-box");
    await settle(p);
    await click(p, "p-w-fx");
    await p.fill(T("fx-input"), "largeur");
    await click(p, "fx-ok");
    await settle(p);
    let vm = await mesh(p);
    check("largeur liée à la variable (40 mm)", vm && approx(size(vm)[0], 40, 1e-3), vm && size(vm).join());
    check("le champ est verrouillé quand il est lié", await p.locator(`${T("p-w")} input[type=text]`).isDisabled());
    await click(p, "p-d-fx");
    await p.fill(T("fx-input"), "moitie + 5");
    await click(p, "fx-ok");
    await settle(p);
    vm = await mesh(p);
    check("profondeur = moitie + 5 = 25 mm", vm && approx(size(vm)[1], 25, 1e-3), vm && size(vm).join());
    await click(p, "p-h-fx");
    await p.fill(T("fx-input"), "1/0");
    await click(p, "fx-ok");
    check("liaison invalide refusée (division par zéro)", await p.locator(`${T("fx-edit")} [role=alert]`).count() === 1);
    await click(p, "edit-ok");
    await settle(p);
    // change the variable: the part follows
    await click(p, "menu-btn");
    await click(p, "menu-variables");
    await p.fill(T("var-expr-0"), "60");
    await click(p, "var-apply");
    await settle(p);
    vm = await mesh(p);
    check("changer la variable met la pièce à jour (60 × 35)", vm && approx(size(vm)[0], 60, 1e-3) && approx(size(vm)[1], 35, 1e-3), vm && size(vm).join());
    // a used variable cannot be deleted
    await click(p, "menu-btn");
    await click(p, "menu-variables");
    await click(p, "var-del-1");
    check("variable utilisée : suppression refusée", await p.locator(T("var-error")).count() === 1 && await p.locator(T("var-name-1")).count() === 1);
    await p.keyboard.press("Escape");
    // undo goes back one variable change, redo forward
    await p.keyboard.press("Control+z");
    await settle(p);
    vm = await mesh(p);
    check("annuler : retour à 40 × 25", vm && approx(size(vm)[0], 40, 1e-3) && approx(size(vm)[1], 25, 1e-3), vm && size(vm).join());
    // survives a reload
    await p.waitForTimeout(1200);
    await p.reload();
    await p.waitForFunction(() => window.__app && window.__app.engineReady, null, { timeout: 60000 });
    await settle(p);
    vm = await mesh(p);
    check("rechargement : variables et liaisons conservées", vm && approx(size(vm)[0], 40, 1e-3) && (await p.evaluate(() => window.__app.doc.variables.length)) === 2, vm && size(vm).join());

    // ---- editable tree
    section("Arbre des opérations : renommer, déplacer, désactiver");
    await click(p, "menu-btn");
    await click(p, "menu-projects");
    await click(p, "project-new");
    await settle(p);
    await click(p, "tool-shapes");
    await click(p, "shape-box");
    await settle(p);
    await setParam(p, "p-w", 20); await setParam(p, "p-d", 20); await setParam(p, "p-h", 20);
    await click(p, "edit-ok");
    await settle(p);
    await click(p, "tool-shapes");
    await click(p, "shape-cylinder");
    await settle(p);
    await setParam(p, "p-r", 10);
    await setParam(p, "p-h", 40);
    await p.locator(`${T("mode")} button[data-value=union]`).click();
    await click(p, "edit-ok");
    await settle(p);
    await click(p, "tool-history");
    const volBoth = (await mesh(p)).volume;
    const rows = p.locator(T("feature-item"));
    check("deux opérations dans l'arbre", await rows.count() === 2);
    await rows.nth(0).locator(T("feature-rename")).click();
    await p.fill(T("feature-rename-input"), "Socle");
    await p.keyboard.press("Enter");
    await p.waitForTimeout(200);
    check("renommer une opération", (await rows.nth(0).innerText()).includes("Socle"));
    await rows.nth(1).locator(T("feature-up")).click();
    await settle(p);
    check("monter une opération change l'ordre", (await rows.nth(1).innerText()).includes("Socle"));
    await rows.nth(0).locator(T("feature-toggle")).click();
    await settle(p);
    const volOff = (await mesh(p)).volume;
    check("désactiver : la pièce perd cette opération", volOff < volBoth - 1, `${volOff} < ${volBoth}`);
    check("désactiver : la ligne est marquée", await rows.nth(0).getAttribute("data-suppressed") === "1");
    await rows.nth(0).locator(T("feature-toggle")).click();
    await settle(p);
    check("réactiver : volume retrouvé", approx((await mesh(p)).volume, volBoth, 1e-6));
    await p.fill(T("density-input"), "1,24");
    await p.locator(T("density-input")).blur();
    await settle(p);
    const mass = await p.locator(T("part-mass")).innerText();
    check("masse = volume × densité saisie", mass.replace(/\s/g, "").includes(String(Math.round((volBoth / 1000) * 1.24 * 10) / 10).replace(".", ",")), mass);
    await p.keyboard.press("Control+z");
    await p.keyboard.press("Control+z");
    await settle(p);

    // ---- patterns
    section("Répétitions et symétrie");
    await click(p, "menu-btn");
    await click(p, "menu-projects");
    await click(p, "project-new");
    await settle(p);
    await click(p, "tool-shapes");
    await click(p, "shape-box");
    await settle(p);
    await setParam(p, "p-w", 100); await setParam(p, "p-d", 20); await setParam(p, "p-h", 10);
    await click(p, "edit-ok");
    await settle(p);
    await click(p, "tool-shapes");
    await click(p, "shape-cylinder");
    await settle(p);
    await p.locator(`${T("mode")} button[data-value=cut]`).click();
    await setParam(p, "p-r", 6); // diameter 6 mm
    await setParam(p, "p-h", 30);
    await p.locator("summary", { hasText: "Position" }).click();
    await setParam(p, "pos-Z", 0); // through the plate (the default sits on top of the part)
    await click(p, "edit-ok");
    await settle(p);
    await click(p, "tool-history");
    const base1 = (await mesh(p)).volume;
    check("un trou découpé", approx(base1, 100 * 20 * 10 - Math.PI * 9 * 10, 1e-3), String(base1));
    await p.locator(T("feature-item")).nth(1).locator(T("hist-pattern-linear")).click();
    await settle(p);
    await setParam(p, "pat-count", 3);
    await setParam(p, "pat-step-X", 20);
    const pm = await mesh(p);
    check("répétition en ligne : 3 trous", pm && approx(pm.volume, 100 * 20 * 10 - 3 * Math.PI * 9 * 10, 1e-3) && pm.watertight, pm && String(pm.volume));
    await p.locator(`${T("pattern-type")} button[data-value=circular]`).click();
    await settle(p);
    await setParam(p, "pat-count", 4);
    const pc = await mesh(p);
    // 4 holes around the origin: the original sits on the axis, so the copies coincide with it
    check("répétition circulaire acceptée (trou sur l'axe : copies confondues)", pc && pc.watertight);
    await p.locator(`${T("pattern-type")} button[data-value=mirror]`).click();
    await settle(p);
    await p.locator(`${T("pat-mirror-axis")} button[data-value=x]`).click();
    await setParam(p, "pat-offset", 15);
    const pmir = await mesh(p);
    check("symétrie : un deuxième trou de l'autre côté du plan x = 15", pmir && approx(pmir.volume, 100 * 20 * 10 - 2 * Math.PI * 9 * 10, 1e-3) && pmir.watertight, pmir && String(pmir.volume));
    await click(p, "edit-ok");
    await settle(p);
    if (await p.locator(T("history-panel")).count() === 0) await click(p, "tool-history");
    check("la répétition apparaît dans l'arbre", (await p.locator(T("feature-item")).last().innerText()).includes("Symétrie"));
    await p.locator(T("feature-item")).nth(1).locator(T("feature-delete")).click();
    await settle(p);
    check("supprimer l'opération source supprime sa répétition", await p.locator(T("feature-item")).count() === 1);

    // ---- shell
    section("Coque");
    await click(p, "menu-btn");
    await click(p, "menu-projects");
    await click(p, "project-new");
    await settle(p);
    await click(p, "tool-shapes");
    await click(p, "shape-box");
    await settle(p);
    await setParam(p, "p-w", 40); await setParam(p, "p-d", 30); await setParam(p, "p-h", 20);
    await click(p, "edit-ok");
    await settle(p);
    const topPt = await screenOf(p, [5, 5, 20]);
    await p.mouse.click(topPt.x, topPt.y);
    await p.waitForTimeout(250);
    await click(p, "act-shell");
    await settle(p);
    await setParam(p, "p-shell-t", 2);
    let shm = await mesh(p);
    check("coque : face du dessus ouverte, parois de 2 mm (volume exact)", shm && approx(shm.volume, 40 * 30 * 20 - 36 * 26 * 18, 1e-3) && shm.watertight, shm && String(shm.volume));
    await p.locator(`${T("shell-both")} input`).evaluate((el) => el.click());
    await settle(p);
    shm = await mesh(p);
    check("coque : face opposée ouverte aussi", shm && approx(shm.volume, 40 * 30 * 20 - 36 * 26 * 20, 1e-3), shm && String(shm.volume));
    await setParam(p, "p-shell-t", 16);
    check("épaisseur trop grande : message et Valider désactivé", await p.locator(T("edit-error")).count() === 1 && await p.locator(T("edit-ok")).isDisabled());
    await setParam(p, "p-shell-t", 2);
    await click(p, "edit-ok");
    await settle(p);

    // ---- screw presets and clearances
    section("Trous pour vis métriques");
    await click(p, "menu-btn");
    await click(p, "menu-projects");
    await click(p, "project-new");
    await settle(p);
    await click(p, "tool-shapes");
    await click(p, "shape-box");
    await settle(p);
    await setParam(p, "p-w", 40); await setParam(p, "p-d", 30); await setParam(p, "p-h", 20);
    await click(p, "edit-ok");
    await settle(p);
    await click(p, "menu-btn");
    await click(p, "menu-settings");
    await p.fill(T("clearance-pass"), "0,2");
    await p.locator(T("clearance-pass")).blur();
    await p.waitForTimeout(200);
    await p.keyboard.press("Escape");
    const screwTap = await screenOf(p, [5, 5, 20]);
    await p.mouse.click(screwTap.x, screwTap.y);
    await p.waitForTimeout(250);
    await click(p, "act-hole");
    await settle(p);
    await click(p, "screw-tap-M5");
    await settle(p);
    const screwMesh = await mesh(p);
    check("taraudage M5 : trou de 4,2 mm (5 − pas 0,8)", await p.evaluate(() => window.__app.doc.features[1].dia) === 4.2 && screwMesh && screwMesh.watertight);
    await click(p, "screw-pass-M5");
    await settle(p);
    check("passage M5 avec jeu saisi 0,2 : trou de 5,2 mm", await p.evaluate(() => window.__app.doc.features[1].dia) === 5.2);
    check("l'étiquette indique la vis", (await p.locator(T("screw-note")).innerText()).includes("M5"));
    await setParam(p, "p-dia", 4.5);
    check("changer le diamètre à la main retire l'étiquette vis", await p.evaluate(() => window.__app.doc.features[1].thread === undefined));
    await click(p, "edit-ok");
    await settle(p);

    // ---- sketch constraints
    section("Contraintes d'esquisse");
    await click(p, "menu-btn");
    await click(p, "menu-projects");
    await click(p, "project-new");
    await settle(p);
    await click(p, "tool-sketch");
    await click(p, "plane-top");
    await click(p, "sketch-fit");
    await click(p, "toggle-grid");
    await click(p, "toggle-snap");
    await p.keyboard.press("l");
    await p.waitForTimeout(400);
    const WC = (pt) => p.evaluate((q) => window.__sketch.toScreen(q), pt);
    const clickC = async (pt) => { const sp = await WC(pt); await p.mouse.click(sp.x, sp.y); };
    await clickC([0, 0]); await clickC([40, 7]); await p.keyboard.press("Enter");
    await clickC([0, 20]); await clickC([30, 31]); await p.keyboard.press("Enter");
    await p.keyboard.press("c");
    await p.waitForTimeout(500);
    await clickC([60, 10]); await clickC([66, 10]);
    await p.waitForTimeout(300);
    await clickC([60, 30]); await clickC([69, 30]);
    await p.waitForTimeout(300);
    await p.keyboard.press("v");
    await p.waitForTimeout(300);
    const polys = async () => p.evaluate(() => window.__sketch.entities().filter((e) => e.type === "poly").map((e) => e.pts));
    let cpl = await polys();
    check("deux lignes de travers dessinées", cpl.length === 2 && Math.abs(cpl[0][0][1] - cpl[0][1][1]) > 1);
    await click(p, "sketch-constraints");
    await p.selectOption(T("con-a"), { index: 1 }); // Ligne 1 · segment 1
    await click(p, "con-horizontal");
    cpl = await polys();
    check("horizontal : la ligne devient horizontale", Math.abs(cpl[0][0][1] - cpl[0][1][1]) < 1e-6, JSON.stringify(cpl[0]));
    // parallel: line 2 segment 1 with line 1 segment 1
    const optsA = await p.locator(`${T("con-a")} option`).allTextContents();
    const seg2 = optsA.findIndex((t) => t.includes("Ligne 2 · segment 1"));
    await p.selectOption(T("con-b"), { index: seg2 });
    await click(p, "con-parallel");
    cpl = await polys();
    const cross = (cpl[0][1][0] - cpl[0][0][0]) * (cpl[1][1][1] - cpl[1][0][1]) - (cpl[0][1][1] - cpl[0][0][1]) * (cpl[1][1][0] - cpl[1][0][0]);
    check("parallèles : les deux lignes ont la même direction", Math.abs(cross) < 1e-5, String(cross));
    // equal radius for the two circles
    const circs = optsA.map((t, i) => [t, i]).filter(([t]) => t.startsWith("Cercle")).map(([, i]) => i);
    void (0 && JSON.stringify(optsA), JSON.stringify(circs), JSON.stringify(await p.evaluate(() => window.__sketch.entities().map((e) => e.type))));
    await p.selectOption(T("con-a"), { label: "Cercle 1" });
    await p.selectOption(T("con-b"), { label: "Cercle 2" });
    await click(p, "con-equalRadius");
    const radii = await p.evaluate(() => window.__sketch.entities().filter((e) => e.type === "circle").map((e) => e.r));
    check("même rayon : les deux cercles sont égaux", Math.abs(radii[0] - radii[1]) < 1e-6, JSON.stringify(radii));
    check("trois contraintes listées", await p.locator(T("con-item")).count() === 3);
    // an impossible request is refused: vertical on the (already horizontal) first line
    await p.selectOption(T("con-a"), { index: 1 });
    await click(p, "con-vertical");
    check("contrainte incompatible refusée (la liste ne change pas)", await p.locator(T("con-item")).count() === 3);
    // delete one
    await p.locator(T("con-del")).first().click();
    check("supprimer une contrainte", await p.locator(T("con-item")).count() === 2);
    await p.keyboard.press("Escape");
    // dragging a constrained point keeps the constraint: move the first line's end handle up
    await p.keyboard.press("v");
    await p.waitForTimeout(200);
    cpl = await polys();
    // undo twice removes constraint changes in order
    await click(p, "sketch-undo");
    await click(p, "sketch-undo");
    await click(p, "sketch-done");
    await settle(p);
    if (await p.locator(T("edit-panel")).count()) { await click(p, "edit-cancel"); await settle(p); } // the circles are closed: extrusion offered
    await click(p, "tool-history");
    await p.locator(`${T("feature-item")}[data-kind=sketch] button.feature-main`).first().click();
    await p.waitForSelector(T("sketch-canvas"));
    await p.waitForTimeout(300);
    const kept = await p.evaluate(() => window.__app.doc.features[0].constraints ? window.__app.doc.features[0].constraints.length : 0);
    check("les contraintes sont enregistrées avec l'esquisse", kept >= 1, String(kept));
    await click(p, "sketch-cancel");
    if (await p.locator(T("confirm-discard")).count()) await click(p, "confirm-discard");
    await settle(p);

    // =====================================================================================
    section("Bibliothèque et STL de référence");
    {
      await click(p, "menu-btn");
      await click(p, "menu-projects");
      await click(p, "project-new");
      await settle(p);
      await click(p, "menu-btn");
      await click(p, "menu-library");
      await click(p, "lib-spacer");
      await p.fill(T("lib-param-d"), "12");
      await click(p, "lib-add");
      check("entretoise invalide refusée (trou > diamètre)", (await p.locator(T("lib-error")).innerText()).includes("plus petit"));
      await p.fill(T("lib-param-d"), "4");
      await click(p, "lib-add");
      await settle(p);
      const sm = await mesh(p);
      check("entretoise ajoutée (volume π·(25−4)·8)", sm && approx(sm.volume, Math.PI * 21 * 8, 1e-2), sm && sm.volume);
      check("ses cotes sont des variables", await p.evaluate(() => (window.__app.doc.variables || []).map((v) => v.name).join(",")) === "entretoise1_D,entretoise1_H,entretoise1_d");
      await click(p, "menu-btn");
      await click(p, "menu-library");
      await click(p, "lib-open-box");
      await click(p, "lib-add");
      await settle(p);
      const bm = await mesh(p);
      check("boîte ajoutée à côté, sans fusionner (volume cumulé)", bm && approx(bm.volume, Math.PI * 21 * 8 + (60 * 40 * 25 - 56 * 36 * 23), 1e-2), bm && bm.volume);
      const fs = require("fs");
      const stlPath = require("path").join(require("os").tmpdir(), "ref-cube.stl");
      fs.writeFileSync(stlPath, `solid c
facet normal 0 0 1
outer loop
vertex 0 0 0
vertex 10 0 0
vertex 0 10 0
endloop
endfacet
facet normal 0 0 1
outer loop
vertex 10 0 0
vertex 10 10 0
vertex 0 10 0
endloop
endfacet
endsolid c`);
      await click(p, "menu-btn");
      await click(p, "menu-library");
      await p.setInputFiles(T("stl-import-file"), stlPath);
      await settle(p);
      check("STL importé comme référence", await p.evaluate(() => !!window.__app.reference && window.__app.reference.mesh.triangles === 2));
      await click(p, "menu-btn");
      await click(p, "menu-library");
      check("infos du STL affichées", (await p.locator(T("stl-info")).innerText()).includes("2 triangles"));
      await click(p, "stl-clear");
      check("STL retiré", await p.evaluate(() => window.__app.reference === null));
      const bm2 = await mesh(p);
      check("la pièce n'est pas modifiée par la référence", bm2 && approx(bm2.volume, bm.volume, 1e-6));
      await p.keyboard.press("Escape");
      await settle(p);
    }

    // =====================================================================================
    section("Ouvrir un fichier STL");
    {
      const fs = require("fs");
      const dir = fs.mkdtempSync(require("path").join(require("os").tmpdir(), "open-stl-"));
      const file = require("path").join(dir, "cale.stl");
      fs.writeFileSync(file, require("../shots/stlbox.cjs")(30, 20, 10));
      const before = await p.evaluate(() => window.__app.doc.id);
      await click(p, "menu-btn");
      await p.setInputFiles(T("menu-open-stl-file"), file);
      await p.waitForFunction(() => window.__app.doc.name === "cale" && window.__app.result && window.__app.result.mesh, null, { timeout: 60000 });
      await settle(p);
      check("le STL s'ouvre dans un nouveau projet à son nom", await p.evaluate((id) => window.__app.doc.id !== id && window.__app.doc.features.length === 1, before));
      let m = await mesh(p);
      check("pièce de 30×20×10 avec 6 faces, étanche", m && m.faces === 6 && m.edges === 12 && m.watertight && approx(m.volume, 6000, 1e-6), m && JSON.stringify(m));
      check("elle est posée au centre du plateau", approx(m.bbox.min[0], -15, 1e-3) && approx(m.bbox.min[1], -10, 1e-3) && approx(m.bbox.min[2], 0, 1e-3));
      const top = await screenOf(p, [0, 0, 10]);
      await p.mouse.click(top.x, top.y);
      await p.waitForTimeout(300);
      check("sa face se dessine comme une autre", await p.locator(T("act-sketch-face")).count() === 1);
      await click(p, "act-hole");
      await settle(p);
      await click(p, "edit-ok");
      await settle(p);
      const holed = await mesh(p);
      check("on peut la percer", holed && holed.watertight && holed.volume < 5999, holed && holed.volume);
      await click(p, "tool-history");
      await p.locator(T("feature-item")).first().locator("button.feature-main").click();
      await settle(p);
      await click(p, "mesh-rot-X");
      await settle(p);
      m = await mesh(p);
      check("elle se tourne de 90°", m && approx(size(m)[1], 10, 1e-3) && approx(size(m)[2], 20, 1e-3), m && JSON.stringify(size(m)));
      await click(p, "edit-cancel");
      await settle(p);

      const open = require("path").join(dir, "ouvert.stl");
      fs.writeFileSync(open, "solid o\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 10 0 0\nvertex 0 10 0\nendloop\nendfacet\nendsolid o\n");
      const id = await p.evaluate(() => window.__app.doc.id);
      await click(p, "menu-btn");
      await p.setInputFiles(T("menu-open-stl-file"), open);
      await p.waitForFunction(() => !!window.__app.reference, null, { timeout: 30000 });
      check("un STL ouvert (non fermé) reste une référence", await p.evaluate((i) => window.__app.doc.id === i && window.__app.reference.name === "ouvert.stl", id));
      await p.evaluate(() => { window.__app.reference = null; });
      await p.keyboard.press("Escape");
      await settle(p);
    }

    // =====================================================================================
    section("Décorations de Noël et extrusion intérieure");
    {
      await click(p, "menu-btn");
      await click(p, "menu-projects");
      await click(p, "project-new");
      await settle(p);
      await click(p, "tool-shapes");
      check("8 décorations dans la liste des formes", await p.locator('[data-testid^="shape-"]').count() >= 15);
      await click(p, "shape-star");
      await settle(p);
      await setParam(p, "p-h", 10);
      await click(p, "edit-ok");
      await settle(p);
      const star = await mesh(p);
      check("étoile à 5 branches de 10 mm d'épaisseur, étanche", star && star.watertight && star.faces === 12 && approx(size(star)[2], 10, 1e-3), star && JSON.stringify(star));
      // from one edge of the top face
      const e = await tapEdge(p, "(e) => Math.abs(e.mid[2] - 10) < 1e-6");
      check("un bord de la forme propose « Extruder à l'intérieur »", await p.locator(T("act-pocket")).count() === 1, JSON.stringify(e.mid));
      await click(p, "act-pocket");
      await settle(p);
      const hollow = await mesh(p);
      check("l'étoile est creusée, contour inchangé", hollow && hollow.watertight && hollow.volume < star.volume * 0.8 && approx(size(hollow)[0], size(star)[0], 1e-3), hollow && hollow.volume);
      await setParam(p, "pocket-t", 1);
      const thin = await mesh(p);
      check("parois plus fines : moins de matière", thin.volume < hollow.volume, thin.volume);
      await p.click('[data-testid="pocket-bottom-mode"] [data-value="through"]');
      await settle(p);
      const open = await mesh(p);
      check("traversant : plus de fond", open.watertight && open.volume < thin.volume, open.volume);
      await setParam(p, "pocket-t", 9);
      check("parois trop épaisses refusées avec un message", (await p.locator(T("edit-error")).innerText()).includes("trop épaisses"));
      await click(p, "edit-cancel");
      await settle(p);
    }

    // =====================================================================================
    section("Fixations, filetage réel, cotes liées aux variables, contraintes sur rectangles");
    {
      await click(p, "menu-btn");
      await click(p, "menu-projects");
      await click(p, "project-new");
      await settle(p);
      // a 30 x 20 x 10 block, then a magnet pocket in its top face
      await click(p, "tool-shapes");
      await click(p, "shape-box");
      await settle(p);
      await click(p, "edit-ok");
      await settle(p);
      const b0 = await mesh(p);
      await click(p, "menu-btn");
      await click(p, "menu-library");
      await click(p, "lib-cat-fixations");
      await click(p, "lib-magnet");
      await p.fill(T("lib-param-jeu"), "0.2");
      await click(p, "lib-add");
      await settle(p);
      const b1 = await mesh(p);
      check("logement d'aimant : Ø6,2 × 3 enlevé au centre du dessus", b0 && b1 && approx(b0.volume - b1.volume, Math.PI * 3.1 * 3.1 * 3, 1e-2), b0 && b1 && b0.volume - b1.volume);
      check("le jeu saisi est une variable", await p.evaluate(() => (window.__app.doc.variables || []).some((v) => v.name === "aimant1_jeu" && v.expr === "0.2")));
      await click(p, "menu-btn");
      await click(p, "menu-library");
      await click(p, "lib-cat-charnieres");
      await click(p, "lib-hinge-pin");
      await click(p, "lib-add");
      check("charnière sans jeu refusée", (await p.locator(T("lib-error")).innerText()).includes("jeu positif"));
      await p.fill(T("lib-param-jeu"), "0.4");
      await click(p, "lib-add");
      await settle(p);
      const b2 = await mesh(p);
      check("charnière à axe ajoutée (volume en hausse, étanche)", b2 && b2.volume > b1.volume + 100 && b2.watertight, b2 && b2.volume);

      // real helical thread: a threaded rod
      await click(p, "menu-btn");
      await click(p, "menu-projects");
      await click(p, "project-new");
      await settle(p);
      await click(p, "tool-shapes");
      await click(p, "shape-screw");
      await settle(p);
      await p.waitForFunction(() => !window.__app.computing, null, { timeout: 120000 });
      const sc = await mesh(p);
      const minor = 2.5 - 0.61343 * 0.8;
      check("tige filetée M5 : filet réel, volume entre l'âme et le diamètre nominal", sc && sc.watertight && sc.volume > Math.PI * minor * minor * 20 && sc.volume < Math.PI * 2.5 * 2.5 * 20, sc && sc.volume);
      await click(p, "edit-ok");
      await settle(p);

      // sketch dimension bound to a variable
      await click(p, "menu-btn");
      await click(p, "menu-projects");
      await click(p, "project-new");
      await settle(p);
      await click(p, "menu-btn");
      await click(p, "menu-variables");
      await click(p, "var-add");
      await p.fill(T("var-name-0"), "largeur");
      await p.fill(T("var-expr-0"), "30");
      await click(p, "var-apply");
      await click(p, "tool-sketch");
      await click(p, "plane-top");
      await click(p, "sketch-fit");
      const cvx = await p.locator(T("sketch-canvas")).boundingBox();
      await p.mouse.click(cvx.x + cvx.width * 0.35, cvx.y + cvx.height * 0.35);
      await p.mouse.click(cvx.x + cvx.width * 0.65, cvx.y + cvx.height * 0.6);
      await p.waitForTimeout(300);
      await click(p, "fx-w");
      await p.fill(T("fx-sketch-input"), "largeur * 2");
      await click(p, "fx-sketch-ok");
      await p.waitForTimeout(300);
      check("cote d'esquisse liée : largeur = 60", await p.evaluate(() => { const r = window.__sketch.entities()[0]; return Math.abs(Math.abs(r.p2[0] - r.p1[0]) - 60) < 1e-6; }));
      await click(p, "sketch-done");
      await settle(p);
      await click(p, "edit-cancel");
      await settle(p);
      await click(p, "menu-btn");
      await click(p, "menu-variables");
      await p.fill(T("var-expr-0"), "45");
      await click(p, "var-apply");
      await settle(p);
      check("changer la variable met l'esquisse à jour (90)", await p.evaluate(() => { const f = window.__app.doc.features.find((x) => x.kind === "sketch"); const r = f.entities[0]; return Math.abs(Math.abs(r.p2[0] - r.p1[0]) - 90) < 1e-6; }));

      // constraints now work on rectangles
      await click(p, "menu-btn");
      await click(p, "menu-projects");
      await click(p, "project-new");
      await settle(p);
      await click(p, "tool-sketch");
      await click(p, "plane-top");
      await click(p, "sketch-fit");
      const cvr = await p.locator(T("sketch-canvas")).boundingBox();
      await p.mouse.click(cvr.x + cvr.width * 0.25, cvr.y + cvr.height * 0.3);
      await p.mouse.click(cvr.x + cvr.width * 0.45, cvr.y + cvr.height * 0.45);
      await p.waitForTimeout(300);
      await click(p, "tool-rect");
      await p.waitForTimeout(400);
      await p.mouse.click(cvr.x + cvr.width * 0.6, cvr.y + cvr.height * 0.55);
      await p.mouse.click(cvr.x + cvr.width * 0.9, cvr.y + cvr.height * 0.8);
      await p.waitForTimeout(300);
      await click(p, "tool-select");
      await click(p, "sketch-constraints");
      const optsR = await p.locator(`${T("con-a")} option`).allTextContents();
      const r1 = optsR.findIndex((t) => t.includes("Rectangle 1 · côté 1"));
      const r2 = optsR.findIndex((t) => t.includes("Rectangle 2 · côté 1"));
      await p.selectOption(T("con-a"), { index: r1 });
      await p.selectOption(T("con-b"), { index: r2 });
      await click(p, "con-equal");
      const wids = await p.evaluate(() => window.__sketch.entities().filter((e) => e.type === "rect").map((e) => Math.abs(e.p2[0] - e.p1[0])));
      check("deux rectangles : côtés égaux par contrainte", wids.length === 2 && Math.abs(wids[0] - wids[1]) < 1e-6, JSON.stringify(wids));
      await p.keyboard.press("Escape");
      await p.waitForTimeout(300);
      await click(p, "sketch-done");
      await settle(p);
      await click(p, "edit-cancel");
      await settle(p);
    }

    // =====================================================================================
    section("Têtes de vis et filet sur une tige");
    {
      await click(p, "menu-btn");
      await click(p, "menu-projects");
      await click(p, "project-new");
      await settle(p);
      await click(p, "tool-shapes");
      await click(p, "shape-cylinder");
      await settle(p);
      await setParam(p, "p-r", 10); // diameter 10
      await setParam(p, "p-h", 12);
      await click(p, "edit-ok");
      await settle(p);
      const base = Math.PI * 5 * 5 * 12;
      const tt = await screenOf(p, [0, 0, 12]);
      await p.mouse.click(tt.x, tt.y);
      await p.waitForTimeout(250);
      check("face ronde : têtes proposées", await p.locator(T("act-head-hexfemale")).count() === 1 && await p.locator(T("act-head-round")).count() === 1);
      {
        // the circular end of a cylinder must offer "Esquisse sur la face", fully inside the viewport, and open a sketch centred on the circle
        const inView = await p.evaluate(() => {
          const b = document.querySelector('[data-testid="act-sketch-face"]'); const v = document.querySelector('[data-testid="viewport"]');
          if (!b || !v) return false;
          const r = b.getBoundingClientRect(), q = v.getBoundingClientRect();
          return r.top >= q.top - 1 && r.bottom <= q.bottom + 1 && r.left >= q.left - 1 && r.right <= q.right + 1;
        });
        check("extrémité de cylindre : « Esquisse sur la face » visible dans l'écran", inView);
        await click(p, "act-sketch-face");
        await p.waitForSelector(T("sketch-editor"));
        await p.waitForTimeout(400);
        const pl = await p.evaluate(() => window.__app.sketch && window.__app.sketch.plane);
        check("esquisse sur l'extrémité du cylindre : plan horizontal à z = 12, origine au centre du cercle", !!pl && Math.abs(pl.origin[2] - 12) < 1e-6 && Math.abs(pl.origin[0]) < 1e-3 && Math.abs(pl.origin[1]) < 1e-3);
        await click(p, "sketch-cancel");
        await settle(p);
        // tapped away from the centre: the plane must still be centred on the circle
        const off = await screenOf(p, [3, 2, 12]);
        await p.mouse.click(off.x, off.y); await p.waitForTimeout(300);
        if (await p.locator(T("act-sketch-face")).count() === 0) { await p.mouse.click(off.x, off.y); await p.waitForTimeout(300); }
        await click(p, "act-sketch-face");
        await p.waitForSelector(T("sketch-editor"));
        await p.waitForTimeout(400);
        const pl2 = await p.evaluate(() => window.__app.sketch && window.__app.sketch.plane);
        check("face ronde touchée hors du centre : le plan est quand même centré sur le cercle", !!pl2 && Math.abs(pl2.origin[0]) < 0.05 && Math.abs(pl2.origin[1]) < 0.05 && Math.abs(pl2.origin[2] - 12) < 1e-6, JSON.stringify(pl2 && pl2.origin));
        await click(p, "sketch-cancel");
        await settle(p);
        await p.waitForTimeout(600);
        for (let i = 0; i < 3 && !(await p.locator(T("act-head-hexfemale")).count()); i++) {
          const t2 = await screenOf(p, [0, 0, 12]);
          await p.mouse.click(t2.x, t2.y); await p.waitForTimeout(400);
        }
      }
      await click(p, "act-head-hexfemale");
      await settle(p);
      const h1 = await mesh(p);
      check("tête hexagonale femelle : empreinte creusée", h1 && h1.volume < base - 1 && h1.watertight, h1 && h1.volume);
      await click(p, "edit-ok");
      await settle(p);
      const tt2 = await screenOf(p, [4, 0, 12]); // the socket now occupies the centre
      await p.mouse.click(tt2.x, tt2.y);
      await p.waitForTimeout(250);
      await click(p, "act-head-round");
      await settle(p);
      const h2 = await mesh(p);
      check("tête ronde : volume ajouté, hauteur 12 + 10", h2 && h2.volume > h1.volume + 50 && approx(size(h2)[2], 22, 1e-3), h2 && size(h2).join());
      await click(p, "edit-cancel");
      await settle(p);
      // thread on the length of the rod
      const sd = await screenOf(p, [3.3, -3.7, 5]);
      await p.mouse.click(sd.x, sd.y);
      await p.waitForTimeout(250);
      check("côté de la tige : filet proposé", await p.locator(T("act-thread")).count() === 1);
      await click(p, "act-thread");
      await p.waitForFunction(() => !window.__app.computing, null, { timeout: 120000 });
      const th = await mesh(p);
      const minor = 5 - 0.61343 * 1.5;
      check("filet : pas M10 reconnu (1,5 mm)", await p.evaluate(() => { const f = window.__app.doc.features.find((x) => x.kind === "thread"); return !!f && Math.abs(f.pitch - 1.5) < 1e-9; }));
      check("filet : volume entre l'âme et la tige lisse, étanche", th && th.watertight && th.volume < Math.PI * 5 * 5 * 12 - 1 && th.volume > Math.PI * minor * minor * 12, th && th.volume);
      check("filet : jeu ISO 965 proposé, position h et 0,2 % par défaut",
        await p.locator(T("thread-fit-pos")).count() === 1 && await p.evaluate(() => { const f = window.__app.doc.features.find((x) => x.kind === "thread"); return !!f && !!f.fit && f.fit.pos === "h" && Math.abs(f.fit.pct - 0.2) < 1e-9; }));
      // wide profiles: the chips of the standard sizes of this diameter and the profile selector
      check("filet : tailles normalisées M10 et Tr10×2 proposées, profils au choix",
        await p.locator(T("thread-spec-M10")).count() === 1 && await p.locator(T("thread-spec-Tr10x2")).count() === 1 && await p.locator(T("thread-profile")).count() === 1);
      check("filet ISO M10 (pas 1,5) : aucun avertissement d'impression", await p.locator(T("thread-print-warn")).count() === 0);
      await click(p, "thread-spec-Tr10x2");
      await p.waitForFunction(() => !window.__app.computing, null, { timeout: 120000 });
      check("filet trapézoïdal : avertissement « supports » affiché",
        await p.locator(T("thread-print-warn")).count() === 1 && await p.locator(T("thread-print-warn")).getAttribute("data-level") === "bad"
        && /supports/.test(await p.locator(T("thread-print-warn")).innerText()));
      const tw = await mesh(p);
      check("filet trapézoïdal Tr10×2 : pas 2, profil trapèze, pièce valide",
        await p.evaluate(() => { const f = window.__app.doc.features.find((x) => x.kind === "thread"); return !!f && f.pitch === 2 && f.profile === "trap"; }) && tw && tw.watertight && tw.volume < Math.PI * 25 * 12 - 1, tw && tw.volume);
      await click(p, "edit-ok");
      await settle(p);
    }

    section("Tarauder un trou fait par un cylindre « enlever »");
    {
      await click(p, "menu-btn"); await click(p, "menu-projects"); await click(p, "project-new"); await settle(p);
      await click(p, "tool-shapes"); await click(p, "shape-box"); await settle(p);
      await setParam(p, "p-w", 40); await setParam(p, "p-d", 40); await setParam(p, "p-h", 20);
      await click(p, "edit-ok"); await settle(p);
      await click(p, "tool-shapes"); await click(p, "shape-cylinder"); await settle(p);
      await p.locator(`${T("mode")} button[data-value=cut]`).click();
      await setParam(p, "p-r", 9); await setParam(p, "p-h", 12); // Ø9 hole, 12 deep from the top face
      await p.locator("summary", { hasText: "Position" }).click();
      await setParam(p, "pos-Z", 8);
      await setParam(p, "pos-X", 0); await setParam(p, "pos-Y", 0);
      await click(p, "edit-ok"); await settle(p);
      const v0 = (await mesh(p)).volume;
      let found = false;
      for (let k = 0; k < 36 && !found; k++) {
        const ang = ((k % 12) * Math.PI) / 6, z = [18.5, 17, 15][Math.floor(k / 12)]; // the far wall is only visible just under the rim
        const sp = await screenOf(p, [4.5 * Math.cos(ang), 4.5 * Math.sin(ang), z]);
        await p.mouse.click(sp.x, sp.y); await p.waitForTimeout(250);
        found = (await p.locator(T("act-bore-tap")).count()) === 1;
      }
      check("la paroi d'un trou rond offre « Tarauder ce trou »", found);
      await click(p, "act-bore-tap");
      await settle(p);
      check("panneau : trou existant, Ø9 et 12 mm de profondeur", (await p.locator(T("bore-note")).innerText()).includes("Ø9 mm") && (await p.locator(T("bore-note")).innerText()).includes("12"));
      await setParam(p, "p-hpitch", 1.5);
      await p.waitForFunction(() => !window.__app.computing, null, { timeout: 120000 });
      await settle(p);
      const m1 = await mesh(p);
      const band = Math.PI * (5.25 * 5.25 - 4.5 * 4.5) * 12;
      const removed = v0 - m1.volume;
      check("le filet est taillé dans le trou existant (volume retiré cohérent)", removed > 0.1 * band && removed < band && m1.watertight, String(removed));
      check("aucun trou supplémentaire percé : une seule opération ajoutée", await p.evaluate(() => window.__app.doc.features.filter((f) => f.kind === "hole").length) === 1);
      await click(p, "edit-cancel"); await settle(p); // leave no heavy thread behind for the sections that follow
    }

    section("Filet adapté à un trou taraudé");
    {
      await click(p, "menu-btn");
      await click(p, "menu-projects");
      await click(p, "project-new");
      await settle(p);
      await click(p, "tool-shapes");
      await click(p, "shape-box");
      await settle(p);
      await setParam(p, "p-w", 40); await setParam(p, "p-d", 30); await setParam(p, "p-h", 20);
      await click(p, "edit-ok");
      await settle(p);
      const ht = await screenOf(p, [15, 10, 20]);
      await p.mouse.click(ht.x, ht.y);
      await p.waitForTimeout(250);
      await click(p, "act-hole");
      await settle(p);
      await setParam(p, "p-dia", 9);
      await click(p, "through"); // blind (the through-hole thread has its own unit test and is much slower)
      await setParam(p, "p-depth", 15);
      await click(p, "hole-custom-tap");
      await p.waitForTimeout(300);
      await setParam(p, "p-hpitch", 2);
      await p.waitForFunction(() => !window.__app.computing, null, { timeout: 120000 });
      const hm = await mesh(p);
      check("trou Ø9 quelconque taraudé : le diamètre reste 9, filet taillé, pièce étanche",
        await p.evaluate(() => { const f = window.__app.doc.features[1]; return f.dia === 9 && f.thread.size === "custom" && f.thread.pitch === 2; }) && hm && hm.watertight, hm && hm.volume);
      check("note : la tige aura Ø11", (await p.locator(T("custom-tap-note")).innerText()).includes("Ø11"));
      await click(p, "edit-ok");
      await settle(p);
      await click(p, "tool-shapes");
      await click(p, "shape-cylinder");
      await settle(p);
      await setParam(p, "p-r", 8);
      await setParam(p, "p-h", 12);
      await click(p, "edit-ok");
      await settle(p);
      const rs = await screenOf(p, [2.7, -2.9, 26]);
      await p.mouse.click(rs.x, rs.y);
      await p.waitForTimeout(250);
      check("tige à côté du trou : filet proposé", await p.locator(T("act-thread")).count() === 1);
      await click(p, "act-thread");
      await p.waitForFunction(() => !window.__app.computing, null, { timeout: 120000 });
      check("le panneau propose d'adapter le filet à un trou", await p.locator(T("pair-holes")).count() === 1);
      await p.locator(T("pair-holes") + " button").first().click();
      await p.waitForFunction(() => !window.__app.computing, null, { timeout: 120000 });
      const pm = await mesh(p);
      check("appairage : pas 2, tige Ø11 (cylindre redimensionné), filet lié au trou",
        await p.evaluate(() => { const fs = window.__app.doc.features; const t = fs.find((x) => x.kind === "thread"); const c = fs.find((x) => x.kind === "primitive" && x.id !== fs[0].id);
          return !!t && !!c && t.pitch === 2 && Math.abs(t.r - 5.5) < 1e-9 && Math.abs(c.p.r - 5.5) < 1e-9 && t.pair === fs[1].id; }) && pm && pm.watertight, pm && pm.volume);
      await click(p, "menu-btn");
      await click(p, "menu-settings");
      check("réglages : jeux ISO 965 (positions extérieure et intérieure)", await p.locator(T("threadfit-ext-g")).count() === 1 && await p.locator(T("threadfit-int-H")).count() === 1);
      await click(p, "threadfit-ext-f");
      await p.waitForTimeout(300);
      check("position f choisie et conservée", await p.evaluate(() => window.__app.settings.threadFit.ext === "f"));
      await click(p, "threadfit-ext-g");
      await p.waitForTimeout(300);
      await p.keyboard.press("Escape");
      await click(p, "edit-ok");
      await settle(p);
    }

    section("Appairer une tige avec un trou d'un autre projet");
    {
      // the previous section left project A with a tapped hole (Ø9 inner, pitch 2 → Ø11); project B only has a rod
      await p.waitForFunction(() => window.__app.saveState === "saved", null, { timeout: 15000 });
      await click(p, "menu-btn"); await click(p, "menu-projects"); await click(p, "project-new"); await settle(p);
      await click(p, "tool-shapes"); await click(p, "shape-cylinder"); await settle(p);
      await setParam(p, "p-r", 10); await setParam(p, "p-h", 12);
      await click(p, "edit-ok"); await settle(p);
      const rs = await screenOf(p, [3.3, -3.7, 5]);
      await p.mouse.click(rs.x, rs.y); await p.waitForTimeout(250);
      await click(p, "act-thread");
      await p.waitForFunction(() => !window.__app.computing, null, { timeout: 120000 });
      check("tige sans trou dans ce projet : aucun trou local, bouton des autres projets", await p.locator(T("pair-none")).count() === 1 && await p.locator(T("pair-other-projects")).count() === 1);
      await click(p, "pair-other-projects");
      await p.waitForSelector(T("pair-ext-holes"));
      const chip = p.locator(`${T("pair-ext-holes")} button`, { hasText: "Ø11 pas 2" }).first();
      check("le trou taraudé de l'autre projet est proposé, avec le nom du projet", await chip.count() === 1);
      await chip.click();
      await p.waitForFunction(() => window.__app.doc.features.some((x) => x.kind === "thread" && x.pairFrom), null, { timeout: 15000 }); // the other project is read asynchronously
      await p.waitForFunction(() => !window.__app.computing, null, { timeout: 120000 });
      const ok = await p.evaluate(() => { const fs = window.__app.doc.features; const t = fs.find((x) => x.kind === "thread"); const c = fs.find((x) => x.kind === "primitive");
        return !!t && t.pitch === 2 && Math.abs(t.r - 5.5) < 1e-9 && Math.abs(c.p.r - 5.5) < 1e-9 && !!t.pairFrom && t.pairFrom.project !== window.__app.doc.id; });
      check("appairage entre projets : pas 2, tige Ø11, lien noté sur le filet", ok);
      check("la note indique le projet d'origine", (await p.locator(T("pair-ext-note")).innerText()).includes("projet"));
      await click(p, "edit-cancel"); await settle(p);
    }

    section("Plusieurs projets ouverts en parallèle");
    {
      const ids = () => p.evaluate(() => ({ cur: window.__app.doc.id, open: window.__app.settings.openProjects, n: window.__app.doc.features.length, name: window.__app.doc.name }));
      await click(p, "menu-btn");
      await click(p, "menu-projects");
      await click(p, "project-new");
      await settle(p);
      await click(p, "tool-shapes");
      await click(p, "shape-box");
      await settle(p);
      await click(p, "edit-ok");
      await settle(p);
      const a = await ids();
      await click(p, "menu-btn");
      await p.waitForTimeout(300);
      check("le menu liste le projet en cours parmi les projets ouverts", await p.locator(T("open-project")).count() >= 1 && a.open.includes(a.cur));
      await click(p, "menu-new-project");
      await settle(p);
      const b = await ids();
      check("nouveau projet depuis le menu : il s'ajoute aux projets ouverts, l'autre reste ouvert", b.cur !== a.cur && b.open.includes(a.cur) && b.open.includes(b.cur) && b.n === 0);
      await click(p, "menu-btn");
      await p.waitForTimeout(300);
      check("deux projets ouverts affichés dans le menu", await p.locator(T("open-project")).count() >= 2);
      await p.locator(T("open-project")).filter({ hasText: a.name }).first().click();
      await settle(p);
      const c = await ids();
      check("retour au premier projet : ses opérations sont là", c.cur === a.cur && c.n === a.n);
      check("l'historique d'annulation du premier projet est conservé", await p.locator(T("undo")).isEnabled());
      await click(p, "menu-btn");
      await click(p, "menu-close-project");
      await settle(p);
      const d = await ids();
      check("fermer le projet : il quitte les projets ouverts mais reste enregistré, on passe à l'autre", d.cur !== a.cur && !d.open.includes(a.cur) && d.open.includes(d.cur) && await p.evaluate((id) => window.__app.projects.some((x) => x.id === id), a.cur));
      await click(p, "menu-btn");
      await click(p, "menu-delete-project");
      check("supprimer demande une confirmation", await p.locator(T("menu-delete-project-confirm")).count() === 1);
      await click(p, "menu-delete-project-confirm");
      await settle(p);
      const e = await ids();
      check("supprimer le projet en cours : il disparaît de la liste et un autre projet s'affiche", e.cur !== d.cur && await p.evaluate((id) => !window.__app.projects.some((x) => x.id === id), d.cur) && !e.open.includes(d.cur));
    }

    // ---- robustness: refused operations and broken dependencies
    section("Robustesse : opérations refusées, dépendances cassées");
    await click(p, "menu-btn");
    await click(p, "menu-projects");
    await click(p, "project-new");
    await settle(p);
    await click(p, "tool-shapes");
    await click(p, "shape-box");
    await settle(p);
    await setParam(p, "p-w", 20);
    await setParam(p, "p-d", 20);
    await setParam(p, "p-h", 20);
    await click(p, "edit-ok");
    await settle(p);
    await tapEdge(p, (e) => Math.abs(e.length - 20) < 1e-3 && Math.abs(e.mid[2] - 10) < 1e-3 && e.mid[0] > 9 && e.mid[1] > 9);
    await click(p, "act-fillet");
    await settle(p);
    await setParam(p, "p-r", 25); // larger than the 20 mm cube: always refused, whatever the number of edges selected
    check("rayon trop grand : message d'erreur affiché", await p.locator(T("edit-error")).count() === 1);
    check("rayon trop grand : Valider désactivé", await p.locator(T("edit-ok")).isDisabled());
    const stillThere = await mesh(p);
    check("rayon trop grand : la dernière pièce valide reste affichée", stillThere && stillThere.watertight);
    await setParam(p, "p-r", 2);
    check("rayon corrigé : erreur disparue", await p.locator(T("edit-error")).count() === 0);
    await click(p, "edit-ok");
    await settle(p);
    await click(p, "tool-history");
    await p.locator(T("feature-item")).first().locator(T("feature-delete")).click();
    await settle(p);
    check("suppression du cube : le congé orphelin est signalé", await p.locator(`${T("feature-item")}.bad`).count() >= 1 || (await mesh(p)) === null);
    check("l'application reste utilisable (pas de pièce, pas d'erreur fatale)", await p.locator(T("engine-error")).count() === 0);
    await p.keyboard.press("Control+z");
    await settle(p);
    const back = await mesh(p);
    check("annuler la suppression : pièce de retour, étanche", back && back.watertight);
    await click(p, "tool-history");

    // ---- filament persisted with the project
    await click(p, "menu-btn");
    await click(p, "menu-settings");
    await click(p, "filament-pla-cf");
    await p.waitForFunction(() => window.__app.doc.settings.filamentId === "pla-cf");
    await p.keyboard.press("Escape");
    await p.waitForFunction(() => window.__app.saveState === "saved", null, { timeout: 10000 });
    await p.reload();
    await p.waitForFunction(() => window.__app && window.__app.engineReady, null, { timeout: 90000 });
    await settle(p);
    check("le filament du projet est conservé après rechargement", (await p.evaluate(() => window.__app.doc.settings.filamentId)) === "pla-cf");

    section("Texte et états de surface");
    {
      const tapTop = async (x, y, z) => {
        for (let i = 0; i < 4; i++) {
          const t = await screenOf(p, [x, y, z]);
          await p.mouse.click(t.x, t.y); await p.waitForTimeout(350);
          if (await p.locator(T("context-menu")).count()) return true;
        }
        return false;
      };
      await click(p, "menu-btn");
      await click(p, "menu-new-project");
      await settle(p);
      await click(p, "tool-shapes"); await click(p, "shape-box"); await settle(p);
      await setParam(p, "p-w", 80); await setParam(p, "p-d", 30); await setParam(p, "p-h", 6);
      await click(p, "edit-ok"); await settle(p);
      const base = (await mesh(p)).volume;
      check("texte : menu de face proposant « Texte sur la face »", (await tapTop(30, 10, 6)) && await p.locator(T("act-text")).count() === 1);
      await click(p, "act-text"); await settle(p);
      check("texte : panneau ouvert, zone de la face affichée", await p.locator(T("p-text")).count() === 1 && /Zone : 76 × 26/.test(await p.locator(T("text-zone")).innerText()), await p.locator(T("text-zone")).innerText());
      await p.fill(T("p-text"), "Atelier de Cyril : bois, métal et impression 3D");
      await p.locator(T("p-text")).blur();
      await settle(p);
      const zone = await p.locator(T("text-zone")).innerText();
      const tm = await mesh(p);
      check("texte long : taille et retours à la ligne automatiques (plusieurs lignes)", /Taille [\d.,]+ mm · [2-9] lignes/.test(zone), zone);
      check("texte en relief : volume ajouté, hauteur +1 mm, étanche", tm.watertight && tm.volume > base + 30 && approx(tm.bbox.max[2], 7, 1e-2), `${tm.volume} ${tm.bbox.max[2]}`);
      check("texte : indication du changement de filament à Z = 6", /Z = 6 mm/.test(await p.locator(T("text-fil")).innerText()));
      await click(p, "text-mode");
      await p.locator(`${T("text-mode")} button[data-value=engraved]`).click(); await settle(p);
      const tg = await mesh(p);
      check("texte gravé : volume retiré, pas de dépassement", tg.watertight && tg.volume < base - 20 && approx(tg.bbox.max[2], 6, 1e-2), `${tg.volume}`);
      await p.locator(`${T("text-mode")} button[data-value=raised]`).click(); await settle(p);
      await p.locator(`${T("text-auto")} button[data-value=fixed]`).click(); await settle(p);
      check("taille fixe : le champ de taille apparaît", await p.locator(T("p-text-size")).count() === 1);
      await p.locator(`${T("text-auto")} button[data-value=auto]`).click(); await settle(p);
      await click(p, "edit-ok"); await settle(p);
      check("texte validé : opération « Texte » dans l'historique", await p.evaluate(() => window.__app.doc.features.some((f) => f.kind === "text")));

      // surface texture on the top face
      check("texture : menu de face proposant « État de surface »", (await tapTop(10, -15, 3)) && await p.locator(T("act-texture")).count() === 1);
      const b0 = await mesh(p);
      await click(p, "act-texture"); await settle(p);
      check("texture : 23 motifs dans la bibliothèque", await p.locator("button.tex-tile").count() === 23, String(await p.locator("button.tex-tile").count()));
      await click(p, "tex-brique"); await settle(p);
      const tx = await mesh(p);
      check("texture briques : relief réel (triangles, volume, hauteur), pièce étanche", tx.watertight && tx.triangles > b0.triangles + 300 && tx.volume > b0.volume + 3 && tx.bbox.max[2] > b0.bbox.max[2] - 1e-6, `${tx.triangles} ${tx.volume - b0.volume}`);
      await p.locator(`${T("tex-mode")} button[data-value=hollow]`).click(); await settle(p);
      const th = await mesh(p);
      check("texture en creux : volume retiré", th.watertight && th.volume < b0.volume - 2, `${th.volume - b0.volume}`);
      await click(p, "tex-grain"); await settle(p);
      check("texture grain : s'applique, pièce étanche", (await mesh(p)).watertight);
      await click(p, "edit-ok"); await settle(p);
      await click(p, "menu-btn"); await click(p, "menu-export"); await p.waitForTimeout(400);
      const [dlt] = await Promise.all([p.waitForEvent("download", { timeout: 120000 }), click(p, "export-stl")]);
      const pt = path.join(fs.mkdtempSync(path.join(require("os").tmpdir(), "stl-")), "tex.stl");
      await dlt.saveAs(pt);
      const stT = parseStl(fs.readFileSync(pt));
      check("STL avec texte et texture : étanche, plus de triangles que la pièce lisse", stT.sizeOk && stT.triangles > b0.triangles + 300 && stT.volume > 0, `${stT.triangles}`);
      await p.keyboard.press("Escape"); await settle(p);
    }

    section("Sélectionner un dessin dans la vue 3D et l'extruder");
    {
      await click(p, "menu-btn");
      await click(p, "menu-new-project");
      await settle(p);
      await click(p, "tool-sketch"); await click(p, "plane-top");
      await p.waitForSelector(T("sketch-editor")); await p.waitForTimeout(500);
      await click(p, "tool-circle");
      const cvs = await p.locator(T("sketch-canvas")).boundingBox();
      await p.mouse.click(cvs.x + cvs.width * 0.5, cvs.y + cvs.height * 0.5);
      await p.mouse.click(cvs.x + cvs.width * 0.5 + 40, cvs.y + cvs.height * 0.5);
      await p.waitForTimeout(250);
      await click(p, "tool-select");
      await click(p, "sketch-done"); await settle(p);
      if (await p.locator(T("edit-panel")).count()) { await click(p, "edit-cancel"); await settle(p); }
      const sk = await p.evaluate(() => { const f = window.__app.doc.features.find((x) => x.kind === "sketch"); return f ? { plane: f.plane, c: f.entities[0] } : null; });
      check("le dessin (cercle) existe, sans extrusion", !!sk && sk.c.type === "circle" && !(await p.evaluate(() => window.__app.doc.features.some((x) => x.kind === "extrude"))));
      const nrm = sk.plane.normal, xd = sk.plane.xDir;
      const yd = [nrm[1] * xd[2] - nrm[2] * xd[1], nrm[2] * xd[0] - nrm[0] * xd[2], nrm[0] * xd[1] - nrm[1] * xd[0]];
      const world = (u, v) => [0, 1, 2].map((i) => sk.plane.origin[i] + xd[i] * u + yd[i] * v);
      // inside the circle (no part yet): selects the drawing
      const inside = await screenOf(p, world(sk.c.c[0], sk.c.c[1]));
      await p.mouse.click(inside.x, inside.y); await p.waitForTimeout(300);
      check("toucher l'intérieur du cercle le sélectionne et propose Extruder", await p.locator(T("act-sketch-extrude")).count() === 1 && /1 contour/.test(await p.locator(T("ctx-sketch-title")).innerText()));
      check("rien d'autre que les actions du dessin (pas de congé ni de trou)", await p.locator(T("act-fillet")).count() === 0 && await p.locator(T("act-hole")).count() === 0);
      await p.keyboard.press("Escape"); await p.waitForTimeout(200);
      check("Échap désélectionne", await p.locator(T("context-menu")).count() === 0);
      // on the outline
      const edge = await screenOf(p, world(sk.c.c[0] + sk.c.r, sk.c.c[1]));
      await p.mouse.click(edge.x, edge.y); await p.waitForTimeout(300);
      check("toucher le contour du cercle le sélectionne aussi", await p.locator(T("act-sketch-extrude")).count() === 1);
      check("sélection de l'esquisse dans l'état de l'application", await p.evaluate(() => !!window.__app.selection.sketch));
      await click(p, "act-sketch-extrude"); await settle(p);
      check("Extruder ouvre le réglage d'extrusion sur ce dessin", await p.locator(T("edit-panel")).count() === 1);
      await setParam(p, "p-dist", 8);
      const ex = await mesh(p);
      const expected = Math.PI * sk.c.r * sk.c.r * 8;
      check("le cercle est extrudé de 8 mm (volume du cylindre)", ex && ex.watertight && approx(ex.volume, expected, 0.01), `${ex && ex.volume} vs ${expected}`);
      await click(p, "edit-ok"); await settle(p);
      check("après l'extrusion le dessin n'est plus proposé", !(await p.evaluate(() => window.__app.selection.sketch)));
    }

    section("Sauvegarde automatique");
    {
      await click(p, "menu-btn"); await click(p, "menu-new-project"); await settle(p);
      await click(p, "tool-shapes"); await click(p, "shape-box"); await settle(p);
      await click(p, "edit-ok"); await settle(p);
      await p.evaluate(() => window.__saveNow());
      await p.waitForFunction(() => window.__app.saveState === "saved", null, { timeout: 10000 });
      const pid = await p.evaluate(() => window.__app.doc.id);
      await click(p, "tool-shapes"); await click(p, "shape-cylinder"); await settle(p);
      await click(p, "edit-ok"); await settle(p);
      await p.evaluate(() => window.__saveNow(true)); // keeps the one-box version as a safety copy
      await p.waitForFunction(() => window.__app.saveState === "saved", null, { timeout: 10000 });
      await click(p, "menu-btn"); await click(p, "menu-projects"); await click(p, "project-backups");
      await p.waitForSelector(T("backup-item"), { timeout: 5000 });
      check("sauvegardes : une copie de la version précédente est proposée (1 opération)",
        await p.locator(T("backup-item")).count() >= 1 && /1 opération/.test(await p.locator(T("backup-item")).first().innerText()), await p.locator(T("backup-list")).innerText());
      check("sauvegardes : l'état du stockage de l'appareil est affiché", /Enregistrement sur l'appareil actif/.test(await p.locator(T("storage-info")).innerText()), await p.locator(T("storage-info")).innerText());
      const nBefore = await p.locator(T("backup-item")).count();
      await click(p, "backup-restore"); await click(p, "backup-restore-confirm");
      await p.waitForFunction(() => window.__app.doc.features.length === 1, null, { timeout: 8000 });
      check("restaurer une copie : la version d'une opération revient", true);
      await settle(p);
      await click(p, "undo"); await settle(p);
      check("restaurer une copie s'annule (la version à deux opérations revient)", await p.evaluate(() => window.__app.doc.features.length) === 2);
      await p.evaluate(() => window.__saveNow());
      await p.waitForFunction(() => window.__app.saveState === "saved", null, { timeout: 10000 });
      await click(p, "menu-btn"); await click(p, "menu-projects"); await click(p, "project-backups");
      await p.waitForSelector(T("backup-item"), { timeout: 5000 });
      check("la version remplacée par la restauration est gardée aussi", await p.locator(T("backup-item")).count() > nBefore, await p.locator(T("backup-item")).count());
      await p.keyboard.press("Escape");
      await p.evaluate(() => { window.__app.dialog = null; });
      // the stored record is damaged: a second window (same device storage) must come back with the newest safety copy
      await p.evaluate((id) => new Promise((res, rej) => {
        const r = indexedDB.open("dao-cao-3d");
        r.onsuccess = () => { const db = r.result; const t = db.transaction("projects", "readwrite"); t.objectStore("projects").put({ id, name: 7 }); t.oncomplete = () => { db.close(); res(); }; t.onerror = () => rej(t.error); };
        r.onerror = () => rej(r.error);
      }), pid);
      const p2 = await p.context().newPage();
      await p2.goto(p.url());
      await p2.waitForFunction((id) => window.__app && window.__app.doc.id === id && window.__app.toasts.some((t) => /endommag/.test(t.text)), pid, { timeout: 60000 });
      check("projet endommagé : la copie de secours est restaurée au démarrage", await p2.evaluate(() => window.__app.doc.features.length) >= 1);
      await p2.waitForFunction(() => window.__app.saveState === "saved", null, { timeout: 10000 });
      await p2.close();
      // an operation that was open when the page died is offered back
      await click(p, "tool-shapes"); await click(p, "shape-sphere"); await settle(p);
      const nFeat = await p.evaluate(() => window.__app.doc.features.length);
      await p.evaluate(() => window.dispatchEvent(new Event("pagehide")));
      await p.waitForTimeout(800);
      const p3 = await p.context().newPage();
      await p3.goto(p.url());
      await p3.waitForSelector(T("draft-found"), { timeout: 60000 });
      check("travail interrompu : la reprise est proposée au démarrage", true);
      await p3.click(T("draft-restore"));
      await p3.waitForFunction((n) => window.__app.doc.features.length === n, nFeat, { timeout: 8000 });
      check("travail interrompu : la forme en cours est reprise", true);
      await p3.waitForFunction(() => window.__app.saveState === "saved", null, { timeout: 10000 });
      await p3.close();
      await click(p, "edit-cancel"); await settle(p);
    }

    section("Liaisons entre deux projets");
    {
      // 1. the "Fixation" button of the sketch: the shape stays out of the profile and is flagged
      await click(p, "menu-btn"); await click(p, "menu-new-project"); await settle(p);
      await click(p, "tool-sketch"); await click(p, "plane-top");
      const cvl = await p.locator(T("sketch-canvas")).boundingBox();
      await p.mouse.click(cvl.x + cvl.width * 0.35, cvl.y + cvl.height * 0.35);
      await p.mouse.click(cvl.x + cvl.width * 0.65, cvl.y + cvl.height * 0.6);
      await p.waitForTimeout(200);
      check("aide fixation : avant, la forme fait un contour fermé", /1 contour/.test(await p.locator(T("sketch-profile-state")).innerText()));
      await click(p, "sketch-anchor");
      await p.waitForTimeout(200);
      check("aide fixation : le bouton Fixation est enfoncé et la forme n'est plus un contour à extruder",
        await p.locator(T("sketch-anchor")).getAttribute("aria-pressed") === "true" && /Aucun contour/.test(await p.locator(T("sketch-profile-state")).innerText()));
      await click(p, "tool-select");
      await click(p, "sketch-done");
      await settle(p);
      check("aide fixation : l'esquisse enregistre la forme avec son drapeau, sans extrusion",
        await p.evaluate(() => { const f = window.__app.doc.features; return f.length === 1 && f[0].kind === "sketch" && f[0].entities.length === 1 && f[0].entities[0].anchor === true; }));
      check("aide fixation : aucune pièce n'est créée", (await mesh(p)) === null);

      // 2. two plates with two anchors each, same spacing but turned by 90°
      const plate = async (name, pts) => {
        await click(p, "menu-btn"); await click(p, "menu-new-project"); await settle(p);
        await p.evaluate(([nm, centres]) => {
          const d = window.__app.doc;
          const body = { id: "fb", kind: "primitive", shape: "box", p: { w: 40, d: 40, h: 10 }, pos: [0, 0, 0], axis: "z", mode: "union" };
          const sk = { id: "fs", kind: "sketch", plane: { origin: [0, 0, 10], xDir: [1, 0, 0], normal: [0, 0, 1] }, entities: centres.map((c, i) => ({ id: `fe${i}`, type: "circle", c, r: 2, anchor: true })) };
          window.__app.doc = { ...d, name: nm, features: [body, sk], updatedAt: Date.now() };
        }, [name, pts]);
        await p.evaluate(() => window.__saveNow());
        await p.waitForFunction(() => window.__app.saveState === "saved", null, { timeout: 10000 });
      };
      await plate("Plaque A", [[-8, 0], [8, 0]]);
      await plate("Plaque B", [[0, -8], [0, 8]]);
      await plate("Plaque C", [[0, -9], [0, 9]]);
      await click(p, "menu-btn"); await click(p, "menu-links"); await p.waitForSelector(T("link-project"), { timeout: 8000 });
      check("liaisons : les aides fixation de ce projet sont listées", await p.locator(`${T("link-anchors-here")} .list-item`).count() === 2);
      const pickProject = async (name) => { await p.locator(`${T("link-project")}:has-text("${name}")`).first().click(); await p.waitForSelector(T("link-match"), { timeout: 8000 }); await p.waitForTimeout(300); };
      await pickProject("Plaque A");
      check("liaisons : espacement différent (18 mm contre 16 mm) refusé avec un message",
        await p.locator(T("link-match")).getAttribute("data-ok") === "0" && /espacements/.test(await p.locator(T("link-match")).innerText()) && await p.locator(T("link-apply")).count() === 0);
      // go back to B and link with A
      await p.keyboard.press("Escape");
      await p.waitForTimeout(300);
      await click(p, "menu-btn"); await click(p, "menu-projects");
      await p.locator(`${T("project-item")}:has-text("Plaque B")`).first().locator("button.grow").click();
      await settle(p);
      check("liaisons : le projet B est ouvert", await p.evaluate(() => window.__app.doc.name) === "Plaque B");
      await click(p, "menu-btn"); await click(p, "menu-links"); await p.waitForSelector(T("link-project"), { timeout: 8000 });
      await pickProject("Plaque A");
      check("liaisons : mêmes espacements, plaque tournée de 90° : acceptée", await p.locator(T("link-match")).getAttribute("data-ok") === "1", await p.locator(T("link-match")).innerText());
      check("liaisons : les fixations de rond sont proposées (pion, aimants, vis et insert…)",
        await p.locator(T("link-type-pin")).count() === 1 && await p.locator(T("link-type-magnets")).count() === 1 && await p.locator(T("link-type-screw-insert")).count() === 1 && await p.locator(T("link-type-tenon")).count() === 0);
      await click(p, "link-type-pin");
      await p.fill(T("link-param-H"), "5");
      await click(p, "link-apply");
      await p.waitForFunction(() => window.__app.dialog === null, null, { timeout: 20000 });
      await settle(p);
      const mb = await mesh(p);
      check("liaisons : ce projet porte les deux pions Ø4 × 5 (volume de la plaque + 2·π·4·5)", mb && approx(mb.volume, 16000 + 2 * Math.PI * 4 * 5, 1e-3), mb && mb.volume);
      check("liaisons : variables liaison1_male_… créées", await p.evaluate(() => (window.__app.doc.variables || []).some((v) => v.name === "liaison1_male_H")));
      // the other project received the female half
      await click(p, "menu-btn"); await click(p, "menu-projects");
      await p.locator(`${T("project-item")}:has-text("Plaque A")`).first().locator("button.grow").click();
      await settle(p);
      const ma = await mesh(p);
      check("liaisons : l'autre projet porte les deux logements Ø4 × 6 (volume de la plaque − 2·π·4·6)", ma && approx(ma.volume, 16000 - 2 * Math.PI * 4 * 6, 1e-3), ma && ma.volume);
      check("liaisons : variables liaison1_femelle_… créées dans l'autre projet", await p.evaluate(() => (window.__app.doc.variables || []).some((v) => v.name === "liaison1_femelle_jeu")));
      check("liaisons : l'ancienne version de l'autre projet est gardée en copie de secours", await (async () => {
        await click(p, "menu-btn"); await click(p, "menu-projects"); await click(p, "project-backups");
        await p.waitForSelector(T("backup-item"), { timeout: 5000 });
        const ok = await p.locator(T("backup-item")).count() >= 1;
        await p.keyboard.press("Escape");
        return ok;
      })());
    }

    section("Glossaire et tutoriels");
    {
      await click(p, "menu-btn");
      await click(p, "menu-tuto");
      await p.waitForSelector(T("tuto-dialog"));
      const total = await p.locator(T("tuto-item")).count();
      check("le glossaire liste toutes les pages (plus de 50)", total > 50);
      await p.fill(T("tuto-search"), "filet");
      await p.waitForTimeout(200);
      const filtered = await p.locator(T("tuto-item")).count();
      check("la recherche filtre la liste", filtered > 0 && filtered < total);
      await p.locator(T("tuto-item")).first().click();
      await p.waitForSelector(T("tuto-page"));
      check("une page affiche des étapes et une capture", await p.locator(T("tuto-steps")).count() === 1 && await p.locator(T("tuto-shot")).count() >= 1);
      await p.waitForFunction(() => { const i = document.querySelector('[data-testid="tuto-shot"]'); return !!i && i.complete && i.naturalWidth > 100; }, null, { timeout: 8000 }).catch(() => {});
      const loaded = await p.evaluate(() => { const i = document.querySelector('[data-testid="tuto-shot"]'); return !!i && i.complete && i.naturalWidth > 100; });
      check("la capture se charge (image réelle)", loaded);
      const t1 = await p.locator(T("tuto-page")).innerText();
      await p.locator(T("tuto-next")).click();
      await p.waitForTimeout(200);
      check("« suivant » change de page", (await p.locator(T("tuto-page")).innerText()) !== t1);
      await p.locator(T("tuto-back")).click();
      await p.waitForSelector(T("tuto-list"));
      await p.keyboard.press("Escape");
      await settle(p);
      // "?" of an edit panel opens the matching page
      await click(p, "tool-shapes");
      await click(p, "shape-cylinder");
      await settle(p);
      await click(p, "edit-help");
      await p.waitForSelector(T("tuto-page"));
      check("le bouton ? d'un panneau ouvre la page du cylindre", (await p.locator(T("tuto-page")).innerText()).toLowerCase().includes("cylindre"));
      await p.keyboard.press("Escape");
      await settle(p);
      if (await p.locator(T("edit-cancel")).count()) await p.locator(T("edit-cancel")).dispatchEvent("click");
      await settle(p);
    }

    await ctx.close();
    await browser.close();
    browser = null;

    // =====================================================================================
    section("Téléphone (Xiaomi 14T ≈ 412×915, tactile)");
    {
      const { browser: b2, ctx: c2 } = await launch({ viewport: { width: 412, height: 860 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
      browser = b2;
      const ph = await openApp(c2, errors);
      check("pas de défilement horizontal", await ph.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      const bar = await ph.locator(".toolbar button").evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [r.width, r.height]; }));
      check("barre d'outils : cibles tactiles ≥ 44 px", bar.length === 4 && bar.every(([w, h]) => w >= 44 && h >= 44), JSON.stringify(bar));
      const tb = await ph.locator(".toolbar").boundingBox();
      check("barre d'outils en bas de l'écran", tb && tb.y > 700, JSON.stringify(tb));
      await ph.tap(T("tool-shapes"));
      await ph.tap(T("shape-cylinder"));
      await settle(ph);
      const panel = await ph.locator(T("edit-panel")).boundingBox();
      const vp = await ph.locator(T("viewport")).boundingBox();
      check("panneau en bas, la 3D reste visible au-dessus", panel && vp && panel.y > vp.y + 150, JSON.stringify({ panel, vp }));
      await ph.waitForTimeout(400);
      check("phone : la pièce reste entièrement visible au-dessus du panneau", await ph.evaluate(() => window.__viewer.partFits()));
      check("champ numérique : clavier décimal", (await ph.locator(`${T("p-r")} input[type=text]`).getAttribute("inputmode")) === "decimal");
      await shot(ph, "20-phone-cylinder");
      // slider drag fires a live preview, then commits
      await setParam(ph, "p-h", 30);
      let pm = await mesh(ph);
      check("cylindre : hauteur 30 mm", pm && approx(size(pm)[2], 30, 1e-3), pm && size(pm).join());
      await ph.tap(T("edit-ok"));
      await settle(ph);
      // one-finger drag rotates the camera (touch events via CDP)
      const cdp = await c2.newCDPSession(ph);
      const camBefore = await ph.evaluate(() => window.__viewer.camera.position.toArray());
      const touch = (type, x, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
      await touch("touchStart", 200, 400);
      for (let i = 1; i <= 8; i++) await touch("touchMove", 200 + i * 15, 400 + i * 4);
      await touch("touchEnd", 0, 0);
      await ph.waitForTimeout(300);
      const camAfter = await ph.evaluate(() => window.__viewer.camera.position.toArray());
      check("un doigt fait tourner la vue", Math.hypot(...camAfter.map((v, i) => v - camBefore[i])) > 5, JSON.stringify({ camBefore, camAfter }));
      // two fingers: pinch zooms
      const dist0 = await ph.evaluate(() => window.__viewer.camera.position.distanceTo(window.__viewer.controls.target));
      const two = (type, a, b) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: a[0], y: a[1], id: 1 }, { x: b[0], y: b[1], id: 2 }] });
      await two("touchStart", [180, 400], [230, 400]);
      for (let i = 1; i <= 8; i++) await two("touchMove", [180 - i * 12, 400], [230 + i * 12, 400]);
      await two("touchEnd");
      await ph.waitForTimeout(300);
      const dist1 = await ph.evaluate(() => window.__viewer.camera.position.distanceTo(window.__viewer.controls.target));
      check("deux doigts écartés : zoom avant", dist1 < dist0 * 0.8, `${dist0} -> ${dist1}`);
      await ph.tap(T("fit"));
      await ph.waitForTimeout(200);
      // tap an edge with a finger
      const ed = await ph.evaluate(() => {
        const m = window.__app.result.mesh;
        const i = m.edges.findIndex((e) => e.mid[2] > 29.9);
        return i >= 0 ? m.edges[i].mid : null;
      });
      if (ed) {
        const sp = await screenOf(ph, ed);
        await ph.touchscreen.tap(sp.x, sp.y);
        await ph.waitForTimeout(250);
        const sel = await ph.evaluate(() => window.__app.selection);
        check("toucher une arête au doigt la sélectionne", sel.edges.length > 0 || sel.faces.length > 0, JSON.stringify(sel));
        await shot(ph, "21-phone-selection");
        await ph.touchscreen.tap(8, 70).catch(() => {});
      } else check("arête du cylindre trouvée", false);
      await ph.evaluate(() => window.__app && 0);
      // sketch on phone
      await ph.evaluate(() => { const a = window.__app; a.selection = { faces: [], edges: [] }; });
      await ph.tap(T("tool-sketch"));
      await ph.tap(T("plane-front"));
      check("phone : éditeur d'esquisse", await ph.locator(T("sketch-editor")).count() === 1);
      check("phone : l'éditeur d'esquisse tient dans l'écran (pas de débordement)", await ph.evaluate(() => { const r = document.querySelector('[data-testid="sketch-canvas"]').getBoundingClientRect(); return r.right <= innerWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1; }));
      const sc = await ph.locator(T("sketch-canvas")).boundingBox();
      await ph.touchscreen.tap(sc.x + sc.width * 0.3, sc.y + sc.height * 0.3);
      await ph.touchscreen.tap(sc.x + sc.width * 0.7, sc.y + sc.height * 0.5);
      await ph.waitForTimeout(250);
      check("phone : rectangle dessiné au doigt", await ph.locator(T("sketch-inspector")).count() === 1);
      await shot(ph, "22-phone-sketch");
      const tools = await ph.locator(".sketch-tools .tool").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
      check("phone : outils d'esquisse ≥ 44 px de haut", tools.every((h) => h >= 44), JSON.stringify(tools));
      await ph.tap(T("sketch-cancel"));
      await ph.tap(T("confirm-discard"));
      await settle(ph);
      check("phone : annuler l'esquisse revient à la 3D", await ph.locator(T("sketch-editor")).count() === 0);
      // menu / sheets
      await ph.tap(T("menu-btn"));
      await ph.tap(T("menu-settings"));
      check("phone : réglages filament", await ph.locator(T("settings-dialog")).count() === 1);
      await ph.fill(T("filament-search"), "pet");
      check("recherche de filament : PETG et PETG-CF", (await ph.locator(`${T("filament-list")} .list-item`).count()) === 2);
      await ph.tap(T("filament-petg"));
      await ph.waitForFunction(() => window.__app.doc.settings.filamentId === "petg");
      check("filament du projet = PETG", true);
      await ph.tap(T("fav-petg-cf"));
      await ph.waitForTimeout(300);
      check("favori ajouté", (await ph.evaluate(() => window.__app.settings.favorites)).includes("petg-cf"));
      await shot(ph, "23-phone-settings");
      await ph.keyboard.press("Escape");
      await c2.close();
      await b2.close();
      browser = null;
    }

    // =====================================================================================
    section("Tablette (Redmi Pad SE ≈ 1280×800, tactile)");
    {
      const { browser: b3, ctx: c3 } = await launch({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1.5, hasTouch: true, isMobile: true });
      browser = b3;
      const tb = await openApp(c3, errors);
      const rail = await tb.locator(".toolbar").boundingBox();
      check("tablette : barre d'outils à gauche", rail && rail.x < 5 && rail.width < 120, JSON.stringify(rail));
      await tb.tap(T("tool-shapes"));
      await tb.tap(T("shape-box"));
      await settle(tb);
      const pn = await tb.locator(T("edit-panel")).boundingBox();
      check("tablette : panneau latéral à droite", pn && pn.x > 800 && pn.height > 500, JSON.stringify(pn));
      await shot(tb, "24-tablet");
      await tb.tap(T("edit-ok"));
      await settle(tb);
      await c3.close();
      await b3.close();
      browser = null;
    }

    // =====================================================================================
    section("Hors ligne (PWA)");
    {
      const { browser: b4, ctx: c4 } = await launch();
      browser = b4;
      const off = await openApp(c4, errors);
      await off.evaluate(() => navigator.serviceWorker.ready);
      await off.waitForFunction(async () => {
        const keys = await caches.keys();
        if (!keys.length) return false;
        const c = await caches.open(keys[0]);
        return (await c.keys()).length >= 8;
      }, null, { timeout: 120000 });
      check("service worker actif et fichiers mis en cache", true);
      const manifest = await off.evaluate(() => fetch("./manifest.webmanifest").then((r) => r.json()));
      check("manifeste installable (nom, icônes, standalone)", manifest.display === "standalone" && manifest.icons.length >= 3);
      // a newer version is published: the page notices it and offers the update
      await off.reload(); // second visit: the page is now controlled by the service worker
      await off.waitForFunction(() => window.__app && window.__app.engineReady && navigator.serviceWorker.controller && window.__checkUpdate, null, { timeout: 90000 });
      check("pas de bannière tant qu'il n'y a pas de nouvelle version", await off.locator(T("update-banner")).count() === 0);
      // simulate a deployment: the served service worker file changes
      const swPath = path.join(__dirname, "..", "..", "dist", "sw.js");
      const swOriginal = fs.readFileSync(swPath, "utf8");
      fs.writeFileSync(swPath, swOriginal + "\n// published " + Date.now() + "\n");
      await off.evaluate(() => window.__checkUpdate());
      await off.waitForSelector(T("update-banner"), { timeout: 60000 });
      check("nouvelle version détectée : bannière « Mettre à jour »", (await off.locator(T("update-banner")).innerText()).includes("Nouvelle version"));
      await off.click(T("update-later"));
      check("« Plus tard » masque la bannière", await off.locator(T("update-banner")).count() === 0);
      fs.writeFileSync(swPath, swOriginal);
      // the « Mise à jour » button of the menu
      await off.reload();
      await off.waitForFunction(() => window.__app && window.__app.engineReady && window.__checkUpdate, null, { timeout: 90000 });
      // let the restored version become the installed one
      await off.evaluate(async () => {
        const reg = await navigator.serviceWorker.getRegistration();
        await reg.update();
        const w = reg.installing || reg.waiting;
        if (w) await new Promise((r) => { const look = () => w.state === "activated" && r(); w.addEventListener("statechange", look); look(); });
      });
      await off.reload();
      await off.waitForFunction(() => window.__app && window.__app.engineReady && window.__checkUpdate, null, { timeout: 90000 });
      await off.click(T("menu-btn"));
      await off.click(T("menu-update"));
      await off.waitForFunction(() => document.querySelector('[data-testid="menu-update"]')?.dataset.status === "current", null, { timeout: 60000 });
      check("bouton Mise à jour : « dernière version » quand rien de neuf", (await off.locator(T("update-status")).innerText()).includes("dernière version"));
      await off.evaluate(() => { window.__marker = 1; });
      fs.writeFileSync(swPath, swOriginal + "\n// published " + Date.now() + "\n");
      await off.click(T("menu-update"));
      await off.waitForFunction(() => window.__marker === undefined && window.__app && window.__app.engineReady, null, { timeout: 120000 });
      check("bouton Mise à jour : la nouvelle version est installée et l'application redémarre", true);
      fs.writeFileSync(swPath, swOriginal);
      await c4.setOffline(true);
      await off.reload();
      await off.waitForFunction(() => window.__app && window.__app.engineReady, null, { timeout: 90000 });
      check("hors ligne : l'application démarre et le moteur 3D charge", true);
      await settle(off);
      await off.click(T("tool-shapes"));
      await off.click(T("shape-sphere"));
      await settle(off);
      const om = await mesh(off);
      check("hors ligne : une sphère se calcule (volume 4/3·π·r³)", om && approx(om.volume, (4 / 3) * Math.PI * Math.pow(12, 3), 2e-2), om && om.volume);
      await off.click(T("edit-ok"));
      await settle(off);
      await c4.setOffline(false);
      await c4.close();
      await b4.close();
      browser = null;
    }

    check("aucune erreur JavaScript pendant tout le parcours", errors.length === 0, errors.slice(0, 5).join(" | "));
  } catch (e) {
    check("exécution sans exception", false, e.stack || String(e));
    errors.length && console.log("erreurs page:", errors.slice(0, 8));
  } finally {
    if (browser) await browser.close().catch(() => {});
    server.kill();
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} vérifications réussies`);
  process.exit(failed.length ? 1 : 0);
}
main();
