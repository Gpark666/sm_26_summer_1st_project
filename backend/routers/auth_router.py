from fastapi import APIRouter, Depends
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from backend.db.database import get_db
from backend.services.auth_services import (
    authenticate_user,
    create_session_token,
    revoke_session_token,
    verify_session_token,
)
from backend.routers.auth_dependencies import bearer_scheme, extract_bearer_token, get_current_user

router = APIRouter(prefix="/auth", tags=["auth"])


class LoginRequest(BaseModel):
    username: str = Field(min_length=1)
    password: str = Field(min_length=1)


class TokenResponse(BaseModel):
    status: int = 200
    message: str = "인증이 완료되었습니다."
    access_token: str
    token_type: str = "bearer"


@router.post("/token", response_model=TokenResponse)
def issue_token(
    request: LoginRequest,
    db: Session = Depends(get_db),
) -> TokenResponse:
    user = authenticate_user(db, request.username, request.password)
    return TokenResponse(
        access_token=create_session_token(db, user),
    )


@router.get("/session")
def session(username: str = Depends(get_current_user)):
    return {"username": username}


@router.post("/logout")
def logout(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> dict[str, int | str]:
    token = extract_bearer_token(credentials)
    verify_session_token(db, token)
    revoke_session_token(db, token)
    return {"status": 200, "message": "로그아웃되었습니다."}
