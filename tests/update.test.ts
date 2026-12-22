import { describe, expect, it } from "vitest";
import { checkForUpdate, type Registration } from "../src/update";

function worker(states: ServiceWorkerState[]) {
  const listeners: (() => void)[] = [];
  const w = { state: states.shift()!, addEventListener: (_: string, f: () => void) => { listeners.push(f); } };
  const step = () => { const next = states.shift(); if (next) { w.state = next; listeners.forEach((f) => f()); setTimeout(step); } };
  setTimeout(step);
  return w as unknown as ServiceWorker;
}
const reg = (installing: ServiceWorker | null, update: () => Promise<unknown> = async () => {}): Registration => ({ installing, waiting: null, update });

describe("bouton Mise à jour", () => {
  it("dit que la version est la dernière quand rien de neuf n'arrive", async () => {
    expect(await checkForUpdate(reg(null))).toBe("current");
  });
  it("attend la fin du téléchargement avant de recharger", async () => {
    let downloading = false;
    expect(await checkForUpdate(reg(worker(["installing", "installed", "activating", "activated"])), () => { downloading = true; })).toBe("ready");
    expect(downloading).toBe(true);
  });
  it("signale un téléchargement raté", async () => {
    expect(await checkForUpdate(reg(worker(["installing", "redundant"])))).toBe("failed");
  });
  it("signale l'absence de réseau", async () => {
    expect(await checkForUpdate(reg(null, async () => { throw new TypeError("offline"); }))).toBe("offline");
  });
  it("ne fait rien sans système de mise à jour", async () => {
    expect(await checkForUpdate(null)).toBeNull();
  });
});
