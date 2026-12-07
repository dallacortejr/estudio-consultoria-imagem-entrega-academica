import { useEffect, useState } from "react";
import { apiUrl } from "./api";

export function DossierPagePreview({
  sessionId,
  number,
  refreshToken,
}: {
  sessionId: string;
  number: number;
  refreshToken: unknown;
}) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    let objectUrl = "";
    setUrl("");
    setError("");
    async function load() {
      try {
        const response = await fetch(
          apiUrl(`/sessions/${sessionId}/visual/pages/${number}/preview`),
          {
            credentials: "include",
            cache: "no-store",
            signal: controller.signal,
          },
        );
        if (!response.ok)
          throw new Error(
            response.status === 401
              ? "Entre novamente para visualizar a página."
              : "Não foi possível atualizar a prévia. Reabra o painel para tentar novamente.",
          );
        if (!response.headers.get("content-type")?.includes("image/svg+xml"))
          throw new Error("O servidor não retornou uma prévia válida.");
        const blob = await response.blob();
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : "Falha ao carregar a prévia.");
      }
    }
    void load();
    return () => {
      active = false;
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [sessionId, number, refreshToken]);
  return (
    <section className="live-dossier-preview" aria-label={`Prévia da página ${number}`}>
      <h4>Prévia da página {String(number).padStart(2, "0")} · versão 4</h4>
      <p>
        A imagem é atualizada após o envio. O quadro de diagnóstico aparece inteiro, sem esticar ou
        cortar; os textos ficam em uma camada à frente.
      </p>
      {error ? (
        <p role="alert">{error}</p>
      ) : url ? (
        <img
          src={url}
          alt={`Composição atual da página ${number}, com o material correspondente ao temperamento salvo`}
          onError={() =>
            setError("Não foi possível exibir a prévia. Reabra o painel para tentar novamente.")
          }
        />
      ) : (
        <p role="status">Atualizando prévia…</p>
      )}
      <p className="muted small">
        Rascunho para conferência da consultora. A atualização da imagem não aprova o diagnóstico
        nem altera o documento histórico.
      </p>
    </section>
  );
}
