"""Evaluasi setelah deploy 3 #5: replace the huge banyan tree in alun_iso.webp with a small fountain (only that area changes).
usage: python tools/edit_alun_patch.py [--pakai]"""
import os, sys, json, time, shutil
from PIL import Image, ImageDraw, ImageFilter
import requests
sys.path.insert(0, os.path.dirname(__file__))
import gen_assets_fal as F

ROOT = F.ROOT
ASLI = os.path.join(ROOT, "web", "assets", "img", "alun_iso.webp")
CADANGAN = os.path.join(ROOT, "Asset", "sumber_web", "referensi", "alun_iso_v1.webp")
SUMBER = CADANGAN if os.path.exists(CADANGAN) else ASLI
CROP = (200, 0, 1160, 540)               # 960 x 540 (16:9), image coordinates of the 1344 x 768 picture
MASK = [(355, 175), (410, 55), (555, 5), (805, 5), (955, 85), (1005, 225), (995, 330), (970, 420), (950, 528),
        (465, 530), (462, 400), (405, 335)]
RAW = os.path.join(F.RAW, "alun_patch.png")
PROMPT = F.STYLE + (
    "EDIT this image. Remove the huge banyan tree completely (its whole crown, trunk, hanging roots and its round stone planter) "
    "and put a SMALL round traditional stone water fountain with clear blue water and a little spout in the centre of the plaza "
    "instead, about one third of the planter's size. Continue the light stone pavement of the plaza everywhere the tree and planter "
    "were, and continue the green lawn and the small trees behind it at the top. Keep the camera, scale, the pendopo, benches, lamps, "
    "notice board and all other trees exactly as they are. No people, no text.")


def main(pakai):
    src = Image.open(SUMBER).convert("RGB")
    potong = src.crop(CROP)
    if not os.path.exists(RAW):
        L = F.ledger()
        if L["usd"] + F.PRICE_IMG > F.MAX_USD:
            sys.exit(f"Budget guard: {L['usd']:.2f} USD spent")
        tmp = os.path.join(F.RAW, "alun_crop_src.png"); potong.save(tmp)
        res = F.run("fal-ai/nano-banana/edit", {"prompt": PROMPT, "image_urls": [F.data_uri(tmp, max_w=1344)], "num_images": 1,
                                                 "output_format": "png", "aspect_ratio": "16:9"})
        open(RAW, "wb").write(requests.get(res["images"][0]["url"], timeout=120).content)
        L["usd"] += F.PRICE_IMG; L["items"].append({"sheet": "alun_patch", "t": time.time()})
        json.dump(L, open(F.LEDGER, "w"), indent=1)
        print(f"alun_patch: generated (total spent {L['usd']:.2f} USD)")
    baru = Image.open(RAW).convert("RGB").resize(potong.size, Image.LANCZOS)
    mask = Image.new("L", src.size, 0)
    ImageDraw.Draw(mask).polygon(MASK, fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(10)).crop(CROP)
    hasil = src.copy()
    hasil.paste(Image.composite(baru, potong, mask), CROP[:2])
    pratinjau = os.path.join(F.RAW, "alun_patch_preview.webp")
    hasil.save(pratinjau, "WEBP", quality=86, method=6)
    print("preview:", pratinjau)
    if pakai:
        if not os.path.exists(CADANGAN):
            os.makedirs(os.path.dirname(CADANGAN), exist_ok=True); shutil.copy2(ASLI, CADANGAN)
        hasil.save(ASLI, "WEBP", quality=84, method=6)
        print("alun_iso.webp updated; old picture:", CADANGAN)


if __name__ == "__main__":
    main("--pakai" in sys.argv)
