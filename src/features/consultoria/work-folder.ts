import { useEffect, useState } from "react";
import { apiUrl, attendanceBackup, request } from "./api";
import { clientName } from "./format";
import type { Session } from "./types";

interface WorkDirectory extends FileSystemDirectoryHandle {
  queryPermission(options: { mode: "readwrite" }): Promise<PermissionState>;
  requestPermission(options: { mode: "readwrite" }): Promise<PermissionState>;
}

type Picker = () => Promise<WorkDirectory>;
const picker = () =>
  (
    window as Window & {
      showDirectoryPicker?: (options: { mode: "readwrite" }) => Promise<WorkDirectory>;
    }
  ).showDirectoryPicker;

function database() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open("estudio-pasta-de-trabalho", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("accounts");
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
}

async function setting<T>(key: string, value?: T): Promise<T | undefined> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction("accounts", value === undefined ? "readonly" : "readwrite");
    const store = transaction.objectStore("accounts");
    const entry = value === undefined ? store.get(key) : store.put(value, key);
    transaction.oncomplete = () => {
      db.close();
      resolve(value === undefined ? (entry.result as T | undefined) : value);
    };
    transaction.onabort = () => {
      db.close();
      reject(transaction.error ?? entry.error);
    };
  });
}

export const readWorkFolder = (owner: string) => setting<WorkDirectory>(owner + ":folder");
export const saveWorkFolder = (owner: string, folder: WorkDirectory) =>
  exclusive(owner, () => setting(owner + ":folder", folder));
export function workFolderPicker(): Picker | undefined {
  const choose = picker();
  return choose && (() => choose.call(window, { mode: "readwrite" }));
}

export function attendanceFolderName(name: string, id: string) {
  const safeName = name
    .normalize("NFC")
    .replace(/[^\p{L}\p{N} .()_-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 86)
    .replace(/^[. ]+|[. ]+$/g, "");
  const suffix = id.replace(/[^a-zA-Z0-9_-]/g, "_");
  return `${safeName || "Atendimento"} - ${suffix}`;
}

type Job = { folderName: string; version?: string; pdf?: string };
type Jobs = Record<string, Job>;
type Version = { id: string; version: string; delivery: Session["entrega"] | null };
const folderChanged = "estudio-pasta-atualizada";

export function notifyWorkFolder(owner: string) {
  window.dispatchEvent(new CustomEvent(folderChanged, { detail: owner }));
}

async function write(folder: FileSystemDirectoryHandle, name: string, body: Blob) {
  const handle = await folder.getFileHandle(name, { create: true });
  const stream = await handle.createWritable();
  try {
    await stream.write(body);
    await stream.close();
  } catch (error) {
    await stream.abort().catch(() => {});
    throw error;
  }
}

function exclusive<T>(owner: string, callback: () => Promise<T>) {
  return navigator.locks ? navigator.locks.request("estudio-pasta:" + owner, callback) : callback();
}

export function useWorkFolder(owner: string, enabled: boolean) {
  const [pending, setPending] = useState(false);
  const key = owner + ":jobs";

  async function track(session: Session) {
    await exclusive(owner, async () => {
      const jobs = (await setting<Jobs>(key)) ?? {};
      if (!jobs[session.id]) {
        jobs[session.id] = { folderName: attendanceFolderName(clientName(session), session.id) };
        await setting(key, jobs);
      }
    });
    notifyWorkFolder(owner);
  }

  useEffect(() => {
    if (!enabled) return;
    const abort = new AbortController();
    let running = false;
    async function reconcile() {
      if (running || abort.signal.aborted) return;
      running = true;
      try {
        await exclusive(owner, async () => {
          if (abort.signal.aborted) return;
          const jobs = (await setting<Jobs>(key)) ?? {};
          if (!Object.keys(jobs).length) return;
          const changes = await request<{ owner: string; items: Version[] }>(
            "/work-folder/versions",
            "GET",
            undefined,
            { signal: abort.signal },
          );
          if (changes.owner !== owner) return;
          const dirty = changes.items.flatMap((item) => {
            const job = jobs[item.id];
            return job && job.version !== item.version ? [{ item, job }] : [];
          });
          if (!dirty.length) {
            setPending(false);
            return;
          }
          const root = await readWorkFolder(owner);
          if (!root || (await root.queryPermission({ mode: "readwrite" })) !== "granted") {
            setPending(true);
            return;
          }
          let failed = false;
          for (const { item, job } of dirty) {
            if (abort.signal.aborted) return;
            try {
              const folder = await root.getDirectoryHandle(job.folderName, { create: true });
              const archive = await attendanceBackup(item.id, abort.signal);
              const delivery = item.delivery;
              let pdf: Blob | undefined;
              if (delivery && job.pdf !== delivery.artifact_id) {
                const url = apiUrl(
                  `/sessions/${encodeURIComponent(item.id)}/visual-project/artifacts/${encodeURIComponent(delivery.artifact_id)}`,
                );
                const response = await fetch(url, { credentials: "include", signal: abort.signal });
                if (!response.ok) throw new Error("PDF indisponível.");
                pdf = await response.blob();
              }
              if (abort.signal.aborted) return;
              await write(folder, "Atendimento.zip", archive);
              if (pdf && delivery) {
                await write(folder, `Dossie-revisao-${delivery.revision}.pdf`, pdf);
                job.pdf = delivery.artifact_id;
              }
              job.version = item.version;
              await setting(key, jobs);
            } catch {
              failed = true;
            }
          }
          if (!abort.signal.aborted) setPending(failed);
        });
      } catch {
        if (!abort.signal.aborted) setPending(true);
      } finally {
        running = false;
      }
    }
    function changed(event: Event) {
      if ((event as CustomEvent<string>).detail === owner) void reconcile();
    }
    const timer = window.setInterval(reconcile, 8000);
    window.addEventListener(folderChanged, changed);
    window.addEventListener("focus", reconcile);
    void reconcile();
    return () => {
      abort.abort();
      window.clearInterval(timer);
      window.removeEventListener(folderChanged, changed);
      window.removeEventListener("focus", reconcile);
    };
  }, [enabled, key, owner]);

  return { pending, track };
}
