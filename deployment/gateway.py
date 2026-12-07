from contextlib import asynccontextmanager
from pathlib import Path
import os
import re
import httpx
from fastapi import FastAPI, Request
from starlette.responses import JSONResponse, StreamingResponse
from starlette.staticfiles import StaticFiles
from starlette.background import BackgroundTask
from backend.app import app as api

@asynccontextmanager
async def lifespan(app):
    async with httpx.AsyncClient(timeout=40, trust_env=False) as client:
        app.state.frontend = client
        yield

app = FastAPI(docs_url=None, openapi_url=None, redoc_url=None, lifespan=lifespan)
async def api_without_prefix(scope, receive, send):
    adjusted = dict(scope, path=scope['path'].removeprefix('/api'),
                    raw_path=scope['raw_path'].removeprefix(b'/api'), root_path='')
    await api(adjusted, receive, send)

app.mount('/api', api_without_prefix)
app.mount('/editor', StaticFiles(directory=Path(os.environ['DOSSIE_EDITOR_ROOT'])/'dist', html=True))

@app.middleware('http')
async def demo_scope(request, call_next):
    path = request.url.path
    if path in {'/api/auth/register', '/api/docs', '/api/redoc', '/api/openapi.json'}:
        return JSONResponse({'detail':'Use a conta fornecida para a demonstração.'}, status_code=404)
    if request.method == 'POST' and re.fullmatch(
        r'/api/sessions/[^/]+/visual-project/revisions/\d+/(preview|delivery|acceptance|review-pdf)',
        path,
    ):
        return JSONResponse(
            {'detail': 'Nesta demonstração, abra Ver dossiê de exemplo para consultar o PDF aprovado.'},
            status_code=409,
        )
    response = await call_next(request)
    response.headers['X-Robots-Tag'] = 'noindex, nofollow'
    if path.startswith('/api/'):
        response.headers['Cache-Control'] = 'private, no-store'
    return response

@app.api_route('/{path:path}', methods=['GET','HEAD'], include_in_schema=False)
async def frontend(path: str, request: Request):
    upstream = httpx.URL('http://127.0.0.1:43191').copy_with(raw_path=request.scope['raw_path'] + (
        b'?' + request.scope['query_string'] if request.scope['query_string'] else b''))
    headers = {key: value for key, value in request.headers.items()
               if key in {'accept','accept-language','if-none-match','if-modified-since'}}
    headers['x-forwarded-proto'] = request.url.scheme
    headers['x-forwarded-host'] = request.headers.get('host','')
    req = request.app.state.frontend.build_request(request.method, upstream, headers=headers)
    res = await request.app.state.frontend.send(req, stream=True)
    skip = {'transfer-encoding','connection','keep-alive'}
    return StreamingResponse(res.aiter_raw(),status_code=res.status_code,
      headers={k:v for k,v in res.headers.items() if k not in skip},background=BackgroundTask(res.aclose))
