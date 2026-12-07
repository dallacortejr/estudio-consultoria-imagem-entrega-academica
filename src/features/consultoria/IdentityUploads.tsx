import { useId, useRef, useState } from "react";
import { ImagePlus, Stamp, UserRound, X } from "lucide-react";

function SymbolCrop({ src, onApply }: { src: string; onApply: (value: string) => void }) {
  const image = useRef<HTMLImageElement>(null);
  const [open, setOpen] = useState(false);
  const [area, setArea] = useState({ x: 0, y: 0, width: 55, height: 70 });
  const [error, setError] = useState("");
  function apply() {
    const source = image.current;
    if (!source?.naturalWidth || !source.naturalHeight) {
      setError("Aguarde o carregamento da imagem para recortar.");
      return;
    }
    const width = (source.naturalWidth * area.width) / 100;
    const height = (source.naturalHeight * area.height) / 100;
    const scale = Math.min(1, 768 / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext("2d");
    if (!context) {
      setError("Não foi possível preparar o recorte neste navegador.");
      return;
    }
    context.drawImage(
      source,
      (source.naturalWidth * area.x) / 100,
      (source.naturalHeight * area.y) / 100,
      width,
      height,
      0,
      0,
      canvas.width,
      canvas.height,
    );
    const result = canvas.toDataURL("image/png");
    if (result.length > 4_000_050) {
      setError("O recorte ficou grande demais. Envie o símbolo como um arquivo separado.");
      return;
    }
    onApply(result);
    setOpen(false);
  }
  return (
    <div className="identity-crop">
      <button
        type="button"
        className="button"
        onClick={() => {
          setOpen(!open);
          setError("");
        }}
      >
        {open ? "Cancelar recorte" : "Recortar símbolo da logo da capa"}
      </button>
      {open && (
        <>
          <div className="identity-crop-frame">
            <img ref={image} src={src} alt="Logo da capa para recorte" />
            <span
              aria-hidden="true"
              style={{
                left: area.x + "%",
                top: area.y + "%",
                width: area.width + "%",
                height: area.height + "%",
              }}
            />
          </div>
          {(
            [
              ["x", "Posição horizontal", 0, 100 - area.width],
              ["y", "Posição vertical", 0, 100 - area.height],
              ["width", "Largura", 5, 100 - area.x],
              ["height", "Altura", 5, 100 - area.y],
            ] as const
          ).map(([key, label, min, max]) => (
            <label key={key}>
              {label} <output>{area[key]}%</output>
              <input
                type="range"
                min={min}
                max={max}
                value={area[key]}
                onChange={(e) => setArea({ ...area, [key]: Number(e.target.value) })}
              />
            </label>
          ))}
          <button type="button" className="button" onClick={apply}>
            Usar área marcada como símbolo
          </button>
          {error && <p role="alert">{error}</p>}
        </>
      )}
    </div>
  );
}

export function IdentityUploads({
  photo,
  logo,
  innerLogo,
  onPhoto,
  onLogo,
  onInnerLogo,
  onPending,
  disabled,
}: {
  photo: string | null;
  logo: string | null;
  innerLogo: string | null;
  onPhoto: (value: string | null) => void;
  onLogo: (value: string | null) => void;
  onInnerLogo: (value: string | null) => void;
  onPending: (pending: boolean) => void;
  disabled: boolean;
}) {
  const [error, setError] = useState("");
  const pending = useRef(0);
  const symbolHint = useId();
  return (
    <fieldset className="identity-uploads" disabled={disabled}>
      <legend>
        Sua identidade visual <span>(opcional)</span>
      </legend>
      <p>Use a logo completa na capa e uma versão reduzida como símbolo das páginas internas.</p>
      <div className="identity-upload-grid">
        {(
          [
            ["photo", "Foto do consultor", photo, onPhoto],
            ["logo", "Logo da capa", logo, onLogo],
            ["inner-logo", "Símbolo das páginas internas", innerLogo, onInnerLogo],
          ] as const
        ).map(([kind, label, value, onChange]) => (
          <div className="identity-upload" key={kind}>
            <div className={kind === "photo" ? "identity-preview photo" : "identity-sheet " + kind}>
              {value ? (
                <img src={value} alt={"Prévia · " + label} />
              ) : kind === "photo" ? (
                <UserRound size={28} />
              ) : kind === "inner-logo" ? (
                <Stamp size={28} aria-hidden="true" />
              ) : (
                <ImagePlus size={28} />
              )}
              {kind === "inner-logo" && value && <img src={value} alt="" />}
            </div>
            <span className="identity-upload-title">{label}</span>
            <label className="identity-file-label">
              <span className="identity-file-action" aria-hidden="true">
                {value ? "Trocar imagem" : "Escolher imagem"}
              </span>
              <input
                type="file"
                className="identity-file-input"
                aria-label={label}
                aria-describedby={kind === "inner-logo" ? symbolHint : undefined}
                accept="image/png,image/jpeg"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  setError("");
                  pending.current++;
                  onPending(true);
                  try {
                    if (!["image/png", "image/jpeg"].includes(file.type))
                      throw new Error("Envie uma imagem PNG ou JPEG.");
                    if (file.size > 3_000_000) throw new Error("Cada imagem pode ter até 3 MB.");
                    const result = await new Promise<string>((resolve, reject) => {
                      const reader = new FileReader();
                      reader.onload = () => resolve(String(reader.result));
                      reader.onerror = () => reject(new Error("Não foi possível ler a imagem."));
                      reader.readAsDataURL(file);
                    });
                    onChange(result);
                  } catch (err) {
                    setError(
                      err instanceof Error ? err.message : "Não foi possível carregar a imagem.",
                    );
                  } finally {
                    pending.current--;
                    onPending(pending.current > 0);
                  }
                }}
              />
            </label>
            {value && (
              <button type="button" className="identity-remove" onClick={() => onChange(null)}>
                <X size={13} />
                Remover {kind === "photo" ? "foto" : kind === "logo" ? "logo da capa" : "símbolo"}
              </button>
            )}
          </div>
        ))}
      </div>
      <p className="identity-symbol-hint" id={symbolHint}>
        Para o símbolo das páginas internas, prefira um desenho simples e legível em tamanho
        pequeno. Ele aparece nos cantos superior direito e inferior esquerdo.
      </p>
      {logo && <SymbolCrop src={logo} onApply={onInnerLogo} />}
      <small>PNG ou JPEG · até 3 MB por imagem. Prefira PNG transparente para as logos.</small>
      {error && (
        <p className="message error" role="alert">
          {error}
        </p>
      )}
    </fieldset>
  );
}
