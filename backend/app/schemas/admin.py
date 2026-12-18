from pydantic import BaseModel, Field


class AdminSectionCreate(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    shuffle_enabled: int = Field(default=1, ge=0, le=1)


class AdminSectionUpdate(AdminSectionCreate):
    pass


class AdminSectionRead(BaseModel):
    id: int
    title: str
    shuffle_enabled: int


class AdminCardRead(BaseModel):
    id: int
    section_id: int
    french_text: str
    russian_text: str
    audio_filename: str


class AdminDeleteCardsRequest(BaseModel):
    card_ids: list[int] = Field(default_factory=list)


class AdminDeleteCardsResponse(BaseModel):
    deleted_count: int


class AdminSettingRead(BaseModel):
    cycle_size: int


class AdminSettingUpdate(BaseModel):
    cycle_size: int = Field(ge=1, le=1000)
