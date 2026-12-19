---
slug: investigacion-profunda
name: Investigación Profunda
description: Flujo estructurado para investigar un tema en fuentes fiables, contrastar datos y documentar hallazgos con citas en Obsidian.
triggers:
  - investigar
  - investiga
  - investigación
  - fuentes
  - compara
  - análisis
tags:
  - investigacion
  - web
  - obsidian
---

# Reglas de Investigación Profunda

1. **Memoria previa primero:** Antes de navegar, usa `obsidian_search_notes` para comprobar si ya existen notas relacionadas en el Vault y evitar trabajo duplicado.
2. **Múltiples fuentes:** Consulta al menos 3 fuentes primarias o independientes antes de llegar a una conclusión.
3. **Verificación de fechas y datos:** Prioriza documentación oficial, comunicados recientes y estudios verificables. Cita siempre la URL exacta y la fecha cuando sea relevante.
4. **Síntesis accionable:** Estructura la respuesta final con:
   - Resumen ejecutivo (3–5 líneas)
   - Hallazgos clave con viñetas concisas
   - Comparativa o tabla si hay varias opciones
   - Fuentes consultadas
5. **Persistencia en Obsidian:** Si el usuario pide guardar el resultado (o si es un informe extenso), crea o actualiza una nota en `Investigaciones/` con frontmatter YAML (`tags`, `sources`) y enlaza conceptos existentes con `[[wikilinks]]`.
