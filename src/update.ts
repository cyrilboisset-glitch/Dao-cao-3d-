// Looking for a newer published version, on demand (the « Mise à jour » button) and by itself.

export type UpdateResult =
  /** A newer version is downloaded: reload to use it. */
  | "ready"
  | "current"
  | "offline"
  /** The newer version could not be downloaded entirely. */
  | "failed";

type Worker = Pick<ServiceWorker, "state" | "addEventListener">;
export interface Registration {
  installing: Worker | null;
  waiting: Worker | null;
  update(): Promise<unknown>;
}

let registration: Registration | null = null;
export const setRegistration = (r: Registration) => { registration = r; };

/** Resolves once the new worker controls future loads ("ready"), or gave up ("failed"). */
function settled(w: Worker): Promise<UpdateResult> {
  return new Promise((resolve) => {
    const look = () => {
      if (w.state === "activated") resolve("ready");
      else if (w.state === "redundant") resolve("failed");
    };
    w.addEventListener("statechange", look);
    look();
  });
}

/**
 * Asks the server for a newer version and, if there is one, waits until it is fully downloaded.
 * Returns null when this copy has no update system (file opened directly, first load not finished).
 */
export async function checkForUpdate(reg: Registration | null = registration, onDownload?: () => void): Promise<UpdateResult | null> {
  if (!reg) return null;
  try {
    await reg.update();
  } catch {
    return "offline";
  }
  const w = reg.installing ?? reg.waiting;
  if (!w) return "current";
  onDownload?.();
  return settled(w);
}
