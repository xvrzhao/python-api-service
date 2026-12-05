from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator

from src.domains.skills.constants import (
    SKILL_CONTENT_MAX_LENGTH,
    SKILL_DESCRIPTION_MAX_LENGTH,
    SKILL_NAME_MAX_LENGTH,
    normalize_skill_name,
)


class SkillCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=SKILL_NAME_MAX_LENGTH)
    description: str = Field(min_length=1, max_length=SKILL_DESCRIPTION_MAX_LENGTH)
    content: str = Field(min_length=1, max_length=SKILL_CONTENT_MAX_LENGTH)

    @field_validator("name")
    @classmethod
    def _normalize_name(cls, v: str) -> str:
        return normalize_skill_name(v)

    @field_validator("description")
    @classmethod
    def _clean_description(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("Description must not be blank")
        return v

    @field_validator("content")
    @classmethod
    def _content_not_blank(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("Content must not be blank")
        return v


class SkillUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(
        default=None, min_length=1, max_length=SKILL_NAME_MAX_LENGTH
    )
    description: str | None = Field(
        default=None, min_length=1, max_length=SKILL_DESCRIPTION_MAX_LENGTH
    )
    content: str | None = Field(
        default=None, min_length=1, max_length=SKILL_CONTENT_MAX_LENGTH
    )

    @field_validator("name")
    @classmethod
    def _normalize_name(cls, v: str | None) -> str | None:
        return normalize_skill_name(v) if v is not None else None

    @field_validator("description")
    @classmethod
    def _clean_description(cls, v: str | None) -> str | None:
        if v is None:
            return None
        v = v.strip()
        if not v:
            raise ValueError("Description must not be blank")
        return v

    @field_validator("content")
    @classmethod
    def _content_not_blank(cls, v: str | None) -> str | None:
        if v is None:
            return None
        if not v.strip():
            raise ValueError("Content must not be blank")
        return v


class SkillResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    description: str
    created_at: datetime
    updated_at: datetime


class SkillDetailResponse(SkillResponse):
    content: str
