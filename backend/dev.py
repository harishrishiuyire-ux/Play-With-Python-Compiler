"""Run the whole site on your own computer:  python dev.py

Serves the website and the API together at http://localhost:8000,
using the same security headers that vercel.json sets in production.
"""
import json
from pathlib import Path

import uvicorn
from fastapi.staticfiles import StaticFiles

from main import app

root = Path(__file__).resolve().parent.parent
headers = {h["key"]: h["value"] for h in json.loads((root / "vercel.json").read_text())["headers"][0]["headers"]}


@app.middleware("http")
async def site_headers(request, call_next):
    response = await call_next(request)
    response.headers.update(headers)
    return response


app.mount("/", StaticFiles(directory=root / "frontend", html=True))

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8000)
