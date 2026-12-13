from fastapi import FastAPI

app = FastAPI(title="matematyka.ai Tutor")


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}
