"""Ending preview "The Rebirth of Earth — Penjaga Gaia": 4 illustrations in the opening-cinematic style (fal.ai nano-banana).
usage: python tools/gen_ending_fal.py            -> generates the missing pictures (budget guard applies)
Output: web/assets/ending/<name>.webp"""
import os, sys, json, time
from PIL import Image
import requests
sys.path.insert(0, os.path.dirname(__file__))
import gen_assets_fal as F

ROOT = F.ROOT
CINE = os.path.join(ROOT, "cinematic-web", "runtime", "img")
OUT = os.path.join(ROOT, "web", "assets", "ending"); os.makedirs(OUT, exist_ok=True)
GAYA = ("Painterly fantasy anime illustration, cinematic lighting, rich detail, warm hopeful colours, same art style and the "
        "same goddess Gaia as the reference images (long wavy brown hair with a crown of white flowers and leaves, green and "
        "white flowing robe with gold leaf ornaments, a small blue-green earth jewel on her chest, soft green light ribbons). "
        "16:9 wide shot, no text, no letters, no watermark. ")
ADEGAN = {
    "e1_bumi_pulih": {
        "refs": ["A01.webp"],
        "prompt": GAYA + "View of planet Earth from space, fully healed: vivid blue oceans, lush green continents, clean white clouds, "
                  "a gentle aurora of glowing green leaves and light circling the planet, a soft golden sunrise on the horizon, stars. "
                  "Peaceful and triumphant. No people.",
    },
    "e2_kota_pulih": {
        "refs": ["G03_gaia_welcome.webp"],
        "prompt": GAYA + "A revived Indonesian city at golden dawn seen from a hill: clean sparkling river, green parks and trees, "
                  "rooftop solar panels, small wind turbines, a tidy recycling plant with a green recycle sign, people in the streets "
                  "celebrating with paper lanterns and flowers, birds flying. No garbage anywhere. Gaia does not appear.",
    },
    "e3_upacara": {
        "refs": ["gaia_full_front.webp", "G03_gaia_welcome.webp"],
        "prompt": GAYA + "A solemn blessing ceremony in a sacred forest clearing at dusk with fireflies: the goddess Gaia, glowing softly, "
                  "stands and gently places a glowing crown of green leaves on the head of a young guardian who kneels on one knee "
                  "in front of her. The guardian is seen from behind (face not visible), wears a green jacket and dark trousers, "
                  "gender not identifiable. A column of warm light falls from the sky. Respectful, sacred, protective mood, "
                  "like a knighting ritual. Not romantic.",
    },
    "e4_pohon_abadi": {
        "refs": ["gaia_full_front.webp"],
        "prompt": GAYA + "The Hall of Eternity: an enormous ancient sacred tree on a hill under a starry twilight sky, its trunk and "
                  "branches glowing with golden light, thousands of luminous leaves like small lanterns, a circular golden emblem "
                  "with a leaf and a globe carved into the trunk, glowing roots spreading over the hill, a faint translucent image "
                  "of Gaia smiling in the sky above the tree. No people on the ground.",
    },
}


def main():
    for nama, a in ADEGAN.items():
        raw = os.path.join(F.RAW, f"{nama}.png")
        if not os.path.exists(raw):
            L = F.ledger()
            if L["usd"] + F.PRICE_IMG > F.MAX_USD:
                sys.exit(f"Budget guard: {L['usd']:.2f} USD spent")
            refs = [F.data_uri(os.path.join(CINE, r), max_w=1024) for r in a["refs"]]
            res = F.run("fal-ai/nano-banana/edit", {"prompt": a["prompt"], "image_urls": refs, "num_images": 1,
                                                     "output_format": "png", "aspect_ratio": "16:9"})
            open(raw, "wb").write(requests.get(res["images"][0]["url"], timeout=120).content)
            L["usd"] += F.PRICE_IMG; L["items"].append({"sheet": nama, "t": time.time()})
            json.dump(L, open(F.LEDGER, "w"), indent=1)
            print(f"{nama}: generated (total spent {L['usd']:.2f} USD)")
        im = Image.open(raw).convert("RGB")
        if im.width > 1600:
            im = im.resize((1600, round(im.height * 1600 / im.width)), Image.LANCZOS)
        dst = os.path.join(OUT, f"{nama}.webp")
        im.save(dst, "WEBP", quality=84, method=6)
        print(f"{nama}: {im.width}x{im.height} -> {os.path.getsize(dst) // 1024} KB")


if __name__ == "__main__":
    main()
