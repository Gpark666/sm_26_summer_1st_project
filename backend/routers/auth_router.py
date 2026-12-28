from fastapi import APIRouter, Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from backend.units.error_handler import InvalidTokenException
from pydantic import BaseModel, Field

from backend.services.auth_services import (
    authenticate_user, verify_access_token, revoke_access_token,
    create_access_token,
    get_access_token_expire_seconds,
)

router = APIRouter(prefix="/auth", tags=["auth"])


class LoginRequest(BaseModel):
    username: str = Field(min_length=1)
    password: str = Field(min_length=1)


class TokenResponse(BaseModel):
    status: int = 200
    message: str = "인증이 완료되었습니다."
    access_token: str
    token_type: str = "bearer"
    expires_in: int


@router.post("/token", response_model=TokenResponse)
def issue_token(request: LoginRequest) -> TokenResponse:
    # 서비스에서 로그인 정보를 확인하고, 실패하면 공통 예외 응답을 반환합니다.
    subject = authenticate_user(request.username, request.password)
    return TokenResponse(
        access_token=create_access_token(subject),
        expires_in=get_access_token_expire_seconds(),
    )


def bearer_token(credentials: HTTPAuthorizationCredentials | None = Depends(HTTPBearer(auto_error=False))) -> str:
    if not credentials:
        raise InvalidTokenException()
    return credentials.credentials


def current_user(token: str = Depends(bearer_token)) -> str:
    return verify_access_token(token)


@router.get("/session")
def session(username: str = Depends(current_user)):
    return {"username": username}


@router.post("/logout", status_code=204)
def logout(token: str = Depends(bearer_token)):
    revoke_access_token(token)
