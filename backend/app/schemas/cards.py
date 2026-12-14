from pydantic import BaseModel, Field


class SectionRead(BaseModel):
    id: int
    title: str
    total_cards: int
    archived_cards: int


class CardRead(BaseModel):
    id: int
    section_id: int
    french_text: str
    russian_text: str
    audio_filename: str


class CardPoolResponse(BaseModel):
    section_id: int
    cycle_size: int
    cards: list[CardRead]


class ArchiveCardRequest(BaseModel):
    exclude_ids: list[int] = Field(default_factory=list)


class ArchiveCardResponse(BaseModel):
    archived_card_id: int
    new_card: CardRead | None


class ResetProgressResponse(BaseModel):
    detail: str
    reset_count: int
