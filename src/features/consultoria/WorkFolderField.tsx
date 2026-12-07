import { useEffect, useState } from "react";
import { notifyWorkFolder, readWorkFolder, saveWorkFolder, workFolderPicker } from "./work-folder";

type Folder = NonNullable<Awaited<ReturnType<typeof readWorkFolder>>>;
export function WorkFolderField({
  owner,
  selection,
  onSelection,
}: {
  owner?: string;
  selection?: Folder | undefined;
  onSelection?: (folder: Folder) => void;
}) {
  const [folder, setFolder] = useState<Folder | undefined>();
  const [status, setStatus] = useState("");
  const chosen = owner ? folder : selection;
  useEffect(() => {
    if (!owner) return;
    let active = true;
    void readWorkFolder(owner).then(
      (current) => {
        if (active) setFolder(current);
      },
      () => {
        if (active) setStatus("Não foi possível consultar a pasta neste navegador.");
      },
    );
    return () => {
      active = false;
    };
  }, [owner]);
  async function configure(renew = false) {
    setStatus("");
    try {
      if (renew && chosen) {
        if ((await chosen.requestPermission({ mode: "readwrite" })) !== "granted") {
          setStatus("Cópia pendente. Autorize a pasta ou baixe o backup manualmente.");
          return;
        }
        if (owner) notifyWorkFolder(owner);
        setStatus("Acesso à pasta autorizado.");
        return;
      }
      const choose = workFolderPicker();
      if (!choose) {
        setStatus("Este navegador não oferece seleção de pasta. Use o download do ZIP.");
        return;
      }
      const next = await choose();
      if (owner) {
        await saveWorkFolder(owner, next);
        setFolder(next);
        notifyWorkFolder(owner);
      } else {
        onSelection?.(next);
      }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        setStatus("Cópia pendente. Não foi possível acessar a pasta neste navegador.");
      }
    }
  }
  return (
    <section className="work-folder-field" aria-label="Pasta de trabalho">
      <strong>Pasta de trabalho</strong>
      <p>
        Escolha uma pasta no computador, inclusive uma pasta sincronizada pela sua conta do Drive ou
        OneDrive.
      </p>
      {chosen && (
        <p>
          Pasta selecionada: <strong>{chosen.name}</strong>
        </p>
      )}
      <div className="actions">
        <button type="button" className="button" onClick={() => void configure()}>
          {chosen ? "Trocar pasta de trabalho" : "Escolher pasta de trabalho"}
        </button>
        {owner && chosen && (
          <button type="button" className="button" onClick={() => void configure(true)}>
            Reconectar pasta
          </button>
        )}
      </div>
      {status && <p role="status">{status}</p>}
    </section>
  );
}
