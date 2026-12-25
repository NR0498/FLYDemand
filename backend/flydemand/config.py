"""Central configuration, read from environment / .env file."""
from __future__ import annotations

import os
import shutil
import tempfile
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv

ROOT_DIR = Path(__file__).resolve().parents[2]
load_dotenv(ROOT_DIR / ".env")

# Free / free-tier LLM providers that expose an OpenAI-compatible API.
LLM_PROVIDERS: dict[str, dict[str, str]] = {
    "groq": {
        "base_url": "https://api.groq.com/openai/v1",
        "model": "llama-3.3-70b-versatile",
        "key_env": "GROQ_API_KEY",
    },
    "gemini": {
        "base_url": "https://generativelanguage.googleapis.com/v1beta/openai/",
        # "-latest" aliases survive model retirements; free-tier models are often
        # overloaded (503), so we fall back down the chain automatically.
        "model": "gemini-flash-latest",
        "fallbacks": "gemini-flash-lite-latest,gemini-3.5-flash",
        "reasoning_effort": "low",  # keep "thinking" from eating the answer budget
        "key_env": "GEMINI_API_KEY",
    },
    "openrouter": {
        "base_url": "https://openrouter.ai/api/v1",
        "model": "meta-llama/llama-3.3-70b-instruct:free",
        "key_env": "OPENROUTER_API_KEY",
    },
    "ollama": {  # fully local, no key needed
        "base_url": "http://localhost:11434/v1",
        "model": "llama3.1",
        "key_env": "",
    },
}


def _int(name: str, default: int) -> int:
    try:
        return int(os.environ.get(name, default))
    except ValueError:
        return default


@dataclass(frozen=True)
class Settings:
    data_dir: Path = field(default_factory=lambda: Path(os.environ.get("FLY_DATA_DIR", ROOT_DIR / "data")))
    # Simulation scale
    sim_routes: int = field(default_factory=lambda: _int("FLY_SIM_ROUTES", 400))
    sim_days: int = field(default_factory=lambda: _int("FLY_SIM_DAYS", 180))
    sim_seed: int = field(default_factory=lambda: _int("FLY_SIM_SEED", 42))
    raw_max_age_days: int = field(default_factory=lambda: _int("FLY_RAW_MAX_AGE_DAYS", 30))
    # LLM
    llm_provider: str = field(default_factory=lambda: os.environ.get("LLM_PROVIDER", "groq").lower())
    llm_model_override: str = field(default_factory=lambda: os.environ.get("LLM_MODEL", ""))
    insights_ttl_hours: int = field(default_factory=lambda: _int("FLY_INSIGHTS_TTL_HOURS", 12))
    cors_origins: str = field(default_factory=lambda: os.environ.get("FLY_CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"))
    # Auth
    jwt_secret_env: str = field(default_factory=lambda: os.environ.get("FLY_JWT_SECRET", ""))
    token_ttl_hours: int = field(default_factory=lambda: _int("FLY_TOKEN_TTL_HOURS", 24 * 7))
    # Feedback email via Resend (https://resend.com)
    resend_api_key: str = field(default_factory=lambda: os.environ.get("RESEND_API_KEY", ""))
    feedback_to_email: str = field(default_factory=lambda: os.environ.get("FEEDBACK_TO_EMAIL", ""))
    feedback_from_email: str = field(default_factory=lambda: os.environ.get(
        "FEEDBACK_FROM_EMAIL", "FLYDemand Feedback <onboarding@resend.dev>"))
    # Live flights (OpenSky Network). Credentials optional: anonymous ~100 global
    # snapshots/day, a free account ~1000/day. Refresh interval adapts to which applies.
    opensky_client_id: str = field(default_factory=lambda: os.environ.get("OPENSKY_CLIENT_ID", ""))
    opensky_client_secret: str = field(default_factory=lambda: os.environ.get("OPENSKY_CLIENT_SECRET", ""))

    @property
    def writable_data_dir(self) -> Path:
        """Writable state directory (SQLite, live cache). Uses /tmp on read-only serverless hosts."""
        override = os.environ.get("FLY_WRITABLE_DIR")
        if override:
            return Path(override)
        if os.environ.get("VERCEL"):
            return Path(tempfile.gettempdir()) / "flydemand"
        return self.data_dir

    def seed_writable(self, rel_path: str) -> Path:
        """Return writable path for `rel_path`, seeding from bundled read-only `data_dir` if present."""
        dst = self.writable_data_dir / rel_path
        dst.parent.mkdir(parents=True, exist_ok=True)
        if self.writable_data_dir != self.data_dir and not dst.exists():
            src = self.data_dir / rel_path
            if src.exists():
                try:
                    shutil.copy2(src, dst)
                except OSError:
                    pass
        return dst

    @property
    def app_db_path(self) -> Path:
        return self.seed_writable("app.sqlite")

    @property
    def jwt_secret(self) -> str:
        """FLY_JWT_SECRET if set, else a random secret generated once and kept in writable data dir."""
        if self.jwt_secret_env:
            return self.jwt_secret_env
        import secrets
        bundled = self.data_dir / ".jwt_secret"
        if bundled.exists():
            return bundled.read_text().strip()
        p = self.writable_data_dir / ".jwt_secret"
        if not p.exists():
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text(secrets.token_urlsafe(48))
        return p.read_text().strip()

    @property
    def opensky_refresh_s(self) -> int:
        return _int("OPENSKY_REFRESH_S", 90 if self.opensky_client_id else 900)

    @property
    def raw_dir(self) -> Path:
        return self.data_dir / "raw"

    @property
    def warehouse_pointer(self) -> Path:
        return self.data_dir / "CURRENT"

    @property
    def warehouse_path(self) -> Path:
        """The live warehouse. Each pipeline run writes a new versioned file and flips the
        CURRENT pointer, so readers in other processes never block (or see) a rebuild."""
        try:
            name = self.warehouse_pointer.read_text().strip()
            if name:
                return self.data_dir / name
        except FileNotFoundError:
            pass
        return self.data_dir / "warehouse.duckdb"

    @property
    def llm(self) -> dict[str, str]:
        cfg = dict(LLM_PROVIDERS.get(self.llm_provider, LLM_PROVIDERS["groq"]))
        if self.llm_model_override:
            cfg["model"] = self.llm_model_override
        cfg["api_key"] = os.environ.get(cfg["key_env"], "") if cfg["key_env"] else "ollama"
        cfg["base_url"] = os.environ.get("LLM_BASE_URL", cfg["base_url"])
        fb = os.environ.get("LLM_FALLBACK_MODELS", cfg.get("fallbacks", ""))
        chain = [cfg["model"]] + [m.strip() for m in fb.split(",") if m.strip()]
        cfg["models"] = list(dict.fromkeys(chain))  # de-dupe, keep order
        return cfg

    @property
    def llm_enabled(self) -> bool:
        return bool(self.llm["api_key"])


settings = Settings()
