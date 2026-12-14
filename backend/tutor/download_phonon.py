import os
import sys
from getpass import getpass
from pathlib import Path

from huggingface_hub import hf_hub_download
from huggingface_hub.errors import GatedRepoError, HfHubHTTPError

repo = "gradium/phonon-40m-pl"
model_dir = Path("/models/phonon")
files = ["config.json", "tokenizer.json", "default-voice.safetensors", "model.q8.gguf"]
missing = [name for name in files if not (model_dir / name).is_file()]
if not missing:
    print("Phonon is already installed.")
    raise SystemExit(0)

token = os.environ.get("HF_TOKEN", "").strip()
if not token and sys.stdin.isatty():
    token = getpass("Hugging Face read token: ").strip()
if not token:
    raise SystemExit("Enter a Hugging Face read token or set HF_TOKEN before running setup.")

try:
    for name in missing:
        hf_hub_download(repo, filename=name, token=token, local_dir=model_dir)
except GatedRepoError:
    raise SystemExit(f"Accept the model terms at https://huggingface.co/{repo} and use a token with access.") from None
except HfHubHTTPError as error:
    if error.response.status_code == 401:
        raise SystemExit("Hugging Face rejected the token. Use a valid read token and try again.") from None
    raise

print("Phonon is ready for spoken replies.")
