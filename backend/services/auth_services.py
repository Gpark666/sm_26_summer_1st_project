import base64
import hashlib
import hmac
import logging
import os
import secrets
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.db.models import AuthSession, User
from backend.units.error_handler import InvalidCredentialsException, InvalidTokenException

PASSWORD_HASH_ITERATIONS = 600_000
PASSWORD_HASH_SCHEME = "pbkdf2_sha256"
logger = logging.getLogger(__name__)


def _hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt,
        PASSWORD_HASH_ITERATIONS,
    )
    encoded_salt = base64.urlsafe_b64encode(salt).decode("ascii")
    encoded_digest = base64.urlsafe_b64encode(digest).decode("ascii")
    return f"{PASSWORD_HASH_SCHEME}${PASSWORD_HASH_ITERATIONS}${encoded_salt}${encoded_digest}"


def _verify_password(password: str, password_hash: str) -> bool:
    try:
        scheme, iterations_value, encoded_salt, encoded_digest = password_hash.split("$")
        iterations = int(iterations_value)
        if scheme != PASSWORD_HASH_SCHEME or iterations != PASSWORD_HASH_ITERATIONS:
            return False
        salt = base64.urlsafe_b64decode(encoded_salt.encode("ascii"))
        expected_digest = base64.urlsafe_b64decode(encoded_digest.encode("ascii"))
    except (ValueError, UnicodeEncodeError):
        return False

    actual_digest = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt,
        iterations,
    )
    return hmac.compare_digest(actual_digest, expected_digest)


def has_users(db: Session) -> bool:
    return db.scalar(select(User.id).limit(1)) is not None


def create_initial_user(db: Session, username: str, password: str) -> None:
    db.add(User(username=username, password_hash=_hash_password(password)))
    db.commit()


def initialize_bootstrap_user(db: Session) -> None:
    if has_users(db):
        return

    username = os.getenv("AUTH_USERNAME")
    password = os.getenv("AUTH_PASSWORD")
    if not username or not password:
        raise RuntimeError(
            "사용자 테이블을 초기화하려면 AUTH_USERNAME과 AUTH_PASSWORD가 필요합니다."
        )

    create_initial_user(db, username, password)
    logger.info("초기 사용자 계정이 데이터베이스에 등록되었습니다: username=%s", username)


def authenticate_user(db: Session, username: str, password: str) -> User:
    user = db.scalar(select(User).where(User.username == username))
    if user is None or not user.is_active or not _verify_password(password, user.password_hash):
        logger.warning("로그인 실패: username=%s, 사유=자격 증명 불일치", username)
        raise InvalidCredentialsException()

    logger.info("로그인 성공: username=%s", username)
    return user


def create_session_token(db: Session, user: User) -> str:
    token = secrets.token_urlsafe(32)
    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    db.add(AuthSession(user_id=user.id, token_hash=token_hash))
    db.commit()
    logger.info("로그인 세션 발급 완료: username=%s", user.username)
    return token


def verify_session_token(db: Session, token: str) -> str:
    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    auth_session = db.scalar(
        select(AuthSession).where(
            AuthSession.token_hash == token_hash,
            AuthSession.revoked_at.is_(None),
        )
    )
    if auth_session is None:
        logger.warning("세션 검증 실패")
        raise InvalidTokenException()

    user = db.get(User, auth_session.user_id)
    if user is None or not user.is_active:
        logger.warning("세션 검증 실패: 사용자 비활성 또는 누락")
        raise InvalidTokenException()

    logger.debug("세션 검증 성공: username=%s", user.username)
    return user.username


def revoke_session_token(db: Session, token: str) -> None:
    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    auth_session = db.scalar(
        select(AuthSession).where(
            AuthSession.token_hash == token_hash,
            AuthSession.revoked_at.is_(None),
        )
    )
    if auth_session is None:
        raise InvalidTokenException()

    auth_session.revoked_at = datetime.now(timezone.utc)
    db.commit()
    logger.info("로그인 세션 로그아웃 처리 완료")
