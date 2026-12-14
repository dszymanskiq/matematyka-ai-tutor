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

## Voice lessons

Start [Ollama](https://ollama.com/) on your machine and pull the tutor model.

```sh
ollama pull qwen3:1.7b
```

Set `OLLAMA_URL` in `.env` if Ollama is reachable at an address other than
`http://host.docker.internal:11434` from Docker. Set `TUTOR_MODEL` to use
another local chat model.

Docker installs Vosk Small PL for Polish speech recognition. For Polish voice
playback, accept the [Phonon 40M PL terms](https://huggingface.co/gradium/phonon-40m-pl)
(CC BY-NC 4.0), then download the weights with the Hugging Face CLI.

```sh
hf auth login
hf download gradium/phonon-40m-pl --local-dir models/phonon \
  --include config.json tokenizer.json default-voice.safetensors model.q8.gguf
docker compose up --build --wait
```

Open a lesson and allow microphone access when the browser asks. The tutor
greets you in Polish. Speak when ready and pause to give it a turn. The
toolbar shows the voice status, captions, and microphone control. Speech
detection runs locally in the browser, and speaking again interrupts the tutor.
The conversation stays in the open lesson tab.

## Chat model via OpenRouter

To use DeepSeek through Together, set these values in the root `.env` and
restart the tutor service.

```dotenv
TUTOR_OPENAI_BASE_URL=https://openrouter.ai/api/v1
TUTOR_OPENAI_API_KEY=your_openrouter_key
TUTOR_MODEL=deepseek/deepseek-v4.1-flash-1017
TUTOR_OPENROUTER_PROVIDERS='["together"]'
```

```sh
docker compose up --build --wait tutor
```

DeepSeek V4.1 Flash uses OpenRouter's low reasoning effort. OpenRouter tries
the providers in list order and stays within the list. For
example, `TUTOR_OPENROUTER_PROVIDERS='["together","baseten"]'` tries Together
first and can use BaseTen as a fallback. The list takes precedence over the
single-provider setting `TUTOR_OPENROUTER_PROVIDER`.

For another OpenAI-compatible endpoint, set its base URL and model with both
provider settings empty. An empty base URL selects Ollama.

Voice detection, Vosk transcription, and Phonon playback run locally.
The configured chat model receives the transcript and recent messages.

## Project layout

- `frontend/` — Next.js and React frontend.
- `backend/laravel/` — Application API. [Official Laravel 13 scaffold](https://github.com/laravel/laravel/tree/v13.11.0)
- `backend/tutor/` — Internal FastAPI tutor service.
