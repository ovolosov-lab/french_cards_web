from pathlib import Path
from uuid import uuid4

from fastapi import APIRouter, File, Form, HTTPException, UploadFile, status
from loguru import logger
from sqlalchemy import delete, select

from app.api.auth import CurrentAdmin, DbSession
from app.core.config import BACKEND_DIR, settings
from app.models.card import Card
from app.models.section import Section
from app.models.setting import Setting
from app.schemas.admin import (
    AdminCardRead,
    AdminDeleteCardsRequest,
    AdminDeleteCardsResponse,
    AdminSectionCreate,
    AdminSectionRead,
    AdminSectionUpdate,
    AdminSettingRead,
    AdminSettingUpdate,
)

router = APIRouter(prefix="/api/admin", tags=["admin"])


def resolve_audio_dir() -> Path:
    return (BACKEND_DIR / settings.AUDIO_DIR).resolve()


def parse_phrases_from_filename(filename: str) -> tuple[str | None, str | None]:
    stem = Path(filename).stem
    french_raw, delimiter, russian_raw = stem.partition("--")
    if delimiter != "--":
        return None, None

    french_text = french_raw.replace("_", " ").strip()
    russian_text = russian_raw.replace("_", " ").strip()

    if not french_text or not russian_text:
        return None, None

    return french_text, russian_text


@router.post("/sections", response_model=AdminSectionRead, status_code=status.HTTP_201_CREATED)
async def create_section(payload: AdminSectionCreate, current_admin: CurrentAdmin, db: DbSession) -> AdminSectionRead:
    del current_admin

    title = payload.title.strip()
    if not title:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Section title cannot be empty")

    existing_section = (await db.execute(select(Section).where(Section.title == title))).scalar_one_or_none()
    if existing_section is not None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Section already exists")

    section = Section(title=title, sort_order=0, shuffle_enabled=payload.shuffle_enabled)
    db.add(section)
    await db.commit()
    await db.refresh(section)
    logger.info("Admin created section '{}' (id={})", section.title, section.id)

    return AdminSectionRead(id=section.id, title=section.title, shuffle_enabled=section.shuffle_enabled)


@router.put("/sections/{section_id}", response_model=AdminSectionRead)
async def update_section(section_id: int, payload: AdminSectionUpdate, current_admin: CurrentAdmin, db: DbSession) -> AdminSectionRead:
    del current_admin
    section = await db.get(Section, section_id)
    if section is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Section not found")
    title = payload.title.strip()
    if not title:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Section title cannot be empty")
    duplicate = (await db.execute(select(Section).where(Section.title == title, Section.id != section_id))).scalar_one_or_none()
    if duplicate is not None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Section already exists")
    section.title = title
    section.shuffle_enabled = payload.shuffle_enabled
    await db.commit()
    await db.refresh(section)
    return AdminSectionRead(id=section.id, title=section.title, shuffle_enabled=section.shuffle_enabled)


@router.get("/cards", response_model=list[AdminCardRead])
async def get_cards(section_id: int, current_admin: CurrentAdmin, db: DbSession) -> list[AdminCardRead]:
    del current_admin

    section = await db.get(Section, section_id)
    if section is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Section not found")

    cards = (
        await db.execute(
            select(Card).where(Card.section_id == section_id).order_by(Card.id.asc())
        )
    ).scalars().all()

    return [
        AdminCardRead(
            id=card.id,
            section_id=card.section_id,
            french_text=card.french_text,
            russian_text=card.russian_text,
            audio_filename=card.audio_filename,
        )
        for card in cards
    ]


@router.post("/cards", response_model=AdminCardRead, status_code=status.HTTP_201_CREATED)
async def upload_card(
    current_admin: CurrentAdmin,
    db: DbSession,
    section_id: int = Form(...),
    french_text: str | None = Form(None),
    russian_text: str | None = Form(None),
    file: UploadFile = File(...),
) -> AdminCardRead:
    del current_admin

    section = await db.get(Section, section_id)
    if section is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Section not found")

    if file.filename is None or not file.filename.lower().endswith(".mp3"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Only .mp3 files are supported")

    normalized_french = (french_text or "").strip()
    normalized_russian = (russian_text or "").strip()

    parsed_french, parsed_russian = parse_phrases_from_filename(file.filename)
    if not normalized_french:
        normalized_french = parsed_french or ""
    if not normalized_russian:
        normalized_russian = parsed_russian or ""

    if not normalized_french or not normalized_russian:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="French and Russian text are required (or parseable from filename)",
        )

    duplicate_card = (
        await db.execute(
            select(Card.id).where(
                Card.section_id == section_id,
                Card.french_text == normalized_french,
            )
        )
    ).scalar_one_or_none()
    if duplicate_card is not None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Card already exists in this section")

    audio_dir = resolve_audio_dir()
    audio_dir.mkdir(parents=True, exist_ok=True)

    temporary_filename = f"tmp_{uuid4().hex}.mp3"
    card = Card(
        section_id=section_id,
        french_text=normalized_french,
        russian_text=normalized_russian,
        audio_filename=temporary_filename,
    )
    db.add(card)

    destination_path: Path | None = None
    try:
        await db.flush()
        final_filename = f"{card.id:04d}.mp3"
        destination_path = audio_dir / final_filename

        file_bytes = await file.read()
        destination_path.write_bytes(file_bytes)

        card.audio_filename = final_filename
        await db.commit()
        await db.refresh(card)
        logger.info("Admin uploaded card id={} to section id={} file='{}'", card.id, section_id, final_filename)
    except Exception:
        await db.rollback()
        if destination_path is not None and destination_path.exists():
            destination_path.unlink(missing_ok=True)
        logger.exception("Admin upload card failed")
        raise
    finally:
        await file.close()

    return AdminCardRead(
        id=card.id,
        section_id=card.section_id,
        french_text=card.french_text,
        russian_text=card.russian_text,
        audio_filename=card.audio_filename,
    )


@router.delete("/cards", response_model=AdminDeleteCardsResponse)
async def delete_cards(
    payload: AdminDeleteCardsRequest,
    current_admin: CurrentAdmin,
    db: DbSession,
) -> AdminDeleteCardsResponse:
    del current_admin

    if not payload.card_ids:
        return AdminDeleteCardsResponse(deleted_count=0)

    cards = (
        await db.execute(select(Card).where(Card.id.in_(payload.card_ids)))
    ).scalars().all()

    audio_dir = resolve_audio_dir()
    for card in cards:
        audio_path = audio_dir / card.audio_filename
        if audio_path.exists():
            audio_path.unlink(missing_ok=True)

    delete_stmt = delete(Card).where(Card.id.in_(payload.card_ids))
    result = await db.execute(delete_stmt)
    await db.commit()

    deleted_count = result.rowcount or 0
    logger.info("Admin deleted {} cards", deleted_count)
    return AdminDeleteCardsResponse(deleted_count=deleted_count)


@router.get("/settings", response_model=AdminSettingRead)
async def get_settings(current_admin: CurrentAdmin, db: DbSession) -> AdminSettingRead:
    del current_admin

    setting = await db.get(Setting, "cycle_size")
    if setting is None:
        setting = Setting(key="cycle_size", value="20")
        db.add(setting)
        await db.commit()

    try:
        cycle_size = int(setting.value)
    except ValueError:
        cycle_size = 20

    return AdminSettingRead(cycle_size=cycle_size)


@router.put("/settings", response_model=AdminSettingRead)
async def update_settings(
    payload: AdminSettingUpdate,
    current_admin: CurrentAdmin,
    db: DbSession,
) -> AdminSettingRead:
    del current_admin

    setting = await db.get(Setting, "cycle_size")
    if setting is None:
        setting = Setting(key="cycle_size", value=str(payload.cycle_size))
        db.add(setting)
    else:
        setting.value = str(payload.cycle_size)

    await db.commit()
    logger.info("Admin updated cycle_size to {}", payload.cycle_size)
    return AdminSettingRead(cycle_size=payload.cycle_size)
