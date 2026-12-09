// Builds the single-file, password-protected offline version of the app.
// Usage: npm run build:standalone && DAO_PASSWORD='…' node tools/make-standalone.mjs [outDir]
// Output: <outDir>/DAO3D-V2.html (encrypted, opens with the password) and <outDir>/DAO3D-V2.zip (the same file zipped).
// The password is read from the environment only; it is never written to any file.
import { readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { randomBytes, pbkdf2Sync, createCipheriv } from "node:crypto";
import { deflateRawSync } from "node:zlib";
import { execFileSync } from "node:child_process";

const dist = "dist-sa"; // npm run build:standalone
const outDir = process.argv[2] || "dist-v2";
const password = process.env.DAO_PASSWORD;
if (!password) { console.error("DAO_PASSWORD manquant."); process.exit(1); }
const ITER = 1_000_000;

const html0 = readFileSync(join(dist, "index.html"), "utf8");
const jsName = /<script[^>]*src="\.\/assets\/([^"]+\.js)"/.exec(html0)?.[1];
const cssName = /<link[^>]*rel="stylesheet"[^>]*href="\.\/assets\/([^"]+\.css)"/.exec(html0)?.[1];
const workerName = readdirSync(join(dist, "assets")).find((f) => /^worker-.*\.js$/.test(f));
const wasmName = readdirSync(join(dist, "assets")).find((f) => f.endsWith(".wasm"));
if (!jsName || !cssName || !workerName || !wasmName) throw new Error("dist incomplet : lancez npm run build");

// images → data URIs (the app references them as new URL(`name.jpg`, import.meta.url).href)
let js = readFileSync(join(dist, "assets", jsName), "utf8");
let nImg = 0;
js = js.replace(/new URL\(`([^`]+\.(?:jpg|png|svg))`,import\.meta\.url\)\.href/g, (_m, name) => {
  nImg++;
  const buf = readFileSync(join(dist, "assets", name));
  const mime = name.endsWith(".jpg") ? "image/jpeg" : name.endsWith(".png") ? "image/png" : "image/svg+xml";
  return JSON.stringify(`data:${mime};base64,${buf.toString("base64")}`);
});
js = js.replace(/<\/script/gi, "<\\/script");
const css = readFileSync(join(dist, "assets", cssName), "utf8");
// the worker lives in a blob: a URL resolved against its location is invalid there, and the WASM bytes are handed over directly anyway
const worker = readFileSync(join(dist, "assets", workerName), "utf8")
  .replace(/new URL\(`replicad_single[^`]*\.wasm`,self\.location\.href\)/g, '({href:"embedded.wasm"})');
const wasm = readFileSync(join(dist, "assets", wasmName));

const app = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<title>DAO 3D</title>
<style>${css}</style>
</head><body><div id="root"></div><noscript>Cette application nécessite JavaScript.</noscript>
<script type="module">${js}</script>
</body></html>`;

// container: [u32 html][u32 worker][u32 wasm] then the three byte blocks, deflated then encrypted
const parts = [Buffer.from(app, "utf8"), Buffer.from(worker, "utf8"), wasm];
const head = Buffer.alloc(12);
parts.forEach((p, i) => head.writeUInt32LE(p.length, 4 * i));
const packed = deflateRawSync(Buffer.concat([head, ...parts]), { level: 9 });

const salt = randomBytes(16), iv = randomBytes(12);
const key = pbkdf2Sync(password, salt, ITER, 32, "sha256");
const c = createCipheriv("aes-256-gcm", key, iv);
const enc = Buffer.concat([c.update(packed), c.final(), c.getAuthTag()]);

const loader = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>DAO 3D</title>
<style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b1220;color:#e8eefc;font-family:system-ui,Segoe UI,sans-serif}
main{width:min(92vw,360px);background:#14213d;border:1px solid #2a3a63;border-radius:16px;padding:24px}
h1{margin:0 0 4px;font-size:22px} p{margin:0 0 16px;color:#9fb0d6;font-size:14px}
input,button{width:100%;box-sizing:border-box;min-height:46px;border-radius:10px;border:1px solid #2a3a63;font-size:16px;padding:0 12px}
input{background:#0b1220;color:#e8eefc;margin-bottom:12px} button{background:#3b82f6;color:#fff;font-weight:600;border:0;cursor:pointer}
button:disabled{opacity:.6;cursor:wait} #msg{min-height:20px;margin:12px 0 0;font-size:14px;color:#ff9b9b}
</style></head><body>
<main><h1>DAO 3D</h1><p>Version protégée. Saisissez le mot de passe.</p>
<form id="f"><input id="pw" type="password" autocomplete="off" placeholder="Mot de passe" autofocus aria-label="Mot de passe" />
<button id="go" type="submit">Ouvrir</button></form><div id="msg" role="status"></div></main>
<script id="d" type="application/octet-stream">${enc.toString("base64")}</script>
<script>
const SALT="${salt.toString("base64")}", IV="${iv.toString("base64")}", ITER=${ITER};
const $=(i)=>document.getElementById(i), msg=(t)=>{$("msg").textContent=t};
const unb64=(s)=>Uint8Array.from(atob(s),(c)=>c.charCodeAt(0));
$("f").addEventListener("submit",async(e)=>{
  e.preventDefault();
  if(!(window.crypto&&crypto.subtle&&window.DecompressionStream)){msg("Ce navigateur ne gère pas le déchiffrement : utilisez Edge ou Chrome récent.");return;}
  $("go").disabled=true; msg("Déchiffrement…");
  try{
    const base=await crypto.subtle.importKey("raw",new TextEncoder().encode($("pw").value),"PBKDF2",false,["deriveKey"]);
    const key=await crypto.subtle.deriveKey({name:"PBKDF2",hash:"SHA-256",salt:unb64(SALT),iterations:ITER},base,{name:"AES-GCM",length:256},false,["decrypt"]);
    let plain;
    try{ plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:unb64(IV)},key,unb64($("d").textContent.trim())); }
    catch(_){ msg("Mot de passe incorrect."); $("go").disabled=false; $("pw").select(); return; }
    msg("Chargement de l'application…");
    const raw=new Uint8Array(await new Response(new Blob([plain]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
    const dv=new DataView(raw.buffer,raw.byteOffset,12), a=dv.getUint32(0,true), b=dv.getUint32(4,true), w=dv.getUint32(8,true);
    const dec=new TextDecoder();
    const html=dec.decode(raw.subarray(12,12+a)), worker=dec.decode(raw.subarray(12+a,12+a+b)), wasm=raw.slice(12+a+b,12+a+b+w);
    window.__DAO_STANDALONE={worker:worker,wasm:wasm};
    document.open(); document.write(html); document.close();
  }catch(err){ msg("Erreur : "+(err&&err.message?err.message:err)); $("go").disabled=false; }
});
</script></body></html>`;

mkdirSync(outDir, { recursive: true });
for (const f of readdirSync(outDir)) rmSync(join(outDir, f), { force: true });
const htmlPath = join(outDir, "DAO3D-V2.html");
writeFileSync(htmlPath, loader);
execFileSync("python3", ["-c", "import sys,zipfile;z=zipfile.ZipFile(sys.argv[2],'w',zipfile.ZIP_DEFLATED,compresslevel=9);z.write(sys.argv[1],'DAO3D-V2.html');z.close()", htmlPath, join(outDir, "DAO3D-V2.zip")]);
const mb = (p) => (readdirSync(outDir).length, (readFileSync(p).length / 1048576).toFixed(1));
console.log(`images intégrées : ${nImg}`);
console.log(`DAO3D-V2.html : ${mb(htmlPath)} Mo ; DAO3D-V2.zip : ${mb(join(outDir, "DAO3D-V2.zip"))} Mo`);
