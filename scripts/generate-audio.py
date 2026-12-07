"""Generate Arabic lesson audio for Ulum al-Alah Studio
(ar-EG-ShakirNeural @ -8% with full Tashkeel + Sheikh Al-Husary Quran recitation)."""
import asyncio
import json
import os
import subprocess
import sys
import urllib.request
import edge_tts
import imageio_ffmpeg

sys.stdout.reconfigure(encoding="utf-8")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCRIPTS_DIR = os.path.join(ROOT, "scripts")
AUDIO_DIR = os.path.join(ROOT, "audio")
WORK_DIR = os.path.join(SCRIPTS_DIR, "_work")
os.makedirs(AUDIO_DIR, exist_ok=True)
os.makedirs(WORK_DIR, exist_ok=True)

FF = imageio_ffmpeg.get_ffmpeg_exe()
VOICE = "ar-EG-ShakirNeural"
RATE = "-8%"

with open(os.path.join(ROOT, "data", "ulum-al-alah.json"), encoding="utf-8") as f:
    DATA = json.load(f)

with open(os.path.join(SCRIPTS_DIR, "tashkeel-lessons.json"), encoding="utf-8") as f:
    TASHKEEL = json.load(f)

with open(os.path.join(SCRIPTS_DIR, "pronunciation_dict.json"), encoding="utf-8") as f:
    PRON_DICT = json.load(f)

QURAN_MAP = {
    "usul-sources": [{"surah": 4, "ayahFrom": 59, "ayahTo": 59, "surahName": "النِّسَاء"}],
    "usul-dalalat": [{"surah": 2, "ayahFrom": 43, "ayahTo": 43, "surahName": "البَقَرَة"}],
    "usul-naskh-tarjih": [{"surah": 2, "ayahFrom": 106, "ayahTo": 106, "surahName": "البَقَرَة"}],
    "qawaid-five-major": [{"surah": 2, "ayahFrom": 185, "ayahTo": 185, "surahName": "البَقَرَة"}],
    "qawaid-subsidiary": [{"surah": 64, "ayahFrom": 16, "ayahTo": 16, "surahName": "التَّغَابُن"}],
    "qawaid-difference-usul": [{"surah": 3, "ayahFrom": 79, "ayahTo": 79, "surahName": "آلِ عِمْرَان"}],
    "maqasid-levels": [{"surah": 21, "ayahFrom": 107, "ayahTo": 107, "surahName": "الأَنْبِيَاء"}],
    "maqasid-five-essentials": [{"surah": 2, "ayahFrom": 179, "ayahTo": 179, "surahName": "البَقَرَة"}],
    "maqasid-controls": [{"surah": 33, "ayahFrom": 36, "ayahTo": 36, "surahName": "الأَحْزَاب"}],
    "arabic-nahw-sarf": [{"surah": 35, "ayahFrom": 28, "ayahTo": 28, "surahName": "فَاطِر"}],
    "arabic-balaghah": [{"surah": 1, "ayahFrom": 5, "ayahTo": 5, "surahName": "الفَاتِحَة"}],
    "arabic-fiqh-lughah": [{"surah": 26, "ayahFrom": 195, "ayahTo": 195, "surahName": "الشُّعَرَاء"}],
}


def fix_pronunciation(text: str) -> str:
    for src, dst in PRON_DICT.items():
        text = text.replace(src, dst)
    return text


def run_ff(*args):
    subprocess.run([FF, "-y", "-loglevel", "error", *args], check=True)


def get_husary(surah: int, ayah: int) -> str:
    out = os.path.join(WORK_DIR, f"husary_{surah:03d}{ayah:03d}.mp3")
    if not os.path.exists(out) or os.path.getsize(out) < 500:
        url = f"https://everyayah.com/data/Husary_128kbps/{surah:03d}{ayah:03d}.mp3"
        urllib.request.urlretrieve(url, out)
    return out


def split_sentences(text: str, max_len: int = 320) -> list[str]:
    import re
    raw_parts = [p.strip() for p in re.split(r'(?<=[.؟!؛:])\s+', text.strip()) if p.strip()]
    chunks = []
    buf = ""
    for p in raw_parts:
        if buf and len(buf) + len(p) + 1 > max_len:
            chunks.append(buf)
            buf = p
        else:
            buf = f"{buf} {p}".strip() if buf else p
    if buf:
        chunks.append(buf)
    return chunks or [text]


async def tts_segment(text: str, out_path: str, sem: asyncio.Semaphore):
    if os.path.exists(out_path) and os.path.getsize(out_path) > 500:
        return
    clean_text = fix_pronunciation(text)
    chunks = split_sentences(clean_text, max_len=320)
    chunk_files = []

    for ci, chunk in enumerate(chunks):
        cpath = f"{out_path}.c{ci}.mp3"
        if not (os.path.exists(cpath) and os.path.getsize(cpath) > 400):
            async with sem:
                for attempt in range(8):
                    try:
                        tmp = cpath + ".tmp"
                        await edge_tts.Communicate(chunk, VOICE, rate=RATE).save(tmp)
                        if os.path.exists(tmp) and os.path.getsize(tmp) > 400:
                            os.replace(tmp, cpath)
                            break
                    except Exception as exc:
                        if attempt == 7:
                            raise RuntimeError(f"TTS failed for {out_path} chunk {ci}: {exc}") from exc
                    await asyncio.sleep(min(1.0 + attempt * 0.6, 4.0))
        chunk_files.append(cpath)

    if len(chunk_files) == 1:
        os.replace(chunk_files[0], out_path)
    else:
        clst = out_path + ".chunks.txt"
        with open(clst, "w", encoding="utf-8") as f:
            for cf in chunk_files:
                f.write(f"file '{cf.replace(os.sep, '/')}'\n")
        run_ff("-f", "concat", "-safe", "0", "-i", clst, "-c", "copy", out_path)
        os.remove(clst)
        for cf in chunk_files:
            if os.path.exists(cf):
                os.remove(cf)


async def build_lesson(lesson: dict, sem: asyncio.Semaphore):
    lesson_id = lesson["id"]
    out_mp3 = os.path.join(AUDIO_DIR, f"{lesson_id}.mp3")
    if os.path.exists(out_mp3) and os.path.getsize(out_mp3) > 1000:
        print(f"SKIP {lesson_id} (exists, {round(os.path.getsize(out_mp3)/1024)} KB)", flush=True)
        return

    script = TASHKEEL[lesson_id]
    intro = script["intro"]
    post_text = script["post"]

    qurans = QURAN_MAP.get(lesson_id, [])
    plan = []
    if qurans:
        first_q = qurans[0]
        plan.append(("tts", f"{intro} قَالَ اللّٰهُ تَعَالَى فِي سُورَةِ {first_q['surahName']}:"))
        for a in range(first_q["ayahFrom"], first_q["ayahTo"] + 1):
            plan.append(("file", get_husary(first_q["surah"], a)))
    else:
        plan.append(("tts", intro))

    plan.append(("tts", post_text))

    tasks = []
    seg_files = []
    for i, (kind, val) in enumerate(plan):
        norm = os.path.join(WORK_DIR, f"{lesson_id}_{i}.wav")
        if kind == "tts":
            raw = os.path.join(WORK_DIR, f"{lesson_id}_{i}_raw.mp3")
            tasks.append(tts_segment(val, raw, sem))
            seg_files.append((raw, norm, True))
        else:
            seg_files.append((val, norm, False))

    await asyncio.gather(*tasks)

    parts = []
    for raw, norm, _ in seg_files:
        run_ff("-i", raw, "-ar", "24000", "-ac", "1", norm)
        parts.append(norm)

    sil = os.path.join(WORK_DIR, "sil.wav")
    if not os.path.exists(sil):
        run_ff("-f", "lavfi", "-i", "anullsrc=r=24000:cl=mono", "-t", "0.6", sil)

    lst = os.path.join(WORK_DIR, f"{lesson_id}.txt")
    with open(lst, "w", encoding="utf-8") as f:
        for p in parts:
            f.write(f"file '{p.replace(os.sep, '/')}'\nfile '{sil.replace(os.sep, '/')}'\n")

    run_ff("-f", "concat", "-safe", "0", "-i", lst, "-b:a", "48k", out_mp3)

    for raw, norm, is_tts in seg_files:
        if is_tts and os.path.exists(raw):
            os.remove(raw)
        if os.path.exists(norm):
            os.remove(norm)
    if os.path.exists(lst):
        os.remove(lst)

    kb = round(os.path.getsize(out_mp3) / 1024)
    print(f"OK {lesson_id}.mp3 ({kb} KB)", flush=True)


async def main():
    sem = asyncio.Semaphore(1)
    for lesson in DATA["lessons"]:
        await build_lesson(lesson, sem)
    print("ALL_DONE", len(DATA["lessons"]), flush=True)


if __name__ == "__main__":
    asyncio.run(main())
