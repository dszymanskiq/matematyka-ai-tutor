<p align="center">
  <img src="docs/images/tutor-mark.svg" alt="" width="84" height="84">
</p>

<h1 align="center">Whiteboard AI Tutor</h1>

<p align="center">A voice tutor that works through ideas with you on a shared whiteboard.</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#model-configuration">Model configuration</a> ·
  <a href="#voice">Voice</a> ·
  <a href="#architecture">Architecture</a>
</p>

![Illustrated English lesson showing the tangent to x squared at x equals one, with a slope calculation and an English tutor caption](docs/images/whiteboard-lesson-en.png)

<p align="center"><sub>Illustrated English lesson</sub></p>

Choose a topic, ask a question out loud, or sketch what you’re working on. The
tutor can read the board and add diagrams, labels, or LaTeX equations as it
explains. Draw and erase on the scrollable canvas, resume saved lessons, and set
your own teaching preferences before starting a lesson.

<details>
<summary>Read the example conversation</summary>

**Learner** “Can you show me what the derivative means at x = 1?”

**Tutor** “It’s the slope of the tangent. Let’s draw it on the graph of x
squared.”

**Learner** “How do we get a slope of two?”

**Tutor** “The tangent rises two units for every unit to the right.”

</details>

## Quick start

You’ll need Docker with Compose, a browser with microphone access, and a model
that accepts images. Use an OpenAI-compatible endpoint or a local Ollama model.

```sh
git clone https://github.com/dszymanskiq/whiteboard-ai-tutor.git
cd whiteboard-ai-tutor
cp .env.example .env
```

Set `DEMO_EMAIL` and `DEMO_PASSWORD` in `.env` to seed a local account, then
pick a [model configuration](#model-configuration). To hear spoken replies,
complete the optional [Phonon setup](#voice).

```sh
docker compose up --build --wait
```

Open [http://localhost:3000](http://localhost:3000), sign in with the demo
account, and select **Start a new lesson**. Allow microphone access, then try
asking, “Can you show me why the derivative of x squared is two x?” Set
`FRONTEND_PORT` in `.env` to use another local port.

Stop the stack with `docker compose down`. Saved lessons stay in the PostgreSQL
volume.

## Model configuration

Pick a vision-capable model so the tutor can read snapshots of the board. The
provider handles model inference while speech recognition and synthesis run in
the tutor service.

### OpenAI-compatible endpoint

```dotenv
TUTOR_PROVIDER=openai
TUTOR_OPENAI_BASE_URL=https://your-provider.example/v1
TUTOR_OPENAI_API_KEY=your_api_key
TUTOR_MODEL=your_vision_model_id
```

Use the base URL and model identifier from your provider. For OpenRouter, the
base URL is `https://openrouter.ai/api/v1`. You can optionally set
`TUTOR_OPENROUTER_PROVIDERS` to a JSON array of provider slugs in priority
order. Leave it empty for other endpoints.

### Ollama

Pull a vision model in [Ollama](https://ollama.com/) and set `OLLAMA_MODEL` to
its local name.

```dotenv
TUTOR_PROVIDER=ollama
OLLAMA_URL=http://host.docker.internal:11434
OLLAMA_MODEL=your_local_vision_model
```

Use an `OLLAMA_URL` reachable from the tutor container. Docker Desktop provides
`host.docker.internal` for a service running on your machine.

<details>
<summary>Generation and lesson history settings</summary>

Both model configurations can stay in `.env`. After changing `TUTOR_PROVIDER` or
other tutor settings, apply them with `docker compose up -d --wait tutor`.

| Setting                     | What it controls                                                                                                                                                                                                            |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TUTOR_MAX_TOKENS`          | Generation budget. The default is `5000` and covers speech, drawing commands, and reasoning tokens when counted by the provider.                                                                                            |
| `TUTOR_REASONING_EFFORT`    | A reasoning level supported by the model. Ollama also accepts `on` for models with a thinking toggle. A blank value disables reasoning for Ollama and OpenRouter and uses the endpoint default elsewhere.                   |
| `TUTOR_HISTORY_TOKEN_LIMIT` | Estimated history size before compaction. The default is `25000`, using four characters per token. The tutor summarizes the oldest portion and keeps recent turns verbatim. Saved transcripts retain the original messages. |

</details>

## Voice

Docker downloads
[Parakeet TDT 0.6B v3 Q4](https://huggingface.co/cstr/parakeet-tdt-0.6b-v3-GGUF)
at build time for multilingual speech recognition on CPU. The model download is
about 399 MiB.

For spoken replies, accept the terms for
[Phonon 40M PL](https://huggingface.co/gradium/phonon-40m-pl), create a
[Hugging Face read token](https://huggingface.co/settings/tokens), then run the
one-time setup and paste the token when prompted.

```sh
docker compose run --rm phonon-setup
```

Phonon playback is currently configured for Polish. Setup stores the model in
`./models/phonon` by default. Set `PHONON_MODEL_DIR` to use a different
directory, or set `HF_TOKEN` in `.env` for non-interactive setup. If the tutor
is already running, run `docker compose restart tutor` after downloading the
model. Replies appear as captions when the speech model is unavailable.

For the Polish male voice Michał, download the
[official voice file](https://huggingface.co/gradium/phonon-voices/resolve/bedb08b99d9e5470eb17fc0005b0049c7e54f748/voices/1JsurIoznDCTSXrT.safetensors)
as `models/phonon/voices/michal.safetensors` and set `PHONON_VOICE=michal` in
`.env`.

<details>
<summary>View a Polish lesson screenshot</summary>

![A Polish derivatives lesson with a curve, its tangent, and worked equations on the whiteboard](docs/images/whiteboard-lesson.png)

</details>

## Architecture

```mermaid
flowchart LR
    Browser["Browser"] <--> Web["Next.js"]
    Web <-->|"Session and lesson API"| API["Laravel"]
    Web <-->|"Voice and whiteboard WebSocket"| Tutor["FastAPI and LangChain"]
    Tutor -->|"Session check"| API
    API <--> DB[("PostgreSQL")]
    Tutor <-->|"Text and board images"| Model["Vision model"]
```

- [`frontend/`](frontend/) runs the lesson UI and forwards audio, snapshots, and
  lesson requests.
- [`backend/laravel/`](backend/laravel/) handles authentication, tutor settings,
  and saved lesson progress.
- [`backend/tutor/`](backend/tutor/) runs speech recognition and synthesis,
  streams model replies, and validates board edits.

With a hosted model, lesson text and board snapshots go to the configured
provider. The tutor service processes microphone audio locally.

## Development and troubleshooting

```sh
curl -fsS http://localhost:3000/api/health
```

Expect `{"laravel":"ok","tutor":"ok"}`. This checks service availability. Start
a lesson to test your model connection. If startup fails, check that a model is
configured in `.env`, then inspect `docker compose logs tutor api`. If the tutor
stays silent, check microphone permission, enable sound from the lesson toolbar
if prompted, and verify Phonon is installed for spoken replies.

Compose exposes the frontend on localhost. To run Next.js on the host, make the
Laravel and FastAPI services reachable and set their URLs in
`frontend/.env.local` as `LARAVEL_URL` and `TUTOR_URL`. From `frontend/`, run
`npm ci` and `npm run dev`. Use `npm run lint` and `npm run format:check` for
frontend checks. Repository conventions are in [AGENTS.md](AGENTS.md).

## Licenses

This repository currently has no project-wide license. The
[Parakeet model](https://huggingface.co/cstr/parakeet-tdt-0.6b-v3-GGUF) is
licensed under CC BY 4.0, and
[Phonon 40M PL](https://huggingface.co/gradium/phonon-40m-pl) is licensed under
CC BY-NC 4.0.
