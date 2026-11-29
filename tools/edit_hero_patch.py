"""Rename: replace the "TERRA NOVA" title painted in the landing hero with "TERRA GRANUMA" (only the title area changes).
usage: python tools/edit_hero_patch.py [--pakai]"""
import os, sys, json, time, shutil
from PIL import Image, ImageDraw, ImageFilter
import requests
sys.path.insert(0, os.path.dirname(__file__))
import gen_assets_fal as F

ROOT = F.ROOT
ASLI = os.path.join(ROOT, "web", "assets", "landing", "hero.webp")
CADANGAN = os.path.join(ROOT, "Asset", "sumber_web", "referensi", "hero_terra_nova_v1.webp")
SUMBER = CADANGAN if os.path.exists(CADANGAN) else ASLI
CROP = (470, 30, 1240, 463)              # 770 x 433 (16:9) in image coordinates (1240 x 647)
MASK = [(535, 78), (1185, 78), (1185, 200), (535, 200)]   # title line only; subtitle ribbon below stays untouched
RAW = os.path.join(F.RAW, "hero_patch.png")
PROMPT = (
    "EDIT this image. Replace the big golden title text 'TERRA NOVA' with the text 'TERRA GRANUMA' "
    "(exactly these 13 characters: T E R R A, space, G R A N U M A). Use the identical lettering style: ornate golden "
    "metallic serif capitals with dark outline, bevel and soft glow, on one line, centred on the same position, slightly "
    "smaller letters so the longer word fits in the same width. Keep everything else exactly as it is: the globe and leaves "
    "behind, the green ribbon 'Peradaban Bumi Baru', 'Chapter I — The Calling of Gaia', the slogan, the sky and the "
    "background. No other text changes.")


def main(pakai):
    src = Image.open(SUMBER).convert("RGB")
    potong = src.crop(CROP)
    if not os.path.exists(RAW):
        L = F.ledger()
        if L["usd"] + F.PRICE_IMG > F.MAX_USD:
            sys.exit(f"Budget guard: {L['usd']:.2f} USD spent")
        tmp = os.path.join(F.RAW, "hero_crop_src.png"); potong.save(tmp)
        res = F.run("fal-ai/nano-banana/edit", {"prompt": PROMPT, "image_urls": [F.data_uri(tmp, max_w=1344)], "num_images": 1,
                                                 "output_format": "png", "aspect_ratio": "16:9"})
        open(RAW, "wb").write(requests.get(res["images"][0]["url"], timeout=120).content)
        L["usd"] += F.PRICE_IMG; L["items"].append({"sheet": "hero_patch", "t": time.time()})
        json.dump(L, open(F.LEDGER, "w"), indent=1)
        print(f"hero_patch: generated (total spent {L['usd']:.2f} USD)")
    baru = Image.open(RAW).convert("RGB").resize(potong.size, Image.LANCZOS)
    mask = Image.new("L", src.size, 0)
    ImageDraw.Draw(mask).polygon(MASK, fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(6)).crop(CROP)
    hasil = src.copy()
    hasil.paste(Image.composite(baru, potong, mask), CROP[:2])
    pratinjau = os.path.join(F.RAW, "hero_patch_preview.webp")
    hasil.save(pratinjau, "WEBP", quality=90, method=6)
    print("preview:", pratinjau)
    if pakai:
        if not os.path.exists(CADANGAN):
            os.makedirs(os.path.dirname(CADANGAN), exist_ok=True); shutil.copy2(ASLI, CADANGAN)
        hasil.save(ASLI, "WEBP", quality=88, method=6)
        print("hero.webp updated; old picture:", CADANGAN)


if __name__ == "__main__":
    main("--pakai" in sys.argv)
