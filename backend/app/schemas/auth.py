from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class UserCredentials(BaseModel):
    login: str = Field(min_length=3, max_length=128)
    password: str = Field(min_length=4, max_length=256)


class UserRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    login: str
    is_admin: int
    created_at: datetime


class AuthMessage(BaseModel):
    detail: str
