---
slug: extraccion-web
name: Extracción Web Estructurada
description: Extrae listas, tablas, precios, especificaciones o catálogos desde sitios web de forma precisa y sin ruido.
triggers:
  - extraer
  - extrae
  - precios
  - tabla
  - scraping
  - catálogo
  - lista
tags:
  - extraccion
  - datos
  - navegador
---

# Protocolo de Extracción Estructurada

1. **Inspección cuidadosa:** Espera a que cargue completamente el DOM dinámico y cierra únicamente avisos de cookies o modales que tapen el contenido principal.
2. **Normalización:** Unifica monedas, fechas (`YYYY-MM-DD`), unidades y nombres de columnas.
3. **Paginación controlada:** Si los datos están divididos en varias páginas, recorre las necesarias sin entrar en bucles; detente cuando no aparezcan registros nuevos.
4. **Cero alucinaciones:** Si un campo no aparece explícitamente en la página, márcalo como `N/D` en lugar de estimarlo.
5. **Salida limpia:** Devuelve los datos en una tabla Markdown clara o en un bloque JSON válido si el usuario lo solicita.
