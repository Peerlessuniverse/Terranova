"""Voiceover Dewi Gaia untuk ending (Serena, eleven_v3 + gema), sama dengan Gaia di prolog.
Menulis web/assets/ending/vo/g1..g5.m4a dan mencetak durasi tiap baris untuk menyusun timeline ending.html.
Kunci API dibaca dari d:/NEOME2027/.env (tidak pernah dicetak). MP3 mentah di-cache di cinematic-web/_build."""
import hashlib, json, os, subprocess, sys
import requests

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BUILD = os.path.join(ROOT, "cinematic-web", "_build")
OUT = os.path.join(ROOT, "web", "assets", "ending", "vo")
ENV = os.path.normpath(os.path.join(ROOT, "..", ".env"))
KEY = [l.split("=", 1)[1].strip().strip("\"'") for l in open(ENV, encoding="utf-8") if l.startswith("ELEVENLABS_API_KEY=")][-1]
VOICE, MODEL = "fpsPI3vlnQ0anCTPiHk5", "eleven_v3"          # Serena, sama seperti GAIA di build_audio.py
SETTINGS = {"stability": 0.5, "similarity_boost": 0.8, "use_speaker_boost": True}
FX = "highpass=f=90,aecho=0.85:0.72:55|110|190|320:0.24|0.17|0.11|0.07,apad=pad_dur=1.2,loudnorm=I=-16:TP=-1.5:LRA=11"

LINES = {
    "g1": "[softly, relieved] Untuk pertama kalinya setelah sekian lama... aku bisa bernapas lega. [warm] Sungai-sungaiku jernih, udaraku bersih, dan tak ada lagi sampah yang hilang begitu saja.",
    "g2": "[warm, hopeful] Kota-kota yang dulu tenggelam dalam sampah... kini hidup kembali. [tender] Setiap gram yang kamu pilah, olah, dan pulihkan, menjadi bagian dari kebangkitan ini.",
    "g3": "[gently, moved] Kamu mendengar panggilanku... ketika banyak orang menutup telinga. [solemn, ethereal] Hari ini, aku memberkatimu sebagai Penjaga Gaia. Pelindung Bumi Baru.",
    "g4": "[softly, proud] Namamu terukir di Pohon Keabadian... untuk selamanya. [warm] Kamu memilih jalan kecukupan, bukan kerakusan. Itulah yang Bumi butuhkan.",
    "g5": "[whispering, ethereal] Bumi Baru telah lahir. [softly] Ketika musim berganti... aku akan memanggilmu lagi.",
}


def tts(text):
    body = {"text": text, "model_id": MODEL, "voice_settings": SETTINGS}
    digest = hashlib.md5(json.dumps([VOICE, body], sort_keys=True).encode()).hexdigest()[:12]
    mp3 = os.path.join(BUILD, f"tts_{digest}.mp3")
    if not os.path.exists(mp3):
        r = requests.post(f"https://api.elevenlabs.io/v1/text-to-speech/{VOICE}", json=body, timeout=180,
                          headers={"xi-api-key": KEY, "Accept": "audio/mpeg"}, params={"output_format": "mp3_44100_128"})
        if r.status_code != 200:
            sys.exit(f"TTS error {r.status_code}: {r.text[:200]}")
        open(mp3, "wb").write(r.content)
    return mp3


def durasi(f):
    return float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f],
                                capture_output=True, text=True, check=True).stdout)


os.makedirs(OUT, exist_ok=True)
chars = 0
for k, text in LINES.items():
    mp3 = tts(text); chars += len(text)
    out = os.path.join(OUT, f"{k}.m4a")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", mp3, "-af",
                    "silenceremove=start_periods=1:start_threshold=-50dB," + FX,
                    "-ar", "44100", "-ac", "1", "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", out], check=True)
    print(f"{k} {durasi(out):.2f}s  {os.path.getsize(out)//1024} KB")
print("karakter dikirim:", chars)
