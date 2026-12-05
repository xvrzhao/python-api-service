from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from src.core.db import db_provider
from src.domains.auth.dependencies import get_current_user
from src.domains.auth.models import User
from src.domains.skills import service
from src.domains.skills.schemas import (
    SkillCreateRequest,
    SkillDetailResponse,
    SkillResponse,
    SkillUpdateRequest,
)

router = APIRouter()


def _to_http(exc: Exception) -> HTTPException:
    if isinstance(exc, service.SkillNotFoundError):
        return HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)
        )
    return HTTPException(
        status_code=status.HTTP_409_CONFLICT, detail=str(exc)
    )


@router.post(
    "",
    response_model=SkillDetailResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_skill_endpoint(
    req: SkillCreateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(db_provider.get_db_session),
):
    try:
        return await service.create_skill(db, current_user.id, req)
    except (service.SkillNameConflictError, service.SkillLimitExceededError) as exc:
        raise _to_http(exc) from exc


@router.get("", response_model=list[SkillResponse])
async def list_skills_endpoint(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(db_provider.get_db_session),
):
    return await service.list_skill_metadata(db, current_user.id)


@router.get("/{skill_id}", response_model=SkillDetailResponse)
async def get_skill_endpoint(
    skill_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(db_provider.get_db_session),
):
    try:
        return await service.get_skill(db, current_user.id, skill_id)
    except service.SkillNotFoundError as exc:
        raise _to_http(exc) from exc


@router.patch("/{skill_id}", response_model=SkillDetailResponse)
async def update_skill_endpoint(
    skill_id: int,
    req: SkillUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(db_provider.get_db_session),
):
    try:
        return await service.update_skill(db, current_user.id, skill_id, req)
    except (service.SkillNotFoundError, service.SkillNameConflictError) as exc:
        raise _to_http(exc) from exc


@router.delete("/{skill_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_skill_endpoint(
    skill_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(db_provider.get_db_session),
):
    try:
        await service.delete_skill(db, current_user.id, skill_id)
    except service.SkillNotFoundError as exc:
        raise _to_http(exc) from exc
    return Response(status_code=status.HTTP_204_NO_CONTENT)
