import { useEffect, useState } from "react";
import { request, RequestError } from "./api";
import { clientName } from "./format";
import type { Session } from "./types";

const path = "/billing/demo";
const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const brl = (cents: number) => money.format(cents / 100);
type Status = "pendente" | "aprovada" | "recusada" | "estornada";
type Snapshot = {
  monthly: number;
  commission_bps: number;
  services: { id: string; name: string; price: number; method: "pix" | "cartao" }[];
  charges: {
    id: string;
    label: string;
    amount: number;
    commission: number;
    payout: number;
    status: Status;
  }[];
};

export function DemoBilling({ session, disabled }: { session: Session | null; disabled: boolean }) {
  const [data, setData] = useState<Snapshot>();
  const [service, setService] = useState("");
  const [editing, setEditing] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const cancel = new AbortController();
    request<Snapshot>(path, "GET", undefined, { signal: cancel.signal })
      .then(setData)
      .catch((cause: unknown) => {
        if (!cancel.signal.aborted && !(cause instanceof RequestError && cause.status === 404)) {
          setError(cause instanceof Error ? cause.message : "Simulação indisponível.");
        }
      });
    return () => cancel.abort();
  }, []);

  async function update(route: string, method: string, body: unknown) {
    setBusy(true);
    setError("");
    try {
      setData(await request<Snapshot>(path + route, method, body));
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível simular.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  if (!data) return error ? <p role="alert">{error}</p> : null;
  const inactive = busy || disabled;
  const selectedService = data.services.find((item) => item.id === editing);
  return (
    <section className="panel">
      <h2>Cobrança simulada</h2>
      <p>
        Mensalidade fictícia de {brl(data.monthly)} e comissão de {data.commission_bps / 100}%.
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const fields = new FormData(form);
          const route = selectedService ? "/services/" + selectedService.id : "/services";
          void update(route, selectedService ? "PUT" : "POST", {
            name: fields.get("name"),
            price: Math.round(Number(fields.get("price")) * 100),
            method: fields.get("method"),
          }).then((saved) => {
            if (saved) {
              form.reset();
              setEditing("");
            }
          });
        }}
      >
        <fieldset key={editing} disabled={inactive}>
          <legend>Serviços da consultora</legend>
          <label>
            Editar serviço{" "}
            <select value={editing} onChange={(event) => setEditing(event.target.value)}>
              <option value="">Novo serviço</option>
              {data.services.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>{" "}
          <label>
            Nome <input name="name" required maxLength={80} defaultValue={selectedService?.name} />
          </label>{" "}
          <label>
            Preço em reais{" "}
            <input
              name="price"
              type="number"
              min="1"
              max="1000000"
              step="0.01"
              required
              defaultValue={selectedService ? selectedService.price / 100 : undefined}
            />
          </label>{" "}
          <label>
            Pagamento{" "}
            <select name="method" defaultValue={selectedService?.method ?? "pix"}>
              <option value="pix">Pix</option>
              <option value="cartao">Cartão</option>
            </select>
          </label>{" "}
          <button type="submit">{selectedService ? "Salvar serviço" : "Cadastrar serviço"}</button>
        </fieldset>
      </form>
      <button
        disabled={inactive}
        onClick={() => void update("/charges", "POST", { kind: "mensalidade" })}
      >
        Simular mensalidade
      </button>{" "}
      {session && (
        <>
          <label>
            Serviço para {clientName(session)}{" "}
            <select
              value={service}
              disabled={inactive}
              onChange={(event) => setService(event.target.value)}
            >
              <option value="">Selecione</option>
              {data.services.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} · {brl(item.price)}
                </option>
              ))}
            </select>
          </label>{" "}
          <button
            disabled={inactive || !service}
            onClick={() =>
              void update("/charges", "POST", {
                kind: "atendimento",
                sid: session.id,
                service,
              })
            }
          >
            Simular pagamento da cliente
          </button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {data.charges.length > 0 && (
        <ul>
          {data.charges.map((charge) => (
            <li key={charge.id}>
              {charge.label} · {brl(charge.amount)} · {charge.status} · comissão{" "}
              {brl(charge.commission)} · repasse {brl(charge.payout)}{" "}
              {(charge.status === "pendente"
                ? ["aprovada", "recusada"]
                : charge.status === "aprovada"
                  ? ["estornada"]
                  : []
              ).map((status) => (
                <button
                  key={status}
                  disabled={inactive}
                  onClick={() => void update("/charges/" + charge.id, "PUT", { status })}
                >
                  {status === "aprovada"
                    ? "Aprovar"
                    : status === "recusada"
                      ? "Recusar"
                      : "Estornar"}
                </button>
              ))}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
