"""Evaluasi setelah deploy 1 #7: edit ONLY the yard of yard_iso.webp with fal.ai and paste it back inside the old fence line.

The road, river, trees and street lamps outside the yard keep their exact pixels, so every coordinate in the game
(road line, river polyline, tree litter spots, lamp lights) stays valid. Result: web/assets/img/yard_iso.webp
(the previous picture is kept as Asset/sumber_web/referensi/yard_iso_v1.webp).
usage: python tools/edit_yard_patch.py [--pakai]   (without --pakai it only writes a preview next to the raw files)
"""
import os, sys, json, time, shutil
from PIL import Image, ImageDraw, ImageFilter
import requests
sys.path.insert(0, os.path.dirname(__file__))
import gen_assets_fal as F

ROOT = F.ROOT
ASLI = os.path.join(ROOT, "web", "assets", "img", "yard_iso.webp")
CADANGAN = os.path.join(ROOT, "Asset", "sumber_web", "referensi", "yard_iso_v1.webp")
SUMBER = CADANGAN if os.path.exists(CADANGAN) else ASLI
CROP = (360, 100, 1420, 696)            # 1060 x 596 (16:9) around the fenced yard
# old fence line, expanded ~25 px (image coordinates); only pixels inside this polygon are replaced
MASK = [(350, 400), (455, 250), (560, 192), (770, 112), (1060, 108), (1410, 335), (1412, 470), (1235, 582), (1000, 602),
        (752, 614), (560, 602), (348, 545)]
# parts the model dropped although they had to stay: copied back from the original picture
KEMBALIKAN = [
    [(1188, 388), (1188, 342), (1203, 330), (1240, 290), (1304, 321), (1334, 336), (1334, 402), (1292, 440), (1240, 444), (1190, 420)],   # greenhouse + pots
]
RAW = os.path.join(F.RAW, "yard_patch.png")
PROMPT = F.STYLE + (
    "EDIT this image. Keep the camera, framing, scale and the exact position of EVERY building, shed, table, barrel, garden bed, "
    "greenhouse, compost box, tree, rock, street lamp and the road at the bottom. Change ONLY these things: "
    "(1) remove the whole grey chain-link fence and all of its metal posts; where it was, continue the grass and dirt ground; "
    "(2) remove the pile of scrap junk on the left side of the yard (old tyres, scrap metal, broken crates and boxes on the ground) "
    "and replace it with clean flat packed dirt ground; "
    "(3) replace the metal double gate at the front with a simple open traditional Indonesian wooden gapura archway "
    "(two wooden pillars and a small tiled roof beam on top, no doors, no text) at the same place over the dirt path; "
    "(4) remove the small green pickup truck parked in the yard and leave plain dirt ground; "
    "(5) remove the green recycling sign board to the right of the gate and leave grass. "
    "No people, no vehicles, no text, no letters.")


def main(pakai):
    src = Image.open(SUMBER).convert("RGB")
    potong = src.crop(CROP)
    if not os.path.exists(RAW):
        L = F.ledger()
        if L["usd"] + F.PRICE_IMG > F.MAX_USD:
            sys.exit(f"Budget guard: {L['usd']:.2f} USD spent")
        tmp = os.path.join(F.RAW, "yard_crop_src.png"); potong.save(tmp)
        res = F.run("fal-ai/nano-banana/edit", {"prompt": PROMPT, "image_urls": [F.data_uri(tmp, max_w=1344)], "num_images": 1,
                                                 "output_format": "png", "aspect_ratio": "16:9"})
        open(RAW, "wb").write(requests.get(res["images"][0]["url"], timeout=120).content)
        L["usd"] += F.PRICE_IMG; L["items"].append({"sheet": "yard_patch", "t": time.time()})
        json.dump(L, open(F.LEDGER, "w"), indent=1)
        print(f"yard_patch: generated (total spent {L['usd']:.2f} USD)")
    baru = Image.open(RAW).convert("RGB").resize(potong.size, Image.LANCZOS)
    mask = Image.new("L", src.size, 0)
    ImageDraw.Draw(mask).polygon(MASK, fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(10)).crop(CROP)
    hasil = src.copy()
    hasil.paste(Image.composite(baru, potong, mask), CROP[:2])
    balik = Image.new("L", src.size, 0)
    for poli in KEMBALIKAN:
        ImageDraw.Draw(balik).polygon(poli, fill=255)
    hasil = Image.composite(src, hasil, balik.filter(ImageFilter.GaussianBlur(1.5)))
    pratinjau = os.path.join(F.RAW, "yard_patch_preview.webp")
    hasil.save(pratinjau, "WEBP", quality=86, method=6)
    print("preview:", pratinjau)
    if pakai:
        if not os.path.exists(CADANGAN):
            os.makedirs(os.path.dirname(CADANGAN), exist_ok=True); shutil.copy2(ASLI, CADANGAN)
        hasil.save(ASLI, "WEBP", quality=84, method=6)
        print("yard_iso.webp updated", os.path.getsize(ASLI) // 1024, "KB; old picture:", CADANGAN)


if __name__ == "__main__":
    main("--pakai" in sys.argv)
