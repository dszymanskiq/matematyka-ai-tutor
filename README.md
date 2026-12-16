# AI Tutor

A voice tutor with an interactive whiteboard. Choose a topic, talk it through,
and use the board for notes and sketches.

## Run with Docker

1. Copy [`.env.example`](.env.example) to `.env` in the repository root.
2. Set `DEMO_EMAIL` and `DEMO_PASSWORD` to create a demo account.
3. Use a [model configuration example](#model-configuration) to connect your model.
4. For spoken replies, [accept the Phonon terms and get a read token](#voice),
   then run `docker compose run --rm phonon-setup`. This step is optional for
   text replies.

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

`TUTOR_MAX_TOKENS` caps generated tokens for either connection and defaults to
`5000`. The budget covers speech and drawing commands and may also cover
reasoning tokens.
Set `TUTOR_REASONING_EFFORT` to a level your model and provider accept, such as
`low`, `medium`, or `high`. Ollama also accepts `on` for models that use a
thinking toggle. A blank value keeps reasoning off for Ollama and OpenRouter
and uses the provider default for other OpenAI-compatible endpoints. Use `none`
to request that reasoning be disabled explicitly.

Lessons save the full transcript. The tutor estimates history size at four
characters per token. The default `TUTOR_HISTORY_TOKEN_LIMIT` of 25,000 triggers
compaction at 100,000 characters of history text. The tutor summarizes the oldest
half by length, ending at a turn boundary, in the background. Recent messages
are sent verbatim, and the same summary is reused until the next compaction.

### Whiteboard vision

The board grows as you write near the bottom. The tutor sees a full-width crop
of up to four viewport heights, including the visible area and the work around
it. Tutor edits use the capture position even if you scroll during the reply.

Choose a model that supports image input. The tutor uses snapshots to read the
whiteboard. While speaking, it can draw, write text and LaTeX, and erase lines
or areas.

## Voice

Docker downloads a [Q4 build of NVIDIA Parakeet TDT 0.6B v3](https://huggingface.co/cstr/parakeet-tdt-0.6b-v3-GGUF)
(CC BY 4.0, about 399 MiB) for local CPU speech recognition. Parakeet detects the
spoken input language automatically.

Set `TUTOR_LANGUAGE` in `.env` to choose the tutor's spoken language and its
local Phonon model. English (`en`) is the default. These languages are
available in both Parakeet and Phonon.

| Code | Language |
| --- | --- |
| `de` | German |
| `en` | English |
| `es` | Spanish |
| `fi` | Finnish |
| `fr` | French |
| `it` | Italian |
| `nl` | Dutch |
| `pl` | Polish |
| `pt` | Portuguese |
| `sv` | Swedish |

For spoken replies, accept the terms on each Phonon model page you plan to use.
Each language has its own gated repository named `gradium/phonon-40m-<code>`.
English and Polish require separate acceptances.
[English model](https://huggingface.co/gradium/phonon-40m-en) ·
[Polish model](https://huggingface.co/gradium/phonon-40m-pl)

You can reuse the same Hugging Face read token if it has access to each selected
model. Paste it when setup prompts you, or provide `HF_TOKEN` in `.env` for
non-interactive setup. [Hugging Face tokens](https://huggingface.co/settings/tokens)

```sh
docker compose run --rm phonon-setup
docker compose up -d --wait tutor
```

Setup places the model in a language subdirectory of `PHONON_MODEL_DIR`, which
defaults to `./models/phonon`. The app also supports an existing Polish model at
the root of that directory for `TUTOR_LANGUAGE=pl`.

Open **Tutor settings → Microphone calibration** to sample your room and voice,
see a live transcript, and save speech detection settings for your microphone
in this browser. During lessons, Parakeet transcribes each speaking turn once
you pause. Phonon synthesizes each completed sentence as the model writes.

For the Polish male voice Michał, save the official
[voice file](https://huggingface.co/gradium/phonon-voices/resolve/bedb08b99d9e5470eb17fc0005b0049c7e54f748/voices/1JsurIoznDCTSXrT.safetensors)
as `models/phonon/pl/voices/michal.safetensors` in a new installation and set
`TUTOR_LANGUAGE=pl` and `PHONON_VOICE=michal` in `.env`.

## Frontend development

The default Compose configuration publishes only the frontend port. To run
Next.js on the host, make Laravel and FastAPI reachable from your machine and
set `LARAVEL_URL` and `TUTOR_URL` to their URLs in `frontend/.env.local`.

## Project layout

- `frontend/` — Next.js and React frontend.
- `backend/laravel/` — Application API. [Official Laravel 13 scaffold](https://github.com/laravel/laravel/tree/v13.11.0)
- `backend/tutor/` — Internal FastAPI tutor service.
