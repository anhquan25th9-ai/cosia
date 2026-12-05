"""
Quet thu muc Video/ tren may tinh va xuat file course_manifest.json
de nhap nhanh vao Admin Panel cua CASIO Studio LMS.

Cau truc thu muc de xuat:
Video/
  Chu de 1 - Ham so/
    Bai 1 - Cuc tri (Phan 1).mp4
    Bai 1 - Cuc tri (Phan 2).mp4
    Bai 1 - Cuc tri.pdf
    Bai 1 - Cuc tri.txt
"""
import os
import re
import json
import sys

VIDEO_EXTS = {'.mp4', '.webm', '.m3u8', '.mkv', '.mov'}
DOC_EXTS = {'.pdf', '.docx', '.doc', '.xlsx', '.zip', '.rar', '.pptx'}
NOTE_EXTS = {'.txt', '.md'}

def natural_key(text):
    return [int(c) if c.isdigit() else c.lower() for c in re.split(r'(\d+)', text)]

def clean_lesson_base(filename):
    stem = os.path.splitext(filename)[0]
    # Gom nhom "Bai 1 (Phan 1)" va "Bai 1 (Phan 2)" vao chung 1 bai
    stem = re.sub(r'\s*[\(\[\-_]?\s*(phần|phan|part|p)\s*\d+\s*[\)\]]?$', '', stem, flags=re.IGNORECASE)
    return stem.strip()

def scan_folder(root_folder, base_url=""):
    topics = []
    if not os.path.isdir(root_folder):
        print(f"Khong tim thay thu muc: {root_folder}")
        return topics

    subfolders = sorted(
        [d for d in os.listdir(root_folder) if os.path.isdir(os.path.join(root_folder, d))],
        key=natural_key
    )

    for idx, folder in enumerate(subfolders, start=1):
        folder_path = os.path.join(root_folder, folder)
        files = sorted(os.listdir(folder_path), key=natural_key)
        lesson_map = {}

        for fname in files:
            fpath = os.path.join(folder_path, fname)
            if not os.path.isfile(fpath):
                continue
            ext = os.path.splitext(fname)[1].lower()
            base = clean_lesson_base(fname)
            if base not in lesson_map:
                lesson_map[base] = {
                    "id": f"t{idx}_l{len(lesson_map)+1}",
                    "title": base,
                    "isFree": (idx == 1 and len(lesson_map) == 0),
                    "videos": [],
                    "files": [],
                    "note": "",
                    "timestamps": []
                }

            rel_url = f"{base_url.rstrip('/')}/{folder}/{fname}" if base_url else ""
            size_kb = max(1, os.path.getsize(fpath) // 1024)
            size_str = f"{size_kb/1024:.1f} MB" if size_kb >= 1024 else f"{size_kb} KB"

            if ext in VIDEO_EXTS:
                lesson_map[base]["videos"].append({
                    "title": os.path.splitext(fname)[0],
                    "url": rel_url,
                    "duration": ""
                })
            elif ext in DOC_EXTS:
                lesson_map[base]["files"].append({
                    "name": fname,
                    "size": size_str,
                    "type": ext.lstrip('.').upper(),
                    "url": rel_url
                })
            elif ext in NOTE_EXTS:
                try:
                    with open(fpath, 'r', encoding='utf-8') as nf:
                        lesson_map[base]["note"] = nf.read()
                except Exception:
                    pass

        topics.append({
            "id": f"topic_{idx}",
            "title": folder,
            "price": 149000,
            "lessons": list(lesson_map.values())
        })

    return topics

if __name__ == "__main__":
    target = sys.argv[1] if len(sys.argv) > 1 else "Video"
    cdn_base = sys.argv[2] if len(sys.argv) > 2 else ""
    result = scan_folder(target, cdn_base)
    out_file = "course_manifest.json"
    with open(out_file, "w", encoding="utf-8") as f:
        json.dump(result, f, indent=2, ensure_ascii=False)
    print(f"Da xuat {len(result)} chu de vao {out_file}")
