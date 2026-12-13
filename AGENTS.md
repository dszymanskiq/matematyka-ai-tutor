# Working on matematyka.ai Tutor

## Architecture

- `frontend/` contains the student interface in Next.js. Browser requests use `/api/*` on the same origin, and Next.js forwards them to Laravel.
- Keep the public API, authentication, and persistent lesson state in `backend/laravel/`.
- Implement tutor turns in `backend/tutor/`. Laravel calls FastAPI over the Compose network.

## Run and verify

From the repository root, start the stack with `docker compose up --build --wait`.
After changing how services communicate, run `curl -fsS http://localhost:3000/api/health`.
Expect `{"laravel":"ok","tutor":"ok"}`. If you set `FRONTEND_PORT`, use that port in the URL.

## Language

Use English for interface text, repository documentation, and pull request titles and descriptions.
