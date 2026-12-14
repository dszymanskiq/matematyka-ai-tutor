# matematyka.ai Tutor

A voice-first math tutor with an interactive whiteboard.

## Run locally

Configure DeepSeek through OpenRouter in the root `.env`.

```dotenv
TUTOR_PROVIDER=openai
TUTOR_OPENAI_BASE_URL=https://openrouter.ai/api/v1
TUTOR_OPENAI_API_KEY=your_openrouter_key
TUTOR_MODEL=deepseek/deepseek-v4.1-flash-1017
TUTOR_OPENROUTER_PROVIDERS='["together"]'
```

DeepSeek uses low reasoning effort and defaults to Together on OpenRouter.
Set `TUTOR_OPENROUTER_PROVIDERS='["together","makora"]'` to allow Makora as a fallback.
Set `DEMO_EMAIL` and `DEMO_PASSWORD` in `.env` to create a demo account.

Docker installs Vosk Small PL for speech recognition. For Polish playback,
accept the [Phonon 40M PL terms](https://huggingface.co/gradium/phonon-40m-pl)
(CC BY-NC 4.0) and download the voice with the Hugging Face CLI.

```sh
hf auth login
hf download gradium/phonon-40m-pl --local-dir models/phonon \
  --include config.json tokenizer.json default-voice.safetensors model.q8.gguf
docker compose up --build --wait
```

Open [http://localhost:3000](http://localhost:3000), sign in, and start a
lesson. Allow microphone access and pause after speaking to give the tutor a
turn. The browser streams speech to Vosk. Phonon speaks completed sentences as
the chat model writes the rest of the reply.
The full conversation stays in the lesson tab and is sent with each turn.

When running Next.js outside Docker, set `LARAVEL_URL` and `TUTOR_URL` to the
corresponding service URLs.

For the Polish male voice Michał, save the official
[voice file](https://huggingface.co/gradium/phonon-voices/resolve/bedb08b99d9e5470eb17fc0005b0049c7e54f748/voices/1JsurIoznDCTSXrT.safetensors)
as `models/phonon/voices/michal.safetensors` and set `PHONON_VOICE=michal`
in `.env`.

## Other model endpoints

For a local model, start [Ollama](https://ollama.com/), run `ollama pull qwen3:1.7b`,
and set `TUTOR_PROVIDER=ollama` and `OLLAMA_MODEL=qwen3:1.7b`.
Override `OLLAMA_URL` if Ollama is reachable at a different address than
`http://host.docker.internal:11434` from Docker.

For another OpenAI-compatible endpoint, set `TUTOR_PROVIDER=openai`,
`TUTOR_OPENAI_BASE_URL`, and `TUTOR_MODEL`. Provide `TUTOR_OPENAI_API_KEY` if
required and leave `TUTOR_OPENROUTER_PROVIDERS` empty.

Keep both configurations in `.env` and change `TUTOR_PROVIDER` to switch.
Run `docker compose up -d --wait tutor` to apply the change.

The chat model receives the transcript and lesson history. Voice detection,
transcription, and playback run locally.

## Project layout

- `frontend/` — Next.js and React frontend.
- `backend/laravel/` — Application API. [Official Laravel 13 scaffold](https://github.com/laravel/laravel/tree/v13.11.0)
- `backend/tutor/` — Internal FastAPI tutor service.
