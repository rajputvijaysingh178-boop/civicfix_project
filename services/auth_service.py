import logging
from uuid import UUID

from sqlalchemy.orm import Session

from models.user import User
from schemas.auth import Token, UserCreate, UserLogin
from schemas.common import Message
from services.audit_service import record_audit
from supabase_client import get_supabase_client


logger = logging.getLogger(__name__)


class AuthServiceError(Exception):
    def __init__(self, message: str, status_code: int):
        self.message = message
        self.status_code = status_code
        super().__init__(message)


def register_user(data: UserCreate, db: Session) -> Message:
    supabase = get_supabase_client()

    try:
        response = supabase.auth.sign_up(
            {
                "email": data.email,
                "password": data.password,
            }
        )
    except Exception as exc:
        logger.exception("Supabase signup failed")
        raise AuthServiceError(
            "Registration failed. Check the email and password.",
            400,
        ) from exc

    if response.user is None:
        raise AuthServiceError(
            "Supabase did not create the account.",
            400,
        )

    profile = User(
        id=UUID(str(response.user.id)),
        name=data.name,
        email=data.email,
        role="resident",
        department_id=None,
    )

    try:
        db.add(profile)
        db.flush()
        record_audit(
            db,
            user_id=profile.id,
            action="user_registered",
            entity="user",
            entity_id=profile.id,
        )
        db.commit()
    except Exception as exc:
        db.rollback()
        logger.exception("Saving CivicFix profile failed")
        raise AuthServiceError(
            "The account was created, but its profile could not be saved.",
            500,
        ) from exc

    return Message(
        message="Account created. Check your email if confirmation is required."
    )


def login_user(data: UserLogin) -> Token:
    supabase = get_supabase_client()

    try:
        response = supabase.auth.sign_in_with_password(
            {
                "email": data.email,
                "password": data.password,
            }
        )
    except Exception as exc:
        raise AuthServiceError(
            "Email or password is incorrect.",
            401,
        ) from exc

    if response.session is None:
        raise AuthServiceError(
            "No login session was returned. Confirm your email, then try again.",
            401,
        )

    return Token(
        access_token=response.session.access_token,
        refresh_token=response.session.refresh_token,
        token_type="bearer",
    )


def refresh_user_session(refresh_token: str) -> Token:
    if not refresh_token:
        raise AuthServiceError("A refresh token is required.", 400)

    supabase = get_supabase_client()

    try:
        response = supabase.auth.refresh_session(refresh_token)
    except Exception as exc:
        raise AuthServiceError("The refresh token is invalid or expired.", 401) from exc

    if response.session is None:
        raise AuthServiceError("No session was returned for the refresh token.", 401)

    return Token(
        access_token=response.session.access_token,
        refresh_token=response.session.refresh_token,
        token_type="bearer",
    )


def get_user_profile(db: Session, current_user: User) -> User:
    profile = db.get(User, current_user.id)
    if profile is None or not profile.is_active:
        raise AuthServiceError("The user profile was not found or is inactive.", 404)
    return profile