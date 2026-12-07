"""Exemplos sintéticos do Verão Frio, vinculados aos pares visuais da página 64."""
import hashlib
from io import BytesIO

from fastapi import APIRouter, HTTPException
from PIL import Image, ImageDraw
from pydantic import BaseModel, Field

from . import demo_billing, personal_color, visual_projects, visual_resources

router = APIRouter(prefix="/sessions/{sid}/visual-project/demo-blushes")
TITLE = "Mostruário sintético de Verão Frio · edição 1"
ITEMS = (
    ("i004", "t005", "Rosa frio", "#C16989"),
    ("i002", "t004", "Rosa pétala", "#CD82A2"),
    ("i006", "t006", "Malva claro", "#A76586"),
    ("i005", "t007", "Rosa queimado frio", "#9F536D"),
    ("i003", "t008", "Malva médio", "#925B77"),
    ("i001", "t009", "Ameixa", "#805167"),
)


def items():
    return [
        {"image": "guia-p64-" + image, "field": "guia-p64-" + text, "name": name, "color": color,
         "source": TITLE}
        for image, text, name, color in ITEMS
    ]


class UseBlushes(BaseModel):
    revision: int = Field(ge=1)


def require_demo():
    if not demo_billing.enabled():
        raise HTTPException(404, "Mostruário de demonstração indisponível.")


@router.get("")
def suggestions(sid: str):
    require_demo()
    with visual_projects.connect() as con:
        _, _, confirmed, candidate = personal_color.scope(con, sid)
        active = confirmed and candidate and candidate["id"] == "verao-frio"
    return {"items": items() if active else [], "source": TITLE}


def swatch(color):
    image = Image.new("RGBA", (320, 320))
    draw = ImageDraw.Draw(image)
    draw.ellipse((26, 26, 294, 294), fill="#342B31")
    draw.ellipse((43, 43, 277, 277), fill=color, outline="#D7C1CE", width=3)
    stream = BytesIO()
    image.save(stream, format="PNG")
    return stream.getvalue()


@router.post("")
def prepare(sid: str, selection: UseBlushes):
    require_demo()
    with visual_projects.connect() as con:
        visual_resources.schema(con)
        con.execute("BEGIN IMMEDIATE")
        row, draft, confirmed, candidate = personal_color.scope(con, sid)
        if row["revision"] != selection.revision:
            raise HTTPException(409, "O dossiê mudou. Reabra a última revisão.")
        if not confirmed or not candidate or candidate["id"] != "verao-frio":
            raise HTTPException(409, "Confirme Verão Frio na ficha antes de aplicar.")
        page = draft["pages"][63]
        images = {image["id"]: image for image in page["images"]}
        fields = {field["id"] for field in page["fields"]}
        result = items()
        for item in result:
            frame = images.get(item["image"])
            if (frame is None or frame["locked"] or item["field"] not in fields
                    or frame.get("slot", {}).get("state") in ("unused", "excluded")):
                raise HTTPException(409, "Os pares de imagem e legenda da página 64 precisam de revisão.")
            body = swatch(item["color"])
            name = hashlib.sha256(body).hexdigest() + ".png"
            visual_resources.put(con, row["id"], name, body, "image/png")
            item["asset"] = name
    return {"items": result}
