"""Prévia privada das páginas 03/07: imagem em camada anterior ao texto."""
import html
import re
from pathlib import Path
from . import store, dossiers, auth

LABELS = {"fleumatico": "FLEUMÁTICO", "sanguineo": "SANGUÍNEO", "colerico": "COLÉRICO", "melancolico": "MELANCÓLICO"}
ROOT = store.ROOT / "runtime/revisao-dossie-v4"


def owned_background(sid, number):
    # Never expose the guide's photos or brand to an unrelated consultant.
    try:
        source = dossiers.get_source(sid)
    except KeyError:
        return None
    pages = source.get("paginas", [])
    if len(pages) < number or pages[number-1].get("arquivo_previa") != f"D0/{number:03d}.png":
        return None
    file = ROOT / f"pagina-{number:02d}.svg"
    if not file.is_file():
        return None
    svg = file.read_text(encoding="utf-8")
    # Retain only the approved content image, not its hard-coded consultant logo.
    match = re.search(r'<image id="conteudo"[^>]*xlink:href="([^"]+)"', svg)
    return match.group(1) if match else None


def build(number, diagnostic, logo=None, background=None, brand_reference=None):
    if number not in (3, 7):
        raise ValueError("A prévia dinâmica está disponível nas páginas 03 e 07.")
    esc = lambda value: html.escape(str(value), quote=True)
    primary = number == 3
    kind = diagnostic.get("tipo", "")
    label = LABELS.get(kind, "TEMPERAMENTO NÃO DEFINIDO")
    pic = diagnostic.get("imagem")
    # Coordinates in the approved 532 × 376 reference canvas.
    x, y, w, h = (280.65, 184.39, 143.81, 108.04) if primary else (267.51, 182.93, 156.22, 124.83)
    body = ['<rect width="532" height="376" fill="#e7e8eb"/>']
    if background:
        body.append(f'<image x="58" y="80" width="388.36" height="274.48" href="{esc(background)}"/>')
    else:
        body.append('<rect x="80" y="182" width="150" height="172" fill="#fffaf7"/>')
    # Opaque panel clears all old diagnostic labels and images, including missing-image states.
    panel_color = "#efebe2" if primary and background else "#e7e8eb"
    body.append(f'<rect x="238" y="121" width="193" height="199" fill="{panel_color}"/>')
    body.append('<rect x="240" y="128" width="184" height="28" fill="#fffaf7"/>')
    body.append(f'<path d="M{x} 157H{x+w} M{x} 178H{x+w}" stroke="#ad9551" stroke-width="0.25" fill="none"/>')
    body.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="#fffaf7"/>')
    body.append('<g id="image-layer">')
    if pic:
        body.append(f'<image x="{x}" y="{y}" width="{w}" height="{h}" preserveAspectRatio="xMidYMid meet" href="{esc(pic["data_url"])}"/>')
    body.append('</g><g id="text-layer" fill="#303030" font-family="Arial">')
    body.append('<text x="334" y="136" text-anchor="middle" font-size="7" font-weight="bold">TEMPERAMENTO</text>')
    body.append(f'<text x="334" y="149" text-anchor="middle" font-size="6">{"Primário" if primary else "Secundário"}: {esc(label)}</text>')
    body.append(f'<text x="{x+7}" y="171" font-size="6" font-weight="bold">DIAGNÓSTICO</text>')
    if not pic:
        message = "Cadastre o material deste temperamento" if diagnostic.get("status") == "material_pendente" else "Defina e salve o temperamento na ficha"
        body.append(f'<text x="{x+w/2}" y="{y+h/2}" text-anchor="middle" font-size="6">{esc(message)}</text>')
    if not background:
        lines = ["O temperamento primário é aquele que rege", "suas principais características de", "comportamento, mas também suas feições", "e por isso acaba impactando diretamente", "na sua imagem pessoal."] if primary else ["O temperamento secundário é aquele que", "desenvolvemos mais tarde, na adolescência,", "e expressa mais em momentos de emoções", "extremas ou que são uma área específica", "da sua vida, mais como personalidade."]
        for index, line in enumerate(lines):
            body.append(f'<text x="88" y="{206+index*9}" font-size="6">{esc(line)}</text>')
    body.append('</g><g id="frame-layer" stroke="#ad9551" stroke-width="0.5" fill="none"><path d="M17.25 67.5H492"/><path d="M46.75 38V336"/></g>')
    if brand_reference:
        body.append(f'<svg x="468" y="19" width="38" height="39" viewBox="3 283 38 39" overflow="hidden"><image width="532" height="376" href="{esc(brand_reference)}"/></svg>')
    elif logo:
        body.append(f'<image x="469" y="20" width="36" height="37" preserveAspectRatio="xMidYMid meet" href="{esc(logo)}"/>')
    return '<svg xmlns="http://www.w3.org/2000/svg" width="1064" height="752" viewBox="0 0 532 376" role="img"><title>Prévia dinâmica da página '+str(number)+'</title>'+''.join(body)+'</svg>'


def render(sid, number, diagnostic):
    store.get(sid)
    with auth.connect() as con:
        row = con.execute("SELECT logo FROM consultants WHERE id=?", (store.owner(),)).fetchone()
    background = owned_background(sid, number)
    brand = None
    if background:
        svg = (ROOT / f"pagina-{number:02d}.svg").read_text(encoding="utf-8")
        match = re.search(r'<image id="referencia-moldura"[^>]*xlink:href="([^\"]+)"', svg)
        brand = match.group(1) if match else None
    return build(number, diagnostic, row[0] if row else None, background, brand)
