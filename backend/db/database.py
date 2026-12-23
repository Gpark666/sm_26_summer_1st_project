import os
from collections.abc import Generator
from functools import lru_cache

from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import DeclarativeBase, Session


class Base(DeclarativeBase):
    pass


@lru_cache(maxsize=1)
def get_engine() -> Engine:
    database_url = os.getenv("DATABASE_URL")
    if not database_url:
        raise RuntimeError("DATABASE_URL 환경 변수가 필요합니다.")
    return create_engine(database_url, pool_pre_ping=True)


def create_db_session() -> Session:
    return Session(get_engine(), autoflush=False, expire_on_commit=False)


def get_db() -> Generator[Session, None, None]:
    with create_db_session() as db:
        yield db


def initialize_database() -> None:
    import backend.db.models

    Base.metadata.create_all(bind=get_engine())
