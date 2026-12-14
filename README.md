# AI Tutor

A voice tutor with an interactive whiteboard. Choose a topic, talk it through,
and use the board for notes and sketches.

## Run with Docker

1. Copy [`.env.example`](.env.example) to `.env` in the repository root.
2. Set `DEMO_EMAIL` and `DEMO_PASSWORD` to create a demo account, then use a [model configuration example](#model-configuration) to connect your model.
3. For spoken replies, [accept the Phonon terms and get a read token](#voice),
   then run `docker compose run --rm phonon-setup`.

Start the services from the repository root.

```sh
docker compose up --build --wait
```

Open [http://localhost:3000](http://localhost:3000), sign in, and start a
lesson. Allow microphone access and pause after speaking to give the tutor a
turn.

## Model configuration

### OpenAI-compatible endpoint

Use the base URL and model identifier from your provider. For example,
OpenRouter uses `https://openrouter.ai/api/v1` as its base URL.

```dotenv
TUTOR_PROVIDER=openai
TUTOR_OPENAI_BASE_URL=https://your-provider.example/v1
TUTOR_OPENAI_API_KEY=your_api_key
TUTOR_MODEL=your_model_id
```

Set `TUTOR_OPENAI_API_KEY` if the endpoint requires it. OpenRouter also accepts
an optional `TUTOR_OPENROUTER_PROVIDERS` JSON array of provider slugs in priority
order. Leave it empty for other endpoints.

### Ollama

Start [Ollama](https://ollama.com/) and pull the model you want to use. Set
`OLLAMA_MODEL` to the name you pulled and `OLLAMA_URL` to an address reachable
from Docker.

```dotenv
TUTOR_PROVIDER=ollama
OLLAMA_URL=http://host.docker.internal:11434
OLLAMA_MODEL=your_model_name
```

Both configurations can stay in `.env`. Change `TUTOR_PROVIDER` and run
`docker compose up -d --wait tutor` to apply the change.

The configured chat model receives the transcript and lesson history.

## Voice

Docker installs Vosk Small PL for speech recognition. For Polish playback,
accept the [Phonon 40M PL terms](https://huggingface.co/gradium/phonon-40m-pl)
(CC BY-NC 4.0) and create a [Hugging Face read token](https://huggingface.co/settings/tokens).
Run the one-time setup and paste the token when prompted.

```sh
docker compose run --rm phonon-setup
```

Docker downloads the model to `PHONON_MODEL_DIR`, which defaults to
`./models/phonon`. For non-interactive setup, provide `HF_TOKEN` in `.env`.
If the tutor is already running, run `docker compose restart tutor` to load
the downloaded model.

The browser detects speech and streams it to Vosk for local transcription.
Phonon synthesizes each completed sentence locally as the model writes the rest
of the reply. The full conversation stays in the lesson tab and is sent with
each turn.

For the Polish male voice Michał, save the official
[voice file](https://huggingface.co/gradium/phonon-voices/resolve/bedb08b99d9e5470eb17fc0005b0049c7e54f748/voices/1JsurIoznDCTSXrT.safetensors)
as `models/phonon/voices/michal.safetensors` and set `PHONON_VOICE=michal`
in `.env`.

## Frontend development

When running Next.js outside Docker, set `LARAVEL_URL` and `TUTOR_URL` in
`frontend/.env.local` to service URLs reachable from your machine.

## Project layout

- `frontend/` — Next.js and React frontend.
- `backend/laravel/` — Application API. [Official Laravel 13 scaffold](https://github.com/laravel/laravel/tree/v13.11.0)
- `backend/tutor/` — Internal FastAPI tutor service.
