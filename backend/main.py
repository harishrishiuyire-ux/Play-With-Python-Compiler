"""Accounts and saved programs for the Python compiler website.

Python code written by users is never executed here. It runs inside each
user's own browser, so nobody can use the site to attack this server.
"""
import base64
import hashlib
import hmac
import json
import logging
import os
import secrets
import time
import urllib.parse
import urllib.request
from collections import defaultdict

from fastapi import Cookie, Depends, FastAPI, HTTPException, Request, Response
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import (
    Column, ForeignKey, Integer, MetaData, String, Table, Text,
    create_engine, delete, event, func, insert, select, update,
)
from sqlalchemy.exc import IntegrityError

SESSION_DAYS = 14
MAX_PROGRAMS = 100
ON_RENDER = bool(os.environ.get("RENDER"))

# Google sign-in turns on once all three of these are set.
GOOGLE_ID = os.environ.get("GOOGLE_CLIENT_ID", "").strip()
GOOGLE_SECRET = os.environ.get("GOOGLE_CLIENT_SECRET", "").strip()
SITE_URL = os.environ.get("SITE_URL", "").strip().rstrip("/")
GOOGLE_ON = bool(GOOGLE_ID and GOOGLE_SECRET and SITE_URL)
GOOGLE_RETURN = SITE_URL + "/api/google/callback"

# ---------- Database: Postgres on Render, a local SQLite file on your computer

url = os.environ.get("DATABASE_URL", "sqlite:///local.db")
if ON_RENDER and url.startswith("sqlite"):
    raise RuntimeError("Set DATABASE_URL to a Postgres database. Files on Render are erased on restart.")
for prefix in ("postgres://", "postgresql://"):
    if url.startswith(prefix):
        url = "postgresql+psycopg://" + url[len(prefix):]
        break
engine = create_engine(url, pool_pre_ping=True)

if engine.dialect.name == "sqlite":
    @event.listens_for(engine, "connect")
    def _foreign_keys(conn, _):
        conn.execute("PRAGMA foreign_keys=ON")

meta = MetaData()
users = Table(
    "users", meta,
    Column("id", Integer, primary_key=True),
    Column("name", String(80), nullable=False),
    Column("email", String(254), nullable=False, unique=True),
    Column("password_hash", String(200), nullable=False),  # empty for Google accounts
    Column("google_id", String(64), unique=True),
)
sessions = Table(
    "sessions", meta,
    Column("token_hash", String(64), primary_key=True),
    Column("user_id", ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True),
    Column("expires_at", Integer, nullable=False),
)
programs = Table(
    "programs", meta,
    Column("id", Integer, primary_key=True),
    Column("user_id", ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True),
    Column("title", String(80), nullable=False),
    Column("code", Text, nullable=False),
    Column("updated_at", Integer, nullable=False),
)
meta.create_all(engine)

# ---------- Passwords


def hash_password(password: str, salt: bytes | None = None) -> str:
    salt = salt or secrets.token_bytes(16)
    key = hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1)
    return f"{salt.hex()}${key.hex()}"


def check_password(password: str, stored: str) -> bool:
    if not stored:  # Google account: no password will ever match
        hash_password(password)
        return False
    salt = bytes.fromhex(stored.split("$")[0])
    return hmac.compare_digest(hash_password(password, salt), stored)


# Checked when an email is unknown, so both cases take the same time.
DUMMY_HASH = hash_password(secrets.token_hex(16))

# ---------- Slow down password guessing

WINDOW = 15 * 60
failures: dict[str, list[float]] = defaultdict(list)


def limit_keys(request: Request, email: str) -> list[tuple[str, int]]:
    forwarded = request.headers.get("x-forwarded-for", "")
    ip = forwarded.split(",")[0].strip() or (request.client.host if request.client else "")
    return [(f"{email}|{ip}", 8), (email, 50)]


def check_limit(keys):
    now = time.time()
    if len(failures) > 10_000:
        for key in [k for k, v in failures.items() if not v or now - v[-1] > WINDOW]:
            del failures[key]
    for key, allowed in keys:
        recent = [t for t in failures.get(key, []) if now - t < WINDOW]
        if len(recent) >= allowed:
            raise HTTPException(429, "Too many wrong passwords. Wait 15 minutes, then try again.")


# ---------- Request shapes


class Login(BaseModel):
    email: str = Field(max_length=254)
    password: str = Field(max_length=200)

    @field_validator("email")
    @classmethod
    def clean_email(cls, value):
        value = value.strip().lower()
        name, at, domain = value.partition("@")
        if not (name and at and "." in domain.strip(".")) or " " in value:
            raise ValueError("Enter a valid email address.")
        return value


class Signup(Login):
    name: str = Field(max_length=80)

    @field_validator("name")
    @classmethod
    def clean_name(cls, value):
        if not value.strip():
            raise ValueError("Enter your name.")
        return value.strip()

    @field_validator("password")
    @classmethod
    def long_enough(cls, value):
        if len(value) < 8:
            raise ValueError("Use at least 8 characters for your password.")
        return value


class Program(BaseModel):
    title: str = Field(min_length=1, max_length=80)
    code: str = Field(max_length=100_000)

    @field_validator("title", "code")
    @classmethod
    def no_null_bytes(cls, value):
        return value.replace("\x00", "")


# ---------- App

app = FastAPI(title="Python compiler API", docs_url=None, redoc_url=None, openapi_url=None)


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def start_session(conn, response: Response, user_id: int):
    token = secrets.token_urlsafe(32)
    now = int(time.time())
    conn.execute(delete(sessions).where(sessions.c.expires_at < now))
    conn.execute(insert(sessions).values(
        token_hash=token_hash(token), user_id=user_id, expires_at=now + SESSION_DAYS * 86400))
    response.set_cookie("session", token, max_age=SESSION_DAYS * 86400,
                        httponly=True, secure=ON_RENDER, samesite="lax", path="/")


def current_user(session: str | None = Cookie(default=None)):
    if session:
        with engine.connect() as conn:
            row = conn.execute(
                select(users.c.id, users.c.name, users.c.email)
                .join(sessions, sessions.c.user_id == users.c.id)
                .where(sessions.c.token_hash == token_hash(session),
                       sessions.c.expires_at > int(time.time()))
            ).mappings().first()
        if row:
            return dict(row)
    raise HTTPException(401, "Log in to continue.")


@app.middleware("http")
async def no_caching(request, call_next):
    response = await call_next(request)
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response


if ON_RENDER:  # On your own computer, dev.py shows the website here instead.
    @app.get("/")
    def home():
        return {"message": "The Play With Python login server is running.", "website": SITE_URL or "Not connected yet"}


@app.get("/api/health")
def health():
    return {"ok": True}


@app.post("/api/signup", status_code=201)
def signup(body: Signup, response: Response):
    try:
        with engine.begin() as conn:
            user_id = conn.execute(insert(users).values(
                name=body.name, email=body.email, password_hash=hash_password(body.password)
            )).inserted_primary_key[0]
            start_session(conn, response, user_id)
    except IntegrityError:
        raise HTTPException(409, "That email already has an account. Log in instead.")
    return {"id": user_id, "name": body.name, "email": body.email}


@app.post("/api/login")
def login(body: Login, request: Request, response: Response):
    keys = limit_keys(request, body.email)
    check_limit(keys)
    with engine.begin() as conn:
        user = conn.execute(select(users).where(users.c.email == body.email)).mappings().first()
        ok = check_password(body.password, user["password_hash"] if user else DUMMY_HASH)
        if not (user and ok):
            for key, _ in keys:
                failures[key] = [t for t in failures[key] if time.time() - t < WINDOW] + [time.time()]
            raise HTTPException(401, "Email or password is incorrect. If you joined with Google, use Continue with Google.")
        failures.pop(keys[0][0], None)
        start_session(conn, response, user["id"])
    return {"id": user["id"], "name": user["name"], "email": user["email"]}


# ---------- Continue with Google


@app.get("/api/config")
def config():
    return {"google": GOOGLE_ON}


@app.get("/api/google/start")
def google_start():
    if not GOOGLE_ON:
        return RedirectResponse("/?login=google-off", 303)
    state = secrets.token_urlsafe(24)
    query = urllib.parse.urlencode({
        "client_id": GOOGLE_ID, "redirect_uri": GOOGLE_RETURN, "response_type": "code",
        "scope": "openid email profile", "state": state, "prompt": "select_account",
    })
    response = RedirectResponse("https://accounts.google.com/o/oauth2/v2/auth?" + query, 303)
    response.set_cookie("google_state", state, max_age=600, httponly=True,
                        secure=ON_RENDER, samesite="lax", path="/api/google")
    return response


def google_profile(code: str) -> dict:
    """Trade Google's one-time code for the person's verified profile."""
    body = urllib.parse.urlencode({
        "code": code, "client_id": GOOGLE_ID, "client_secret": GOOGLE_SECRET,
        "redirect_uri": GOOGLE_RETURN, "grant_type": "authorization_code",
    }).encode()
    with urllib.request.urlopen("https://oauth2.googleapis.com/token", body, timeout=15) as reply:
        id_token = json.load(reply)["id_token"]
    # This token came straight from Google over HTTPS, so its signature needs no extra check.
    payload = id_token.split(".")[1]
    return json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))


@app.get("/api/google/callback")
def google_callback(code: str = "", state: str = "", error: str = "",
                    google_state: str | None = Cookie(default=None)):
    def back(reason=""):
        reply = RedirectResponse("/" + (f"?login={reason}" if reason else ""), 303)
        reply.delete_cookie("google_state", path="/api/google")
        return reply

    if not GOOGLE_ON:
        return back("google-off")
    if error:
        return back("google-cancelled")
    if not (code and state and google_state and hmac.compare_digest(state.encode(), google_state.encode())):
        return back("google-failed")
    try:
        profile = google_profile(code)
    except Exception as problem:
        logging.getLogger("uvicorn.error").warning("Google sign-in failed: %r", problem)
        return back("google-failed")
    if (profile.get("aud") != GOOGLE_ID
            or profile.get("iss") not in ("https://accounts.google.com", "accounts.google.com")
            or profile.get("exp", 0) < time.time()
            or profile.get("email_verified") is not True):
        return back("google-failed")

    google_id, email = profile["sub"], profile["email"].strip().lower()
    response = back()
    try:
        with engine.begin() as conn:
            user = conn.execute(select(users).where(users.c.google_id == google_id)).mappings().first()
            if user:
                user_id = user["id"]
            else:
                same_email = conn.execute(select(users).where(users.c.email == email)).mappings().first()
                if same_email and same_email["google_id"]:
                    return back("google-failed")
                if same_email:
                    # Google proved who owns this email. The old password never did,
                    # so drop it and any open sessions in case somebody else set it.
                    user_id = same_email["id"]
                    conn.execute(update(users).where(users.c.id == user_id)
                                 .values(google_id=google_id, password_hash=""))
                    conn.execute(delete(sessions).where(sessions.c.user_id == user_id))
                else:
                    name = (profile.get("name") or email.split("@")[0])[:80]
                    user_id = conn.execute(insert(users).values(
                        name=name, email=email, password_hash="", google_id=google_id
                    )).inserted_primary_key[0]
            start_session(conn, response, user_id)
    except IntegrityError:
        return back("google-failed")
    return response


@app.post("/api/logout")
def logout(response: Response, session: str | None = Cookie(default=None)):
    if session:
        with engine.begin() as conn:
            conn.execute(delete(sessions).where(sessions.c.token_hash == token_hash(session)))
    response.delete_cookie("session", path="/")
    return {"ok": True}


@app.get("/api/me")
def me(user=Depends(current_user)):
    return user


@app.get("/api/programs")
def list_programs(user=Depends(current_user)):
    with engine.connect() as conn:
        rows = conn.execute(
            select(programs.c.id, programs.c.title, programs.c.updated_at)
            .where(programs.c.user_id == user["id"])
            .order_by(programs.c.updated_at.desc(), programs.c.id.desc())
        ).mappings().all()
    return [dict(r) for r in rows]


@app.post("/api/programs", status_code=201)
def create_program(body: Program, user=Depends(current_user)):
    with engine.begin() as conn:
        count = conn.scalar(select(func.count()).select_from(programs).where(programs.c.user_id == user["id"]))
        if count >= MAX_PROGRAMS:
            raise HTTPException(409, f"You have {MAX_PROGRAMS} saved programs. Delete one to save another.")
        now = int(time.time())
        program_id = conn.execute(insert(programs).values(
            user_id=user["id"], title=body.title, code=body.code, updated_at=now
        )).inserted_primary_key[0]
    return {"id": program_id, "title": body.title, "updated_at": now}


# Every query below also checks user_id, so people only ever reach their own programs.

@app.get("/api/programs/{program_id}")
def get_program(program_id: int, user=Depends(current_user)):
    with engine.connect() as conn:
        row = conn.execute(select(programs.c.id, programs.c.title, programs.c.code).where(
            programs.c.id == program_id, programs.c.user_id == user["id"])).mappings().first()
    if not row:
        raise HTTPException(404, "That program no longer exists.")
    return dict(row)


@app.put("/api/programs/{program_id}")
def save_program(program_id: int, body: Program, user=Depends(current_user)):
    now = int(time.time())
    with engine.begin() as conn:
        result = conn.execute(update(programs).where(
            programs.c.id == program_id, programs.c.user_id == user["id"]
        ).values(title=body.title, code=body.code, updated_at=now))
    if not result.rowcount:
        raise HTTPException(404, "That program no longer exists.")
    return {"id": program_id, "title": body.title, "updated_at": now}


@app.delete("/api/programs/{program_id}")
def delete_program(program_id: int, user=Depends(current_user)):
    with engine.begin() as conn:
        conn.execute(delete(programs).where(
            programs.c.id == program_id, programs.c.user_id == user["id"]))
    return {"ok": True}
