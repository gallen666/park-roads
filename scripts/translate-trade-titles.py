"""Add searchable Chinese translations to public source titles; never reads company profiles."""
import argparse
import hashlib
import json
import re
import subprocess
import tempfile
from pathlib import Path

import ctranslate2
import sentencepiece

MODEL = "gaudi/opus-mt-en-zh-ctranslate2"
REVISION = "dcd22168f08b99dd34c62bc2195e31dc2f04e90b"
FILES = {
    "config.json": None,
    "shared_vocabulary.json": None,
    "model.bin": "f24c2bb82368f7de0196882de1d8b644d2aa54ae2439c3142f263de8a64ea2a9",
    "source.spm": "5775ddc9e3ff2fae91554da56468ad35ff56edaba870fea74447bc7234bfdaa8",
    "target.spm": "81dc94efa84e4025ef38d25d5d07429fe41e3eb29d44003f1db6fe98487b0052",
}


def fetch_weights(folder):
    folder.mkdir(parents=True, exist_ok=True)
    for name, checksum in FILES.items():
        dest = folder / name
        if not dest.exists():
            url = f"https://huggingface.co/{MODEL}/resolve/{REVISION}/{name}"
            temp = dest.with_suffix(".partial")
            subprocess.run(["curl", "--fail", "--silent", "--show-error", "--location",
                            "--retry", "2", "--connect-timeout", "8", "--max-time", "90",
                            "--output", str(temp), url], check=True)
            temp.replace(dest)
        if checksum:
            with dest.open("rb") as stream:
                if hashlib.file_digest(stream, "sha256").hexdigest() != checksum:
                    dest.unlink()
                    raise ValueError(f"Public model checksum mismatch for {name}")


def translate(feed_path, weights):
    feed = json.loads(feed_path.read_text())
    rows = feed["records"]
    if not rows:
        return
    fetch_weights(weights)
    translator = ctranslate2.Translator(str(weights), device="cpu", compute_type="int8", intra_threads=2)
    source = sentencepiece.SentencePieceProcessor(model_file=str(weights / "source.spm"))
    target = sentencepiece.SentencePieceProcessor(model_file=str(weights / "target.spm"))
    english = [r for r in rows if r.get("titleLanguage", "en").lower() in {"en", "english"}]
    titles = list(dict.fromkeys(r["title"] for r in english if re.search(r"[A-Za-z]{3}", r["title"])))
    chinese = {}
    for i in range(0, len(titles), 16):
        batch = titles[i:i + 16]
        tokens = [source.encode(title[:480], out_type=str)[:140] + ["</s>"] for title in batch]
        result = translator.translate_batch(tokens, beam_size=2, max_decoding_length=140)
        for title, translation in zip(batch, result):
            text = target.decode(translation.hypotheses[0]).strip()
            if re.search(r"[\u3400-\u9fff]", text) and not re.search(r"(.{2,12})\1{4,}", text):
                chinese[title] = text
    for row in english:
        if row["title"] in chinese:
            row["titleZh"] = chinese[row["title"]]
            row["translation"] = "opus-mt-en-zh"
    tmp = feed_path.with_suffix(".translated.tmp")
    tmp.write_text(json.dumps(feed, ensure_ascii=False, separators=(",", ":")) + "\n")
    tmp.replace(feed_path)
    print(f"Translated {sum('titleZh' in r for r in rows)}/{len(rows)} public titles.")


if __name__ == "__main__":
    argv = argparse.ArgumentParser(description=__doc__)
    argv.add_argument("feed", type=Path)
    argv.add_argument("--model-cache", type=Path)
    args = argv.parse_args()
    with tempfile.TemporaryDirectory() as work:
        translate(args.feed, args.model_cache or Path(work))
