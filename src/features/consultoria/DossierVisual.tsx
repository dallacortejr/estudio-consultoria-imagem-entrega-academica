import { useEffect, useState } from "react";
import { request } from "./api";

type Picture = { nome: string; data_url: string };
async function picture(file: File): Promise<Picture> {
  if (!["image/png", "image/jpeg"].includes(file.type) || file.size > 3_000_000)
    throw new Error("Selecione PNG ou JPEG de até 3 MB.");
  const data_url = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Não foi possível ler a imagem."));
    reader.readAsDataURL(file);
  });
  return { nome: file.name, data_url };
}

const temperaments = [
  ["fleumatico", "Fleumático"],
  ["sanguineo", "Sanguíneo"],
  ["colerico", "Colérico"],
  ["melancolico", "Melancólico"],
];

export function TemperamentSupport() {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState("fleumatico");
  const [saved, setSaved] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void request<{ apoios: string[] }>("/visual/support", "GET", undefined, {
      signal: controller.signal,
    }).then(
      ({ apoios }) => setSaved(apoios),
      (error: Error) => {
        if (!controller.signal.aborted) setMessage(error.message);
      },
    );
    return () => controller.abort();
  }, [open]);

  async function upload(file: File) {
    setBusy(true);
    setMessage("");
    try {
      await request(`/visual/support/${kind}`, "PUT", await picture(file));
      setSaved((previous) => [...new Set([...previous, kind])]);
      setMessage("Material salvo para a consultora.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Não foi possível salvar a imagem.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="panel" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Material de apoio da consultora · temperamento</summary>
      <p>Envie uma ilustração de referência para o temperamento escolhido na ficha.</p>
      <label>
        Temperamento
        <select disabled={busy} value={kind} onChange={(event) => setKind(event.target.value)}>
          {temperaments.map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <p>{saved.includes(kind) ? "Material cadastrado." : "Material ainda não cadastrado."}</p>
      <input
        aria-label="Imagem de apoio do temperamento"
        type="file"
        accept="image/png,image/jpeg"
        disabled={busy}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void upload(file);
        }}
      />
      {message && <p role="status">{message}</p>}
    </details>
  );
}
