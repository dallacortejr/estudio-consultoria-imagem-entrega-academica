import type { Session } from "./types";
import { apiUrl, request, download, uploadPdf } from "./api";

export const clientFields: [string, string][] = [
  ["nome", "Nome completo"],
  ["nome_preferido", "Como prefere ser chamada(o)"],
  ["email", "E-mail"],
  ["whatsapp", "WhatsApp"],
  ["endereco", "Endereço"],
  ["estado_civil", "Estado civil"],
  ["profissao", "Profissão"],
  ["data_nascimento", "Data de nascimento"],
  ["rg", "RG"],
  ["cpf", "CPF"],
  ["disponibilidade", "Disponibilidade para encontros"],
  ["pagamento", "Forma de pagamento"],
  ["parcelas", "Parcelas"],
];
export type IntakeField = {
  key: string;
  target: "cliente" | "questionario";
  label: string;
  value: string;
  page: number;
  question: string;
};
export type IntakePreview = {
  id: string;
  kind: string;
  filename: string;
  sha256: string;
  pages: number;
  fields: IntakeField[];
  warnings: string[];
};
export type IntakeDocument = {
  id: string;
  kind: string;
  filename: string;
  sha256: string;
  pages: number;
};
export type Candidate = IntakeField & { document_id: string; kind: string };
export function mergeIntake(documents: IntakePreview[]) {
  const cliente: Record<string, string> = {},
    questionario: Record<string, string> = {},
    sources: Record<string, Candidate[]> = {};
  for (const doc of documents)
    for (const field of doc.fields) {
      const key = field.target + "." + field.key;
      if (field.value.trim()) {
        (sources[key] ??= []).push({ ...field, document_id: doc.id, kind: doc.kind });
        const target = field.target === "cliente" ? cliente : questionario;
        target[field.key] ??= field.value;
      }
    }
  const conflicts = Object.entries(sources)
    .filter(([, items]) => new Set(items.map((i) => i.value.trim().toLocaleLowerCase())).size > 1)
    .map(([key]) => key);
  for (const key of conflicts) {
    const [target, field] = key.split(".") as ["cliente" | "questionario", string];
    delete (target === "cliente" ? cliente : questionario)[field];
  }
  return { cliente, questionario, sources, conflicts };
}
export const previewForm = (file: File, kind: string) =>
  uploadPdf<IntakePreview>(
    "/intake/preview?kind=" + kind + "&filename=" + encodeURIComponent(file.name),
    file,
  );
export const createIntake = (body: unknown) =>
  request<Session>("/intake/attendances", "POST", body);
export const intakeDocuments = (sid: string) =>
  request<IntakeDocument[]>("/sessions/" + encodeURIComponent(sid) + "/intake-documents");
export async function downloadIntake(sid: string, doc: IntakeDocument) {
  const r = await fetch(
    apiUrl(
      "/sessions/" + encodeURIComponent(sid) + "/intake-documents/" + encodeURIComponent(doc.id),
    ),
    { credentials: "include", cache: "no-store" },
  );
  if (!r.ok) throw Error("Não foi possível abrir o formulário deste atendimento.");
  download(await r.blob(), doc.filename);
}
