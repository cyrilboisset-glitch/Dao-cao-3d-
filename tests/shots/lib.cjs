// Helpers shared by the tutorial screenshot generator (drives the built app in Chromium, phone-sized window).
const { chromium } = require("playwright");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const PORT = 4181;
const URL = `http://localhost:${PORT}/`;
const OUT = path.join(__dirname, "..", "..", "src", "tuto", "img");

const T = (id) => `[data-testid="${id}"]`;
const settle = async (p) => {
  await p.waitForFunction(() => !window.__app.computing, null, { timeout: 120000 });
  await p.waitForTimeout(300);
  await p.waitForFunction(() => !window.__app.computing, null, { timeout: 120000 });
};
const click = async (p, id) => {
  await p.locator(T(id)).first().evaluate((el) => el.scrollIntoView({ block: "nearest", inline: "center" })).catch(() => {});
  await p.click(T(id)); await p.waitForTimeout(120);
};
const setParam = async (p, id, value) => {
  const input = p.locator(`${T(id)} input[type=text]`);
  await input.click();
  await input.fill(String(value));
  await input.press("Enter");
  await settle(p);
};
const screenOf = (p, v) => p.evaluate((v) => {
  const s = window.__viewer.project(v);
  const r = document.querySelector('[data-testid="viewport"]').getBoundingClientRect();
  return { x: r.left + s.x, y: r.top + s.y };
}, v);

/** Takes a screenshot (jpeg) named `name`; `hl` = testids (or CSS selectors) to ring in red. */
async function snap(p, name, hl = []) {
  fs.mkdirSync(OUT, { recursive: true });
  await p.evaluate((sels) => {
    document.getElementById("__hl")?.remove();
    const st = document.createElement("style");
    st.id = "__hl";
    st.textContent = "[data-hl]{outline:4px solid #ff2d2d !important;outline-offset:3px;border-radius:10px;box-shadow:0 0 0 7px rgba(255,45,45,.25) !important}";
    document.head.appendChild(st);
    for (const s of sels) for (const el of document.querySelectorAll(s.startsWith("css:") ? s.slice(4) : `[data-testid="${s}"]`)) el.setAttribute("data-hl", "1");
  }, hl);
  await p.evaluate(() => {
    const el = document.querySelector("[data-hl]");
    if (el) el.scrollIntoView({ block: "nearest", inline: "center" });
    else document.querySelectorAll(".panel-body, .sheet-body").forEach((e) => { e.scrollTop = 0; });
  });
  await p.waitForTimeout(300);
  await p.screenshot({ path: path.join(OUT, name + ".jpg"), type: "jpeg", quality: 68 });
  await p.evaluate(() => { document.querySelectorAll("[data-hl]").forEach((e) => e.removeAttribute("data-hl")); document.getElementById("__hl")?.remove(); });
}

function startServer() {
  return new Promise((resolve, reject) => {
    const root = path.join(__dirname, "..", "..");
    const proc = spawn(path.join(root, "node_modules", ".bin", "vite"), ["preview", "--port", String(PORT), "--strictPort", "--bypass-lock"], { cwd: root, stdio: ["ignore", "pipe", "pipe"] });
    let done = false;
    proc.stdout.on("data", (d) => { if (!done && String(d).includes(String(PORT))) { done = true; resolve(proc); } });
    proc.on("exit", (c) => { if (!done) reject(new Error("preview exited " + c)); });
    setTimeout(() => { if (!done) { done = true; resolve(proc); } }, 4000);
  });
}

async function launch() {
  const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 1, locale: "fr-FR", acceptDownloads: true });
  return { browser, ctx };
}

/** Fresh page with an empty new project. */
async function freshPage(ctx) {
  const p = await ctx.newPage();
  await p.goto(URL);
  await p.waitForFunction(() => window.__app && window.__app.engineReady, null, { timeout: 120000 });
  await settle(p);
  return p;
}
async function newProject(p, name = "Mon projet") {
  await click(p, "menu-btn");
  await click(p, "menu-new-project");
  await settle(p);
  if (name) { await p.fill(T("project-name"), name); await p.locator(T("project-name")).blur(); }
}
/** Box 40×30×20 added and validated. */
async function addBox(p, w = 40, d = 30, h = 20) {
  await click(p, "tool-shapes"); await click(p, "shape-box"); await settle(p);
  await setParam(p, "p-w", w); await setParam(p, "p-d", d); await setParam(p, "p-h", h);
  await click(p, "edit-ok"); await settle(p);
}
async function addCylinder(p, dia = 10, h = 12) {
  await click(p, "tool-shapes"); await click(p, "shape-cylinder"); await settle(p);
  await setParam(p, "p-r", dia); await setParam(p, "p-h", h);
  await click(p, "edit-ok"); await settle(p);
}
async function tapWorld(p, v) {
  const s = await screenOf(p, v);
  await p.mouse.click(s.x, s.y);
  await p.waitForTimeout(280);
}
async function closeSheets(p) { await p.keyboard.press("Escape"); await p.waitForTimeout(200); }

module.exports = { chromium, PORT, URL, OUT, T, settle, click, setParam, screenOf, snap, startServer, launch, freshPage, newProject, addBox, addCylinder, tapWorld, closeSheets };
