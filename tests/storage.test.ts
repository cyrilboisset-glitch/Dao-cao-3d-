import { describe, expect, it } from "vitest";
import { BACKUP_EVERY_MS, BACKUP_KEEP, backupReason, backupsToPrune, isUsableDoc } from "../src/storage";
import { createDoc, withFeatures } from "../src/model/doc";
import type { DocumentModel } from "../src/model/types";

const box = (id: string) => ({ id, kind: "primitive", shape: "box", pos: [0, 0, 0], p: { w: 1, d: 1, h: 1 } }) as never;
const doc = (n: number, at: number): DocumentModel => ({ ...withFeatures(createDoc("t"), Array.from({ length: n }, (_, i) => box(`f${i}`))), updatedAt: at });

describe("sauvegarde automatique : copies de secours", () => {
  const T = 1_000_000_000;
  it("pas de copie pour un premier enregistrement ni pour une version identique", () => {
    expect(backupReason(undefined, doc(1, T), 0, T)).toBeNull();
    expect(backupReason(doc(1, T), doc(1, T), 0, T + BACKUP_EVERY_MS * 2)).toBeNull();
  });
  it("pas de copie d'un projet vide : rien à garder", () => {
    expect(backupReason(doc(0, T), doc(1, T + 5), 0, T + BACKUP_EVERY_MS * 2)).toBeNull();
  });
  it("copie de la version remplacée toutes les 5 minutes, pas plus souvent", () => {
    const prev = doc(2, T), next = doc(3, T + 10);
    expect(backupReason(prev, next, T - 1000, T + 60_000)).toBeNull();
    expect(backupReason(prev, next, T, T + BACKUP_EVERY_MS - 1)).toBeNull();
    expect(backupReason(prev, next, T, T + BACKUP_EVERY_MS)).toBe("interval");
    expect(backupReason(prev, next, 0, T)).toBe("interval"); // jamais de copie : la première est prise
  });
  it("conflit : la version stockée est plus récente que la nôtre (autre fenêtre) → copie immédiate", () => {
    expect(backupReason(doc(4, T + 500), doc(3, T), T, T + 1000)).toBe("conflict");
  });
  it("copie forcée (avant une restauration) quel que soit le délai", () => {
    expect(backupReason(doc(2, T), doc(3, T + 10), T, T + 1000, true)).toBe("manual");
    expect(backupReason(doc(0, T), doc(3, T + 10), T, T + 1000, true)).toBeNull(); // mais jamais d'un projet vide
  });
  it("une version stockée illisible n'est pas copiée", () => {
    expect(backupReason({ id: "x" } as never, doc(3, T), 0, T)).toBeNull();
  });
  it("on ne garde que les 8 copies les plus récentes", () => {
    const keys = Array.from({ length: 12 }, (_, i) => `p1:${String(1000 + i).padStart(15, "0")}`);
    const drop = backupsToPrune([...keys].reverse());
    expect(drop).toEqual(keys.slice(0, 12 - BACKUP_KEEP));
    expect(backupsToPrune(keys.slice(0, BACKUP_KEEP))).toEqual([]);
  });
});

describe("sauvegarde automatique : validation d'un projet stocké", () => {
  it("accepte un projet normal", () => { expect(isUsableDoc(doc(2, 1))).toBe(true); expect(isUsableDoc(createDoc("v"))).toBe(true); });
  it("refuse un enregistrement tronqué ou étranger", () => {
    for (const bad of [null, undefined, 3, "x", {}, { id: "a", name: "b" }, { id: "", name: "b", features: [] }, { id: "a", name: 3, features: [] },
      { id: "a", name: "b", features: [null] }, { id: "a", name: "b", features: [{ id: 1, kind: "sketch" }] }, { id: "a", name: "b", features: [{ id: "x" }] }]) {
      expect(isUsableDoc(bad), JSON.stringify(bad)).toBe(false);
    }
  });
});
