"""Arquivo histórico privado e importação administrativa transacional.

Os originais não são corpus RAG/ML. Importar não aprova páginas nem corrige
conclusões profissionais. A cópia de trabalho tem revisão independente.
"""
import hashlib
import json
import re
from pathlib import Path
from uuid import uuid4
from urllib.parse import urlparse
from academic import pacotes
from . import auth, store

MEDIA_ROOT = store.ROOT / "runtime" / "dossier-sources"
BLOCKS = {key: value[0] for key, value in pacotes.PAGINAS.items()}


def connect():
    con = store.connect()
    con.execute("CREATE TABLE IF NOT EXISTS dossier_sources (consultant_id TEXT NOT NULL, source_key TEXT NOT NULL, session_id TEXT NOT NULL, checksum TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY(consultant_id,source_key))")
    return con


def encode(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True)


def media_path(relative):
    if not re.fullmatch(r"[A-Z0-9_-]+/[0-9]{3}\.(png|jpg|jpeg)", relative):
        raise ValueError("Referência de mídia inválida.")
    root = MEDIA_ROOT.resolve()
    path = (root / relative).resolve()
    if not path.is_relative_to(root):
        raise ValueError("Mídia fora do arquivo privado.")
    return path


def validate(source):
    if source.get("tipo") not in ("historico_profissional", "guia_anonimizado"):
        raise ValueError("Tipo de origem desconhecido.")
    if not re.fullmatch(r"[A-Z0-9_-]{1,40}", source.get("chave", "")):
        raise ValueError("Chave de origem inválida.")
    pages = source.get("paginas", [])
    if source.get("url_original"):
        parsed_url = urlparse(source["url_original"])
        if parsed_url.scheme != "https" or parsed_url.hostname != "www.canva.com":
            raise ValueError("O link de origem precisa ser uma URL HTTPS do Canva.")
    if not 1 <= len(pages) <= 100 or [p["numero"] for p in pages] != list(range(1, len(pages) + 1)):
        raise ValueError("A origem precisa conter todas as páginas, em sequência.")
    if not source.get("cliente") or len(encode(source)) > 5_000_000:
        raise ValueError("Identificação ausente ou origem muito extensa.")
    for page in pages:
        if page["bloco"] not in BLOCKS or len(page.get("texto", "")) > 20000:
            raise ValueError("Bloco ou texto de origem inválido.")
        if page.get("arquivo_previa") and not media_path(page["arquivo_previa"]).is_file():
            raise ValueError("Prévia de origem não disponível no arquivo privado.")
    if source["tipo"] == "guia_anonimizado":
        if source.get("url_original") or source.get("design_id") or any(p.get("arquivo_previa") or p.get("elementos_imagem") for p in pages):
            raise ValueError("A cópia anonimizada não pode expor links ou imagens da pessoa original.")
        for fields in source.get("avaliacao", {}).values():
            if any(value is not None and str(value).strip() for field, value in fields.items() if field.endswith(("_cm", "_kg"))):
                raise ValueError("Medidas pessoais precisam ser ocultadas na cópia de referência.")


def working_session(source):
    s = store.new_session("S" + uuid4().hex[:10], source["cliente"], "feminino", "pacote_1", "", data=source.get("periodo") or "não informada", avaliacao=source.get("avaliacao", {}))
    s["dossie_origem"] = {"chave": source["chave"], "tipo": source["tipo"], "titulo": source["titulo"],
                          "paginas": len(source["paginas"]), "servicos": source["servicos"], "escopo": "parcial",
                          "revisao_pendente": sorted({q for p in source["paginas"] for q in p["revisao_pendente"]})}
    # Cada página da origem aparece em exatamente um bloco; nenhuma correção de texto.
    for block in pacotes.PACOTES["pacote_1"][2]:
        pages = [p for p in source["paginas"] if p["bloco"] == block]
        if not pages:
            continue
        text = "\n\n".join(f'Página de origem {p["numero"]} — {p["titulo"]}\n{p["texto"]}' for p in pages)
        if len(text) > 20000:
            raise ValueError("Bloco muito extenso para o editor atual; preservar antes de dividir.")
        s["paginas"][BLOCKS[block]] = {"texto": text, "aprovada": False, "aprovada_em": None,
                                     "origem": "importacao_historica", "fontes": [{"fonte": "Dossiê de origem privado", "secao": "Páginas " + ", ".join(str(p["numero"]) for p in pages)}], "atualizada_em": store.now()}
    s["revision"] = 1
    s["audit"] = [{"evento": "dossie_historico_importado", "ator": "administrador_local", "quando": store.now(), "revision": 1}]
    return s


def import_bundle(bundle, email, apply=False):
    if bundle.get("versao") != 1 or not bundle.get("dossies"):
        raise ValueError("Pacote de origem inválido.")
    sources = bundle["dossies"]
    if len({s["chave"] for s in sources}) != len(sources):
        raise ValueError("Origens duplicadas no pacote.")
    prepared = []
    for source in sources:
        validate(source)
        prepared.append((source, working_session(source), hashlib.sha256(encode(source).encode()).hexdigest()))
    with auth.connect() as con:
        destination = con.execute("SELECT id FROM consultants WHERE email=?", (auth.email(email),)).fetchone()
    if not destination:
        raise ValueError("Conta destinatária não encontrada; nenhuma conta foi criada ou assumida.")
    owner = destination[0]
    with connect() as con:
        con.execute("BEGIN IMMEDIATE")
        existing = {r[0]: (r[1], r[2]) for r in con.execute("SELECT source_key,checksum,session_id FROM dossier_sources WHERE consultant_id=?", (owner,))}
        new = [(source, session, checksum) for source, session, checksum in prepared if source["chave"] not in existing]
        if any(existing[source["chave"]][0] != checksum for source, _, checksum in prepared if source["chave"] in existing):
            raise ValueError("A origem mudou. Não substituir automaticamente um atendimento já importado.")
        summary = {"novos": len(new), "existentes": len(prepared) - len(new), "paginas_novas": sum(len(s["paginas"]) for s, _, _ in new), "aplicado": apply}
        if apply:
            for source, session, checksum in new:
                con.execute("INSERT INTO sessions VALUES (?,?,?)", (session["id"], encode(session), owner))
                con.execute("INSERT INTO dossier_sources VALUES (?,?,?,?,?)", (owner, source["chave"], session["id"], checksum, encode(source)))
        return summary


def get_source(sid):
    store.get(sid)  # Mesma fronteira de acesso do atendimento.
    with connect() as con:
        row = con.execute("SELECT body FROM dossier_sources WHERE session_id=? AND consultant_id=?", (sid, store.owner())).fetchone()
    if not row:
        raise KeyError(sid)
    return json.loads(row[0])


def source_page(sid, number):
    source = get_source(sid)
    if not 1 <= number <= len(source["paginas"]):
        raise KeyError(sid)
    page = source["paginas"][number - 1]
    if not page.get("arquivo_previa"):
        raise KeyError(sid)
    path = media_path(page["arquivo_previa"])
    if not path.is_file():
        raise KeyError(sid)
    return path
