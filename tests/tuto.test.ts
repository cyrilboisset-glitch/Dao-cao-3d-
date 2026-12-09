import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { CATEGORIES, PAGES, TUTO_FOR_KIND, pageById } from "../src/tuto/pages";

describe("glossaire / tutoriels", () => {
  it("chaque page a un id unique, une catégorie connue et du contenu", () => {
    const ids = PAGES.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    const cats = new Set(CATEGORIES.map((c) => c.id));
    for (const p of PAGES) {
      expect(cats.has(p.cat), p.id).toBe(true);
      expect(p.title.length, p.id).toBeGreaterThan(2);
      expect(p.steps.length, p.id).toBeGreaterThan(0);
      expect(p.shots.length, p.id).toBeGreaterThan(0);
    }
  });
  it("toutes les captures référencées existent", () => {
    for (const p of PAGES) for (const s of p.shots) expect(existsSync(`src/tuto/img/${s.img}.jpg`), `${p.id}: ${s.img}`).toBe(true);
  });
  it("les renvois « voir aussi » et les boutons ? pointent vers des pages existantes", () => {
    for (const p of PAGES) for (const id of p.see ?? []) expect(pageById(id), `${p.id} -> ${id}`).toBeTruthy();
    for (const id of Object.values(TUTO_FOR_KIND)) expect(pageById(id), id).toBeTruthy();
  });
});
