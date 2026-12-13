# matematyka.ai Tutor

Starter project for an AI math tutor with an interactive whiteboard.

## Run locally

With Docker Compose installed, run this from the repository root.

```sh
docker compose up --build --wait
```

Open the app at [http://localhost:3000](http://localhost:3000).
Compose starts PostgreSQL, and Laravel applies its migrations at startup.
To create a demo account, set `DEMO_EMAIL` and `DEMO_PASSWORD` in the root
`.env` before starting Compose. Each email is seeded once.

When running Next.js outside Docker, set `LARAVEL_URL` to the Laravel base URL
before building or starting the frontend.

## Project layout

- `frontend/` — Next.js and React frontend.
- `backend/laravel/` — Application API. [Official Laravel 13 scaffold](https://github.com/laravel/laravel/tree/v13.11.0)
- `backend/tutor/` — Internal FastAPI tutor service.
