# matematyka.ai Tutor

Starter project for an AI math tutor with an interactive whiteboard.

## Run locally

With Docker Compose installed, run this from the repository root.

```sh
docker compose up --build --wait
```

Open the app at [http://localhost:3000](http://localhost:3000).
Compose starts PostgreSQL, and Laravel applies its migrations at startup.

## Project layout

- `frontend/` — Next.js and React frontend.
- `backend/laravel/` — Application API. [Official Laravel 13 scaffold](https://github.com/laravel/laravel/tree/v13.11.0)
- `backend/tutor/` — Internal FastAPI tutor service.
