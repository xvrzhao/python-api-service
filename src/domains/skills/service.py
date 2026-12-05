from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.domains.skills.constants import (
    MAX_SKILLS_PER_USER,
    normalize_skill_name,
)
from src.domains.skills.models import Skill
from src.domains.skills.schemas import SkillCreateRequest, SkillUpdateRequest


class SkillNotFoundError(ValueError):
    """Skill does not exist or does not belong to the current user."""


class SkillNameConflictError(ValueError):
    """Skill name already exists for this user."""


class SkillLimitExceededError(ValueError):
    """User has reached the maximum number of skills."""


@dataclass(frozen=True, slots=True)
class SkillMetadata:
    id: int
    name: str
    description: str
    created_at: datetime
    updated_at: datetime


@dataclass(frozen=True, slots=True)
class SkillContent:
    id: int
    name: str
    description: str
    content: str


async def create_skill(
    db: AsyncSession, user_id: int, req: SkillCreateRequest
) -> Skill:
    count = await db.scalar(
        select(func.count(Skill.id)).where(Skill.user_id == user_id)
    )
    if (count or 0) >= MAX_SKILLS_PER_USER:
        raise SkillLimitExceededError(
            f"At most {MAX_SKILLS_PER_USER} skills are allowed"
        )

    duplicate = await db.scalar(
        select(Skill.id).where(Skill.user_id == user_id, Skill.name == req.name)
    )
    if duplicate is not None:
        raise SkillNameConflictError(f"A skill named '{req.name}' already exists")

    skill = Skill(
        user_id=user_id,
        name=req.name,
        description=req.description,
        content=req.content,
    )
    db.add(skill)
    await _commit_or_conflict(db)
    await db.refresh(skill)
    return skill


async def list_skill_metadata(
    db: AsyncSession, user_id: int
) -> list[SkillMetadata]:
    stmt = (
        select(
            Skill.id,
            Skill.name,
            Skill.description,
            Skill.created_at,
            Skill.updated_at,
        )
        .where(Skill.user_id == user_id)
        .order_by(Skill.name.asc(), Skill.id.asc())
    )
    rows = (await db.execute(stmt)).all()
    return [SkillMetadata(*row) for row in rows]


async def get_skill(db: AsyncSession, user_id: int, skill_id: int) -> Skill:
    stmt = select(Skill).where(Skill.id == skill_id, Skill.user_id == user_id)
    skill = (await db.execute(stmt)).scalar_one_or_none()
    if skill is None:
        raise SkillNotFoundError("Skill not found")
    return skill


async def update_skill(
    db: AsyncSession, user_id: int, skill_id: int, req: SkillUpdateRequest
) -> Skill:
    skill = await get_skill(db, user_id, skill_id)
    data = req.model_dump(exclude_unset=True, exclude_none=True)

    if "name" in data and data["name"] != skill.name:
        duplicate = await db.scalar(
            select(Skill.id).where(
                Skill.user_id == user_id,
                Skill.name == data["name"],
                Skill.id != skill_id,
            )
        )
        if duplicate is not None:
            raise SkillNameConflictError(
                f"A skill named '{data['name']}' already exists"
            )

    for key, value in data.items():
        setattr(skill, key, value)

    if data:
        await _commit_or_conflict(db)
        await db.refresh(skill)
    return skill


async def delete_skill(db: AsyncSession, user_id: int, skill_id: int) -> None:
    skill = await get_skill(db, user_id, skill_id)
    await db.delete(skill)
    await db.commit()


async def get_skill_content(
    db: AsyncSession, user_id: int, name: str
) -> SkillContent | None:
    normalized = normalize_skill_name(name)
    stmt = select(Skill.id, Skill.name, Skill.description, Skill.content).where(
        Skill.user_id == user_id, Skill.name == normalized
    )
    row = (await db.execute(stmt)).one_or_none()
    return SkillContent(*row) if row is not None else None


async def list_skill_names(db: AsyncSession, user_id: int) -> list[str]:
    result = await db.execute(
        select(Skill.name)
        .where(Skill.user_id == user_id)
        .order_by(Skill.name.asc())
    )
    return list(result.scalars().all())


async def _commit_or_conflict(db: AsyncSession) -> None:
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        if getattr(exc.orig, "sqlstate", None) == "23505":
            raise SkillNameConflictError("Skill name already exists") from exc
        raise
