"""Inicializa a instância descartável com o caso fictício da revisão 106."""
import gzip
import os
import re
import sqlite3
import subprocess
import sys
from contextlib import closing
from hashlib import file_digest
from pathlib import Path

import httpx

from backend.auth import password_hash
from backend.example_dossier import SHA256 as PDF_SHA256

MAX_ARCHIVE_BYTES = 700_000_000
MAX_DB_BYTES = 850_000_000


def copy_limited(source, target, limit):
    written = 0
    for chunk in iter(lambda: source.read(1024 * 1024), b""):
        written += len(chunk)
        if written > limit:
            raise ValueError("Arquivo da demonstração excede o limite esperado.")
        target.write(chunk)


def download_seed(destination):
    local = os.environ.get("DEMO_SEED_FILE")
    if local:
        return Path(local)
    asset = os.environ["DEMO_ASSET_ID"]
    if not re.fullmatch(r"\d+", asset):
        raise ValueError("Identificador do recurso GitHub inválido.")
    url = "https://api.github.com/repos/dallacortejr/estudio-consultoria-imagem-academico/releases/assets/" + asset
    headers = {
        "Authorization": "Bearer " + os.environ["DEMO_ASSET_TOKEN"],
        "Accept": "application/octet-stream",
    }
    with httpx.stream("GET", url, headers=headers, follow_redirects=True, timeout=60) as response:
        if response.status_code != 200:
            raise RuntimeError(f"A cópia privada retornou HTTP {response.status_code}.")
        received = 0
        with destination.open("wb") as out:
            for chunk in response.iter_bytes(1024 * 1024):
                received += len(chunk)
                if received > MAX_ARCHIVE_BYTES:
                    raise ValueError("Pacote privado excede o limite esperado.")
                out.write(chunk)
    return destination


def provision(runtime, archive, password):
    with archive.open("rb") as file:
        if file_digest(file, "sha256").hexdigest() != os.environ["DEMO_SEED_SHA256"].lower():
            raise ValueError("A soma de verificação da demonstração diverge.")
    database = runtime / "demonstracao.sqlite3"
    pdf = runtime / "exemplo-r106.pdf"
    with gzip.open(archive, "rb") as source, database.open("wb") as out:
        copy_limited(source, out, MAX_DB_BYTES)
    with closing(sqlite3.connect(database)) as con, con:
        cases = con.execute(
            """SELECT c.id, a.rowid FROM visual_artifacts a
            JOIN visual_projects p ON p.id=a.project_id
            JOIN sessions s ON s.id=p.sid AND s.consultant_id=p.owner
            JOIN consultants c ON c.id=p.owner
            WHERE c.name LIKE 'Ayana %' AND json_extract(s.body,'$.cliente.nome')='Maria Eduarda'
              AND p.revision=106 AND a.kind='pdf' AND a.revision=106 AND a.sha256=?""",
            (PDF_SHA256,),
        ).fetchall()
        counts = [con.execute(f"SELECT count(*) FROM {table}").fetchone()[0]
                  for table in ("sessions", "consultants", "intake_documents")]
        if len(cases) != 1 or counts != [1, 1, 0]:
            raise ValueError("O pacote deve conter somente Ayana e o atendimento fictício aprovado.")
        consultant, artifact = cases[0]
        con.execute("UPDATE consultants SET password=? WHERE id=?", (password_hash(password), consultant))
        con.execute("DELETE FROM auth_sessions")
        con.execute("DELETE FROM auth_attempts")
        with con.blobopen("visual_artifacts", "body", artifact, readonly=True) as blob, pdf.open("wb") as out:
            copy_limited(blob, out, MAX_DB_BYTES)
    with pdf.open("rb") as file:
        if file_digest(file, "sha256").hexdigest() != PDF_SHA256:
            raise ValueError("O PDF da revisão 106 diverge.")
    return database, pdf


def main():
    root = Path(__file__).resolve().parents[1]
    runtime = Path(os.environ.get("DEMO_RUNTIME", "/tmp/estudio-demo"))
    runtime.mkdir(mode=0o700, parents=True, exist_ok=True)
    password = os.environ.pop("DEMO_AYANA_PASSWORD")
    if len(password) < 16:
        raise ValueError("Use pelo menos 16 caracteres na senha da demonstração.")
    seed = download_seed(runtime / "seed.sqlite3.gz")
    os.environ.pop("DEMO_ASSET_TOKEN", None)
    database, pdf = provision(runtime, seed, password)
    if seed == runtime / "seed.sqlite3.gz":
        seed.unlink()
    port = os.environ.get("PORT", "10000")
    os.environ.update(
        APP_DB=str(database),
        APP_TRACE_DIR=str(runtime / "traces"),
        DOSSIE_EDITOR_ROOT=str(root / "editor"),
        DOSSIE_EXAMPLE_PDF=str(pdf),
        DOSSIE_SHARED_LAYOUT="true",
        ALLOWED_ORIGINS=os.environ["RENDER_EXTERNAL_URL"],
        COOKIE_SECURE="true",
        SAAS_ENFORCE_SUBSCRIPTION="false",
        LLM_PROVIDER="ollama",
        OLLAMA_URL="http://127.0.0.1:9",
    )
    with subprocess.Popen(
        ["node", ".output/server/index.mjs"], cwd=root,
        env={**os.environ, "NITRO_HOST": "127.0.0.1", "NITRO_PORT": "43191"},
    ) as frontend:
        try:
            return subprocess.call(
                [sys.executable, "-m", "uvicorn", "deployment.gateway:app",
                 "--host", "0.0.0.0", "--port", port, "--no-access-log"], cwd=root,
            )
        finally:
            frontend.terminate()


if __name__ == "__main__":
    raise SystemExit(main())
