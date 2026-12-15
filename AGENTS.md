# Working on matematyka.ai Tutor

## Architecture

- `frontend/` contains the student interface. Next.js forwards same-origin requests for `/api/*` and `/sanctum/csrf-cookie` to Laravel.
- Keep the public API, authentication, and persistent lesson state in `backend/laravel/`.
- Implement tutor turns in `backend/tutor/`. Next.js forwards `/tutor/voice` to the FastAPI WebSocket. FastAPI checks the session and turn limits with Laravel.

## Run and verify

From the repository root, start the stack with `docker compose up --build --wait`.
After changing how services communicate, run `curl -fsS http://localhost:3000/api/health`.
Expect `{"laravel":"ok","tutor":"ok"}`. If you set `FRONTEND_PORT`, use that port in the URL.

For frontend changes, run `npm ci` in `frontend/`, then `npm run lint` and `npm run format:check`.

## Language

Use English for interface text, repository documentation, and pull request titles and descriptions.
Write tutor prompts in English and have the tutor reply in the learner's language.
