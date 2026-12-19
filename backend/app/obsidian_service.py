"""Obsidian Vault integration service: search, read, create, and update markdown notes."""

from __future__ import annotations

import logging
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import yaml

from .models import NoteDetail, NoteSummary

logger = logging.getLogger(__name__)

_FRONTMATTER_RE = re.compile(r"\A---\s*\r?\n(.*?)\r?\n---\s*(?:\r?\n|$)", re.DOTALL)
_WIKILINK_RE = re.compile(r"\[\[([^\]\|#]+)(?:#[^\]\|]+)?(?:\|[^\]]+)?\]\]")
_INLINE_TAG_RE = re.compile(r"(?:^|\s)#([A-Za-zÀ-ÿ0-9_/-]+)")
_HEADING_RE = re.compile(r"^#\s+(.+)$", re.MULTILINE)


def parse_markdown(raw: str) -> Tuple[Dict[str, Any], str]:
    """Split a markdown document into (frontmatter_dict, body)."""
    match = _FRONTMATTER_RE.match(raw)
    if not match:
        return {}, raw
    yaml_block = match.group(1)
    body = raw[match.end() :]
    try:
        parsed = yaml.safe_load(yaml_block)
        if not isinstance(parsed, dict):
            parsed = {}
    except Exception:
        parsed = {}
    return parsed, body


def serialize_markdown(frontmatter: Dict[str, Any], body: str) -> str:
    """Serialize frontmatter dict and markdown body back into a .md document."""
    if not frontmatter:
        return body
    yaml_text = yaml.safe_dump(
        frontmatter,
        allow_unicode=True,
        sort_keys=False,
        default_flow_style=False,
    ).strip()
    clean_body = body.lstrip("\r\n")
    return f"---\n{yaml_text}\n---\n\n{clean_body}"


def extract_tags(frontmatter: Dict[str, Any], body: str) -> List[str]:
    """Collect normalized unique tags from YAML frontmatter and inline #tags."""
    tags: List[str] = []
    seen = set()

    fm_tags = frontmatter.get("tags") or frontmatter.get("tag")
    if isinstance(fm_tags, str):
        candidates = [t.strip() for t in re.split(r"[,\s]+", fm_tags) if t.strip()]
    elif isinstance(fm_tags, list):
        candidates = [str(t).strip() for t in fm_tags if str(t).strip()]
    else:
        candidates = []

    for t in candidates:
        norm = t.lstrip("#").lower()
        if norm and norm not in seen:
            seen.add(norm)
            tags.append(norm)

    # Strip fenced code blocks before scanning inline tags
    body_no_code = re.sub(r"```.*?```", "", body, flags=re.DOTALL)
    for m in _INLINE_TAG_RE.finditer(body_no_code):
        norm = m.group(1).lower()
        # Skip hex colors or purely numeric fragments
        if norm.isdigit() or re.fullmatch(r"[0-9a-f]{3,8}", norm):
            continue
        if norm not in seen:
            seen.add(norm)
            tags.append(norm)

    return tags


def extract_wikilinks(body: str) -> List[str]:
    """Extract unique [[wikilink]] targets from markdown body."""
    seen = set()
    links: List[str] = []
    for m in _WIKILINK_RE.finditer(body):
        target = m.group(1).strip()
        if target and target not in seen:
            seen.add(target)
            links.append(target)
    return links


def extract_title(path: Path, frontmatter: Dict[str, Any], body: str) -> str:
    """Resolve best display title for a note."""
    fm_title = frontmatter.get("title")
    if isinstance(fm_title, str) and fm_title.strip():
        return fm_title.strip()
    heading = _HEADING_RE.search(body)
    if heading:
        return heading.group(1).strip()
    return path.stem


def make_excerpt(body: str, max_len: int = 180) -> str:
    """Create a concise plain-text excerpt from markdown body."""
    text = re.sub(r"```.*?```", " ", body, flags=re.DOTALL)
    text = re.sub(r"^#+\s*", "", text, flags=re.MULTILINE)
    text = re.sub(r"\[\[([^\]|]+)(?:\|([^\]]+))?\]\]", lambda m: m.group(2) or m.group(1), text)
    text = re.sub(r"[*_`>]+", "", text)
    text = re.sub(r"\s+", " ", text).strip()
    if len(text) <= max_len:
        return text
    return text[: max_len - 1].rstrip() + "…"


class ObsidianService:
    """Manages safe read/write/search operations against an Obsidian Vault."""

    def __init__(self, vault_path: Path) -> None:
        self.vault_path = vault_path.resolve()

    def set_vault_path(self, vault_path: Path) -> None:
        self.vault_path = vault_path.resolve()

    def status(self) -> Dict[str, Any]:
        exists = self.vault_path.exists() and self.vault_path.is_dir()
        note_count = 0
        if exists:
            note_count = sum(1 for _ in self._iter_markdown_files())
        return {
            "connected": exists,
            "path": str(self.vault_path),
            "note_count": note_count,
        }

    def _iter_markdown_files(self) -> List[Path]:
        if not self.vault_path.exists() or not self.vault_path.is_dir():
            return []
        files: List[Path] = []
        for path in self.vault_path.rglob("*.md"):
            # Skip hidden folders such as .obsidian, .trash, .git
            try:
                rel = path.relative_to(self.vault_path)
            except ValueError:
                continue
            if any(part.startswith(".") for part in rel.parts):
                continue
            if path.is_file():
                files.append(path)
        files.sort(key=lambda p: p.stat().st_mtime, reverse=True)
        return files

    def _safe_resolve_note(self, identifier: str) -> Optional[Path]:
        """Resolve a note by relative path or wikilink/stem safely inside the vault."""
        if not self.vault_path.exists():
            return None

        cleaned = identifier.strip().strip("[]").split("|", 1)[0].split("#", 1)[0].strip()
        if not cleaned:
            return None

        # Normalize separators
        rel_candidate = cleaned.replace("\\", "/").lstrip("/")
        if not rel_candidate.lower().endswith(".md"):
            rel_with_ext = rel_candidate + ".md"
        else:
            rel_with_ext = rel_candidate

        # 1) Direct relative path match (guarded against traversal)
        for candidate_str in (rel_with_ext, rel_candidate):
            try:
                candidate = (self.vault_path / candidate_str).resolve()
                candidate.relative_to(self.vault_path)
                if candidate.is_file() and candidate.suffix.lower() == ".md":
                    return candidate
            except (ValueError, OSError):
                continue

        # 2) Fallback: match by filename stem (Obsidian wikilink behavior)
        target_stem = Path(cleaned).stem.lower()
        target_name = cleaned.lower()
        for path in self._iter_markdown_files():
            if path.stem.lower() == target_stem or path.name.lower() == target_name:
                return path
        return None

    def _build_summary(self, path: Path, raw: Optional[str] = None) -> NoteSummary:
        if raw is None:
            raw = path.read_text(encoding="utf-8", errors="replace")
        fm, body = parse_markdown(raw)
        rel = path.relative_to(self.vault_path).as_posix()
        stat = path.stat()
        mtime = datetime.fromtimestamp(stat.st_mtime, tz=timezone.utc).isoformat()
        return NoteSummary(
            name=path.stem,
            relative_path=rel,
            title=extract_title(path, fm, body),
            tags=extract_tags(fm, body),
            excerpt=make_excerpt(body),
            modified_at=mtime,
        )

    def list_notes(self, limit: int = 200) -> List[NoteSummary]:
        summaries: List[NoteSummary] = []
        for path in self._iter_markdown_files()[:limit]:
            try:
                summaries.append(self._build_summary(path))
            except Exception as exc:
                logger.debug("Skipping unreadable note %s: %s", path, exc)
        return summaries

    def search_notes(
        self,
        query: str = "",
        tag: str = "",
        limit: int = 15,
    ) -> List[NoteSummary]:
        """Search notes by title, filename, content, and/or tag."""
        q = query.strip().lower()
        norm_tag = tag.strip().lstrip("#").lower()
        scored: List[Tuple[int, NoteSummary]] = []

        for path in self._iter_markdown_files():
            try:
                raw = path.read_text(encoding="utf-8", errors="replace")
            except Exception:
                continue

            fm, body = parse_markdown(raw)
            tags = extract_tags(fm, body)
            if norm_tag and not any(t == norm_tag or t.startswith(norm_tag + "/") for t in tags):
                continue

            title = extract_title(path, fm, body)
            score = 0
            if q:
                title_l = title.lower()
                stem_l = path.stem.lower()
                body_l = body.lower()
                if q == stem_l or q == title_l:
                    score += 100
                elif q in stem_l or q in title_l:
                    score += 50
                if any(q in t for t in tags):
                    score += 30
                count = body_l.count(q)
                if count:
                    score += min(count * 5, 25)
                if score == 0:
                    continue
            else:
                score = 1

            summary = self._build_summary(path, raw=raw)
            scored.append((score, summary))

        scored.sort(key=lambda item: (item[0], item[1].modified_at), reverse=True)
        return [item[1] for item in scored[:limit]]

    def read_note(self, identifier: str) -> Optional[NoteDetail]:
        path = self._safe_resolve_note(identifier)
        if path is None:
            return None
        raw = path.read_text(encoding="utf-8", errors="replace")
        fm, body = parse_markdown(raw)
        summary = self._build_summary(path, raw=raw)
        return NoteDetail(
            **summary.model_dump(),
            frontmatter=fm,
            wikilinks=extract_wikilinks(body),
            content=body,
        )

    def _sanitize_relative_path(self, title_or_path: str) -> Path:
        raw = title_or_path.strip().replace("\\", "/").lstrip("/")
        if not raw:
            raise ValueError("El nombre o ruta de la nota no puede estar vacío.")
        # Strip unsafe characters from path segments
        parts = []
        for segment in raw.split("/"):
            seg = segment.strip()
            if not seg or seg in (".", ".."):
                continue
            seg = re.sub(r'[<>:"|?*\x00-\x1f]', "-", seg).strip()
            if seg:
                parts.append(seg)
        if not parts:
            raise ValueError("Ruta de nota inválida.")
        if not parts[-1].lower().endswith(".md"):
            parts[-1] = f"{parts[-1]}.md"

        target = (self.vault_path / Path(*parts)).resolve()
        target.relative_to(self.vault_path)
        return target

    def write_note(
        self,
        title_or_path: str,
        content: str,
        *,
        tags: Optional[List[str]] = None,
        frontmatter: Optional[Dict[str, Any]] = None,
        mode: str = "upsert",  # "create", "overwrite", "append", "upsert"
    ) -> NoteDetail:
        """Create or update a markdown note in the Obsidian Vault."""
        self.vault_path.mkdir(parents=True, exist_ok=True)
        existing_path = self._safe_resolve_note(title_or_path)
        target_path = existing_path or self._sanitize_relative_path(title_or_path)
        target_path.parent.mkdir(parents=True, exist_ok=True)

        now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M")

        if mode == "create" and target_path.exists():
            raise FileExistsError(f"La nota '{target_path.name}' ya existe.")

        if target_path.exists() and mode in ("append", "upsert"):
            raw_existing = target_path.read_text(encoding="utf-8", errors="replace")
            existing_fm, existing_body = parse_markdown(raw_existing)
            merged_fm = dict(existing_fm)
            if frontmatter:
                merged_fm.update(frontmatter)
            if tags:
                current_tags = extract_tags(merged_fm, "")
                for t in tags:
                    norm = t.strip().lstrip("#").lower()
                    if norm and norm not in current_tags:
                        current_tags.append(norm)
                merged_fm["tags"] = current_tags
            merged_fm["updated"] = now_iso

            if mode == "append":
                separator = "\n\n" if existing_body.strip() else ""
                new_body = f"{existing_body.rstrip()}{separator}{content.strip()}\n"
            else:
                new_body = content.strip() + "\n"
            final_text = serialize_markdown(merged_fm, new_body)
        else:
            new_fm = dict(frontmatter or {})
            if tags:
                new_fm["tags"] = [t.strip().lstrip("#").lower() for t in tags if t.strip()]
            new_fm.setdefault("created", now_iso)
            new_fm["updated"] = now_iso
            # Also handle if caller passed raw frontmatter inside content
            content_fm, content_body = parse_markdown(content)
            if content_fm:
                merged = {**content_fm, **new_fm}
                final_text = serialize_markdown(merged, content_body.strip() + "\n")
            else:
                final_text = serialize_markdown(new_fm, content.strip() + "\n")

        target_path.write_text(final_text, encoding="utf-8")
        detail = self.read_note(target_path.relative_to(self.vault_path).as_posix())
        assert detail is not None
        return detail

    def build_notes_context(self, note_names: List[str], max_chars_per_note: int = 4000) -> str:
        """Render referenced Obsidian notes into a structured prompt context block."""
        if not note_names:
            return ""
        blocks: List[str] = []
        seen = set()
        for name in note_names:
            key = name.strip().lower()
            if not key or key in seen:
                continue
            seen.add(key)
            detail = self.read_note(name)
            if not detail:
                continue
            body = detail.content.strip()
            if len(body) > max_chars_per_note:
                body = body[:max_chars_per_note].rstrip() + "\n... [nota truncada]"
            tags_str = ", ".join(f"#{t}" for t in detail.tags) if detail.tags else "sin etiquetas"
            links_str = ", ".join(f"[[{l}]]" for l in detail.wikilinks) if detail.wikilinks else "ninguno"
            blocks.append(
                f"### Nota: [[{detail.name}]] ({detail.relative_path})\n"
                f"- Título: {detail.title}\n"
                f"- Etiquetas: {tags_str}\n"
                f"- Wikilinks: {links_str}\n\n"
                f"{body}"
            )
        if not blocks:
            return ""
        return "## Contexto de notas de Obsidian referenciadas\n\n" + "\n\n---\n\n".join(blocks)
