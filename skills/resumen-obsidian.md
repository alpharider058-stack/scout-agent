---
slug: resumen-obsidian
name: Resumen a Obsidian
description: Convierte contenido web, artículos o notas extensas en fichas limpias de conocimiento listas para el Vault de Obsidian.
triggers:
  - obsidian
  - guardar nota
  - resumen
  - resume
  - documentar
  - fichar
tags:
  - obsidian
  - conocimiento
  - notas
---

# Formato de Nota para Obsidian

Cuando guardes información en el Vault mediante `obsidian_write_note`, sigue esta estructura limpia:

- Usa títulos claros y descriptivos (sin caracteres especiales problemáticos).
- Incluye etiquetas YAML relevantes en minúsculas (por ejemplo: `resumen`, `fuente-web`, tema principal).
- Redacta en primera persona objetiva y concisa:
  - `## Idea central` (1 párrafo corto)
  - `## Puntos clave` (máximo 7 viñetas)
  - `## Conexiones` (añade `[[wikilinks]]` hacia notas existentes encontradas con `obsidian_search_notes`)
  - `## Fuentes` (enlaces Markdown `[título](url)`)
- Si ya existe una nota sobre el mismo tema, prefiere `mode="append"` con un subtítulo de fecha o actualiza sin perder notas previas del usuario.
