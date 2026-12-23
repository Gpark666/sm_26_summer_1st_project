import unittest

from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from backend.db.database import Base
from backend.db.models import AuthSession, User
from backend.services.auth_services import (
    _hash_password,
    authenticate_user,
    create_session_token,
    revoke_session_token,
    verify_session_token,
)
from backend.units.error_handler import InvalidCredentialsException, InvalidTokenException


class AuthServiceTests(unittest.TestCase):
    def setUp(self) -> None:
        self.engine = create_engine("sqlite://")
        Base.metadata.create_all(self.engine)
        self.db = Session(self.engine)
        self.user = User(
            username="demo",
            password_hash=_hash_password("correct-password"),
        )
        self.db.add(self.user)
        self.db.commit()

    def tearDown(self) -> None:
        self.db.close()
        self.engine.dispose()

    def test_session_token_stays_valid_until_logout(self) -> None:
        token = create_session_token(self.db, self.user)
        stored_session = self.db.scalar(select(AuthSession))

        self.assertIsNotNone(stored_session)
        self.assertNotEqual(stored_session.token_hash, token)
        self.assertEqual(verify_session_token(self.db, token), "demo")

        revoke_session_token(self.db, token)
        with self.assertRaises(InvalidTokenException):
            verify_session_token(self.db, token)

    def test_login_checks_database_password_hash(self) -> None:
        self.assertEqual(
            authenticate_user(self.db, "demo", "correct-password").username,
            "demo",
        )
        with self.assertRaises(InvalidCredentialsException):
            authenticate_user(self.db, "demo", "wrong-password")


if __name__ == "__main__":
    unittest.main()
