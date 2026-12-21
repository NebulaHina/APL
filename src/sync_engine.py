#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
AzurPromilia Lab Automatic Incremental Sync Engine
1. Syncs azupuro.com (Kibos, Tier, Meta Teams, NPC Opponents, Gear Optimizer, Assets)
2. Syncs promilia.ennead.cc (Animas, Factors, Star Blessings, Food)
3. Syncs Bwiki (wiki.biligame.com/ap/) official Chinese names via exact gameId matching + Win32 S->T conversion
4. Syncs ProjectALE (project-alelab.com) multilingual JP / ZH-TW / EN glossary (Characters, Equipment, Sets, Materials)
5. Incrementally translates only newly-added Japanese strings into zh-TW with Bwiki + ProjectALE terminology
6. Preserves user_glossary.json overrides with highest priority
"""
import ctypes
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime
from pathlib import Path

BASE_DIR = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent.parent
WIKI_DIR = BASE_DIR / "data" / "wiki"
CACHE_DIR = BASE_DIR / "data" / "cache"
STATUS_FILE = WIKI_DIR / "sync_status.json"
WIKI_DIR.mkdir(parents=True, exist_ok=True)

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

state = {
    "running": True,
    "stage": "init",
    "progress": 0,
    "logs": [],
    "error": None,
    "summary": {},
    "last_sync_at": None,
}


def emit(stage, progress, msg=None):
    state["stage"] = stage
    state["progress"] = progress
    if msg:
        ts = datetime.now().strftime("%H:%M:%S")
        line = f"[{ts}] {msg}"
        state["logs"].append(line)
        state["logs"] = state["logs"][-80:]
        print(line, flush=True)
    try:
        STATUS_FILE.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")
    except Exception:
        pass


def http_get_text(url, timeout=25):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode("utf-8", errors="replace")


def http_get_json(url, timeout=20):
    return json.loads(http_get_text(url, timeout=timeout))


def http_download(url, dst: Path, timeout=15):
    if dst.is_file() and dst.stat().st_size > 100:
        return False
    dst.parent.mkdir(parents=True, exist_ok=True)
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            data = r.read()
        if data and len(data) > 100:
            dst.write_bytes(data)
            return True
    except Exception:
        pass
    return False


# Windows native Simplified -> Traditional Chinese converter (zero external dependencies)
def s2t(text: str) -> str:
    if not text or os.name != "nt":
        return text
    try:
        LCMAP_TRADITIONAL_CHINESE = 0x04000000
        kernel32 = ctypes.windll.kernel32
        n = kernel32.LCMapStringEx(
            "zh-TW", LCMAP_TRADITIONAL_CHINESE, text, len(text), None, 0, None, None, 0
        )
        if n <= 0:
            return text
        buf = ctypes.create_unicode_buffer(n)
        kernel32.LCMapStringEx(
            "zh-TW", LCMAP_TRADITIONAL_CHINESE, text, len(text), buf, n, None, None, 0
        )
        return buf.value
    except Exception:
        return text


# Extract balanced JSON array/object from RSC or JS text
def extract_rsc_chunks(html: str):
    raw_chunks = re.findall(r'self\.__next_f\.push\(\[1,"(.*?)"\]\)', html, re.S)
    out = []
    for rc in raw_chunks:
        try:
            decoded = json.loads('"' + rc + '"')
            out.append(decoded)
        except Exception:
            out.append(rc.replace('\\"', '"').replace("\\n", "\n"))
    return "".join(out)


def extract_json_at(text: str, start_idx: int):
    open_ch = text[start_idx]
    close_ch = "]" if open_ch == "[" else "}"
    depth = 0
    in_str = False
    esc = False
    for i in range(start_idx, len(text)):
        ch = text[i]
        if in_str:
            if esc:
                esc = False
            elif ch == "\\":
                esc = True
            elif ch == '"':
                in_str = False
        else:
            if ch == '"':
                in_str = True
            elif ch == open_ch:
                depth += 1
            elif ch == close_ch:
                depth -= 1
                if depth == 0:
                    return json.loads(text[start_idx : i + 1])
    return None


def unescape_js_single_quoted(raw: str) -> str:
    out = []
    i = 0
    n = len(raw)
    while i < n:
        ch = raw[i]
        if ch == "\\" and i + 1 < n:
            nx = raw[i + 1]
            if nx == "u" and i + 5 < n:
                hx = raw[i + 2 : i + 6]
                try:
                    out.append(chr(int(hx, 16)))
                    i += 6
                    continue
                except Exception:
                    pass
            elif nx == "x" and i + 3 < n:
                hx = raw[i + 2 : i + 4]
                try:
                    out.append(chr(int(hx, 16)))
                    i += 4
                    continue
                except Exception:
                    pass
            elif nx == "n":
                out.append("\n")
                i += 2
                continue
            elif nx == "r":
                out.append("\r")
                i += 2
                continue
            elif nx == "t":
                out.append("\t")
                i += 2
                continue
            elif nx in ("'", '"', "\\", "/"):
                out.append(nx)
                i += 2
                continue
        out.append(ch)
        i += 1
    return "".join(out)


# =====================================================================
# Stage 1: Sync azupuro.com/kibo-duel/ -> kibos_full.json + avatars
# =====================================================================
def sync_kibos():
    emit("azupuro_kibos", 10, "正在同步 azupuro.com 全奇波資料庫…")
    html = http_get_text("https://azupuro.com/kibo-duel/")
    rsc = extract_rsc_chunks(html)
    m = re.search(r'\[\{"no":"\d+","gameId":"', rsc)
    if not m:
        raise RuntimeError("無法在 /kibo-duel/ 找到 kibos 資料陣列")
    arr_start = m.start()
    kibos = extract_json_at(rsc, arr_start)
    if not isinstance(kibos, list) or len(kibos) < 50:
        raise RuntimeError("解析出的奇波數量異常")

    dst = WIKI_DIR / "kibos_full.json"
    dst.write_text(json.dumps(kibos, ensure_ascii=False, indent=2), encoding="utf-8")

    # Incremental avatar download
    missing = [
        (f"https://azupuro.com/hideout/kibo/{k['gameId']}.webp", CACHE_DIR / "kibo" / f"{k['gameId']}.webp")
        for k in kibos
        if k.get("gameId") and not (CACHE_DIR / "kibo" / f"{k['gameId']}.webp").is_file()
    ]
    dl_cnt = 0
    if missing:
        emit("azupuro_kibos", 18, f"補下載 {len(missing)} 張新奇波頭貼…")
        with ThreadPoolExecutor(max_workers=8) as ex:
            futs = [ex.submit(http_download, u, p) for u, p in missing]
            for f in as_completed(futs):
                if f.result():
                    dl_cnt += 1

    state["summary"]["kibos"] = len(kibos)
    state["summary"]["new_kibo_icons"] = dl_cnt
    emit("azupuro_kibos", 24, f"奇波資料庫同步完成：{len(kibos)} 隻（新下載頭貼 {dl_cnt} 張）")
    return kibos


# =====================================================================
# Stage 2: Sync azupuro.com Tier / Teams / Opponents -> kibo_duel_meta.json
# =====================================================================
def extract_array_by_predicate(text: str, pattern: str, pred):
    dec = json.JSONDecoder()
    for m in re.finditer(pattern, text):
        try:
            arr, _ = dec.raw_decode(text, m.start())
            if isinstance(arr, list) and pred(arr):
                return arr
        except Exception:
            pass
    return None


def sync_kibo_duel_meta():
    emit("azupuro_meta", 30, "正在同步星冠盃 Tier 榜、推薦編隊與 NPC 對手…")
    existing_path = WIKI_DIR / "kibo_duel_meta.json"
    existing = json.loads(existing_path.read_text(encoding="utf-8")) if existing_path.is_file() else {}
    meta = {
        "tier_total_users": existing.get("tier_total_users", 21),
        "tier": existing.get("tier", []),
        "teams": existing.get("teams", []),
        "opponents": existing.get("opponents", []),
    }

    # Tier
    rsc_tier = extract_rsc_chunks(http_get_text("https://azupuro.com/kibo-duel/tier/"))
    m_tot = re.search(r'"totalUsers":(\d+)', rsc_tier)
    if m_tot:
        meta["tier_total_users"] = int(m_tot.group(1))
    tier_arr = extract_array_by_predicate(
        rsc_tier,
        r'\[\{"',
        lambda a: len(a) >= 15 and isinstance(a[0], dict) and ("count" in a[0] or "tier" in a[0]),
    )
    if tier_arr:
        meta["tier"] = tier_arr

    # Teams
    rsc_teams = extract_rsc_chunks(http_get_text("https://azupuro.com/kibo-duel/teams/"))
    teams_arr = extract_array_by_predicate(
        rsc_teams,
        r'\[\{"name":',
        lambda a: len(a) >= 5 and isinstance(a[0], dict) and "ids" in a[0],
    )
    if teams_arr:
        meta["teams"] = teams_arr

    # Opponents
    rsc_opp = extract_rsc_chunks(http_get_text("https://azupuro.com/kibo-duel/opponents/"))
    opp_arr = extract_array_by_predicate(
        rsc_opp,
        r'\[\{"no":',
        lambda a: len(a) >= 5 and isinstance(a[0], dict) and "team" in a[0],
    )
    if opp_arr:
        meta["opponents"] = opp_arr

    if meta["tier"] or meta["teams"] or meta["opponents"]:
        existing_path.write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    state["summary"]["tier"] = len(meta["tier"])
    state["summary"]["teams"] = len(meta["teams"])
    state["summary"]["opponents"] = len(meta["opponents"])
    emit(
        "azupuro_meta",
        42,
        f"對決環境同步完成：Tier {len(meta['tier'])} 隻 / 推薦編隊 {len(meta['teams'])} 組 / 對手 {len(meta['opponents'])} 位",
    )
    return meta


# =====================================================================
# Stage 3: Dynamic Gear Optimizer Sync (auto-discovers latest Next.js chunk!)
# =====================================================================
def sync_gear_opt():
    emit("azupuro_gear", 48, "正在動態掃描裝備最佳化最新資料庫…")
    html = http_get_text("https://azupuro.com/gear/optimize/")
    chunks = list(dict.fromkeys(re.findall(r"/_next/static/chunks/[a-zA-Z0-9_-]+\.js", html)))
    gear_data = None
    for ch in chunks:
        try:
            js = http_get_text("https://azupuro.com" + ch, timeout=20)
            if '"heroes":[' not in js and '\\"heroes\\":[' not in js and '"gears":[' not in js:
                continue
            # Match JSON.parse('...')
            for m in re.finditer(r"JSON\.parse\('((?:\\.|[^'\\])*)'\)", js):
                cand = m.group(1)
                if '"heroes":[' in cand and '"gears":[' in cand:
                    gear_data = json.loads(unescape_js_single_quoted(cand))
                    break
            if gear_data:
                break
        except Exception:
            continue

    if not gear_data:
        emit("azupuro_gear", 56, "未偵測到新版裝備 chunk，沿用既有裝備資料")
        p = WIKI_DIR / "gear_opt_data.json"
        return json.loads(p.read_text(encoding="utf-8")) if p.is_file() else {}

    (WIKI_DIR / "gear_opt_data.json").write_text(
        json.dumps(gear_data, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    # Incremental icon download for gears and animas
    missing = []
    for g in gear_data.get("gears", []):
        gid = g.get("id")
        if gid and not (CACHE_DIR / "gear" / f"{gid}.webp").is_file():
            missing.append((f"https://azupuro.com/hideout/accessories/{gid}.webp", CACHE_DIR / "gear" / f"{gid}.webp"))
    for a in gear_data.get("animas", []):
        aid = a.get("id")
        if aid and not (CACHE_DIR / "anima" / f"{aid}.webp").is_file():
            missing.append((f"https://azupuro.com/hideout/soulessence/{aid}.webp", CACHE_DIR / "anima" / f"{aid}.webp"))

    dl_cnt = 0
    if missing:
        emit("azupuro_gear", 54, f"補下載 {len(missing)} 張新裝備／靈子圖示…")
        with ThreadPoolExecutor(max_workers=8) as ex:
            futs = [ex.submit(http_download, u, p) for u, p in missing]
            for f in as_completed(futs):
                if f.result():
                    dl_cnt += 1

    state["summary"]["heroes"] = len(gear_data.get("heroes", []))
    state["summary"]["gears"] = len(gear_data.get("gears", []))
    state["summary"]["animas"] = len(gear_data.get("animas", []))
    emit(
        "azupuro_gear",
        60,
        f"裝備資料同步完成：{len(gear_data.get('heroes', []))} 角色 / {len(gear_data.get('gears', []))} 裝備 / {len(gear_data.get('animas', []))} 靈子",
    )
    return gear_data


# =====================================================================
# Stage 4: Sync Bwiki Official Chinese Glossary via Exact gameId Matching
# =====================================================================
# =====================================================================
# Stage 3.5: Ennead Wiki (promilia.ennead.cc/ja/) - Animas, Factors, Blessings, Food
# =====================================================================
def _decode_astro(v):
    if isinstance(v, list) and len(v) == 2 and isinstance(v[0], int):
        tag, val = v
        if tag == 0:
            return {k: _decode_astro(x) for k, x in val.items()} if isinstance(val, dict) else val
        if tag == 1:
            return [_decode_astro(x) for x in val]
    if isinstance(v, dict):
        return {k: _decode_astro(x) for k, x in v.items()}
    if isinstance(v, list):
        return [_decode_astro(x) for x in v]
    return v


def _fetch_ennead_island(slug: str):
    import html as _html
    page = http_get_text(f"https://promilia.ennead.cc/ja/{slug}", timeout=25)
    matches = list(re.finditer(r'props="([^"]+)"', page))
    for m in reversed(matches):
        try:
            obj = _decode_astro(json.loads(_html.unescape(m.group(1))))
            if isinstance(obj, dict) and any(k in obj for k in ("anima", "families", "blessings", "view")):
                return obj
        except Exception:
            continue
    return {}


def _abs_ennead_img(p):
    if not p or not isinstance(p, str):
        return ""
    if p.startswith("http"):
        return p
    return "https://promilia.ennead.cc" + p


def _strip_html_tags(s: str) -> str:
    import html as _html
    return re.sub(r"\s+", " ", _html.unescape(re.sub(r"<[^>]+>", " ", s or ""))).strip()


def _fetch_anima_detail(slug: str) -> dict:
    import html as _html
    out = {}
    if not slug:
        return out
    try:
        pg = http_get_text(f"https://promilia.ennead.cc/ja/anima/{slug}", timeout=20)
    except Exception:
        return out

    # English subtitle
    m_sub = re.search(r'<h1[^>]*>.*?</h1>\s*<p[^>]*>\s*<span[^>]*lang="en"[^>]*>(.*?)</span>', pg, re.S)
    if m_sub:
        out["name_en"] = _strip_html_tags(m_sub.group(1))

    # Lore description
    m_lore = re.search(r'<p[^>]*whitespace-pre-line[^>]*>(.*?)</p>', pg, re.S)
    if m_lore:
        out["lore"] = _html.unescape(re.sub(r"<[^>]+>", "", m_lore.group(1))).strip()

    # Role icon
    m_ricon = re.search(r'(/images/ui/icon/professionicon/[^"\'\s]+)', pg)
    if m_ricon:
        out["role_icon"] = _abs_ennead_img(m_ricon.group(1))

    # Full illustration (全体イラスト)
    m_full = re.search(r'<figure[^>]*>.*?<img[^>]*src="([^"]+)"', pg, re.S)
    if m_full:
        out["full_art"] = _abs_ennead_img(m_full.group(1))

    # Hero background & face art
    m_bg = re.search(r'(/images/ui/texture/soulessencebg/[^"\'\s]+)', pg)
    if m_bg:
        out["bg_art"] = _abs_ennead_img(m_bg.group(1))
    m_face = re.search(r'(/images/ui/texture/soulessenceface/[^"\'\s]+)', pg)
    if m_face:
        out["face_art"] = _abs_ennead_img(m_face.group(1))

    # Astro islands for Skill (stars 0..4) & Stats (Lv.1..100)
    for m in re.finditer(r'props="([^"]+)"', pg):
        try:
            obj = _decode_astro(json.loads(_html.unescape(m.group(1))))
        except Exception:
            continue
        if not isinstance(obj, dict):
            continue
        if "stars" in obj and isinstance(obj.get("stars"), list) and "appliesTo" in obj:
            star_texts = []
            for st in obj["stars"]:
                # st is a list of paragraphs, each paragraph is a list of {text, color, bold}
                paras = []
                if isinstance(st, list):
                    for para in st:
                        if isinstance(para, list):
                            segs = []
                            for seg in para:
                                if isinstance(seg, dict) and seg.get("text"):
                                    segs.append({
                                        "t": seg["text"],
                                        "c": seg.get("color") or "",
                                        "b": bool(seg.get("bold")),
                                    })
                            if segs:
                                paras.append(segs)
                star_texts.append(paras)
            ap = obj.get("appliesTo") or {}
            out["skill"] = {
                "name": obj.get("name") or "",
                "icon": _abs_ennead_img(obj.get("icon")),
                "applies_to": ap.get("name") or "",
                "applies_icon": _abs_ennead_img(ap.get("icon")),
                "levels": star_texts,
            }
        elif "rows" in obj and "caps" in obj and isinstance(obj.get("rows"), list):
            out["stats"] = {
                "caps": obj.get("caps") or [],
                "rows": [
                    {"label": r.get("label") or "", "values": r.get("values") or []}
                    for r in obj["rows"] if isinstance(r, dict)
                ],
            }

    # Ascension table (突破)
    m_asc = re.search(r'突破.*?<table[^>]*>(.*?)</table>', pg, re.S)
    if m_asc:
        asc_rows = []
        for tr in re.findall(r'<tr[^>]*>(.*?)</tr>', m_asc.group(1), re.S):
            cells = [_strip_html_tags(c) for c in re.findall(r'<td[^>]*>(.*?)</td>', tr, re.S)]
            if len(cells) >= 4:
                asc_rows.append({
                    "rank": cells[0],
                    "cap": cells[1],
                    "gold": cells[2],
                    "plv": cells[3],
                })
        if asc_rows:
            out["ascension"] = asc_rows

    # Material info (素材として)
    m_mat = re.search(r'素材として(.*?)</section>', pg, re.S)
    if m_mat:
        mat_txt = _strip_html_tags(m_mat.group(1))
        if mat_txt:
            out["material"] = mat_txt

    return out


def sync_ennead():
    emit("ennead", 64, "正在同步 promilia.ennead.cc（靈子 77 詳情 / 奇波因子 122 / 星祝 76 / 料理 77）…")
    out_path = WIKI_DIR / "ennead_data.json"
    result = {
        "source": "https://promilia.ennead.cc/ja/",
        "animas": [],
        "factors": [],
        "factor_types": [],
        "blessings": [],
        "food": [],
        "food_types": [],
    }
    try:
        # 1. Animas (77) + full detail pages in parallel
        a_obj = _fetch_ennead_island("anima")
        role_map = {r["id"]: r.get("name", "") for r in a_obj.get("lookups", {}).get("roles", []) if isinstance(r, dict)}
        raw_animas = a_obj.get("anima", [])
        for a in raw_animas:
            feat = a.get("featured")
            result["animas"].append({
                "id": a.get("id"),
                "slug": a.get("slug") or "",
                "name": a.get("name") or a.get("nameJp") or "",
                "stars": a.get("stars") or 3,
                "rarity": a.get("rarity") or 3,
                "in_codex": a.get("inCodex", True),
                "role": role_map.get(a.get("role"), ""),
                "featured": feat.get("name", "") if isinstance(feat, dict) else "",
                "sources": a.get("sources") or [],
                "icon": _abs_ennead_img(a.get("iconLarge") or a.get("icon")),
                "card": _abs_ennead_img(a.get("card")),
            })

        def _enrich(item):
            det = _fetch_anima_detail(item.get("slug", ""))
            if det:
                item.update(det)
            return item

        with ThreadPoolExecutor(max_workers=10) as ex:
            list(ex.map(_enrich, result["animas"]))

        # 2. Factors (122 families)
        f_obj = _fetch_ennead_island("factors")
        ft_map = {t["id"]: t.get("name", "") for t in f_obj.get("types", []) if isinstance(t, dict)}
        el_map = {e["id"]: e.get("name", "") for e in f_obj.get("elements", []) if isinstance(e, dict)}
        result["factor_types"] = [t.get("name", "") for t in f_obj.get("types", []) if isinstance(t, dict) and t.get("name")]
        for fam in f_obj.get("families", []):
            tiers = []
            for t in fam.get("tiers", []):
                tiers.append({
                    "name": t.get("name") or "",
                    "tier": t.get("tier"),
                    "rarity": t.get("rarity") or 3,
                    "effect": t.get("effect") or "",
                })
            result["factors"].append({
                "id": fam.get("id"),
                "name": fam.get("name") or fam.get("nameJp") or "",
                "kind": fam.get("kind") or "normal",
                "type": ft_map.get(fam.get("type"), ""),
                "element": el_map.get(fam.get("element"), "") if fam.get("element") is not None else "",
                "tiers": tiers,
            })

        # 3. Star Blessings (76)
        b_obj = _fetch_ennead_island("star-blessings")
        hero_map = {c["id"]: c.get("name", "") for c in b_obj.get("characters", []) if isinstance(c, dict)}
        for b in b_obj.get("blessings", []):
            sk = b.get("skill")
            sk_txt = ""
            if isinstance(sk, dict):
                sk_txt = sk.get("desc") or sk.get("text") or sk.get("name") or ""
            elif isinstance(sk, str):
                sk_txt = sk
            result["blessings"].append({
                "name": b.get("name") or "",
                "icon": _abs_ennead_img(b.get("icon")),
                "rarity": b.get("rarity", 0),
                "rarityName": b.get("rarityName") or "",
                "color": b.get("color") or "#A0AEB7",
                "stats": b.get("stats") or [],
                "skill": sk_txt,
                "fusion": bool(b.get("fusion")),
                "heroes": [hero_map[hid] for hid in (b.get("heroes") or []) if hid in hero_map],
            })

        # 4. Food (77)
        fd_obj = _fetch_ennead_island("food").get("view", {})
        result["food_types"] = [t.get("name", "") for t in fd_obj.get("types", []) if isinstance(t, dict) and t.get("name")]
        for it in fd_obj.get("items", []):
            eff = it.get("effect")
            eff_txt = eff.get("text", "") if isinstance(eff, dict) else ""
            result["food"].append({
                "name": it.get("name") or "",
                "icon": _abs_ennead_img(it.get("icon")),
                "type": it.get("typeName") or "",
                "rarity": it.get("rarity", 1),
                "effect": eff_txt,
            })

        out_path.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
        state["summary"]["ennead_animas"] = len(result["animas"])
        state["summary"]["ennead_factors"] = len(result["factors"])
        state["summary"]["ennead_blessings"] = len(result["blessings"])
        state["summary"]["ennead_food"] = len(result["food"])
        emit(
            "ennead",
            70,
            f"Ennead Wiki 同步完成：靈子 {len(result['animas'])} / 因子 {len(result['factors'])} / 星祝 {len(result['blessings'])} / 料理 {len(result['food'])}",
        )
    except Exception as e:
        if out_path.is_file():
            try:
                result = json.loads(out_path.read_text(encoding="utf-8"))
            except Exception:
                pass
        emit("ennead", 70, f"Ennead Wiki 暫時無法連線（{e}），沿用本機快取")
    return result


def sync_market():
    emit("market", 73, "正在同步 azupuro.com 交易所漲價計算器資料…")
    out_path = WIKI_DIR / "market_data.json"
    result = {}
    try:
        page = http_get_text("https://azupuro.com/market/", timeout=25)
        chunks = sorted(set(re.findall(r'/_next/static/chunks/[^"\']+\.js', page)))
        for c in chunks:
            js = http_get_text("https://azupuro.com" + c, timeout=25)
            p = js.find("JSON.parse('{\"tags\":")
            if p != -1:
                start = p + len("JSON.parse('")
                end = js.find("')", start)
                raw = js[start:end]
                if "\\u" in raw:
                    raw = raw.encode("utf-8").decode("unicode_escape")
                result = json.loads(raw)
                break
        if result and result.get("items"):
            out_path.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
            state["summary"]["market_items"] = len(result.get("items", []))
            emit("market", 75, f"交易所資料同步完成：{len(result.get('items', []))} 件物品 / {len(result.get('sets', []))} 組今日漲價組合")
    except Exception as e:
        if out_path.is_file():
            try:
                result = json.loads(out_path.read_text(encoding="utf-8"))
            except Exception:
                pass
        emit("market", 75, f"交易所同步失敗（{e}），沿用本機快取")
    return result


def bwiki_list_category(cat_name: str):
    titles = []
    cmcontinue = ""
    while True:
        u = (
            "https://wiki.biligame.com/ap/api.php?action=query&list=categorymembers"
            "&cmlimit=500&cmtype=page&format=json&cmtitle="
            + urllib.parse.quote("Category:" + cat_name)
        )
        if cmcontinue:
            u += "&cmcontinue=" + urllib.parse.quote(cmcontinue)
        d = http_get_json(u)
        for m in d.get("query", {}).get("categorymembers", []):
            titles.append(m["title"])
        cmcontinue = d.get("continue", {}).get("cmcontinue", "")
        if not cmcontinue:
            break
    return titles


def bwiki_fetch_id_map(titles):
    id_to_name = {}
    set_id_to_name = {}
    for i in range(0, len(titles), 50):
        batch = titles[i : i + 50]
        u = (
            "https://wiki.biligame.com/ap/api.php?action=query&prop=revisions"
            "&rvprop=content&rvslots=main&format=json&titles="
            + urllib.parse.quote("|".join(batch))
        )
        try:
            d = http_get_json(u, timeout=20)
            for pg in d.get("query", {}).get("pages", {}).values():
                revs = pg.get("revisions")
                if not revs:
                    continue
                txt = revs[0].get("slots", {}).get("main", {}).get("*", "")
                m_id = re.search(r"\|id\s*=\s*(\d+)", txt)
                m_nm = re.search(r"\|名称\s*=\s*([^\n|}]+)", txt)
                if m_id and m_nm:
                    nm = s2t(m_nm.group(1).strip())
                    if nm:
                        id_to_name[m_id.group(1).strip()] = nm
                m_sid = re.search(r"\|套装id\s*=\s*(\d+)", txt)
                m_snm = re.search(r"\|套装\s*=\s*([^\n|}]+)", txt)
                if m_sid and m_snm and m_sid.group(1) != "0":
                    snm = s2t(m_snm.group(1).strip())
                    if snm:
                        set_id_to_name[m_sid.group(1).strip()] = snm
        except Exception:
            continue
    return id_to_name, set_id_to_name


def sync_bwiki_glossary(kibos, gear_data):
    emit("bwiki_glossary", 66, "正在連線 Bwiki API 拉取官方中文譯名（依 gameId 精準配對）…")
    glossary = {}
    matched = {"kibo": 0, "gear": 0, "set": 0, "anima": 0, "hero": 0}

    try:
        # 1. Kibos
        k_titles = bwiki_list_category("奇波")
        k_map, _ = bwiki_fetch_id_map(k_titles)
        for k in kibos:
            gid = str(k.get("gameId", ""))
            if gid in k_map and k.get("nameJa"):
                glossary[k["nameJa"]] = k_map[gid]
                matched["kibo"] += 1

        # 2. Gears & Sets
        g_titles = bwiki_list_category("装备")
        g_map, s_map = bwiki_fetch_id_map(g_titles)
        for g in gear_data.get("gears", []):
            gid = str(g.get("id", ""))
            if gid in g_map and g.get("n"):
                glossary[g["n"]] = g_map[gid]
                matched["gear"] += 1
        for sid, sv in (gear_data.get("sets", {}).items() if isinstance(gear_data.get("sets"), dict) else []):
            if str(sid) in s_map and isinstance(sv, dict) and sv.get("n"):
                glossary[sv["n"]] = s_map[str(sid)]
                matched["set"] += 1

        # 3. Animas
        a_titles = bwiki_list_category("灵子")
        a_map, _ = bwiki_fetch_id_map(a_titles)
        for a in gear_data.get("animas", []):
            aid = str(a.get("id", ""))
            if aid in a_map and a.get("n"):
                glossary[a["n"]] = a_map[aid]
                matched["anima"] += 1

        # 4. Heroes
        h_titles = bwiki_list_category("角色")
        h_map, _ = bwiki_fetch_id_map(h_titles)
        for h in gear_data.get("heroes", []):
            hid = str(h.get("id", ""))
            if hid in h_map and h.get("name"):
                glossary[h["name"]] = h_map[hid]
                matched["hero"] += 1

        (WIKI_DIR / "bwiki_glossary.json").write_text(
            json.dumps(glossary, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        state["summary"]["bwiki_matched"] = matched
        emit(
            "bwiki_glossary",
            78,
            f"Bwiki 官方譯名配對完成：奇波 {matched['kibo']} / 裝備 {matched['gear']} / 套裝 {matched['set']} / 靈子 {matched['anima']} / 角色 {matched['hero']}",
        )
    except Exception as e:
        cache_p = WIKI_DIR / "bwiki_glossary.json"
        if cache_p.is_file():
            try:
                glossary = json.loads(cache_p.read_text(encoding="utf-8"))
            except Exception:
                pass
        emit("bwiki_glossary", 78, f"Bwiki 暫時限流（{e}），已沿用本機快取的 Bwiki 官方詞彙（{len(glossary)} 條）")

    return glossary


# =====================================================================
# Stage 4.5: Sync ProjectALE (project-alelab.com) Multilingual Glossary (JP / ZH-TW / EN)
# =====================================================================
def _extract_rsc_array_by_key(rsc_text: str, key_marker: str):
    dec = json.JSONDecoder()
    idx = rsc_text.find(key_marker)
    if idx == -1:
        return []
    arr_start = rsc_text.find("[", idx)
    if arr_start == -1:
        return []
    try:
        arr, _ = dec.raw_decode(rsc_text, arr_start)
        return arr if isinstance(arr, list) else []
    except Exception:
        return []


def _clean_ale_str(v) -> str:
    if not isinstance(v, str):
        return ""
    s = v.strip()
    if not s or s == "$undefined":
        return ""
    return s


def sync_projectale():
    emit("projectale", 79, "正在同步 ProjectALE (project-alelab.com) 多語系詞彙庫（日文／繁中／英文）…")
    out_path = WIKI_DIR / "projectale_glossary.json"
    result = {
        "source": "https://project-alelab.com/",
        "synced_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        "counts": {"characters": 0, "equipment": 0, "sets": 0, "materials": 0, "ja_to_zh": 0, "ja_to_en": 0},
        "ja_to_zh": {},
        "ja_to_en": {},
        "en_to_zh": {},
        "char_ja_to_zh": {},
        "characters": [],
    }
    try:
        # 1. Characters (JP / ZH-TW / EN)
        c_tw = _extract_rsc_array_by_key(
            extract_rsc_chunks(http_get_text("https://project-alelab.com/zh-tw/azur-promilia/characters", timeout=25)),
            '"characters":[',
        )
        c_en = _extract_rsc_array_by_key(
            extract_rsc_chunks(http_get_text("https://project-alelab.com/en/azur-promilia/characters", timeout=25)),
            '"characters":[',
        )
        en_char_by_id = {
            str(c.get("id", "")): _clean_ale_str(c.get("displayName") or c.get("nameEn"))
            for c in c_en
            if isinstance(c, dict) and c.get("id")
        }
        for c in c_tw:
            if not isinstance(c, dict):
                continue
            cid = str(c.get("id", "")).strip()
            ja = _clean_ale_str(c.get("nameJa"))
            tw = _clean_ale_str(c.get("displayName"))
            en = _clean_ale_str(c.get("nameEn")) or en_char_by_id.get(cid, "")
            if ja and tw:
                result["ja_to_zh"][ja] = tw
                result["char_ja_to_zh"][ja] = tw
            if ja and en:
                result["ja_to_en"][ja] = en
            if en and tw:
                result["en_to_zh"][en] = tw
            if cid or ja or tw:
                result["characters"].append({"id": cid, "ja": ja, "zh_tw": tw, "en": en})
        result["counts"]["characters"] = len(result["characters"])

        # 2. Equipment & Equipment Sets (JP / ZH-TW / EN matched by exact ID)
        eq_ja = _extract_rsc_array_by_key(
            extract_rsc_chunks(http_get_text("https://project-alelab.com/azur-promilia/progression/equipment", timeout=25)),
            '"items":[',
        )
        eq_tw = _extract_rsc_array_by_key(
            extract_rsc_chunks(http_get_text("https://project-alelab.com/zh-tw/azur-promilia/progression/equipment", timeout=25)),
            '"items":[',
        )
        eq_en = _extract_rsc_array_by_key(
            extract_rsc_chunks(http_get_text("https://project-alelab.com/en/azur-promilia/progression/equipment", timeout=25)),
            '"items":[',
        )
        eq_tw_map = {str(x.get("id", "")): x for x in eq_tw if isinstance(x, dict) and x.get("id")}
        eq_en_map = {str(x.get("id", "")): x for x in eq_en if isinstance(x, dict) and x.get("id")}
        seen_sets = set()
        eq_matched = 0
        for item in eq_ja:
            if not isinstance(item, dict):
                continue
            eid = str(item.get("id", ""))
            ja_n = _clean_ale_str(item.get("name"))
            ja_s = _clean_ale_str(item.get("set"))
            tw_item = eq_tw_map.get(eid) or {}
            en_item = eq_en_map.get(eid) or {}
            tw_n = _clean_ale_str(tw_item.get("name"))
            en_n = _clean_ale_str(en_item.get("name"))
            tw_s = _clean_ale_str(tw_item.get("set"))
            en_s = _clean_ale_str(en_item.get("set"))
            if ja_n and tw_n:
                result["ja_to_zh"][ja_n] = tw_n
                eq_matched += 1
            if ja_n and en_n:
                result["ja_to_en"][ja_n] = en_n
            if en_n and tw_n:
                result["en_to_zh"][en_n] = tw_n
            if ja_s and tw_s:
                result["ja_to_zh"][ja_s] = tw_s
                seen_sets.add(ja_s)
            if ja_s and en_s:
                result["ja_to_en"][ja_s] = en_s
            if en_s and tw_s:
                result["en_to_zh"][en_s] = tw_s
        result["counts"]["equipment"] = eq_matched
        result["counts"]["sets"] = len(seen_sets)

        # 3. Materials (ZH-TW + EN + JP aliases)
        mat_tw = _extract_rsc_array_by_key(
            extract_rsc_chunks(http_get_text("https://project-alelab.com/zh-tw/azur-promilia/materials", timeout=25)),
            '"items":[',
        )
        mat_en = _extract_rsc_array_by_key(
            extract_rsc_chunks(http_get_text("https://project-alelab.com/en/azur-promilia/materials", timeout=25)),
            '"items":[',
        )
        mat_en_map = {str(x.get("id", "")): _clean_ale_str(x.get("name")) for x in mat_en if isinstance(x, dict) and x.get("id")}
        mat_matched = 0
        for item in mat_tw:
            if not isinstance(item, dict):
                continue
            mid = str(item.get("id", ""))
            tw_n = _clean_ale_str(item.get("name"))
            en_n = mat_en_map.get(mid, "")
            aliases = item.get("aliases") if isinstance(item.get("aliases"), list) else []
            # ProjectALE places Japanese name first in aliases
            ja_n = _clean_ale_str(aliases[0]) if aliases else ""
            if ja_n and tw_n:
                result["ja_to_zh"][ja_n] = tw_n
                mat_matched += 1
            if ja_n and en_n:
                result["ja_to_en"][ja_n] = en_n
            if en_n and tw_n:
                result["en_to_zh"][en_n] = tw_n
        result["counts"]["materials"] = mat_matched
        result["counts"]["ja_to_zh"] = len(result["ja_to_zh"])
        result["counts"]["ja_to_en"] = len(result["ja_to_en"])

        if result["ja_to_zh"] or result["ja_to_en"]:
            out_path.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
        state["summary"]["projectale"] = result["counts"]
        emit(
            "projectale",
            81,
            f"ProjectALE 多語系同步完成：角色 {result['counts']['characters']} / 裝備 {result['counts']['equipment']} / 套裝 {result['counts']['sets']} / 素材 {result['counts']['materials']}（JP→繁中 {result['counts']['ja_to_zh']} 條、JP→EN {result['counts']['ja_to_en']} 條）✦",
        )
    except Exception as e:
        if out_path.is_file():
            try:
                result = json.loads(out_path.read_text(encoding="utf-8"))
            except Exception:
                pass
        emit("projectale", 81, f"ProjectALE 暫時無法連線（{e}），沿用本機快取（{len(result.get('ja_to_zh', {}))} 條）")
    return result


# =====================================================================
# Stage 5: Incremental Translation + Bwiki / User Glossary Merge
# =====================================================================
def postprocess_zh(zh: str, glossary: dict) -> str:
    reps = [
        ("奇博", "奇波"), ("基博", "奇波"), ("木寶", "奇波"), ("吉博", "奇波"),
        ("木博", "奇波"), ("基波", "奇波"), ("キボ", "奇波"), ("エネミー", "敵人"),
        ("會心率", "暴擊率"), ("會心傷害", "暴擊傷害"), ("會心", "暴擊"),
        ("EX強度", "超限強度"), ("EX會心率", "超限暴擊率"), ("EX傷害", "超限傷害"),
        ("配置成本", "部署 Cost"), ("配置費用", "部署 Cost"),
        ("星冠杯", "星冠盃"), ("芽吹之谷", "新芽山谷"), ("發芽谷", "新芽山谷"),
        ("特殊技能", "特殊技"), ("一般攻擊", "普通攻擊"),
    ]
    out = s2t(zh.strip())
    for a, b in reps:
        out = out.replace(a, b)
    for kja, kzh in glossary.items():
        if len(kja) >= 2 and kja in out:
            out = out.replace(kja, kzh)
    return out


def translate_lines_gt(lines):
    clean = [s.replace("\n", " || ") for s in lines]
    payload = "\n".join(clean)
    url = "https://translate.googleapis.com/translate_a/single?client=gtx&sl=ja&tl=zh-TW&dt=t"
    data = urllib.parse.urlencode({"q": payload}).encode("utf-8")
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, data=data, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=15) as resp:
                res = json.loads(resp.read().decode("utf-8"))
                full = "".join(seg[0] for seg in res[0] if seg and seg[0])
            out = full.split("\n")
            if len(out) == len(lines):
                return [x.replace(" || ", "\n").replace("||", "\n") for x in out]
            return None
        except Exception:
            time.sleep(1.5 * (attempt + 1))
    return None


def translate_single_mymemory(text: str):
    try:
        u = "https://api.mymemory.translated.net/get?langpair=ja|zh-TW&q=" + urllib.parse.quote(text[:480])
        d = http_get_json(u, timeout=10)
        t = d.get("responseData", {}).get("translatedText", "")
        if t and "MYMEMORY WARNING" not in t.upper():
            return t
    except Exception:
        pass
    return None


def _extract_next_rsc_obj(url: str, marker: str):
    html = http_get_text(url, timeout=20)
    pushes = re.findall(r'self\.__next_f\.push\(\[1,"(.*?)"\]\)', html)
    if not pushes:
        return None
    text = json.loads('"' + "".join(pushes) + '"')
    dec = json.JSONDecoder()
    for line in text.splitlines():
        idx = line.find(marker)
        if idx != -1:
            start = line.rfind("{", 0, idx)
            if start != -1:
                obj, _ = dec.raw_decode(line, start)
                return obj
    return None


def sync_eggs():
    emit("eggs", 68, "正在同步 azupuro.com/eggs/ 奇波蛋與孵化機率資料庫…")
    cache_p = WIKI_DIR / "eggs_data.json"
    try:
        obj = _extract_next_rsc_obj("https://azupuro.com/eggs/", '"eggs":[')
        if obj and isinstance(obj.get("eggs"), list) and len(obj["eggs"]) > 0:
            cache_p.write_text(json.dumps(obj, ensure_ascii=False), encoding="utf-8")
            state["summary"]["eggs"] = len(obj["eggs"])
            emit("eggs", 70, f"奇波蛋與孵化資料同步完成（共 {len(obj['eggs'])} 種奇波蛋）✦")
            return obj
    except Exception as e:
        emit("eggs", 70, f"奇波蛋同步暫時略過（{e}），將沿用本機快取")
    if cache_p.is_file():
        try:
            return json.loads(cache_p.read_text(encoding="utf-8"))
        except Exception:
            pass
    return {"eggs": [], "kiboList": [], "defaultEgg": "e008", "defaultKibo": "500037"}


def sync_egg_routes():
    emit("egg_routes", 71, "正在同步 azupuro.com/eggs/route/ 採蛋巡迴路線資料…")
    cache_p = WIKI_DIR / "egg_routes_data.json"
    try:
        obj = _extract_next_rsc_obj("https://azupuro.com/eggs/route/", '"routes":[')
        if obj and isinstance(obj.get("routes"), list) and len(obj["routes"]) > 0:
            cache_p.write_text(json.dumps(obj, ensure_ascii=False), encoding="utf-8")
            state["summary"]["egg_routes"] = len(obj["routes"])
            emit("egg_routes", 72, f"採蛋路線資料同步完成（共 {len(obj['routes'])} 個區域）✦")
            return obj
    except Exception as e:
        emit("egg_routes", 72, f"採蛋路線同步暫時略過（{e}），將沿用本機快取")
    if cache_p.is_file():
        try:
            return json.loads(cache_p.read_text(encoding="utf-8"))
        except Exception:
            pass
    return {"routes": [], "links": [], "others": []}


def sync_incremental_zh(kibos, meta, gear_data, bwiki_glossary, ennead_data=None, market_data=None, eggs_data=None, egg_routes_data=None, projectale_data=None):
    emit("incremental_translate", 82, "正在檢查新增日文字串並套用 Bwiki ＋ ProjectALE 多語詞彙…")
    dict_path = WIKI_DIR / "zh_dict.json"
    user_path = WIKI_DIR / "user_glossary.json"

    zh_map = json.loads(dict_path.read_text(encoding="utf-8")) if dict_path.is_file() else {}
    user_glossary = json.loads(user_path.read_text(encoding="utf-8")) if user_path.is_file() else {}

    # Merge official multi-source glossaries:
    # 1. ProjectALE JP->ZH-TW (equipment, sets, materials, characters)
    # 2. Bwiki exact gameId glossary (kibos, gears, sets, animas, heroes)
    # 3. ProjectALE official ZH-TW character names (preferred over S->T converted names)
    ale_ja_zh = (projectale_data or {}).get("ja_to_zh", {}) if isinstance(projectale_data, dict) else {}
    ale_char_zh = (projectale_data or {}).get("char_ja_to_zh", {}) if isinstance(projectale_data, dict) else {}
    merged_glossary = {}
    merged_glossary.update(ale_ja_zh)
    merged_glossary.update(bwiki_glossary)
    merged_glossary.update(ale_char_zh)
    zh_map.update(merged_glossary)

    # Collect all strings currently in synced datasets
    kana_re = re.compile(r"[\u3040-\u309f\u30a0-\u30fa\u30fc-\u30ff]")
    all_strs = set()

    def add(v):
        if isinstance(v, str):
            s = v.strip()
            if s and kana_re.search(s):
                all_strs.add(s)

    for k in kibos:
        add(k.get("nameJa"))
        add(k.get("trait"))
        add(k.get("styleJa"))
        for s in k.get("duelSkills", []):
            add(s.get("nameJa"))
            add(s.get("descJa"))
    for t in meta.get("tier", []):
        add(t.get("n"))
        add(t.get("job"))
        add(t.get("trait"))
        if isinstance(t.get("get"), str):
            add(t.get("get"))
    for tm in meta.get("teams", []):
        add(tm.get("name"))
        add(tm.get("rank"))
        add(tm.get("note"))
    for op in meta.get("opponents", []):
        add(op.get("title"))
        add(op.get("npc"))
        add(op.get("area"))
        for m in op.get("team", []):
            add(m.get("n"))
    for g in gear_data.get("gears", []):
        add(g.get("n"))
    for a in gear_data.get("animas", []):
        add(a.get("n"))
    for sv in (gear_data.get("sets", {}).values() if isinstance(gear_data.get("sets"), dict) else []):
        if isinstance(sv, dict):
            add(sv.get("n"))
            add(sv.get("t2"))
            add(sv.get("t4"))
    for av in (gear_data.get("affix", {}).values() if isinstance(gear_data.get("affix"), dict) else []):
        if isinstance(av, dict):
            add(av.get("n"))

    if isinstance(ennead_data, dict):
        for a in ennead_data.get("animas", []):
            add(a.get("name"))
            add(a.get("featured"))
            for src in a.get("sources", []):
                add(src)
        for ft in ennead_data.get("factor_types", []):
            add(ft)
        for fam in ennead_data.get("factors", []):
            add(fam.get("name"))
            add(fam.get("type"))
            add(fam.get("element"))
            for t in fam.get("tiers", []):
                add(t.get("name"))
                add(t.get("effect"))
        for b in ennead_data.get("blessings", []):
            add(b.get("name"))
            add(b.get("rarityName"))
            add(b.get("skill"))
            for st_s in b.get("stats", []):
                add(st_s)
        for ft in ennead_data.get("food_types", []):
            add(ft)
        for fd in ennead_data.get("food", []):
            add(fd.get("name"))
            add(fd.get("type"))
            add(fd.get("effect"))

    if isinstance(market_data, dict):
        q_pres = [q.get("pre", "") for q in market_data.get("quality", []) if isinstance(q, dict)]
        for tg in market_data.get("tags", []):
            add(tg.get("n"))
        for q in market_data.get("quality", []):
            add(q.get("n"))
        for it in market_data.get("items", []):
            nm = it.get("n", "")
            for pre in q_pres:
                if pre and nm.startswith(pre):
                    nm = nm[len(pre):]
                    break
            add(nm)

    if isinstance(eggs_data, dict):
        for eg in eggs_data.get("eggs", []):
            add(eg.get("name"))
            add(eg.get("note"))
            for ar in eg.get("areas", []):
                add(ar.get("label"))
            for w in eg.get("ways", []):
                add(w.get("t"))
                add(w.get("d"))

    if isinstance(egg_routes_data, dict):
        for rt in egg_routes_data.get("routes", []):
            add(rt.get("label"))
            add(rt.get("start"))
            for wp in rt.get("warps", []):
                add(wp.get("n"))
            for gp in rt.get("groups", []):
                add(gp.get("warp"))
                add(gp.get("title"))

    # Only translate truly NEW strings not yet translated in zh_map
    todo = sorted(s for s in all_strs if s not in zh_map or kana_re.search(zh_map[s]))
    new_translated = 0
    if todo:
        emit("incremental_translate", 86, f"偵測到 {len(todo)} 條新增日文詞條，正在增量翻譯…")
        batches = []
        cur, cur_len = [], 0
        for s in todo:
            if cur and (cur_len + len(s) > 1000 or len(cur) >= 20):
                batches.append(cur)
                cur, cur_len = [], 0
            cur.append(s)
            cur_len += len(s) + 4
        if cur:
            batches.append(cur)

        t0 = time.time()
        mm_fail_streak = 0
        for b_idx, b in enumerate(batches):
            pct = 86 + int(12 * (b_idx + 1) / max(1, len(batches)))
            res = translate_lines_gt(b)
            if res:
                for k, v in zip(b, res):
                    zh_map[k] = postprocess_zh(v, merged_glossary)
                    new_translated += 1
                mm_fail_streak = 0
            else:
                for k in b:
                    if time.time() - t0 > 35 or mm_fail_streak >= 3:
                        break
                    v = translate_single_mymemory(k)
                    if v:
                        zh_map[k] = postprocess_zh(v, merged_glossary)
                        new_translated += 1
                        mm_fail_streak = 0
                    else:
                        mm_fail_streak += 1
                    time.sleep(0.15)
            emit("incremental_translate", pct, f"增量翻譯進度：{b_idx + 1}/{len(batches)} 批（已譯 {new_translated} 條）…")
            if time.time() - t0 > 35 or mm_fail_streak >= 3:
                emit("incremental_translate", 98, "線上翻譯限流，已保留已完成翻譯並繼續收尾…")
                break
            time.sleep(0.2)

    # User custom glossary always wins
    zh_map.update(user_glossary)

    dict_path.write_text(json.dumps(zh_map, ensure_ascii=False, indent=2), encoding="utf-8")
    state["summary"]["zh_total"] = len(zh_map)
    state["summary"]["new_translated"] = new_translated
    emit(
        "done",
        100,
        f"全自動同步完成✦ 共 {len(zh_map)} 條繁中詞條（本次增量翻譯 {new_translated} 條，Bwiki ＋ ProjectALE 多語譯名已套用）",
    )


REMOTE_SIG_FILE = WIKI_DIR / "remote_sig.json"


def compute_remote_signature():
    import hashlib
    sigs = {}
    for key, url in [
        ("azupuro", "https://azupuro.com/"),
        ("ennead", "https://promilia.ennead.cc/ja/"),
        ("projectale", "https://project-alelab.com/azur-promilia/characters"),
    ]:
        try:
            html = http_get_text(url, timeout=12)
            # Next.js / Vite / Astro build chunk hashes change whenever the site or game version updates
            chunks = sorted(set(re.findall(r'(?:/_next/static/[^"\'\s>]+|/assets/[^"\'\s>]+|buildId["\']?\s*:\s*["\'][^"\']+)', html)))
            raw = "|".join(chunks[:80]) if chunks else html[:4000]
            sigs[key] = hashlib.sha256(raw.encode("utf-8", errors="ignore")).hexdigest()[:12]
        except Exception:
            sigs[key] = ""
    return sigs


def check_remote_updates():
    now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    remote = compute_remote_signature()
    local = {}
    if REMOTE_SIG_FILE.is_file():
        try:
            local = json.loads(REMOTE_SIG_FILE.read_text(encoding="utf-8"))
        except Exception:
            local = {}

    if not local.get("azupuro") and not local.get("ennead") and not local.get("projectale"):
        # First-time baseline capture so we don't trigger a redundant sync immediately
        baseline = {
            "azupuro": remote.get("azupuro", ""),
            "ennead": remote.get("ennead", ""),
            "projectale": remote.get("projectale", ""),
            "checked_at": now_str,
        }
        try:
            REMOTE_SIG_FILE.write_text(json.dumps(baseline, ensure_ascii=False, indent=2), encoding="utf-8")
        except Exception:
            pass
        print(json.dumps({
            "ok": True,
            "has_update": False,
            "initialized": True,
            "changed_sources": [],
            "remote": remote,
            "checked_at": now_str,
        }, ensure_ascii=False))
        return

    # Backfill newly-added source baseline (e.g. projectale) without causing a spurious alert
    if remote.get("projectale") and not local.get("projectale"):
        local["projectale"] = remote["projectale"]
        try:
            REMOTE_SIG_FILE.write_text(json.dumps(local, ensure_ascii=False, indent=2), encoding="utf-8")
        except Exception:
            pass

    changed = []
    for k in ("azupuro", "ennead", "projectale"):
        if remote.get(k) and local.get(k) and remote[k] != local[k]:
            changed.append(k)

    print(json.dumps({
        "ok": True,
        "has_update": len(changed) > 0,
        "changed_sources": changed,
        "remote": remote,
        "local": {
            "azupuro": local.get("azupuro", ""),
            "ennead": local.get("ennead", ""),
            "projectale": local.get("projectale", ""),
        },
        "checked_at": now_str,
    }, ensure_ascii=False))


def main():
    if "--check" in sys.argv:
        check_remote_updates()
        return
    try:
        emit("init", 5, "啟動全自動同步引擎（azupuro.com + promilia.ennead.cc + Bwiki + ProjectALE 多語系）…")
        kibos = sync_kibos()
        meta = sync_kibo_duel_meta()
        gear_data = sync_gear_opt()
        ennead_data = sync_ennead()
        market_data = sync_market()
        eggs_data = sync_eggs()
        egg_routes_data = sync_egg_routes()
        bwiki_glossary = sync_bwiki_glossary(kibos, gear_data)
        projectale_data = sync_projectale()
        sync_incremental_zh(kibos, meta, gear_data, bwiki_glossary, ennead_data, market_data, eggs_data, egg_routes_data, projectale_data)
        try:
            sig = compute_remote_signature()
            sig["checked_at"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
            REMOTE_SIG_FILE.write_text(json.dumps(sig, ensure_ascii=False, indent=2), encoding="utf-8")
        except Exception:
            pass
        # Incrementally pre-fetch & translate any newly-added Character/Kibo/Gear/Food details
        try:
            df_script = WIKI_DIR / "detail_fetcher.py"
            if df_script.is_file():
                emit("detail_precache", 98, "正在增量同步並繁中翻譯新增的角色／奇波／裝備／料理詳情…")
                import subprocess as _sp
                _sp.run([sys.executable, str(df_script), "precache"], timeout=240, check=False)
        except Exception:
            pass
        state["running"] = False
        state["last_sync_at"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        STATUS_FILE.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")
    except Exception as e:
        state["running"] = False
        state["error"] = str(e)
        emit("error", state["progress"], f"同步發生錯誤：{e}")
        sys.exit(1)


if __name__ == "__main__":
    main()
