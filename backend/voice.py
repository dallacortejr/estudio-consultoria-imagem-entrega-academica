"""Turnos de voz em português pelo ambiente local, sem arquivos persistidos."""

import base64
import binascii
from functools import lru_cache
from io import BytesIO
import os
from pathlib import Path
import shutil
import subprocess
from threading import BoundedSemaphore
from tempfile import TemporaryDirectory

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field, ValidationError

from .visual_resources import limited_body

router = APIRouter(prefix="/voice")
capacity = BoundedSemaphore(1)
MAX_ENCODED = 2_000_000


class Audio(BaseModel):
    data: str = Field(min_length=1, max_length=MAX_ENCODED)


class Speech(BaseModel):
    text: str = Field(min_length=1, max_length=500)


def configuration():
    stt = os.getenv("APP_WHISPER_MODEL")
    tts = os.getenv("APP_PIPER_MODEL")
    executable = shutil.which(os.getenv("APP_PIPER_BIN") or "piper")
    return stt, tts, executable


@router.get("")
def status():
    stt, tts, executable = configuration()
    return {"transcricao": bool(stt and Path(stt).is_dir()),
            "sintese": bool(executable and tts and Path(tts).is_file())}


@lru_cache(maxsize=1)
def engine(model):
    from faster_whisper import WhisperModel
    return WhisperModel(model, device="cpu", compute_type="int8", local_files_only=True)


@router.post("/transcribe")
async def transcription(request: Request):
    from starlette.concurrency import run_in_threadpool
    stt, _, _ = configuration()
    if not stt or not Path(stt).is_dir():
        raise HTTPException(503, "A transcrição local está indisponível. Continue por texto.")
    raw = await limited_body(request, MAX_ENCODED + 32)
    try:
        audio = base64.b64decode(Audio.model_validate_json(raw).data, validate=True)
    except (ValidationError, binascii.Error):
        raise ValueError("Envie um turno de áudio válido.") from None
    return await run_in_threadpool(transcribe, stt, audio)


def transcribe(model, audio):
    if not (audio.startswith((b"\x1a\x45\xdf\xa3", b"OggS", b"RIFF"))
            or audio[4:8] == b"ftyp"):
        raise ValueError("Formato de gravação inválido.")
    if not capacity.acquire(blocking=False):
        raise HTTPException(429, "O serviço de voz está ocupado. Aguarde ou continue por texto.")
    try:
        import av
        import numpy as np

        converter = av.AudioResampler(format="flt", layout="mono", rate=16000)
        chunks = []
        seconds = 0
        with av.open(BytesIO(audio)) as container:
            for frame in container.decode(audio=0):
                seconds += frame.samples / frame.sample_rate
                if seconds > 32:
                    raise ValueError("Use falas de até 30 segundos.")
                chunks.extend(part.to_ndarray().ravel() for part in converter.resample(frame))
        if not chunks:
            raise ValueError("Gravação sem áudio.")
        chunks.extend(part.to_ndarray().ravel() for part in converter.resample(None))
        waveform = np.concatenate(chunks)
        segments, _ = engine(model).transcribe(waveform, language="pt", beam_size=1, vad_filter=True)
        return {"text": " ".join(segment.text.strip() for segment in segments).strip()[:1000]}
    except ImportError:
        raise HTTPException(503, "A transcrição local está indisponível. Continue por texto.") from None
    except ValueError:
        raise
    except Exception:
        raise ValueError("Não foi possível transcrever o áudio. Continue por texto.") from None
    finally:
        capacity.release()


@router.post("/speak")
def speaking(speech: Speech):
    _, model, executable = configuration()
    if not executable or not model or not Path(model).is_file():
        raise HTTPException(503, "A leitura de voz está indisponível.")
    if not capacity.acquire(blocking=False):
        raise HTTPException(429, "O serviço de voz está ocupado.")
    try:
        with TemporaryDirectory(prefix="dossie-voz-") as folder:
            output = Path(folder) / "fala.wav"
            subprocess.run([executable, "--model", model, "--output-file", str(output)],
                           input=speech.text, encoding="utf-8", capture_output=True, check=True, timeout=30)
            return {"audio": base64.b64encode(output.read_bytes()).decode("ascii")}
    except (OSError, subprocess.SubprocessError):
        raise HTTPException(503, "A leitura de voz está indisponível.") from None
    finally:
        capacity.release()
