# Token logos for the card carousels: one keyless CoinGecko /coins/markets call for the xStocks category, then each
# Solana xStock's image, saved as 80px webp (40px @2x) in public/logos/<SYMBOL>.webp.
# Run from app/: python3 -I scripts/build-logos.py
import io, json, pathlib, urllib.request
from PIL import Image

APP = pathlib.Path(__file__).resolve().parent.parent
OUT = APP / "public" / "logos"
OUT.mkdir(parents=True, exist_ok=True)
tokens = json.loads((APP / "src" / "data" / "xstocks.v1.json").read_text())["tokens"]
ids = {t["id"]: t["symbol"] for t in tokens}

def get(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "logo-build/1", "Accept": "*/*"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read()

markets = json.loads(get("https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&category=xstocks-ecosystem&per_page=250"))
done = 0
for m in markets:
    sym = ids.get(m.get("id"))
    if not sym or not m.get("image"):
        continue
    img = Image.open(io.BytesIO(get(m["image"].replace("/large/", "/small/").replace("/thumb/", "/small/")))).convert("RGBA")
    img = img.resize((80, 80), Image.LANCZOS)
    img.save(OUT / f"{sym}.webp", "WEBP", quality=88)
    done += 1
print(f"{done} of {len(tokens)} logos")
