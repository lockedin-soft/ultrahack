from fastapi import FastAPI, Request
from fastapi.responses import RedirectResponse
from fastapi.staticfiles import StaticFiles

from .main import FRONTEND_DIR, workspace_auth_config

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)


@app.get("/healthz")
def healthz() -> dict[str, str]:
    return {"status": "ok"}


@app.api_route("/demo", methods=["GET", "HEAD"])
def demo_redirect(request: Request) -> RedirectResponse:
    query = request.url.query
    return RedirectResponse(f"/demo/?{query}" if query else "/demo/")


app.add_api_route("/demo/api/auth/config", workspace_auth_config, methods=["GET"])
app.mount("/demo", StaticFiles(directory=FRONTEND_DIR, html=True), name="demo")
