"""Customer feedback: stored in SQLite, emailed to the team via Resend (https://resend.com)."""
from __future__ import annotations

import html
import logging
from typing import Literal

import requests
from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field

from ..app_db import db
from ..config import settings
from .auth import Throttle, admin_user, client_ip, optional_user

log = logging.getLogger(__name__)
router = APIRouter(prefix="/api", tags=["feedback"])
feedback_throttle = Throttle(limit=5, window_s=600)
RESEND_URL = "https://api.resend.com/emails"


class FeedbackIn(BaseModel):
    message: str = Field(..., min_length=5, max_length=5000)
    category: Literal["bug", "idea", "data", "praise", "other"] = "other"
    rating: int | None = Field(None, ge=1, le=5)
    name: str | None = Field(None, max_length=80)
    email: str | None = Field(None, max_length=254)
    page: str | None = Field(None, max_length=300)
    website: str | None = Field(None, description="honeypot - must be empty")


def email_configured() -> bool:
    return bool(settings.resend_api_key and settings.feedback_to_email)


def _send_email(fb: dict) -> tuple[bool, str | None, str | None]:
    """Returns (sent, resend_email_id, error)."""
    if not email_configured():
        return False, None, "Resend not configured (set RESEND_API_KEY and FEEDBACK_TO_EMAIL)"
    e = {k: html.escape(str(v)) if v is not None else "-" for k, v in fb.items()}
    stars = "★" * (fb.get("rating") or 0) + "☆" * (5 - (fb.get("rating") or 0)) if fb.get("rating") else "-"
    body_html = f"""
      <div style="font-family:system-ui,sans-serif;max-width:560px">
        <h2 style="color:#6d4ee6;margin:0 0 8px">New FLYDemand feedback</h2>
        <p style="margin:0 0 16px;color:#555">Category: <b>{e['category']}</b> · Rating: {stars}</p>
        <div style="white-space:pre-wrap;padding:12px 16px;border-left:3px solid #b8841a;background:#f7f5fb">{e['message']}</div>
        <table style="margin-top:16px;color:#555;font-size:13px">
          <tr><td>From</td><td><b>{e['name']}</b> &lt;{e['email']}&gt;</td></tr>
          <tr><td>Account</td><td>{e['account']}</td></tr>
          <tr><td>Page</td><td>{e['page']}</td></tr>
        </table>
      </div>"""
    payload = {
        "from": settings.feedback_from_email,
        "to": [a.strip() for a in settings.feedback_to_email.split(",") if a.strip()],
        "subject": f"[FLYDemand] {fb['category'].title()} feedback" + (f" from {fb['name']}" if fb.get("name") else ""),
        "html": body_html,
        "text": f"{fb['category']} | rating {fb.get('rating')}\n\n{fb['message']}\n\nFrom: {fb.get('name')} <{fb.get('email')}>",
    }
    if fb.get("email"):
        payload["reply_to"] = fb["email"]
    try:
        r = requests.post(RESEND_URL, json=payload, timeout=10,
                          headers={"Authorization": f"Bearer {settings.resend_api_key}"})
        if r.status_code >= 300:
            return False, None, f"Resend HTTP {r.status_code}: {r.text[:200]}"
        return True, r.json().get("id"), None
    except requests.RequestException as ex:
        return False, None, f"Resend request failed: {type(ex).__name__}"


@router.post("/feedback", status_code=201)
def submit_feedback(body: FeedbackIn, request: Request, user: dict | None = Depends(optional_user)):
    if body.website:  # bots fill hidden fields; pretend success
        return {"ok": True, "emailed": False}
    ip = client_ip(request)
    feedback_throttle.check(ip)
    feedback_throttle.hit(ip)
    name = (body.name or (user or {}).get("name") or "").strip() or None
    email = (body.email or (user or {}).get("email") or "").strip() or None
    fb = {"category": body.category, "rating": body.rating, "message": body.message.strip(), "name": name,
          "email": email, "page": body.page, "account": f"#{user['id']}" if user else "guest"}
    sent, email_id, err = _send_email(fb)
    if err:
        log.warning("feedback email not sent: %s", err)
    with db() as con:
        con.execute("""INSERT INTO feedback (user_id, name, email, category, rating, message, page, emailed,
                       email_id, email_error) VALUES (?,?,?,?,?,?,?,?,?,?)""",
                    [user["id"] if user else None, name, email, body.category, body.rating, fb["message"],
                     body.page, int(sent), email_id, err])
    return {"ok": True, "emailed": sent}


@router.get("/feedback")
def list_feedback(_: dict = Depends(admin_user), limit: int = 100):
    with db() as con:
        rows = con.execute("SELECT * FROM feedback ORDER BY id DESC LIMIT ?", [min(limit, 500)]).fetchall()
    return {"email_configured": email_configured(), "items": [dict(r) for r in rows]}
