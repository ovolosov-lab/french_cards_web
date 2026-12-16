from typing import Annotated

from fastapi import APIRouter, HTTPException, status
from sqlalchemy import and_, delete, func, select

from app.api.auth import CurrentUser, DbSession
from app.models.card import Card
from app.models.section import Section
from app.models.setting import Setting
from app.models.user_progress import UserProgress
from app.schemas.cards import (
    ArchiveCardRequest,
    ArchiveCardResponse,
    CardPoolResponse,
    CardRead,
    ResetProgressResponse,
    SectionRead,
)

router = APIRouter(tags=["cards"])


async def get_cycle_size(db: DbSession) -> int:
    setting = await db.get(Setting, "cycle_size")
    if setting is None:
        return 20

    try:
        cycle_size = int(setting.value)
    except ValueError:
        return 20

    return cycle_size if cycle_size > 0 else 20


@router.get("/api/sections", response_model=list[SectionRead])
async def get_sections(current_user: CurrentUser, db: DbSession) -> list[SectionRead]:
    query = (
        select(
            Section.id,
            Section.title,
            func.count(Card.id).label("total_cards"),
            func.count(UserProgress.card_id).label("archived_cards"),
        )
        .outerjoin(Card, Card.section_id == Section.id)
        .outerjoin(
            UserProgress,
            and_(
                UserProgress.card_id == Card.id,
                UserProgress.user_id == current_user.id,
            ),
        )
        .group_by(Section.id, Section.title)
        .order_by(Section.id.asc())
    )

    rows = (await db.execute(query)).all()
    return [
        SectionRead(
            id=row.id,
            title=row.title,
            total_cards=row.total_cards,
            archived_cards=row.archived_cards,
        )
        for row in rows
    ]


@router.get("/api/sections/{section_id}/pool", response_model=CardPoolResponse)
async def get_section_pool(section_id: int, current_user: CurrentUser, db: DbSession) -> CardPoolResponse:
    section = await db.get(Section, section_id)
    if section is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Section not found")

    cycle_size = await get_cycle_size(db)

    archived_subquery = select(UserProgress.card_id).where(UserProgress.user_id == current_user.id)
    pool_query = select(Card).where(
        Card.section_id == section_id,
        ~Card.id.in_(archived_subquery),
    )

    if section.shuffle_enabled == 1:
        pool_query = pool_query.order_by(func.random())
    else:
        pool_query = pool_query.order_by(Card.id.asc())

    pool_query = pool_query.limit(cycle_size)
    cards = (await db.execute(pool_query)).scalars().all()

    return CardPoolResponse(
        section_id=section_id,
        cycle_size=cycle_size,
        cards=[
            CardRead(
                id=card.id,
                section_id=card.section_id,
                french_text=card.french_text,
                russian_text=card.russian_text,
                audio_filename=card.audio_filename,
            )
            for card in cards
        ],
    )


@router.post("/api/cards/{card_id}/archive", response_model=ArchiveCardResponse)
async def archive_card(
    card_id: int,
    payload: ArchiveCardRequest,
    current_user: CurrentUser,
    db: DbSession,
) -> ArchiveCardResponse:
    card = await db.get(Card, card_id)
    if card is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Card not found")

    progress = await db.get(UserProgress, {"user_id": current_user.id, "card_id": card_id})
    if progress is None:
        db.add(UserProgress(user_id=current_user.id, card_id=card_id))
        await db.commit()

    exclude_ids = set(payload.exclude_ids)
    exclude_ids.add(card_id)

    archived_subquery = select(UserProgress.card_id).where(UserProgress.user_id == current_user.id)
    replacement_query = select(Card).where(
        Card.section_id == card.section_id,
        ~Card.id.in_(archived_subquery),
    )
    if exclude_ids:
        replacement_query = replacement_query.where(~Card.id.in_(exclude_ids))

    section = await db.get(Section, card.section_id)
    if section is not None and section.shuffle_enabled == 0:
        replacement_query = replacement_query.order_by(Card.id.asc())
    else:
        replacement_query = replacement_query.order_by(func.random())

    replacement_query = replacement_query.limit(1)
    new_card = (await db.execute(replacement_query)).scalar_one_or_none()

    response_card: CardRead | None = None
    if new_card is not None:
        response_card = CardRead(
            id=new_card.id,
            section_id=new_card.section_id,
            french_text=new_card.french_text,
            russian_text=new_card.russian_text,
            audio_filename=new_card.audio_filename,
        )

    return ArchiveCardResponse(archived_card_id=card_id, new_card=response_card)


@router.post("/api/sections/{section_id}/reset", response_model=ResetProgressResponse)
async def reset_section_progress(section_id: int, current_user: CurrentUser, db: DbSession) -> ResetProgressResponse:
    section = await db.get(Section, section_id)
    if section is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Section not found")

    section_cards_subquery = select(Card.id).where(Card.section_id == section_id)
    delete_stmt = delete(UserProgress).where(
        UserProgress.user_id == current_user.id,
        UserProgress.card_id.in_(section_cards_subquery),
    )
    result = await db.execute(delete_stmt)
    await db.commit()

    return ResetProgressResponse(
        detail="Progress reset",
        reset_count=result.rowcount or 0, # type: ignore
    )
