"""Projetos v3 por atendimento; snapshots imutáveis, sem importar mídias.

Validação estrutural equivalente ao formato do editor, sem renderização nem
conferência do catálogo de assets. Nenhuma conexão é aberta na importação.
"""
from . import standard_layout

from contextlib import closing, contextmanager
from copy import deepcopy
import hashlib
import json
import math
import re
import sqlite3
from typing import Any
from uuid import uuid4

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field, StrictInt

from . import color_layout, hair_color_policy, look_series, store
from .intake import QUESTION_LABELS

router = APIRouter()
MODEL_REFERENCE = "f4237684663151e6fd67479df815d6c7f122312c0064b112a8d4ac1a2cb0be47"
MAX_MODEL_PAGES = 99
COVER_NAME_FIELD = "guia-p01-t004"
FICHA_KEYS = {"cliente.nome", "cliente.nome_preferido"} | {f"questionario.{key}" for key in QUESTION_LABELS}
MAX_BYTES = 12 * 1024 * 1024
FONTS = {"Arial", "Georgia", "Verdana", "Times New Roman", "Tahoma",
         "Trebuchet MS", "Montserrat", "Tenor Sans", "Fahkwang", "Fahkwang Medium"}
ASSET = re.compile(r"[a-f0-9]{64}\.(?:png|jpg|webp)")
CHILDREN = {
    "doc": {"paragraph", "heading", "bulletList", "orderedList", "blockquote", "codeBlock", "horizontalRule"},
    "paragraph": {"text", "hardBreak"}, "heading": {"text", "hardBreak"},
    "bulletList": {"listItem"}, "orderedList": {"listItem"},
    "listItem": {"paragraph", "heading", "bulletList", "orderedList", "blockquote", "codeBlock"},
    "blockquote": {"paragraph", "heading", "bulletList", "orderedList", "blockquote", "codeBlock"},
    "codeBlock": {"text"}, "text": set(), "hardBreak": set(), "horizontalRule": set(),
}


class ProjectInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    project: dict[str, Any]


class SaveInput(ProjectInput):
    expected_revision: StrictInt = Field(ge=1)


def require(condition):
    if not condition:
        raise ValueError("Projeto visual v3 inválido ou incompatível com o modelo de referência.")


def number(value, low, high):
    return type(value) in (int, float) and low <= value <= high and math.isfinite(value)


def color(value, transparent=False):
    return isinstance(value, str) and (bool(re.fullmatch(r"#[0-9a-fA-F]{6}", value)) or transparent and value == "none")


def catalog_reference(catalog):
    identity = {key: value for key, value in catalog.items() if key != "source"}
    canonical = json.dumps(identity, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def validate_catalog(project, catalog):
    pages = project["pages"]
    require(isinstance(catalog, dict))
    entries = catalog.get("pages")
    require(catalog.get("source") == project["source"] and isinstance(entries, list) and len(entries) == len(pages))
    versioned = project["source"] != MODEL_REFERENCE
    if versioned:
        require(catalog.get("layout_version") == 1 and catalog_reference(catalog) == project["source"])
    for page, entry in zip(pages, entries):
        require(isinstance(entry, dict) and type(entry.get("number")) is int and entry["number"] == page["number"])
        if not versioned:
            continue
        field_ids = entry.get("fieldIds")
        prefix = f'guia-p{page["number"]:02d}-'
        require(isinstance(field_ids, list) and len(field_ids) <= 200)
        require(all(isinstance(i, str) and re.fullmatch(re.escape(prefix) + r't\d{3}', i) for i in field_ids))
        require(len(set(field_ids)) == len(field_ids))
        require(all(f["id"] in field_ids or f["id"].startswith(prefix + "u") for f in page["fields"]))
        require(page["title"] == entry.get("title") and page["chapter"] == entry.get("chapter"))
        if page["locked"]:
            continue
        for kind, custom in (("images", "iu"), ("graphics", "vu")):
            original = entry.get(kind)
            require(isinstance(original, list) and all(isinstance(i, dict) and isinstance(i.get("id"), str) for i in original))
            refs = {i["id"] for i in original if not i.get("locked") or kind == "graphics"}
            required = {i["id"] for i in page[kind] if i["id"] == i["sourceId"]}
            require(len({i["id"] for i in original}) == len(original) and refs <= required)
            for item in page[kind]:
                require(item["sourceId"] is None or item["sourceId"] in refs)
                require(item["id"] in refs or item["id"].startswith(prefix + custom))
                if item.get("standardBand"):
                    require(item["sourceId"] == entry.get("standardBand"))
    return entries


def project_catalog(con, project_id):
    row = con.execute("SELECT body FROM visual_resources WHERE project_id=? AND name='layer-manifest.json'", (project_id,)).fetchone()
    require(row is not None)
    return json.loads(row["body"])


def validate_project(project, catalog=None):
    """Valida sem normalizar: texto, geometria e propriedades são preservados."""
    try:
        encoded = json.dumps(project, ensure_ascii=False, allow_nan=False)
    except (ValueError, TypeError, RecursionError):
        raise ValueError("Projeto visual contém valores JSON inválidos.") from None
    require(len(encoded.encode("utf-8")) <= MAX_BYTES)
    require(project.get("format") == "dossie-text-editor" and type(project.get("version")) is int and project["version"] == 3)
    reference = project.get("source")
    require(isinstance(reference, str) and re.fullmatch(r"[a-f0-9]{64}", reference))
    require(project.get("dimensions") == [508, 285.75])
    pages = project.get("pages")
    require(isinstance(pages, list) and (len(pages) == 65 if reference == MODEL_REFERENCE else 2 <= len(pages) <= MAX_MODEL_PAGES))
    text_count = 0

    def node(value, depth=0):
        nonlocal text_count
        require(depth <= 20 and isinstance(value, dict))
        kind = value.get("type")
        require(isinstance(kind, str) and kind in CHILDREN)
        children = value.get("content", [])
        require(isinstance(children, list) and len(children) <= 3000)
        for child in children:
            require(isinstance(child, dict) and isinstance(child.get("type"), str) and child["type"] in CHILDREN[kind])
            node(child, depth + 1)
        if kind == "text":
            require(isinstance(value.get("text"), str) and len(value["text"]) <= 50000)
            text_count += len(value["text"])
            require(text_count <= 2000000)
        marks = value.get("marks", [])
        require(isinstance(marks, list) and len(marks) <= 6)
        require(all(isinstance(m, dict) and m.get("type") in ("bold", "italic", "strike", "underline", "code") for m in marks))

    all_ids = set()
    for n, page in enumerate(pages, 1):
        require(isinstance(page, dict) and type(page.get("number")) is int and page["number"] == n)
        require(type(page.get("locked")) is bool and (n == 1 or not page["locked"]))
        if reference != MODEL_REFERENCE:
            require(all(isinstance(page.get(k), str) and 0 < len(page[k]) <= 160 for k in ("title", "chapter")))
        fields, images, graphics, layers = (page.get(k) for k in ("fields", "images", "graphics", "layers"))
        require(isinstance(fields, list) and len(fields) <= 200)
        require(isinstance(images, list) and len(images) <= 500 and isinstance(graphics, list) and len(graphics) <= 500)
        require(isinstance(layers, list) and all(isinstance(i, str) for i in layers))
        require(not page["locked"] or not (fields or images or graphics or layers))
        prefix = f"guia-p{n:02d}-"

        def identifier(item, pattern):
            require(isinstance(item, dict) and isinstance(item.get("id"), str))
            ident = item["id"]
            require(bool(re.fullmatch(re.escape(prefix) + pattern, ident)) and ident not in all_ids)
            all_ids.add(ident)

        for field in fields:
            identifier(field, r"(?:t\d{3}|u[\w-]+)")
            for key, low, high in (("x", -508, 1016), ("y", -286, 572), ("width", 1, 508),
                                   ("height", 1, 285.75), ("fontSize", 4, 180), ("lineHeight", .8, 3)):
                require(number(field.get(key), low, high))
            require(isinstance(field.get("fontFamily"), str) and field["fontFamily"] in FONTS)
            require(color(field.get("color")) and field.get("align") in ("left", "center", "right", "justify", "esquerda", "centro"))
            require(type(field.get("bold")) is bool and type(field.get("italic")) is bool)
            require(isinstance(field.get("content"), dict) and field["content"].get("type") == "doc")
            node(field["content"])
        for kind, items in (("image", images), ("graphic", graphics)):
            for item in items:
                identifier(item, r"(?:i\d{3}|iu[\w-]+)" if kind == "image" else r"(?:v\d{3}|vu[\w-]+)")
                require(isinstance(item.get("name"), str) and len(item["name"]) <= 120)
                require(all(type(item.get(k)) is bool for k in ("visible", "locked", "keepRatio")))
                for key, low, high in (("x", -1016, 1524), ("y", -572, 857.25), ("width", 1, 1524),
                                       ("height", 1, 857.25), ("zoom", 1, 5), ("panX", -100, 100),
                                       ("panY", -100, 100), ("rotation", -360, 360), ("opacity", 0, 1)):
                    require(number(item.get(key), low, high))
                source = item.get("sourceId")
                require("sourceId" in item and (source is None or isinstance(source, str) and source.startswith(prefix)))
                asset = item.get("asset")
                require(isinstance(asset, str) and (asset == "original" or bool(ASSET.fullmatch(asset)) or kind == "graphic" and asset == "shape"))
                require(asset != "original" or bool(source))
                require(item.get("fit") in ("contain", "cover"))
                slot = item.get('slot')
                if slot is not None:
                    require(isinstance(slot, dict) and set(slot) == {'role','kind','state','required','scope'})
                    require(slot['role'] in ('foto_cliente','material_padrao','referencia_sugerida'))
                    require(slot['kind'] in ('image','graphic') and slot['state'] in ('empty','filled','unused','excluded'))
                    require(type(slot['required']) is bool and slot['scope'] == 'same_account')
                if kind == "image":
                    require(type(item.get("order")) is int and 0 <= item["order"] <= 999)
                    if "makeupPalette" in item:
                        from .makeup_chart import FILES, FRAME, PAGE
                        require(n == PAGE and isinstance(project.get("visual_model"), dict)
                                and project["visual_model"].get("id") in standard_layout.EXAMPLE_4_FAMILY
                                and item["id"] == source == FRAME and bool(re.fullmatch(r"[0-9a-f]{64}\.png", asset))
                                and isinstance(item["makeupPalette"], str) and item["makeupPalette"] in FILES)
                    if "moodboardPalette" in item:
                        require(n == 37 and isinstance(project.get("visual_model"), dict)
                                and project["visual_model"].get("id") in standard_layout.EXAMPLE_4_FAMILY
                                and re.fullmatch(r"guia-p37-i00[1-4]", item["id"]) and asset != "original"
                                and isinstance(item["moodboardPalette"], str)
                                and bool(re.fullmatch(r"(?:primavera|verao|outono|inverno)-[a-z]+", item["moodboardPalette"])))
                    if "fitting" in item:
                        fitting = item["fitting"]
                        require(reference != MODEL_REFERENCE and n == 25 and item['id'] in ('guia-p25-i001','guia-p25-i002')
                                and isinstance(fitting, dict) and set(fitting) == {'asset','mode'}
                                and fitting['asset'] == asset and asset != 'original'
                                and fitting['mode'] in ('real','simulation'))
                else:
                    require(item.get("kind") in ("graphic", "line", "arrow", "ellipse", "rect"))
                    if "standardBand" in item:
                        require(item["standardBand"] is True and (reference != MODEL_REFERENCE or 44 <= n <= 50) and source == f"{prefix}v001")
                    require(color(item.get("stroke"), True) and color(item.get("fill"), True))
                    require(number(item.get("strokeWidth"), .05, 20) and item.get("dash") in ("solid", "dashed"))
                    line = item.get("line")
                    require(isinstance(line, list) and len(line) == 4 and all(number(v, -5000, 5000) for v in line))
        expected = [i["id"] for i in images + graphics]
        require(len(layers) == len(expected) and len(set(layers)) == len(layers) and set(layers) == set(expected))
    integration = project.get("integration")
    if integration is not None:
        require(isinstance(integration, dict) and set(integration) <= {"origin", "bindings"})
        origin = integration.get("origin")
        if origin is not None:
            require(isinstance(origin, dict) and set(origin) == {"project_id", "sid", "revision"})
            require(all(isinstance(origin.get(k), str) and 0 < len(origin[k]) <= 100 for k in ("project_id", "sid")))
            require(type(origin.get("revision")) is int and origin["revision"] >= 1)
        bindings = integration.get("bindings", [])
        require(isinstance(bindings, list) and len(bindings) <= 200)
        targets = set()
        for binding in bindings:
            require(isinstance(binding, dict))
            keys = {"block", "page", "field_id", "source_revision", "source_hash"}
            from_ficha = binding.get("source_kind") == "ficha"
            require(set(binding) == (keys | {"source_kind"} if from_ficha else keys))
            require(isinstance(binding.get("block"), str) and 1 <= len(binding["block"]) <= 200)
            if from_ficha:
                require(binding["block"] in FICHA_KEYS)
            field_id = binding.get("field_id")
            cover_name = from_ficha and binding["block"].startswith("cliente.") and field_id == COVER_NAME_FIELD
            require(type(binding.get("page")) is int and (1 if cover_name else 2) <= binding["page"] <= len(pages))
            require(isinstance(field_id, str) and field_id not in targets)
            require(any(f["id"] == field_id for f in pages[binding["page"] - 1]["fields"]))
            require(type(binding.get("source_revision")) is int and binding["source_revision"] >= 0)
            require(isinstance(binding.get("source_hash"), str) and bool(re.fullmatch(r"[a-f0-9]{64}", binding["source_hash"])))
            targets.add(field_id)
    resources = project.get("resources")
    if resources is not None:
        require(isinstance(resources, dict) and set(resources) <= {"cover", "logo", "reference_authorized"})
        for key in ("cover", "logo"):
            if resources.get(key) is not None:
                require(isinstance(resources[key], str) and bool(ASSET.fullmatch(resources[key])))
        if "reference_authorized" in resources:
            require(type(resources["reference_authorized"]) is bool)
    model = project.get('visual_model')
    if model is not None:
        require(isinstance(model,dict) and set(model)=={'id','mapping_revision','visual_revision'})
        require(isinstance(model['id'],str) and 0<len(model['id'])<=100 and model['mapping_revision']==8 and model['visual_revision']==18)
    hair_color_policy.validate(project, require)
    color_layout.validate(project, require)
    look_series.validate(project, require)
    if 'print_pages' in project:
        from . import print_references
        print_references.validate(project, require)
    if catalog is not None:
        validate_catalog(project, catalog)
    return encoded


def clean_template(project, origin=None):
    """Somente layout e conteúdo explicitamente classificado como padrão."""
    result = {key: deepcopy(project[key]) for key in ("format", "version", "source", "dimensions", "pages")}
    for page in result["pages"]:
        for key in list(page):
            if key not in {"number", "title", "chapter", "locked", "fields", "images", "graphics", "layers"}:
                del page[key]
        page["title"] = f"Página {page['number']:02d}"
        for field in page["fields"]:
            for key in list(field):
                if key not in {"id", "x", "y", "width", "height", "fontSize", "lineHeight", "fontFamily", "color",
                               "align", "bold", "italic", "content", "role", "category", "originalFont", "warnings"}:
                    del field[key]
            if field.get("category") != "padrao_consultora":
                field["content"] = {"type": "doc", "content": [{"type": "paragraph"}]}
            field["warnings"] = []
        for key in ("images", "graphics"):
            kept = []
            for item in page[key]:
                if not item.get("sourceId") and item["asset"] != "shape":
                    continue
                item.update(asset="shape" if item["asset"] == "shape" else "original",
                            visible=False, name="Marcação" if key == "graphics" else "Imagem")
                for prop in list(item):
                    if prop not in {"id", "sourceId", "asset", "name", "visible", "locked", "rotation", "opacity",
                                    "x", "y", "width", "height", "fit", "zoom", "panX", "panY", "keepRatio", "order",
                                    "kind", "stroke", "fill", "strokeWidth", "dash", "line"}:
                        del item[prop]
                kept.append(item)
            page[key] = kept
        ids = {i["id"] for i in page["images"] + page["graphics"]}
        page["layers"] = [i for i in page["layers"] if i in ids]
    result["integration"] = {"origin": origin, "bindings": []}
    return result


def schema(con):
    con.execute("""CREATE TABLE IF NOT EXISTS visual_projects (
        id TEXT PRIMARY KEY, sid TEXT NOT NULL REFERENCES sessions(id),
        owner TEXT NOT NULL REFERENCES consultants(id), revision INTEGER NOT NULL CHECK(revision>=1),
        model_reference TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
        UNIQUE(owner,sid))""")
    con.execute("""CREATE TABLE IF NOT EXISTS visual_project_revisions (
        project_id TEXT NOT NULL REFERENCES visual_projects(id), revision INTEGER NOT NULL CHECK(revision>=1),
        body TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(project_id,revision))""")
    con.execute("""CREATE TABLE IF NOT EXISTS visual_working_drafts (
        project_id TEXT PRIMARY KEY REFERENCES visual_projects(id),
        version INTEGER NOT NULL, body TEXT, applied TEXT NOT NULL DEFAULT '{}',
        updated_at TEXT NOT NULL)""")


@contextmanager
def connect():
    with closing(store.connect()) as con:
        con.row_factory = sqlite3.Row
        con.execute("PRAGMA foreign_keys=ON")
        schema(con)
        with con:
            yield con


def owned_session(con, sid, owner):
    if not con.execute("SELECT 1 FROM sessions WHERE id=? AND consultant_id=?", (sid, owner)).fetchone():
        raise HTTPException(404, "Atendimento não encontrado.")


def official_current(con, sid, owner):
    row = con.execute("SELECT * FROM visual_projects WHERE sid=? AND owner=?", (sid, owner)).fetchone()
    if not row:
        raise HTTPException(404, "Projeto visual não encontrado.")
    return row


WORKING_VERSION_START = 1_000_000_000


def working_row(con, project_id):
    return con.execute("SELECT * FROM visual_working_drafts WHERE project_id=?", (project_id,)).fetchone()


def current(con, sid, owner):
    official = official_current(con, sid, owner)
    draft = working_row(con, official["id"])
    if not draft:
        return official
    keys = dict(official)
    keys["working"] = draft["body"] is not None
    keys["managed"] = True
    if keys["working"]:
        keys.update(revision=draft["version"], updated_at=draft["updated_at"])
    return keys


def snapshot_body(con, row, revision):
    if revision >= WORKING_VERSION_START:
        draft = working_row(con, row["id"])
        if draft and draft["version"] == revision:
            return draft["body"]
        return None
    snapshot = con.execute("SELECT body FROM visual_project_revisions WHERE project_id=? AND revision=?",
                           (row["id"], revision)).fetchone()
    return snapshot["body"] if snapshot else None


def response(con, row):
    body = snapshot_body(con, row, row["revision"])
    if body is None:
        raise HTTPException(404, "Revisão não encontrada.")
    return {**dict(row), "project": json.loads(body)}


@router.post("/sessions/{sid}/visual-project/working")
def open_working(sid: str):
    from . import working_dossier
    with connect() as con:
        con.execute("BEGIN IMMEDIATE")
        return working_dossier.open_project(con, sid)


@router.get("/visual-projects/latest-template")
def latest_template(exclude_sid: str):
    owner = store.owner()
    with connect() as con:
        con.execute("BEGIN")
        owned_session(con, exclude_sid, owner)
        row = con.execute("""SELECT p.* FROM visual_projects p
            JOIN sessions s ON s.id=p.sid AND s.consultant_id=p.owner
            WHERE p.owner=? AND p.sid<>?
            AND EXISTS(SELECT 1 FROM visual_project_revisions r WHERE r.project_id=p.id AND r.revision=p.revision)
            ORDER BY p.updated_at DESC,p.id DESC LIMIT 1""",
            (owner, exclude_sid)).fetchone()
        if not row:
            return {"project": None}
        origin = {"project_id": row["id"], "sid": row["sid"], "revision": row["revision"]}
        original = response(con, row)["project"]
        if original.get('visual_model'):
            # Recursos privados não podem ser copiados implicitamente de outro atendimento.
            return {'project':None}
        project = clean_template(original, origin)
        validate_project(project)
        return {"project": project}


@router.post("/sessions/{sid}/visual-project", status_code=201)
def create(sid: str, body: ProjectInput):
    owner = store.owner()
    with connect() as con:
        con.execute("BEGIN IMMEDIATE")
        owned_session(con, sid, owner)
        if con.execute("SELECT 1 FROM visual_projects WHERE sid=? AND owner=?", (sid, owner)).fetchone():
            raise HTTPException(409, "Este atendimento já possui projeto visual.")
        require(body.project.get("source") == MODEL_REFERENCE)
        encoded = validate_project(body.project)
        pid, when = str(uuid4()), store.now()
        con.execute("INSERT INTO visual_projects VALUES (?,?,?,?,?,?,?)",
                    (pid, sid, owner, 1, body.project["source"], when, when))
        con.execute("INSERT INTO visual_project_revisions VALUES (?,?,?,?)", (pid, 1, encoded, when))
        return response(con, current(con, sid, owner))


@router.get("/sessions/{sid}/visual-project")
def read(sid: str):
    owner = store.owner()
    with connect() as con:
        con.execute("BEGIN")
        owned_session(con, sid, owner)
        return response(con, current(con, sid, owner))


@router.put("/sessions/{sid}/visual-project")
def save(sid: str, body: SaveInput):
    owner = store.owner()
    with connect() as con:
        con.execute("BEGIN IMMEDIATE")
        owned_session(con, sid, owner)
        row = current(con, sid, owner)
        if body.expected_revision != row["revision"]:
            raise HTTPException(409, "O projeto visual foi alterado. Reabra antes de salvar.")
        if isinstance(row, dict) and row.get("managed") and not row["working"]:
            raise HTTPException(409, "Reabra o atendimento para editar o dossiê.")
        require(body.project.get("source") == row["model_reference"])
        catalog = None
        if row["model_reference"] != MODEL_REFERENCE:
            initial = response(con, row)["project"]
            require(initial.get("visual_model") == body.project.get("visual_model") and bool(initial.get("visual_model")))
            require('hair_color' not in initial or 'hair_color' in body.project)
            allow_first_palette = initial['visual_model']['id'] == standard_layout.PRODUCT_ID and 'look_series' not in initial
            require(allow_first_palette or ('look_series' in initial) == ('look_series' in body.project))
            require(('print_pages' in initial) == ('print_pages' in body.project))
            if 'look_series' in body.project:
                from . import personal_color
                _, _, confirmed, entry = personal_color.scope(con, sid)
                if not confirmed or not entry:
                    raise HTTPException(409, 'Confirme uma cartela antes de salvar as páginas de looks.')
                expected = look_series.palette_spec(personal_color.palette_asset(personal_color.CATALOG, entry['id'])[0])
                series = body.project['look_series']
                if not isinstance(series, dict) or any(series.get(k) != v for k, v in expected.items()):
                    raise HTTPException(409, 'A cartela mudou. Confira a sequência de looks antes de salvar.')
            catalog = project_catalog(con, row["id"])
        encoded = validate_project(body.project, catalog)
        if catalog is not None:
            from . import makeup_chart
            makeup_chart.validate_saved(con, row, initial, body.project)
        if isinstance(row, dict) and row.get("working"):
            from . import working_dossier
            working_dossier.save_editor(con, row, body.project)
            return response(con, current(con, sid, owner))
        revision, when = row["revision"] + 1, store.now()
        con.execute("INSERT INTO visual_project_revisions VALUES (?,?,?,?)", (row["id"], revision, encoded, when))
        con.execute("UPDATE visual_projects SET revision=?,updated_at=? WHERE id=? AND owner=? AND revision=?",
                    (revision, when, row["id"], owner, body.expected_revision))
        return response(con, current(con, sid, owner))


@router.get("/sessions/{sid}/visual-project/revisions")
def revisions(sid: str):
    owner = store.owner()
    with connect() as con:
        con.execute("BEGIN")
        owned_session(con, sid, owner)
        row = current(con, sid, owner)
        items = con.execute("SELECT revision,created_at FROM visual_project_revisions WHERE project_id=? ORDER BY revision",
                            (row["id"],)).fetchall()
        return {"id": row["id"], "sid": sid, "revision": row["revision"],
                "working": isinstance(row, dict) and row.get("working", False),
                "revisions": [dict(item) for item in items]}
