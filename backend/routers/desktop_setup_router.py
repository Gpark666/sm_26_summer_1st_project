"""One-time admin registration for the Electron child process only."""
import secrets
from threading import Lock

from fastapi import APIRouter, Depends, Header, HTTPException
from sqlalchemy.orm import Session

from backend.db.database import get_db
from backend.routers.auth_router import LoginRequest
from backend.services.auth_services import create_initial_user, has_users

ADMIN_USERNAME = "admin"
MIN_PASSWORD_LENGTH = 12
MAX_PASSWORD_LENGTH = 256


def create_setup_router(setup_key: str) -> APIRouter:
    router = APIRouter(prefix="/desktop", include_in_schema=False)
    lock = Lock()

    @router.post("/setup")
    def setup(
        request: LoginRequest,
        x_setup_key: str = Header(default=""),
        db: Session = Depends(get_db),
    ):
        nonlocal setup_key
        with lock:
            if not setup_key or not secrets.compare_digest(x_setup_key.encode(), setup_key.encode()):
                raise HTTPException(403)
            if (
                request.username != ADMIN_USERNAME
                or not request.password.strip()
                or not MIN_PASSWORD_LENGTH <= len(request.password) <= MAX_PASSWORD_LENGTH
            ):
                raise HTTPException(400)
            if has_users(db):
                raise HTTPException(409)
            create_initial_user(db, ADMIN_USERNAME, request.password)
            setup_key = ""
        return {"configured": True}

    return router
