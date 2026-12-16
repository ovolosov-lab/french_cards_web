import argparse
import asyncio
import shutil
import sys
from pathlib import Path
from uuid import uuid4

from loguru import logger
from passlib.context import CryptContext
from sqlalchemy import select

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import settings
from app.core.logging import setup_logging
from app.db.session import AsyncSessionLocal
from app.models.card import Card
from app.models.section import Section
from app.models.user import User

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
PROJECT_ROOT = BACKEND_DIR.parent
DEFAULT_SOURCE_DIR = PROJECT_ROOT / "OLD_MP3"


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Import legacy MP3 files into database and audio storage")
    parser.add_argument(
        "--source-dir",
        default=str(DEFAULT_SOURCE_DIR),
        help="Path to the folder containing section subfolders with legacy MP3 files",
    )
    return parser.parse_args()


def resolve_audio_dir() -> Path:
    return (BACKEND_DIR / settings.AUDIO_DIR).resolve()


def parse_card_texts(file_path: Path) -> tuple[str, str] | None:
    french_raw, delimiter, russian_raw = file_path.stem.partition("--")
    if delimiter != "--":
        return None

    french_text = french_raw.replace("_", " ").strip()
    russian_text = russian_raw.replace("_", " ").strip()
    if not french_text or not russian_text:
        return None

    return french_text, russian_text


def parse_section_dir_name(section_dir_name: str) -> tuple[str, int]:
    section_title, separator, shuffle_raw = section_dir_name.rpartition("_")
    if separator != "_" or shuffle_raw not in {"0", "1"}:
        return section_dir_name, 1

    if not section_title:
        return section_dir_name, 1

    return section_title, int(shuffle_raw)


async def ensure_admin_user() -> None:
    async with AsyncSessionLocal() as session:
        stmt = select(User).where(User.login == settings.ADMIN_LOGIN)
        admin = (await session.execute(stmt)).scalar_one_or_none()
        if admin:
            logger.info("Admin user '{}' already exists", settings.ADMIN_LOGIN)
            return

        admin = User(
            login=settings.ADMIN_LOGIN,
            password_hash=pwd_context.hash(settings.ADMIN_PASSWORD),
            is_admin=1,
        )
        session.add(admin)
        await session.commit()
        logger.info("Admin user '{}' created", settings.ADMIN_LOGIN)


async def ensure_section(section_title: str, shuffle_enabled: int) -> Section:
    async with AsyncSessionLocal() as session:
        stmt = select(Section).where(Section.title == section_title)
        section = (await session.execute(stmt)).scalar_one_or_none()
        if section:
            if section.shuffle_enabled != shuffle_enabled:
                section.shuffle_enabled = shuffle_enabled
                await session.commit()
            logger.info("Section '{}' already exists (id={})", section_title, section.id)
            return section

        section = Section(title=section_title, shuffle_enabled=shuffle_enabled)
        session.add(section)
        await session.commit()
        await session.refresh(section)
        logger.info("Section '{}' created (id={})", section_title, section.id)
        return section


async def import_cards(source_dir: Path, section_id: int, audio_dir: Path) -> dict[str, int]:
    counters = {
        "imported": 0,
        "duplicates": 0,
        "invalid": 0,
        "errors": 0,
    }

    files = sorted(path for path in source_dir.iterdir() if path.is_file() and path.suffix.lower() == ".mp3")
    logger.info("Found {} MP3 files in '{}'", len(files), source_dir)

    async with AsyncSessionLocal() as session:
        for file_path in files:
            parsed = parse_card_texts(file_path)
            if parsed is None:
                counters["invalid"] += 1
                logger.warning("Skipped invalid filename: '{}'", file_path.name)
                continue

            french_text, russian_text = parsed

            duplicate_stmt = select(Card.id).where(
                Card.section_id == section_id,
                Card.french_text == french_text,
            )
            duplicate_id = (await session.execute(duplicate_stmt)).scalar_one_or_none()
            if duplicate_id is not None:
                counters["duplicates"] += 1
                logger.info("Skipped duplicate french_text='{}' (card_id={})", french_text, duplicate_id)
                continue

            temp_filename = f"tmp_{uuid4().hex}.mp3"
            card = Card(
                section_id=section_id,
                french_text=french_text,
                russian_text=russian_text,
                audio_filename=temp_filename,
            )

            session.add(card)
            try:
                await session.flush()

                final_filename = f"{card.id:04d}.mp3"
                destination = audio_dir / final_filename
                shutil.copy2(file_path, destination)

                card.audio_filename = final_filename
                await session.commit()
                counters["imported"] += 1
                logger.info("Imported '{}' -> card_id={} file='{}'", file_path.name, card.id, final_filename)
            except Exception:
                await session.rollback()
                counters["errors"] += 1
                logger.exception("Failed to import '{}'", file_path.name)

    return counters


async def async_main(args: argparse.Namespace) -> int:
    source_dir = Path(args.source_dir).expanduser().resolve()
    if not source_dir.exists() or not source_dir.is_dir():
        logger.error("Source directory not found: {}", source_dir)
        return 1

    section_dirs = sorted(path for path in source_dir.iterdir() if path.is_dir())
    if not section_dirs:
        logger.error("No section subdirectories found in '{}'", source_dir)
        return 1

    root_mp3_files = [path for path in source_dir.iterdir() if path.is_file() and path.suffix.lower() == ".mp3"]
    if root_mp3_files:
        logger.warning("Skipped {} MP3 files in the source root; move them into section subdirectories", len(root_mp3_files))

    audio_dir = resolve_audio_dir()
    audio_dir.mkdir(parents=True, exist_ok=True)

    logger.info("Source directory: {}", source_dir)
    logger.info("Audio directory: {}", audio_dir)

    await ensure_admin_user()
    totals = {"imported": 0, "duplicates": 0, "invalid": 0, "errors": 0}
    for section_dir in section_dirs:
        section_title, shuffle_enabled = parse_section_dir_name(section_dir.name)
        section = await ensure_section(section_title=section_title, shuffle_enabled=shuffle_enabled)
        counters = await import_cards(source_dir=section_dir, section_id=section.id, audio_dir=audio_dir)
        for key in totals:
            totals[key] += counters[key]

    logger.info(
        "Import finished: imported={}, duplicates={}, invalid={}, errors={}",
        totals["imported"],
        totals["duplicates"],
        totals["invalid"],
        totals["errors"],
    )

    return 0 if totals["errors"] == 0 else 1


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="backslashreplace")
    setup_logging()
    args = parse_args()
    return asyncio.run(async_main(args))


if __name__ == "__main__":
    raise SystemExit(main())


