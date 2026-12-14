from typing import Annotated

from fastapi import APIRouter, Cookie, Depends, HTTPException, Response, status
from loguru import logger
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.security import create_access_token, get_token_subject, hash_password, verify_password
from app.db.session import get_db
from app.models.user import User
from app.schemas.auth import AuthMessage, UserCredentials, UserRead

router = APIRouter(prefix="/api/auth", tags=["auth"])


async def get_current_user(
    db: Annotated[AsyncSession, Depends(get_db)],
    access_token: Annotated[str | None, Cookie(alias=settings.ACCESS_COOKIE_NAME)] = None,
) -> User:
    if access_token is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Not authenticated")

    login = get_token_subject(access_token)
    if login is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid authentication token")

    stmt = select(User).where(User.login == login)
    user = (await db.execute(stmt)).scalar_one_or_none()
    if user is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found")

    return user


async def get_current_admin(current_user: Annotated[User, Depends(get_current_user)]) -> User:
    if current_user.is_admin != 1:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin privileges required")
    return current_user


CurrentUser = Annotated[User, Depends(get_current_user)]
CurrentAdmin = Annotated[User, Depends(get_current_admin)]
DbSession = Annotated[AsyncSession, Depends(get_db)]


@router.post("/register", response_model=UserRead, status_code=status.HTTP_201_CREATED)
async def register(payload: UserCredentials, db: DbSession) -> UserRead:
    stmt = select(User).where(User.login == payload.login)
    existing_user = (await db.execute(stmt)).scalar_one_or_none()
    if existing_user is not None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Login already exists")

    user = User(
        login=payload.login,
        password_hash=hash_password(payload.password),
        is_admin=0,
    )
    db.add(user)
    await db.commit()
    await db.refresh(user)
    logger.info("User '{}' registered", user.login)
    return UserRead.model_validate(user)


@router.post("/login", response_model=UserRead)
async def login(payload: UserCredentials, response: Response, db: DbSession) -> UserRead:
    stmt = select(User).where(User.login == payload.login)
    user = (await db.execute(stmt)).scalar_one_or_none()
    if user is None or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid login or password")

    token = create_access_token(user.login)
    response.set_cookie(
        key=settings.ACCESS_COOKIE_NAME,
        value=token,
        httponly=True,
        secure=settings.auth_cookie_secure,
        samesite="lax",
        max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        path="/",
    )
    logger.info("User '{}' logged in", user.login)
    return UserRead.model_validate(user)


@router.post("/logout", response_model=AuthMessage)
async def logout(response: Response) -> AuthMessage:
    response.delete_cookie(
        key=settings.ACCESS_COOKIE_NAME,
        path="/",
        samesite="lax",
        secure=settings.auth_cookie_secure,
    )
    return AuthMessage(detail="Logged out")


@router.get("/me", response_model=UserRead)
async def me(current_user: CurrentUser) -> UserRead:
    return UserRead.model_validate(current_user)
