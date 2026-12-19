"""Dynamic Skills loader (.md files from /skills and optional Obsidian subfolder)."""

from __future__ import annotations

import logging
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, List, Literal, Optional, Tuple

from .models import SkillInfo
from .obsidian_service import parse_markdown

logger = logging.getLogger(__name__)

_MENTION_RE = re.compile(r"@([a-zA-Z0-9][a-zA-Z0-9_-]*)")
_WORD_RE = re.compile(r"[a-zA-ZÀ-ÿ0-9]{3,}")


@dataclass
class LoadedSkill:
    """In-memory representation of a skill markdown document."""

    slug: str
    name: str
    description: str
    triggers: List[str] = field(default_factory=list)
    tags: List[str] = field(default_factory=list)
    source: Literal["local", "obsidian"] = "local"
    path: str = ""
    body: str = ""

    def to_info(self) -> SkillInfo:
        preview = re.sub(r"\s+", " ", self.body.strip())
        if len(preview) > 220:
            preview = preview[:219].rstrip() + "…"
        return SkillInfo(
            slug=self.slug,
            name=self.name,
            description=self.description,
            triggers=self.triggers,
            tags=self.tags,
            source=self.source,
            path=self.path,
            preview=preview,
        )


def _slugify(value: str) -> str:
    slug = value.strip().lower()
    slug = re.sub(r"[^a-z0-9]+", "-", slug).strip("-")
    return slug or "skill"


def _to_str_list(raw: object) -> List[str]:
    if isinstance(raw, list):
        return [str(item).strip().lower() for item in raw if str(item).strip()]
    if isinstance(raw, str):
        return [p.strip().lower() for p in re.split(r"[,;]", raw) if p.strip()]
    return []


class SkillsService:
    """Loads, matches, and injects Markdown Skills into the agent system prompt."""

    def __init__(
        self,
        local_skills_dir: Path,
        obsidian_skills_dir: Optional[Path] = None,
    ) -> None:
        self.local_skills_dir = local_skills_dir.resolve()
        self.obsidian_skills_dir = obsidian_skills_dir.resolve() if obsidian_skills_dir else None
        self._skills: Dict[str, LoadedSkill] = {}
        self.reload()

    def configure(
        self,
        local_skills_dir: Path,
        obsidian_skills_dir: Optional[Path] = None,
    ) -> None:
        self.local_skills_dir = local_skills_dir.resolve()
        self.obsidian_skills_dir = obsidian_skills_dir.resolve() if obsidian_skills_dir else None
        self.reload()

    def reload(self) -> List[SkillInfo]:
        loaded: Dict[str, LoadedSkill] = {}

        if self.local_skills_dir.exists() and self.local_skills_dir.is_dir():
            for md_file in sorted(self.local_skills_dir.rglob("*.md")):
                if any(part.startswith(".") for part in md_file.relative_to(self.local_skills_dir).parts):
                    continue
                skill = self._parse_skill_file(md_file, source="local")
                if skill:
                    loaded[skill.slug] = skill

        if self.obsidian_skills_dir and self.obsidian_skills_dir.exists() and self.obsidian_skills_dir.is_dir():
            for md_file in sorted(self.obsidian_skills_dir.rglob("*.md")):
                if any(part.startswith(".") for part in md_file.relative_to(self.obsidian_skills_dir).parts):
                    continue
                skill = self._parse_skill_file(md_file, source="obsidian")
                if skill:
                    # Obsidian skills override local skills with identical slug
                    loaded[skill.slug] = skill

        self._skills = loaded
        logger.info("Loaded %d skills (%s)", len(self._skills), ", ".join(self._skills.keys()) or "none")
        return self.list_skills()

    def _parse_skill_file(self, path: Path, source: Literal["local", "obsidian"]) -> Optional[LoadedSkill]:
        try:
            raw = path.read_text(encoding="utf-8", errors="replace")
        except Exception as exc:
            logger.warning("Could not read skill %s: %s", path, exc)
            return None

        fm, body = parse_markdown(raw)
        slug = _slugify(str(fm.get("slug") or fm.get("id") or path.stem))
        name = str(fm.get("name") or fm.get("title") or path.stem.replace("-", " ").title()).strip()
        description = str(fm.get("description") or "").strip()
        if not description:
            first_para = re.sub(r"^#+\s*", "", body.strip()).split("\n\n", 1)[0]
            description = re.sub(r"\s+", " ", first_para).strip()[:160]

        triggers = _to_str_list(fm.get("triggers") or fm.get("keywords"))
        tags = _to_str_list(fm.get("tags"))

        return LoadedSkill(
            slug=slug,
            name=name,
            description=description,
            triggers=triggers,
            tags=tags,
            source=source,
            path=str(path),
            body=body.strip(),
        )

    def list_skills(self) -> List[SkillInfo]:
        return [s.to_info() for s in sorted(self._skills.values(), key=lambda item: item.name.lower())]

    def get_skill(self, slug_or_name: str) -> Optional[LoadedSkill]:
        key = _slugify(slug_or_name)
        if key in self._skills:
            return self._skills[key]
        lowered = slug_or_name.strip().lower()
        for skill in self._skills.values():
            if skill.name.lower() == lowered:
                return skill
        return None

    def extract_mentions(self, text: str) -> List[str]:
        """Extract explicit @skill-slug mentions present in the user task text."""
        found: List[str] = []
        seen = set()
        for match in _MENTION_RE.finditer(text):
            slug = _slugify(match.group(1))
            if slug in self._skills and slug not in seen:
                seen.add(slug)
                found.append(slug)
        return found

    def resolve_active_skills(
        self,
        task_text: str,
        explicit_slugs: Optional[List[str]] = None,
        auto_match: bool = True,
        max_auto: int = 2,
    ) -> Tuple[List[LoadedSkill], List[str]]:
        """Resolve explicitly chosen/@mentioned skills plus auto-matched relevant skills."""
        selected: Dict[str, LoadedSkill] = {}
        auto_loaded: List[str] = []

        for slug in (explicit_slugs or []):
            skill = self.get_skill(slug)
            if skill:
                selected[skill.slug] = skill

        for slug in self.extract_mentions(task_text):
            skill = self.get_skill(slug)
            if skill:
                selected[skill.slug] = skill

        if auto_match and self._skills:
            task_lower = task_text.lower()
            task_words = set(w.lower() for w in _WORD_RE.findall(task_lower))
            candidates: List[Tuple[int, LoadedSkill]] = []

            for skill in self._skills.values():
                if skill.slug in selected:
                    continue
                score = 0
                for trigger in skill.triggers:
                    if trigger and trigger in task_lower:
                        score += 6
                for tag in skill.tags:
                    if tag and tag in task_lower:
                        score += 3
                meta_words = set(
                    w.lower()
                    for w in _WORD_RE.findall(f"{skill.slug.replace('-', ' ')} {skill.name} {skill.description}")
                )
                overlap = meta_words.intersection(task_words)
                # Filter very common Spanish/English words implicitly via min length & weight
                score += min(len(overlap), 4)
                if score >= 5:
                    candidates.append((score, skill))

            candidates.sort(key=lambda item: item[0], reverse=True)
            for _, skill in candidates[:max_auto]:
                selected[skill.slug] = skill
                auto_loaded.append(skill.slug)

        return list(selected.values()), auto_loaded

    def build_system_prompt_extension(self, skills: List[LoadedSkill]) -> str:
        """Format active skills into a system prompt block for the agent."""
        if not skills:
            return ""
        sections = [
            f"### Skill activa: {skill.name} (@{skill.slug})\n"
            f"{skill.description}\n\n"
            f"{skill.body}"
            for skill in skills
        ]
        return (
            "## Skills y procedimientos activos\n"
            "Sigue rigurosamente las reglas, criterios y flujos definidos en las siguientes skills:\n\n"
            + "\n\n---\n\n".join(sections)
        )

    def build_skills_catalog(self) -> str:
        """Compact summary of available skills so the agent can load one dynamically."""
        if not self._skills:
            return ""
        lines = [
            f"- `@{s.slug}` ({s.name}): {s.description}"
            for s in sorted(self._skills.values(), key=lambda x: x.slug)
        ]
        return (
            "## Catálogo de Skills disponibles\n"
            "Puedes activar dinámicamente cualquier skill con la acción `load_skill`:\n"
            + "\n".join(lines)
        )
