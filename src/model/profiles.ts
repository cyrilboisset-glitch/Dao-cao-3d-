// Printer and filament profiles. Clearances (threads, hinges, slides, detents) are
// PARAMETERS PER FILAMENT and are never hard-coded: phase 2 fills them in, starting from
// cautious values to be corrected with a printed calibration part. Phase 1 uses no clearance,
// so none is invented here.

export interface PrinterProfile {
  id: string;
  name: string;
  /** Build volume in mm. */
  volume: [number, number, number];
  /** Maximum nozzle temperature, °C. */
  nozzleMaxC: number;
  hardenedNozzle: boolean;
  enclosed: boolean;
  /** Source of the figures above (to be re-checked against the manufacturer). */
  source: string;
}

export const PRINTERS: PrinterProfile[] = [
  {
    id: "elegoo-cc2",
    name: "Elegoo Centauri Carbon 2",
    volume: [256, 256, 256],
    nozzleMaxC: 350,
    hardenedNozzle: true,
    enclosed: true,
    source: "https://uk.elegoo.com/pages/elegoo-centauri-carbon-2-combo",
  },
];

export interface FilamentProfile {
  id: string;
  name: string;
  family: string;
  custom?: boolean;
  /** Clearances per use (mm). Empty in phase 1: filled in phase 2 from calibration. */
  clearances: Record<string, number>;
}

const f = (id: string, name: string, family = name): FilamentProfile => ({ id, name, family, clearances: {} });

export const DEFAULT_FILAMENTS: FilamentProfile[] = [
  f("pla", "PLA"),
  f("pla-plus", "PLA+", "PLA"),
  f("pla-cf", "PLA-CF", "PLA"),
  f("petg", "PETG"),
  f("petg-cf", "PETG-CF", "PETG"),
  f("abs", "ABS"),
  f("asa", "ASA"),
  f("tpu", "TPU"),
  f("nylon", "Nylon"),
  f("pc", "PC"),
];

export const DEFAULT_FAVORITES = ["pla", "petg", "pla-cf"];
export const DEFAULT_FILAMENT_ID = "pla";
export const DEFAULT_PRINTER_ID = "elegoo-cc2";

/** ISO metric coarse pitches (mm), as specified for this project. For phase 2 (threads). */
/**
 * Screw preset diameters. Pitches: ISO metric coarse (stored above). Tapped hole = nominal − pitch (the usual
 * workshop tap-drill rule: M3 → 2.5, M4 → 3.3, M5 → 4.2, M6 → 5.0, M8 → 6.75, M10 → 8.5, M12 → 10.25).
 * Clearances are NOT invented: they are typed per filament by the user (settings) and default to 0.
 */
export function screwHoleDiameter(size: string, kind: "pass" | "tap", clearance = 0): number | null {
  const pitch = METRIC_COARSE_PITCH[size];
  if (pitch === undefined) return null;
  const nominal = Number(size.slice(1));
  const d = kind === "tap" ? nominal - pitch : nominal;
  return Math.round((d + clearance) * 1000) / 1000;
}

export const METRIC_COARSE_PITCH: Record<string, number> = {
  M3: 0.5,
  M4: 0.7,
  M5: 0.8,
  M6: 1.0,
  M8: 1.25,
  M10: 1.5,
  M12: 1.75,
};
