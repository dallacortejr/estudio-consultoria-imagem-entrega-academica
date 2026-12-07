"""Rascunho visual do guia D0. Isolado das origens e das aprovações textuais."""
import json
import unicodedata
from fastapi import APIRouter
from pydantic import BaseModel, Field
from . import store, photos

router = APIRouter()
MAP = json.loads((store.ROOT / "docs/dossie-paginas-imagens.json").read_text(encoding="utf-8"))
TYPES = ("sanguineo", "colerico", "melancolico", "fleumatico")


def normalized(value):
    key = "".join(c for c in unicodedata.normalize("NFD", str(value or "").strip().lower()) if unicodedata.category(c) != "Mn")
    return {"fleumatica":"fleumatico", "sanguinea":"sanguineo", "colerica":"colerico", "melancolica":"melancolico"}.get(key, key)


def connect():
    con = store.connect()
    con.execute("CREATE TABLE IF NOT EXISTS dossier_visual (owner TEXT NOT NULL, sid TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY(owner,sid))")
    con.execute("CREATE TABLE IF NOT EXISTS dossier_support (owner TEXT NOT NULL, kind TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY(owner,kind))")
    return con


class Picture(BaseModel):
    nome: str = Field(min_length=1, max_length=180)
    data_url: str = Field(max_length=4_000_050)


class PageImages(BaseModel):
    revision: int = Field(ge=0)
    adiada: bool = False
    imagens: list[Picture] = Field(default_factory=list, max_length=6)


def validated(picture):
    photos.validate(picture.data_url)
    return {"nome": photos.safe_name(picture.nome), "data_url": picture.data_url}


def state(con, sid):
    row = con.execute("SELECT body FROM dossier_visual WHERE owner=? AND sid=?", (store.owner(), sid)).fetchone()
    return json.loads(row[0]) if row else {"revision": 0, "paginas": {}}


@router.get("/sessions/{sid}/visual")
def read(sid: str):
    session = store.get(sid)
    with connect() as con:
        result = state(con, sid)
        support = {k: json.loads(body) for k, body in con.execute("SELECT kind,body FROM dossier_support WHERE owner=?", (store.owner(),))}
    result["modelo"] = MAP
    result["apoios"] = list(support)
    result["diagnosticos"] = {}
    for n, field in ((3, "primario"), (7, "secundario")):
        kind = normalized(session.get("avaliacao", {}).get("temperamento", {}).get(field))
        result["diagnosticos"][str(n)] = {"tipo": kind, "imagem": support.get(kind), "status": "selecionada" if kind in support else "material_pendente" if kind in TYPES else "temperamento_pendente"}
    return result


@router.put("/sessions/{sid}/visual/pages/{number}")
def save(sid: str, number: int, body: PageImages):
    store.get(sid)
    if not 1 <= number <= 65 or MAP["paginas"][number-1]["tipo"] != "cliente":
        raise ValueError("Esta página preserva o modelo ou usa material de apoio automático.")
    images = [validated(p) for p in body.imagens]
    if body.adiada and images:
        raise ValueError("Uma página com imagens não pode ser marcada como adiada.")
    with connect() as con:
        con.execute("BEGIN IMMEDIATE")
        result = state(con, sid)
        if result["revision"] != body.revision:
            raise RuntimeError("As imagens foram alteradas. Reabra este painel antes de salvar.")
        result["paginas"][str(number)] = {"imagens": images, "adiada": body.adiada, "atualizada_em": store.now()}
        result["revision"] += 1
        con.execute("INSERT OR REPLACE INTO dossier_visual VALUES (?,?,?)", (store.owner(), sid, json.dumps(result)))
    return read(sid)


@router.get("/visual/support")
def list_support():
    with connect() as con:
        return {"apoios": [row[0] for row in con.execute(
            "SELECT kind FROM dossier_support WHERE owner=? ORDER BY kind", (store.owner(),)
        )]}


@router.put("/visual/support/{kind}")
def save_support(kind: str, body: Picture):
    kind = normalized(kind)
    if kind not in TYPES:
        raise ValueError("Selecione um dos quatro temperamentos do material de apoio.")
    image = validated(body)
    with connect() as con:
        con.execute("INSERT OR REPLACE INTO dossier_support VALUES (?,?,?)", (store.owner(), kind, json.dumps(image)))
    return {"tipo": kind, "salvo": True}


@router.get("/sessions/{sid}/visual/pages/{number}/preview")
def preview(sid: str, number: int):
    from fastapi.responses import Response
    from . import dossier_preview
    current = read(sid)
    if number not in (3, 7):
        raise ValueError("A prévia dinâmica está disponível nas páginas 03 e 07.")
    svg = dossier_preview.render(sid, number, current["diagnosticos"][str(number)])
    return Response(svg, media_type="image/svg+xml", headers={"Cache-Control":"no-store", "X-Content-Type-Options":"nosniff", "Content-Security-Policy":"default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox"})
