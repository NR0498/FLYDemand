"""Customer accounts: register / login (JWT bearer tokens), profile, watchlist."""
from __future__ import annotations

import threading
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone

import bcrypt
import jwt
from email_validator import EmailNotValidError, validate_email
from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, Field, field_validator

from ..app_db import db
from ..config import settings

router = APIRouter(prefix="/api", tags=["auth"])
_bearer = HTTPBearer(auto_error=False)
ALGO = "HS256"


# --------------------------------------------------------------------------- throttling
class Throttle:
    """Sliding-window limiter (in-memory; fine for a single API process)."""

    def __init__(self, limit: int, window_s: int):
        self.limit, self.window = limit, window_s
        self.hits: dict[str, deque] = defaultdict(deque)
        self.lock = threading.Lock()

    def check(self, key: str) -> None:
        now = time.time()
        with self.lock:
            q = self.hits[key]
            while q and q[0] < now - self.window:
                q.popleft()
            if len(q) >= self.limit:
                retry = int(q[0] + self.window - now) + 1
                raise HTTPException(429, f"Too many attempts. Try again in {retry}s.",
                                    headers={"Retry-After": str(retry)})

    def hit(self, key: str) -> None:
        with self.lock:
            self.hits[key].append(time.time())

    def reset(self, key: str) -> None:
        with self.lock:
            self.hits.pop(key, None)


login_throttle = Throttle(limit=5, window_s=600)      # 5 failed logins / 10 min per email+ip
register_throttle = Throttle(limit=5, window_s=3600)  # 5 signups / hour per ip


def client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


# --------------------------------------------------------------------------- helpers
def _hash(pw: str) -> str:
    return bcrypt.hashpw(pw.encode()[:72], bcrypt.gensalt(rounds=12)).decode()


def _verify(pw: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(pw.encode()[:72], hashed.encode())
    except ValueError:
        return False


# A real hash to compare against when the email doesn't exist, so response time
# doesn't reveal which emails have accounts.
_DUMMY_HASH = _hash("dummy-password-for-timing")


def _token(user: dict) -> str:
    now = datetime.now(timezone.utc)
    return jwt.encode({"sub": str(user["id"]), "ver": user["token_version"], "iat": now,
                       "exp": now + timedelta(hours=settings.token_ttl_hours)}, settings.jwt_secret, ALGO)


def _public(u) -> dict:
    return {"id": u["id"], "email": u["email"], "name": u["name"], "is_admin": bool(u["is_admin"]),
            "created_at": u["created_at"]}


def _norm_email(email: str) -> str:
    try:
        return validate_email(email, check_deliverability=False).normalized.lower()
    except EmailNotValidError as e:
        raise HTTPException(422, f"Invalid email: {e}")


# --------------------------------------------------------------------------- dependencies
def optional_user(creds: HTTPAuthorizationCredentials | None = Depends(_bearer)) -> dict | None:
    if not creds:
        return None
    try:
        payload = jwt.decode(creds.credentials, settings.jwt_secret, algorithms=[ALGO])
    except jwt.ExpiredSignatureError:
        raise HTTPException(401, "Session expired - please sign in again")
    except jwt.InvalidTokenError:
        raise HTTPException(401, "Invalid token")
    with db() as con:
        u = con.execute("SELECT * FROM users WHERE id = ?", [int(payload["sub"])]).fetchone()
    if not u or u["token_version"] != payload.get("ver"):
        raise HTTPException(401, "Session no longer valid - please sign in again")
    return dict(u)


def current_user(user: dict | None = Depends(optional_user)) -> dict:
    if not user:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Sign in required",
                            headers={"WWW-Authenticate": "Bearer"})
    return user


def admin_user(user: dict = Depends(current_user)) -> dict:
    if not user["is_admin"]:
        raise HTTPException(403, "Admin only")
    return user


# --------------------------------------------------------------------------- schemas
class RegisterIn(BaseModel):
    name: str = Field(..., min_length=1, max_length=80)
    email: str = Field(..., max_length=254)
    password: str = Field(..., min_length=8, max_length=128)

    @field_validator("password")
    @classmethod
    def strong_enough(cls, v: str) -> str:
        if v.isdigit() or v.isalpha() or len(set(v)) < 4:
            raise ValueError("Use at least 8 characters mixing letters and numbers or symbols")
        return v


class LoginIn(BaseModel):
    email: str = Field(..., max_length=254)
    password: str = Field(..., max_length=128)


class ProfileIn(BaseModel):
    name: str = Field(..., min_length=1, max_length=80)


class PasswordIn(BaseModel):
    current_password: str = Field(..., max_length=128)
    new_password: str = Field(..., min_length=8, max_length=128)


class WatchIn(BaseModel):
    route: str = Field(..., pattern=r"^[A-Za-z]{3}-[A-Za-z]{3}$")


# --------------------------------------------------------------------------- endpoints
@router.post("/auth/register", status_code=201)
def register(body: RegisterIn, request: Request):
    ip = client_ip(request)
    register_throttle.check(ip)
    email = _norm_email(body.email)
    with db() as con:
        if con.execute("SELECT 1 FROM users WHERE email = ?", [email]).fetchone():
            raise HTTPException(409, "An account with this email already exists")
        first = con.execute("SELECT count(*) FROM users").fetchone()[0] == 0
        cur = con.execute("INSERT INTO users (email, name, password_hash, is_admin) VALUES (?,?,?,?)",
                          [email, body.name.strip(), _hash(body.password), int(first)])
        u = con.execute("SELECT * FROM users WHERE id = ?", [cur.lastrowid]).fetchone()
    register_throttle.hit(ip)
    return {"token": _token(u), "user": _public(u)}


@router.post("/auth/login")
def login(body: LoginIn, request: Request):
    key = f"{body.email.lower().strip()}|{client_ip(request)}"
    login_throttle.check(key)
    with db() as con:
        u = con.execute("SELECT * FROM users WHERE email = ?", [body.email.strip().lower()]).fetchone()
        # always run one bcrypt check so unknown emails take as long as wrong passwords
        ok = _verify(body.password, u["password_hash"]) if u else (_verify(body.password, _DUMMY_HASH) and False)
        if not ok:
            login_throttle.hit(key)
            raise HTTPException(401, "Incorrect email or password")
        con.execute("UPDATE users SET last_login_at = datetime('now') WHERE id = ?", [u["id"]])
    login_throttle.reset(key)
    return {"token": _token(u), "user": _public(u)}


@router.get("/auth/me")
def me(user: dict = Depends(current_user)):
    return _public(user)


@router.patch("/auth/me")
def update_me(body: ProfileIn, user: dict = Depends(current_user)):
    with db() as con:
        con.execute("UPDATE users SET name = ? WHERE id = ?", [body.name.strip(), user["id"]])
        u = con.execute("SELECT * FROM users WHERE id = ?", [user["id"]]).fetchone()
    return _public(u)


@router.post("/auth/change-password")
def change_password(body: PasswordIn, user: dict = Depends(current_user)):
    if not _verify(body.current_password, user["password_hash"]):
        raise HTTPException(400, "Current password is incorrect")
    RegisterIn(name="x", email="x@example.com", password=body.new_password)  # same strength rule
    with db() as con:
        con.execute("UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?",
                    [_hash(body.new_password), user["id"]])
        u = con.execute("SELECT * FROM users WHERE id = ?", [user["id"]]).fetchone()
    return {"token": _token(u), "user": _public(u)}  # old sessions are now invalid


@router.get("/me/watchlist", tags=["auth"])
def get_watchlist(user: dict = Depends(current_user)):
    with db() as con:
        rows = con.execute("SELECT route, created_at FROM watchlist WHERE user_id = ? ORDER BY created_at DESC",
                           [user["id"]]).fetchall()
    return [dict(r) for r in rows]


@router.post("/me/watchlist", status_code=201, tags=["auth"])
def add_watch(body: WatchIn, user: dict = Depends(current_user)):
    with db() as con:
        n = con.execute("SELECT count(*) FROM watchlist WHERE user_id = ?", [user["id"]]).fetchone()[0]
        if n >= 50:
            raise HTTPException(400, "Watchlist is limited to 50 routes")
        con.execute("INSERT OR IGNORE INTO watchlist (user_id, route) VALUES (?, ?)", [user["id"], body.route.upper()])
    return {"route": body.route.upper()}


@router.delete("/me/watchlist/{route}", tags=["auth"])
def remove_watch(route: str, user: dict = Depends(current_user)):
    with db() as con:
        con.execute("DELETE FROM watchlist WHERE user_id = ? AND route = ?", [user["id"], route.upper()])
    return {"removed": route.upper()}
