# Scout — Agente Autónomo (NVIDIA NIM + Browser + Obsidian + Skills + MCP)

Aplicación web full-stack lista para producción y despliegue 24/7 en Docker. Permite controlar un agente autónomo de IA con navegador Chromium en tiempo real, memoria persistente en **Obsidian**, sistema dinámico de **Skills** en Markdown y cliente **MCP** (`stdio` y `SSE`), con interfaz minimalista estilo Apple.

## Estructura del proyecto

```text
├── backend/                  # FastAPI + WebSockets + browser-use + MCP + Obsidian + Skills
│   ├── app/
│   │   ├── main.py           # Endpoints REST, WebSocket /ws y SPA estática
│   │   ├── agent_service.py  # Orquestador del agente, streaming CDP y limpieza de Chromium
│   │   ├── llm_wrapper.py    # Adaptador langchain-openai (ChatOpenAI) para NVIDIA NIM
│   │   ├── obsidian_service.py # Búsqueda, lectura (frontmatter/wikilinks) y escritura
│   │   ├── skills_service.py # Cargador dinámico de Skills (.md) y matching automático/@mención
│   │   ├── mcp_service.py    # Cliente oficial Python MCP (stdio y SSE)
│   │   ├── ws_manager.py     # Broadcast y caché de eventos/frames por WebSocket
│   │   ├── config.py         # Configuración desde .env
│   │   └── models.py         # Esquemas Pydantic
│   └── requirements.txt
├── frontend/                 # React + Vite + Tailwind CSS + Framer Motion + Lucide
├── skills/                   # Skills en Markdown (editables y recargables en caliente)
├── vault_data/               # Vault de Obsidian de ejemplo (o monta tu Vault real)
├── mcp_config.example.json   # Plantilla para servidores MCP (stdio / SSE)
├── .env.example              # Plantilla de variables de entorno
├── Dockerfile                # Multi-stage con Playwright + Chromium + tini (24/7)
└── docker-compose.yml        # Volúmenes persistentes, shm_size 2gb y límites de recursos
```

## 1. Configuración rápida

Copia los archivos de ejemplo:

```bash
cp .env.example .env
cp mcp_config.example.json mcp_config.json
```

Edita `.env` y rellena como mínimo:

- `NVIDIA_API_KEY`: tu API key de NVIDIA NIM.
- `NVIDIA_MODEL`: por defecto `qwen/qwen4-35b-a3b` (`NVIDIA_BASE_URL=https://integrate.api.nvidia.com/v1`).
- `USE_VISION`: `false` para modo DOM/texto (recomendado si el endpoint no soporta visión).
- `OBSIDIAN_VAULT_PATH`: ruta a tu Vault de Obsidian (en Docker se monta en `/vault`).
- `OBSIDIAN_SKILLS_SUBFOLDER`: opcional, subcarpeta dentro de tu Vault con Skills `.md` extra.

## 2. Arranque en Docker (24/7)

```bash
docker compose up -d --build
```

Abre `http://localhost:8000` en tu navegador.

- En `docker-compose.yml` puedes cambiar `./vault_data:/vault` por la ruta absoluta de tu Vault real de Obsidian (por ejemplo `"/ruta/a/mi-vault:/vault"`).
- `tini` actúa como PID 1 y `shm_size: "2gb"` evita cuelgues de Chromium y procesos zombi en ejecución continua.
- Todos los cambios en `./skills` y `./mcp_config.json` pueden recargarse desde el modal **Ajustes** sin reconstruir la imagen.

## 3. Arranque en desarrollo local

### Backend (Python 3.11+)

```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate  |  Linux/macOS: source .venv/bin/activate
pip install -r requirements.txt
playwright install chromium
cd ..
uvicorn backend.app.main:app --host 0.0.0.0 --port 8000 --reload
```

### Frontend (Node 20+)

```bash
cd frontend
npm install
npm run dev
```

Abre `http://localhost:5173`. Vite redirige automáticamente `/api` y `/ws` al backend en el puerto `8000`.

## 4. Uso de Skills y Obsidian

- **Skills manuales:** pulsa un chip `@skill` sobre el feed o escribe `@nombre-skill` en el comando.
- **Skills automáticas:** el backend detecta automáticamente skills relevantes según `triggers`, `tags` y descripción del frontmatter YAML. También el agente puede cargarlas dinámicamente con `load_skill`.
- **Notas de Obsidian:** escribe `[[` en la barra de comandos para autocompletar e inyectar notas del Vault como contexto directo de la tarea.
- **Servidores MCP:** añade servidores `stdio` o `sse` en `mcp_config.json`, quita `"disabled": true` y pulsa **Recargar** en Ajustes.
