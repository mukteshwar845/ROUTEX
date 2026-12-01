# ROUTEX

**One Chat. Multiple Models. Intelligent Routing.**

ROUTEX is a production-ready AI conversational workspace and intelligent LLM model routing platform. It pairs a ChatGPT-inspired conversational UI with a 5-stage routing engine that analyzes request complexity, decomposes multi-part prompts, selects the least expensive capable model across local (Ollama) and cloud providers, validates response quality, and escalates automatically when needed.

---

## 1. Project Overview

Modern teams often send simple extraction or formatting prompts to expensive frontier models while also lacking visibility into token expenditure. ROUTEX solves this by placing an auditable routing engine behind a natural chat interface:

- Simple tasks route to **Local Tier** (Ollama, $0 token cost).
- Moderate tasks route to **Balanced Tier** (cost-efficient cloud models).
- Deep reasoning, complex coding, and architecture tasks route to **Premium Tier**—or escalate there automatically only when lower-tier validation fails.

---

## 2. Features

- **ChatGPT-Inspired Conversational Workspace**: Collapsible sidebar, date-grouped history (`Today`, `Yesterday`, `Previous 7 Days`, `Previous 30 Days`), search, rename, archive, delete, share links, dark/light themes.
- **Real-Time SSE Streaming**: Token streaming with cancellation (`Stop generation`), partial response recovery, message editing, regeneration, and "Retry with another model".
- **Rich Response Rendering**: Markdown, GFM tables, KaTeX mathematical expressions, and syntax-highlighted code blocks with line numbers, copy, download, and expanded modal view.
- **Intelligent 5-Stage Routing Engine**:
  1. **Analyze**: Multi-signal complexity scoring (`0–100`), category detection, reasoning depth, context/output token estimation, and capability matching.
  2. **Split**: Decomposes multi-part requests into subtasks with dependency ordering and concurrent execution for independent subtasks.
  3. **Select**: Chooses the least expensive enabled, connected model meeting policy and capability requirements, respecting workspace budgets.
  4. **Execute**: Unified provider abstraction with timeouts, retries, and circuit breakers.
  5. **Verify & Escalate**: Task-specific structural validators with bounded automatic escalation up tiers.
- **Document & Image Processing**: Upload PDF, DOCX, CSV, TXT, code files, and images (`PNG`, `JPG`, `WEBP`) with server-side text extraction and chunked retrieval.
- **Transparent Cost & Performance Analytics**: Actual token usage and cost records compared against an explicit always-premium baseline, clearly distinguishing measured provider-reported usage from estimated counts.
- **Live Benchmarks & Routing Rules**: Run real side-by-side comparisons against a baseline model and configure workspace thresholds, budget caps, and overrides.
- **Authentication & Security**: JWT + HttpOnly cookie sessions, bcrypt password hashing, password reset tokens, workspace/user ownership enforcement, rate limiting, and zero browser exposure of provider API keys.

---

## 3. Architecture

```text
┌───────────────────────────┐      SSE / REST       ┌─────────────────────────────┐
│   React + Vite Frontend   │ ────────────────────▶ │       FastAPI Backend       │
│  Tailwind · Zustand · RQ  │ ◀──────────────────── │  Auth · Files · Analytics   │
└───────────────────────────┘                       └──────────────┬──────────────┘
                                                                   │
                                                    ┌──────────────▼──────────────┐
                                                    │  Intelligent Router Engine  │
                                                    │ Analyze → Split → Select →  │
                                                    │   Execute → Verify/Escalate │
                                                    └───────┬─────────────┬───────┘
                                                            │             │
                              ┌─────────────────────────────▼─┐         ┌─▼───────────────────────┐
                              │  Provider Abstraction Layer   │         │  PostgreSQL + Redis     │
                              │ Ollama · OpenAI · Anthropic · │         │ History · Costs · Cache │
                              │ Gemini · OpenRouter           │         └─────────────────────────┘
                              └───────────────────────────────┘
```

---

## 4. Prerequisites

- **Python** 3.12+ (tested on Python 3.13)
- **Node.js** 20+ and **npm** 10+
- **PostgreSQL** 16+ (or SQLite via `aiosqlite` for local dev/testing)
- **Redis** 7+ (falls back to in-memory cache/rate-limiter when Redis is offline in dev)
- **Ollama** (optional, for local models) and/or cloud provider API keys

---

## 5. Local Installation

```bash
git clone <your-repo-url> routex
cd routex
cp .env.example .env
```

### Backend Setup

```bash
cd backend
python -m venv .venv
# Windows:
.venv\Scripts\activate
# macOS/Linux:
# source .venv/bin/activate

pip install -r requirements.txt
```

### Frontend Setup

```bash
cd frontend
npm install
```

---

## 6. Environment Configuration

Edit `.env` at the project root (see `.env.example` for every variable):

- `SECRET_KEY`: Strong random signing secret (minimum 32 characters).
- `DATABASE_URL`: `postgresql+asyncpg://user:pass@host:5432/routex` (or `sqlite+aiosqlite:///./routex_dev.db` for local dev).
- `REDIS_URL`: `redis://localhost:6379/0`.
- `OLLAMA_BASE_URL`: `http://localhost:11434`.
- `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY`: Optional server-side keys.

---

## 7. Ollama Setup (Local Models)

1. Install Ollama from [ollama.com](https://ollama.com).
2. Pull local models matching the default registry or add any pulled model:
   ```bash
   ollama pull llama3.2:3b
   ollama pull qwen2.5-coder:7b
   ```
3. Ensure `OLLAMA_BASE_URL` points to your Ollama server (`http://localhost:11434` locally, or `http://host.docker.internal:11434` from Docker).
4. Click **Check All Connections** on the **Explore Models** page in ROUTEX; newly pulled Ollama models are automatically discovered.

---

## 8. Cloud Provider Setup

Set any combination of API keys in `.env` on the backend host:

- `OPENAI_API_KEY` (GPT-4o mini, GPT-4o)
- `ANTHROPIC_API_KEY` (Claude 3.5 Haiku, Claude 3.7 Sonnet)
- `GEMINI_API_KEY` (Gemini 2.0 Flash, Gemini 2.5 Pro)
- `OPENROUTER_API_KEY` (Llama 3.3 70B and OpenRouter models)

Restart the backend or click **Test Connection** on **Explore Models**. Keys remain strictly on the server and are never sent to browsers or written to logs.

---

## 9. Database Migrations

```bash
cd backend
alembic upgrade head
```

To generate a new migration after model changes:

```bash
alembic revision --autogenerate -m "describe_change"
```

---

## 10. Running Frontend and Backend

**Backend** (from `backend/`):
```bash
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

**Frontend** (from `frontend/`):
```bash
npm run dev
```

Open `http://localhost:5173`. Register your first account to automatically initialize your personal workspace and default routing policy.

---

## 11. Running Tests

**Backend tests & lint** (from `backend/`):
```bash
ruff check app tests
pytest -v
```

**Frontend tests, typecheck & build** (from `frontend/`):
```bash
npm run lint
npm test
npm run build
```

---

## 12. Docker Deployment

Start PostgreSQL, Redis, FastAPI backend (with automatic `alembic upgrade head`), and Nginx-served React frontend:

```bash
cp .env.example .env
# Update SECRET_KEY, POSTGRES_PASSWORD, and provider keys in .env
docker compose up --build -d
```

To also run Ollama inside Docker:
```bash
docker compose --profile local-ai up --build -d
```

Access the application at `http://localhost:3000` (API health at `http://localhost:8000/health`).

---

## 13. Production Deployment & Backup Guidance

1. Set `ENVIRONMENT=production`, `COOKIE_SECURE=true`, and an explicit `CORS_ORIGINS` list matching your HTTPS domain.
2. Put a TLS reverse proxy (Caddy, Nginx, Traefik, or cloud ALB) in front of the frontend/backend with SSE buffering disabled (`X-Accel-Buffering: no`).
3. **PostgreSQL Backups**:
   ```bash
   docker compose exec postgres pg_dump -U "$POSTGRES_USER" -Fc "$POSTGRES_DB" > routex_$(date +%F).dump
   ```
   Restore with `pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean routex_YYYY-MM-DD.dump`.
4. **Uploaded Files**: Persist and snapshot the `uploads_data` volume alongside database backups.
5. **Monitoring**: Poll `/health` and `/api/v1/health` for database and Redis status, and monitor structured JSON logs emitted by `structlog` in production mode.

