import re

MAX_SKILLS_PER_USER = 50
SKILL_NAME_MAX_LENGTH = 64
SKILL_DESCRIPTION_MAX_LENGTH = 300
SKILL_CONTENT_MAX_LENGTH = 20_000

_SKILL_NAME_RE = re.compile(
    rf"^[a-z0-9][a-z0-9-]{{0,{SKILL_NAME_MAX_LENGTH - 1}}}$"
)


def normalize_skill_name(raw: str) -> str:
    """create/update/tool lookup 共用的规范形式。"""
    if not isinstance(raw, str):
        raise ValueError("Skill name must be a string")
    name = raw.strip().lower()
    if not _SKILL_NAME_RE.fullmatch(name):
        raise ValueError(
            "Skill name must be 1-64 characters: lowercase letters, digits or "
            "hyphens, starting with a letter or digit"
        )
    return name
