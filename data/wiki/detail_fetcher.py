import html
import json
import os
import re
import sys
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

WIKI_DIR = Path(__file__).resolve().parent
CACHE_DIR = WIKI_DIR / "cache_details"
SLUGS_FILE = WIKI_DIR / "ennead_slugs.json"
ENNEAD_BASE = "https://promilia.ennead.cc"

_ZH_DICT_CACHE = None

_TERM_MAP = [
    ("木の刻印", "木之印記"), ("火の刻印", "火之印記"), ("水の刻印", "水之印記"),
    ("地の刻印", "地之印記"), ("風の刻印", "風之印記"), ("氷の刻印", "冰之印記"),
    ("雷の刻印", "雷之印記"), ("光の刻印", "光之印記"), ("闇の刻印", "暗之印記"),
    ("木属性ダメージ", "木屬性傷害"), ("火属性ダメージ", "火屬性傷害"), ("水属性ダメージ", "水屬性傷害"),
    ("地属性ダメージ", "地屬性傷害"), ("風属性ダメージ", "風屬性傷害"), ("氷属性ダメージ", "冰屬性傷害"),
    ("雷属性ダメージ", "雷屬性傷害"), ("光属性ダメージ", "光屬性傷害"), ("闇属性ダメージ", "暗屬性傷害"),
    ("普通の霊精", "普通靈精"), ("結晶の霊精", "結晶靈精"), ("星の霊液", "星之靈液"),
    ("地元素の微粒子", "地元素微粒"), ("火元素の微粒子", "火元素微粒"), ("水元素の微粒子", "水元素微粒"),
    ("木元素の微粒子", "木元素微粒"), ("風元素の微粒子", "風元素微粒"), ("氷元素の微粒子", "冰元素微粒"),
    ("雷元素の微粒子", "雷元素微粒"), ("光元素の微粒子", "光元素微粒"), ("闇元素の微粒子", "暗元素微粒"),
    ("芽吹の谷", "新芽山谷"), ("シャルル村", "夏露露村"), ("フリス", "弗利斯"),
    ("クイック製作", "快速製作"), ("簡易クラフト", "簡易製作"), ("宝箱", "寶箱"),
    ("同名装備", "同名裝備"), ("輝くコイン", "閃耀金幣"), ("ユニ", "尤尼"),
    ("調理鍋", "烹飪鍋"), ("調理場", "烹飪台"), ("畑仕事", "農耕"),
    ("手作業", "手工"), ("伐採", "伐木"), ("採掘", "採礦"), ("水やり", "澆水"),
    ("種まき", "播種"), ("収穫", "收穫"), ("製粉所", "磨坊"),
    ("キボ", "奇波"), ("アニマ", "靈子"), ("エネミー", "敵人"),
    ("会心ダメージ", "暴擊傷害"), ("会心率", "暴擊率"), ("EX強度", "超限強度"),
    ("EXダメージ", "超限傷害"), ("ブレイク", "失衡"), ("チャージ攻撃", "蓄力攻擊"),
    ("通常攻撃", "普通攻擊"), ("効果時間", "持續時間"), ("クールタイム", "冷卻時間"),
    ("体勢ゲージ", "架勢條"), ("タマゴ", "奇波蛋"), ("孵化", "孵化"),
    ("異生類", "異生類"), ("獣形族", "獸形族"), ("幼体期", "幼體期"),
    ("成長期", "成長期"), ("完全体", "完全體"), ("小型", "小型"), ("中型", "中型"), ("大型", "大型"),
    ("支援", "支援"), ("攻撃", "攻擊"), ("防御", "防禦"), ("回復", "治療"),
    ("回復効果増加", "治療效果提升"), ("ダメージ増幅 属性", "傷害加成"), ("ダメージ増幅", "傷害加成"),
    ("効果増加", "效果提升"), ("増幅", "加成"), ("増加", "提升"),
    ("軟らかい木", "軟木"), ("繊維", "纖維"),
]


def _load_zh_dict() -> dict:
    global _ZH_DICT_CACHE
    if _ZH_DICT_CACHE is None:
        d = {}
        for fn in ("zh_dict.json", "bwiki_glossary.json"):
            p = WIKI_DIR / fn
            if p.is_file():
                try:
                    raw = json.loads(p.read_text(encoding="utf-8"))
                    if isinstance(raw, dict):
                        for k, v in raw.items():
                            if isinstance(k, str) and isinstance(v, str) and v.strip():
                                d[k] = v
                except Exception:
                    pass
        _ZH_DICT_CACHE = d
    return _ZH_DICT_CACHE


def _has_jp(s: str) -> bool:
    return bool(re.search(r"[\u3040-\u30ff]", s or ""))


def _apply_terms(s: str, extra_pairs=None) -> str:
    out = s
    if extra_pairs:
        for jp, zh in extra_pairs:
            if jp and zh and jp in out:
                out = out.replace(jp, zh)
    for jp, zh in _TERM_MAP:
        if jp in out:
            out = out.replace(jp, zh)
    return out


_BING_LOCK = None
_BING_SESSION = {"ig": "", "iid": "", "key": "", "token": "", "ts": 0.0, "cnt": 0}
_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36"


def _get_bing_session(force: bool = False) -> dict:
    import threading, time
    global _BING_LOCK
    if _BING_LOCK is None:
        _BING_LOCK = threading.Lock()
    with _BING_LOCK:
        now = time.time()
        if not force and _BING_SESSION["token"] and (now - _BING_SESSION["ts"]) < 300:
            _BING_SESSION["cnt"] += 1
            return dict(_BING_SESSION)
        req = urllib.request.Request("https://www.bing.com/translator", headers={"User-Agent": _UA})
        pg = urllib.request.urlopen(req, timeout=15).read().decode("utf-8", errors="replace")
        m_ig = re.search(r'IG:"([^"]+)"', pg)
        m_iid = re.search(r'data-iid="([^"]+)"', pg)
        m_tok = re.search(r'params_AbusePreventionHelper\s*=\s*\[(\d+),"([^"]+)"', pg)
        if m_ig and m_tok:
            _BING_SESSION.update({
                "ig": m_ig.group(1),
                "iid": m_iid.group(1) if m_iid else "translator.5028",
                "key": m_tok.group(1),
                "token": m_tok.group(2),
                "ts": now,
                "cnt": 1,
            })
        return dict(_BING_SESSION)


def _bing_translate_chunk(text: str, retry: bool = True) -> str:
    sess = _get_bing_session(force=not retry)
    if not sess.get("token"):
        return ""
    post_url = f"https://www.bing.com/ttranslatev3?isVertical=1&&IG={sess['ig']}&IID={sess['iid']}.{sess['cnt']}"
    data = urllib.parse.urlencode({
        "fromLang": "ja",
        "text": text,
        "to": "zh-Hant",
        "token": sess["token"],
        "key": sess["key"],
    }).encode("utf-8")
    req = urllib.request.Request(
        post_url,
        data=data,
        headers={
            "User-Agent": _UA,
            "Referer": "https://www.bing.com/translator",
            "Content-Type": "application/x-www-form-urlencoded",
        },
    )
    try:
        raw = urllib.request.urlopen(req, timeout=15).read().decode("utf-8", errors="replace")
        obj = json.loads(raw)
        if isinstance(obj, list) and obj and "translations" in obj[0]:
            return obj[0]["translations"][0].get("text", "")
        if retry:
            return _bing_translate_chunk(text, retry=False)
    except Exception:
        if retry:
            return _bing_translate_chunk(text, retry=False)
    return ""


_NUM_RE = re.compile(r"\d+(?:[.,]\d+)?%?")


def _mask_nums(s: str):
    nums = []
    def _rep(m):
        idx = len(nums)
        nums.append(m.group(0))
        return f"__N{idx}__"
    return _NUM_RE.sub(_rep, s), nums


def _unmask_nums(s: str, nums: list) -> str:
    out = s
    for idx, val in enumerate(nums):
        out = out.replace(f"__N{idx}__", val).replace(f"__n{idx}__", val)
    return out


_TPL_ZH_CACHE = None


def _load_tpl_zh_dict() -> dict:
    global _TPL_ZH_CACHE
    if _TPL_ZH_CACHE is None:
        p = WIKI_DIR / "tpl_zh_dict.json"
        if p.is_file():
            try:
                _TPL_ZH_CACHE = json.loads(p.read_text(encoding="utf-8"))
            except Exception:
                _TPL_ZH_CACHE = {}
        else:
            _TPL_ZH_CACHE = {}
    return _TPL_ZH_CACHE


def _translate_many_zh(texts: list, extra_pairs=None) -> dict:
    uniq = []
    seen = set()
    for t in texts:
        if isinstance(t, str) and t.strip() and t not in seen:
            seen.add(t)
            uniq.append(t)
    if not uniq:
        return {}

    zdict = _load_zh_dict()
    tpl_dict = _load_tpl_zh_dict()
    out = {}
    # Deduplicate by number-masked template so Lv.1..12 skills only translate ONCE!
    tpl_to_items = {}
    for t in uniq:
        s = t.strip()
        if s in zdict and not _has_jp(zdict[s]):
            out[t] = zdict[s]
            continue
        pre = _apply_terms(s, extra_pairs)
        if not _has_jp(pre):
            out[t] = pre
            continue
        tpl, nums = _mask_nums(pre)
        if tpl in tpl_dict:
            out[t] = _apply_terms(_unmask_nums(tpl_dict[tpl], nums), extra_pairs)
            continue
        tpl_to_items.setdefault(tpl, []).append((t, nums))

    if not tpl_to_items:
        return out

    tpl_list = list(tpl_to_items.keys())
    # Batch templates into chunks <= 900 chars using numbered markers "[0] ..."
    batches = []
    cur_batch = []
    cur_len = 0
    for tpl in tpl_list:
        safe_tpl = tpl.replace("\n", " ⏎ ")
        if cur_batch and cur_len + len(safe_tpl) + 10 > 900:
            batches.append(cur_batch)
            cur_batch = []
            cur_len = 0
        cur_batch.append((tpl, safe_tpl))
        cur_len += len(safe_tpl) + 10
    if cur_batch:
        batches.append(cur_batch)

    tpl_translated = {}
    for b in batches:
        if len(b) == 1:
            tr_one = _bing_translate_chunk(b[0][1])
            tpl_translated[b[0][0]] = tr_one if tr_one else b[0][0]
            continue
        joined = "\n".join(f"⟦{i}⟧ {x[1]}" for i, x in enumerate(b))
        tr_joined = _bing_translate_chunk(joined)
        if tr_joined:
            # Parse back by ⟦i⟧ markers
            parsed = {}
            for m in re.finditer(r"⟦\s*(\d+)\s*⟧\s*(.*?)(?=⟦\s*\d+\s*⟧|$)", tr_joined, re.S):
                parsed[int(m.group(1))] = m.group(2).strip()
            if len(parsed) == len(b):
                for i, (tpl, _) in enumerate(b):
                    tpl_translated[tpl] = parsed[i]
                continue
            parts = [ln.strip() for ln in tr_joined.splitlines() if ln.strip()]
            if len(parts) == len(b):
                for (tpl, _), ln in zip(b, parts):
                    tpl_translated[tpl] = re.sub(r"^⟦\s*\d+\s*⟧\s*", "", ln)
                continue
        for tpl, safe_tpl in b:
            tr_one = _bing_translate_chunk(safe_tpl)
            tpl_translated[tpl] = tr_one if tr_one else tpl

    for tpl, items in tpl_to_items.items():
        tr_tpl = tpl_translated.get(tpl, tpl)
        for orig, nums in items:
            restored = _unmask_nums(tr_tpl, nums).replace(" ⏎ ", "\n").replace("⏎", "\n").strip()
            out[orig] = _apply_terms(restored, extra_pairs)
    return out


def http_get_text(url: str, timeout: int = 20) -> str:
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AzurPromiliaLab/0.2",
            "Accept-Language": "ja,en;q=0.8",
        },
    )
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode("utf-8", errors="replace")


def decode_astro(v):
    if isinstance(v, list) and len(v) == 2 and isinstance(v[0], int):
        tag, val = v
        if tag == 0:
            return {k: decode_astro(x) for k, x in val.items()} if isinstance(val, dict) else val
        if tag == 1:
            return [decode_astro(x) for x in val]
    if isinstance(v, dict):
        return {k: decode_astro(x) for k, x in v.items()}
    if isinstance(v, list):
        return [decode_astro(x) for x in v]
    return v


def abs_img(p):
    if not p or not isinstance(p, str):
        return ""
    if p.startswith("http"):
        return p
    return ENNEAD_BASE + p


def strip_tags(s: str) -> str:
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", s or ""))).strip()


def extract_islands(page: str):
    out = []
    for m in re.finditer(r'props="([^"]+)"', page):
        try:
            obj = decode_astro(json.loads(html.unescape(m.group(1))))
            if isinstance(obj, dict):
                out.append(obj)
        except Exception:
            continue
    return out


def build_slug_index() -> dict:
    idx = {"kibo_by_id": {}, "kibo_by_name": {}, "kibo_by_codex": {}, "gear_by_name": {}, "food_by_name": {}, "char_by_name": {}, "char_meta": {}}
    # 1. Kibos
    pg_k = http_get_text(f"{ENNEAD_BASE}/ja/kibo", timeout=25)
    for io in extract_islands(pg_k):
        if "kibo" in io and isinstance(io["kibo"], list):
            for k in io["kibo"]:
                slug = k.get("slug") or ""
                if not slug:
                    continue
                if k.get("id") is not None:
                    idx["kibo_by_id"][str(k["id"])] = slug
                if k.get("name"):
                    idx["kibo_by_name"][k["name"]] = slug
                if k.get("nameJp"):
                    idx["kibo_by_name"][k["nameJp"]] = slug
                if k.get("codexNo"):
                    idx["kibo_by_codex"][str(k["codexNo"])] = slug
            break

    # 2. Gears
    pg_g = http_get_text(f"{ENNEAD_BASE}/ja/gear", timeout=25)
    for io in extract_islands(pg_g):
        if "pieces" in io and isinstance(io["pieces"], list):
            for g in io["pieces"]:
                slug = g.get("slug") or ""
                name = g.get("name") or ""
                if slug and name:
                    idx["gear_by_name"][name] = slug
            break

    # 3. Food (77 dishes -> highest quality item href)
    pg_f = http_get_text(f"{ENNEAD_BASE}/ja/food", timeout=25)
    for io in extract_islands(pg_f):
        if "view" in io and isinstance(io.get("view"), dict) and isinstance(io["view"].get("items"), list):
            for f in io["view"]["items"]:
                name = f.get("name") or ""
                quals = f.get("qualities") or []
                href = ""
                if quals:
                    # Pick highest tier quality href (matches screenshot e.g. 至高の金麦パン)
                    href = quals[-1].get("href") or quals[0].get("href") or ""
                if name and href:
                    idx["food_by_name"][name] = href
            break

    # 4. Characters (22 playable characters)
    pg_c = http_get_text(f"{ENNEAD_BASE}/ja/characters", timeout=25)
    for io in extract_islands(pg_c):
        if "characters" in io and isinstance(io.get("characters"), list):
            for c in io["characters"]:
                slug = c.get("slug") or ""
                name = c.get("name") or ""
                if slug and name:
                    idx["char_by_name"][name] = slug
                    if c.get("nameJp"):
                        idx["char_by_name"][c["nameJp"]] = slug
                    idx["char_meta"][slug] = {
                        "id": c.get("id"),
                        "name": name,
                        "stars": c.get("stars") or 4,
                        "portrait": abs_img(c.get("portrait")),
                        "strip": abs_img(c.get("strip")),
                        "head": abs_img(c.get("head")),
                    }
            break

    SLUGS_FILE.write_text(json.dumps(idx, ensure_ascii=False, indent=2), encoding="utf-8")
    return idx


def load_slug_index() -> dict:
    if SLUGS_FILE.is_file():
        try:
            return json.loads(SLUGS_FILE.read_text(encoding="utf-8"))
        except Exception:
            pass
    return build_slug_index()


def parse_skill_levels(levels_raw):
    parsed = []
    for lv in (levels_raw or []):
        paras = []
        if isinstance(lv, list):
            for para in lv:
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
        parsed.append(paras)
    return parsed


def fetch_kibo_detail(slug: str) -> dict:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    safe_slug = re.sub(r"[^a-zA-Z0-9_-]", "_", slug)
    cache_path = CACHE_DIR / f"kibo_{safe_slug}.json"
    if cache_path.is_file():
        try:
            return json.loads(cache_path.read_text(encoding="utf-8"))
        except Exception:
            pass

    url = f"{ENNEAD_BASE}/ja/kibo/{slug}"
    pg = http_get_text(url, timeout=25)
    islands = extract_islands(pg)

    out = {
        "slug": slug,
        "url": url,
        "name": "",
        "name_en": "",
        "lore": "",
        "profile": [],
        "artwork": {},
        "stats": None,
        "combat_skills": [],
        "duel_skills": [],
    }

    m_h1 = re.search(r"<h1[^>]*>(.*?)</h1>", pg, re.S)
    if m_h1:
        out["name"] = strip_tags(m_h1.group(1))
    m_en = re.search(r'<span[^>]*lang="en"[^>]*>(.*?)</span>', pg[:35000], re.S)
    if m_en:
        out["name_en"] = strip_tags(m_en.group(1))

    m_lore = re.search(r"<p[^>]*leading-relaxed[^>]*>(.*?)</p>", pg, re.S)
    if m_lore:
        out["lore"] = html.unescape(re.sub(r"<[^>]+>", "", m_lore.group(1))).strip()

    # Profile dl blocks (first 2 dls)
    dls = re.findall(r"<dl[^>]*>(.*?)</dl>", pg, re.S)
    for dl in dls[:2]:
        dts = [strip_tags(x) for x in re.findall(r"<dt[^>]*>(.*?)</dt>", dl, re.S)]
        dds = [strip_tags(x) for x in re.findall(r"<dd[^>]*>(.*?)</dd>", dl, re.S)]
        for k, v in zip(dts, dds):
            if k and v:
                out["profile"].append({"k": k, "v": v})

    seen_skill_ids = set()
    for io in islands:
        if "normal" in io and isinstance(io.get("normal"), dict) and "card" in io["normal"]:
            n = io["normal"]
            layers = n.get("layers") or {}
            out["artwork"] = {
                "card": abs_img(n.get("card")),
                "icon": abs_img(n.get("icon")),
                "bg": abs_img(layers.get("background")),
                "fg": abs_img(layers.get("foreground")),
                "frames": [abs_img(f) for f in (n.get("frames") or []) if f],
            }
        elif "stats" in io and isinstance(io.get("stats"), dict) and "growth" in io["stats"]:
            st = io["stats"]
            grades = []
            for g in st.get("grades") or []:
                if isinstance(g, dict):
                    grades.append({
                        "grade": g.get("grade") or "",
                        "multiplier": g.get("multiplier", 1),
                        "crit": g.get("crit", 0),
                        "icon": abs_img(g.get("icon")),
                    })
            out["stats"] = {
                "columns": st.get("columns") or [],
                "growth": st.get("growth") or [],
                "factors": st.get("factors") or [],
                "crit": st.get("crit", 0),
                "critDmg": st.get("critDmg", 15000),
                "critLabel": st.get("critLabel") or "会心率",
                "critDmgLabel": st.get("critDmgLabel") or "会心ダメージ",
                "grades": grades,
                "defaultGrade": st.get("defaultGrade", 2),
            }
        elif "levels" in io and "category" in io and "name" in io:
            sid = str(io.get("id") or io.get("name"))
            if sid in seen_skill_ids:
                continue
            seen_skill_ids.add(sid)
            fn_raw = io.get("footnote") or ""
            if isinstance(fn_raw, list):
                fn_raw = " ".join(str(x) for x in fn_raw if x)
            sk = {
                "id": sid,
                "name": io.get("name") or "",
                "category": io.get("category") or "",
                "icon": abs_img(io.get("icon")),
                "footnote": str(fn_raw) if fn_raw else "",
                "levels": parse_skill_levels(io.get("levels")),
            }
            if sid.startswith("duel-") or "デュエル" in sk["category"]:
                out["duel_skills"].append(sk)
            else:
                out["combat_skills"].append(sk)

    zdict = _load_zh_dict()
    extra = []
    if out["name"] and out["name"] in zdict:
        extra.append((out["name"], zdict[out["name"]]))
    to_tr = []
    if out["lore"]:
        to_tr.append(out["lore"])
    for p in out["profile"]:
        to_tr.append(p["v"])
    for sk in out["combat_skills"]:
        if sk.get("name"):
            to_tr.append(sk["name"])
        if sk.get("footnote"):
            to_tr.append(sk["footnote"])
        for lv in sk.get("levels", []):
            for para in lv:
                for seg in para:
                    if seg.get("t"):
                        to_tr.append(seg["t"])
    tr_map = _translate_many_zh(to_tr, extra)
    if out["lore"]:
        out["lore_zh"] = tr_map.get(out["lore"], out["lore"])
    for p in out["profile"]:
        p["v_zh"] = tr_map.get(p["v"], p["v"])
    for sk in out["combat_skills"]:
        if sk.get("name"):
            sk["name_zh"] = tr_map.get(sk["name"], sk["name"])
        if isinstance(sk.get("footnote"), str) and sk["footnote"]:
            sk["footnote_zh"] = tr_map.get(sk["footnote"], sk["footnote"])
        for lv in sk.get("levels", []):
            for para in lv:
                for seg in para:
                    if seg.get("t"):
                        seg["t_zh"] = tr_map.get(seg["t"], seg["t"])

    cache_path.write_text(json.dumps(out, ensure_ascii=False), encoding="utf-8")
    return out


def fetch_gear_detail(slug: str) -> dict:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    safe_slug = re.sub(r"[^a-zA-Z0-9_-]", "_", slug)
    cache_path = CACHE_DIR / f"gear_{safe_slug}.json"
    if cache_path.is_file():
        try:
            return json.loads(cache_path.read_text(encoding="utf-8"))
        except Exception:
            pass

    url = f"{ENNEAD_BASE}/ja/gear/{slug}"
    pg = http_get_text(url, timeout=25)
    m_main = re.search(r"<main[^>]*>(.*?)</main>", pg, re.S)
    body = m_main.group(1) if m_main else pg

    out = {
        "slug": slug,
        "url": url,
        "name": "",
        "name_en": "",
        "icon": "",
        "badges": [],
        "lore": "",
        "main_stats": {"headers": [], "rows": []},
        "obtain_blocks": [],
        "enhance_rows": [],
        "rank_up_lines": [],
    }

    m_h1 = re.search(r"<h1[^>]*>(.*?)</h1>", body, re.S)
    if m_h1:
        out["name"] = strip_tags(m_h1.group(1))
    m_en = re.search(r'<span[^>]*lang="en"[^>]*>(.*?)</span>', body[:4000], re.S)
    if m_en:
        out["name_en"] = strip_tags(m_en.group(1))
    m_icon = re.search(r'(/images/ui/icon/equipmentitem/[^"\'\s]+)', body)
    if m_icon:
        out["icon"] = abs_img(m_icon.group(1))
    m_lore = re.search(r"<p[^>]*leading-relaxed[^>]*>(.*?)</p>", body[:6000], re.S)
    if m_lore:
        out["lore"] = strip_tags(m_lore.group(1))

    # Extract tables
    tables = re.findall(r"<table[^>]*>(.*?)</table>", body, re.S)
    for t in tables:
        trs = re.findall(r"<tr[^>]*>(.*?)</tr>", t, re.S)
        if not trs:
            continue
        first_cells = [strip_tags(c) for c in re.findall(r"<t[hd][^>]*>(.*?)</t[hd]>", trs[0], re.S)]
        if first_cells and "メインステータス" in first_cells[0]:
            out["main_stats"]["headers"] = first_cells
            for tr in trs[1:]:
                cells = [strip_tags(c) for c in re.findall(r"<t[hd][^>]*>(.*?)</t[hd]>", tr, re.S)]
                if cells:
                    out["main_stats"]["rows"].append(cells)
        elif first_cells and ("レベル" in first_cells[0] or "素材" in " ".join(first_cells)):
            for tr in trs[1:]:
                tds = re.findall(r"<td[^>]*>(.*?)</td>", tr, re.S)
                if len(tds) >= 2:
                    lv_lbl = strip_tags(tds[0])
                    # Extract material chips cleanly: <img src="..."/><span>Name</span><span>×Qty</span>
                    mats = []
                    for mm in re.finditer(
                        r'<img[^>]*src="([^"]+)"[^>]*/>\s*<span[^>]*>([^<]+)</span>\s*<span[^>]*>([^<]+)</span>',
                        tds[1],
                        re.S,
                    ):
                        m_name = strip_tags(mm.group(2))
                        m_qty = strip_tags(mm.group(3))
                        mats.append({
                            "icon": abs_img(mm.group(1)),
                            "name": m_name,
                            "qty": m_qty,
                            "text": f"{m_name} {m_qty}".strip(),
                        })
                    out["enhance_rows"].append({
                        "level": lv_lbl,
                        "text": strip_tags(tds[1]),
                        "mats": mats,
                    })

    # Extract sections by h2
    parts = re.split(r"(<h2[^>]*>.*?</h2>)", body, flags=re.S)
    for i in range(1, len(parts), 2):
        h2 = strip_tags(parts[i])
        sec_html = parts[i + 1] if i + 1 < len(parts) else ""
        if "入手方法" in h2:
            # Parse sub-headings (h3) or rounded boxes
            sub_parts = re.split(r"(<h3[^>]*>.*?</h3>)", sec_html, flags=re.S)
            if len(sub_parts) > 1:
                for j in range(1, len(sub_parts), 2):
                    stitle = strip_tags(sub_parts[j])
                    sbody = strip_tags(sub_parts[j + 1]) if j + 1 < len(sub_parts) else ""
                    if stitle and sbody:
                        out["obtain_blocks"].append({"title": stitle, "text": sbody})
            else:
                txt = strip_tags(sec_html)
                if txt:
                    out["obtain_blocks"].append({"title": h2, "text": txt})
        elif "ランクアップ" in h2:
            txt = strip_tags(sec_html)
            if txt:
                out["rank_up_lines"].append(txt)

    to_tr = []
    if out["lore"]:
        to_tr.append(out["lore"])
    for b in out["obtain_blocks"]:
        to_tr.append(b["title"])
        to_tr.append(b["text"])
    for r in out["enhance_rows"]:
        to_tr.append(r["text"])
        for m in r.get("mats", []):
            if m.get("name"):
                to_tr.append(m["name"])
    for l in out["rank_up_lines"]:
        to_tr.append(l)
    # Also translate main_stats stat labels
    for r in out["main_stats"].get("rows", []):
        if r and isinstance(r[0], str):
            to_tr.append(r[0])
    tr_map = _translate_many_zh(to_tr)
    if out["lore"]:
        out["lore_zh"] = tr_map.get(out["lore"], out["lore"])
    out["main_stats"]["rows_zh"] = [
        [tr_map.get(r[0], r[0])] + r[1:] if r else r
        for r in out["main_stats"].get("rows", [])
    ]
    for b in out["obtain_blocks"]:
        b["title_zh"] = tr_map.get(b["title"], b["title"])
        b["text_zh"] = tr_map.get(b["text"], b["text"])
    for r in out["enhance_rows"]:
        r["text_zh"] = tr_map.get(r["text"], r["text"])
        for m in r.get("mats", []):
            if m.get("name"):
                m["name_zh"] = tr_map.get(m["name"], m["name"])
                m["text_zh"] = f"{m['name_zh']} {m.get('qty', '')}".strip()
    out["rank_up_lines_zh"] = [tr_map.get(l, l) for l in out["rank_up_lines"]]

    cache_path.write_text(json.dumps(out, ensure_ascii=False), encoding="utf-8")
    return out


def fetch_food_detail(href: str) -> dict:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    slug = href.rstrip("/").split("/")[-1]
    safe_slug = re.sub(r"[^a-zA-Z0-9_-]", "_", slug)
    cache_path = CACHE_DIR / f"food_{safe_slug}.json"
    if cache_path.is_file():
        try:
            return json.loads(cache_path.read_text(encoding="utf-8"))
        except Exception:
            pass

    url = f"{ENNEAD_BASE}{href}" if href.startswith("/") else href
    pg = http_get_text(url, timeout=25)
    m_main = re.search(r"<main[^>]*>(.*?)</main>", pg, re.S)
    body = m_main.group(1) if m_main else pg

    out = {
        "slug": slug,
        "url": url,
        "name": "",
        "name_en": "",
        "icon": "",
        "summary": "",
        "sell_value": "",
        "quality_table": {"headers": [], "rows": []},
        "effect_blocks": [],
        "obtain_blocks": [],
        "details": [],
    }

    m_h1 = re.search(r"<h1[^>]*>(.*?)</h1>", body, re.S)
    if m_h1:
        out["name"] = strip_tags(m_h1.group(1))
    m_en = re.search(r'<span[^>]*lang="en"[^>]*>(.*?)</span>', body[:4500], re.S)
    if m_en:
        out["name_en"] = strip_tags(m_en.group(1))
    m_icon = re.search(r'(/images/ui/icon/item/[^"\'\s]+)', body[:5000])
    if m_icon:
        out["icon"] = abs_img(m_icon.group(1))
    m_sum = re.search(r"<p[^>]*leading-relaxed[^>]*>(.*?)</p>", body[:6000], re.S)
    if m_sum:
        out["summary"] = strip_tags(m_sum.group(1))
    m_val = re.search(r"農園交換の価値.*?([\d,]+\s*輝くコイン)", strip_tags(body[:8000]))
    if m_val:
        out["sell_value"] = m_val.group(1)

    # Quality effects table
    for t in re.findall(r"<table[^>]*>(.*?)</table>", body, re.S):
        trs = re.findall(r"<tr[^>]*>(.*?)</tr>", t, re.S)
        if not trs:
            continue
        hdrs = [strip_tags(c) for c in re.findall(r"<t[hd][^>]*>(.*?)</t[hd]>", trs[0], re.S)]
        if hdrs and ("品質" in hdrs[0] or "チームバフ" in " ".join(hdrs)):
            out["quality_table"]["headers"] = hdrs
            for tr in trs[1:]:
                cells = [strip_tags(c) for c in re.findall(r"<t[hd][^>]*>(.*?)</t[hd]>", tr, re.S)]
                if cells:
                    out["quality_table"]["rows"].append(cells)
            break

    # Sections by h2
    parts = re.split(r"(<h2[^>]*>.*?</h2>)", body, flags=re.S)
    for i in range(1, len(parts), 2):
        h2 = strip_tags(parts[i])
        sec_html = parts[i + 1] if i + 1 < len(parts) else ""
        if "料理の効果" in h2:
            # Strip the table we already parsed so we capture facility/unlock notes
            sec_no_tbl = re.sub(r"<table[^>]*>.*?</table>", " ", sec_html, flags=re.S)
            txt = strip_tags(sec_no_tbl)
            if txt:
                out["effect_blocks"].append(txt)
        elif "入手方法" in h2:
            sub_parts = re.split(r"(<h3[^>]*>.*?</h3>)", sec_html, flags=re.S)
            if len(sub_parts) > 1:
                lead = strip_tags(sub_parts[0])
                if lead:
                    out["obtain_blocks"].append({"title": h2, "text": lead})
                for j in range(1, len(sub_parts), 2):
                    stitle = strip_tags(sub_parts[j])
                    sbody = strip_tags(sub_parts[j + 1]) if j + 1 < len(sub_parts) else ""
                    if stitle and sbody:
                        out["obtain_blocks"].append({"title": stitle, "text": sbody})
            else:
                txt = strip_tags(sec_html)
                if txt:
                    out["obtain_blocks"].append({"title": h2, "text": txt})
        elif "詳細" in h2:
            txt = strip_tags(sec_html)
            if txt:
                out["details"].append(txt)

    to_tr = []
    for t in out["effect_blocks"]:
        to_tr.append(t)
    for b in out["obtain_blocks"]:
        to_tr.append(b["title"])
        to_tr.append(b["text"])
    tr_map = _translate_many_zh(to_tr)
    out["effect_blocks_zh"] = [tr_map.get(t, t) for t in out["effect_blocks"]]
    for b in out["obtain_blocks"]:
        b["title_zh"] = tr_map.get(b["title"], b["title"])
        b["text_zh"] = tr_map.get(b["text"], b["text"])

    cache_path.write_text(json.dumps(out, ensure_ascii=False), encoding="utf-8")
    return out


def fetch_char_detail(slug: str, meta: dict = None) -> dict:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    safe_slug = re.sub(r"[^a-zA-Z0-9_-]", "_", slug)
    cache_path = CACHE_DIR / f"char_{safe_slug}.json"
    if cache_path.is_file():
        try:
            return json.loads(cache_path.read_text(encoding="utf-8"))
        except Exception:
            pass

    url = f"{ENNEAD_BASE}/ja/characters/{slug}"
    pg = http_get_text(url, timeout=25)
    islands = extract_islands(pg)
    meta = meta or {}

    out = {
        "slug": slug,
        "url": url,
        "name": meta.get("name") or "",
        "name_en": "",
        "stars": meta.get("stars") or 4,
        "portrait": meta.get("portrait") or "",
        "strip": meta.get("strip") or "",
        "chibi_idle": [],
        "profile": [],
        "stats": None,
        "skills": [],
    }

    m_h1 = re.search(r"<h1[^>]*>(.*?)</h1>", pg, re.S)
    if m_h1:
        out["name"] = strip_tags(m_h1.group(1))
    m_en = re.search(r'<span[^>]*lang="en"[^>]*>(.*?)</span>', pg[:35000], re.S)
    if m_en:
        out["name_en"] = strip_tags(m_en.group(1))

    # Extract hero dl info (Elements, Role, Weapon, Faction)
    for dl in re.findall(r"<dl[^>]*>(.*?)</dl>", pg[:40000], re.S)[:2]:
        dts = [strip_tags(x) for x in re.findall(r"<dt[^>]*>(.*?)</dt>", dl, re.S)]
        dds = [strip_tags(x) for x in re.findall(r"<dd[^>]*>(.*?)</dd>", dl, re.S)]
        for k, v in zip(dts, dds):
            if k and v:
                out["profile"].append({"k": k, "v": v})

    seen_sk = set()
    for io in islands:
        if "idle" in io and isinstance(io.get("idle"), list):
            out["chibi_idle"] = [abs_img(x) for x in io["idle"] if x]
        elif "columns" in io and "levels" in io and "fixed" in io:
            out["stats"] = {
                "columns": io.get("columns") or [],
                "levels": io.get("levels") or [],
                "fixed": io.get("fixed") or [],
            }
        elif "levels" in io and "category" in io and "name" in io:
            sid = str(io.get("id") or io.get("name"))
            if sid in seen_sk:
                continue
            seen_sk.add(sid)
            out["skills"].append({
                "id": sid,
                "name": io.get("name") or "",
                "category": io.get("category") or "",
                "icon": abs_img(io.get("icon")),
                "levels": parse_skill_levels(io.get("levels")),
            })

    # Auto-translate skills & profile values to Traditional Chinese
    to_tr = []
    for p in out["profile"]:
        to_tr.append(p["v"])
    for sk in out["skills"]:
        if sk.get("name"):
            to_tr.append(sk["name"])
        for lv in sk.get("levels", []):
            for para in lv:
                for seg in para:
                    if seg.get("t"):
                        to_tr.append(seg["t"])
    tr_map = _translate_many_zh(to_tr)
    for p in out["profile"]:
        p["v_zh"] = tr_map.get(p["v"], p["v"])
    for sk in out["skills"]:
        if sk.get("name"):
            sk["name_zh"] = tr_map.get(sk["name"], sk["name"])
        for lv in sk.get("levels", []):
            for para in lv:
                for seg in para:
                    if seg.get("t"):
                        seg["t_zh"] = tr_map.get(seg["t"], seg["t"])

    cache_path.write_text(json.dumps(out, ensure_ascii=False), encoding="utf-8")
    return out


def main():
    if len(sys.argv) < 2:
        print(json.dumps({"error": "usage: detail_fetcher.py index | kibo <id> [name] | gear <name> | food <name> | char <name>"}))
        sys.exit(1)
    cmd = sys.argv[1]
    if cmd == "index":
        idx = build_slug_index()
        print(json.dumps({
            "ok": True,
            "kibos": len(idx["kibo_by_id"]),
            "gears": len(idx["gear_by_name"]),
            "foods": len(idx["food_by_name"]),
            "chars": len(idx["char_meta"]),
        }, ensure_ascii=False))
        return

    if cmd in ("precache", "pack-ja", "pack-zh"):
        pack_status_file = WIKI_DIR / "pack_status.json"
        def _emit_pack(running, pct, msg):
            try:
                pack_status_file.write_text(json.dumps({"running": running, "pack": cmd, "progress": pct, "message": msg}, ensure_ascii=False), encoding="utf-8")
            except Exception:
                pass

        if cmd == "pack-zh":
            _emit_pack(True, 15, "正在套用繁體中文詞彙與 2,267 條模板翻譯至本地資料包…")
            CACHE_DIR.mkdir(parents=True, exist_ok=True)
            files = sorted(CACHE_DIR.glob("*.json"))
            baked = 0
            for idx_f, fp in enumerate(files):
                try:
                    kind = fp.name.split("_")[0]
                    obj = json.loads(fp.read_text(encoding="utf-8"))
                    to_tr = []
                    if kind == "kibo":
                        if obj.get("lore"): to_tr.append(obj["lore"])
                        for p in obj.get("profile", []): to_tr.append(p.get("v", ""))
                        for sk in obj.get("combat_skills", []):
                            if sk.get("name"): to_tr.append(sk["name"])
                            if isinstance(sk.get("footnote"), str) and sk["footnote"]: to_tr.append(sk["footnote"])
                            for lv in sk.get("levels", []):
                                for para in lv:
                                    for seg in para:
                                        if seg.get("t"): to_tr.append(seg["t"])
                        tm = _translate_many_zh(to_tr)
                        if obj.get("lore"): obj["lore_zh"] = tm.get(obj["lore"], obj["lore"])
                        for p in obj.get("profile", []): p["v_zh"] = tm.get(p.get("v", ""), p.get("v", ""))
                        for sk in obj.get("combat_skills", []):
                            if sk.get("name"): sk["name_zh"] = tm.get(sk["name"], sk["name"])
                            if isinstance(sk.get("footnote"), str) and sk["footnote"]: sk["footnote_zh"] = tm.get(sk["footnote"], sk["footnote"])
                            for lv in sk.get("levels", []):
                                for para in lv:
                                    for seg in para:
                                        if seg.get("t"): seg["t_zh"] = tm.get(seg["t"], seg["t"])
                    elif kind == "gear":
                        if obj.get("lore"): to_tr.append(obj["lore"])
                        for r in obj.get("main_stats", {}).get("rows", []):
                            if r and isinstance(r[0], str): to_tr.append(r[0])
                        for b in obj.get("obtain_blocks", []): to_tr.extend([b.get("title", ""), b.get("text", "")])
                        for r in obj.get("enhance_rows", []):
                            to_tr.append(r.get("text", ""))
                            for m in r.get("mats", []):
                                if m.get("name"): to_tr.append(m["name"])
                        for l in obj.get("rank_up_lines", []): to_tr.append(l)
                        tm = _translate_many_zh(to_tr)
                        if obj.get("lore"): obj["lore_zh"] = tm.get(obj["lore"], obj["lore"])
                        if obj.get("main_stats", {}).get("rows"):
                            obj["main_stats"]["rows_zh"] = [[tm.get(r[0], r[0])] + r[1:] if r else r for r in obj["main_stats"]["rows"]]
                        for b in obj.get("obtain_blocks", []):
                            b["title_zh"] = tm.get(b.get("title", ""), b.get("title", ""))
                            b["text_zh"] = tm.get(b.get("text", ""), b.get("text", ""))
                        for r in obj.get("enhance_rows", []):
                            r["text_zh"] = tm.get(r.get("text", ""), r.get("text", ""))
                            for m in r.get("mats", []):
                                if m.get("name"):
                                    m["name_zh"] = tm.get(m["name"], m["name"])
                                    m["text_zh"] = f"{m['name_zh']} {m.get('qty', '')}".strip()
                        obj["rank_up_lines_zh"] = [tm.get(l, l) for l in obj.get("rank_up_lines", [])]
                    elif kind == "food":
                        for t in obj.get("effect_blocks", []): to_tr.append(t)
                        for b in obj.get("obtain_blocks", []): to_tr.extend([b.get("title", ""), b.get("text", "")])
                        tm = _translate_many_zh(to_tr)
                        obj["effect_blocks_zh"] = [tm.get(t, t) for t in obj.get("effect_blocks", [])]
                        for b in obj.get("obtain_blocks", []):
                            b["title_zh"] = tm.get(b.get("title", ""), b.get("title", ""))
                            b["text_zh"] = tm.get(b.get("text", ""), b.get("text", ""))
                    elif kind == "char":
                        for p in obj.get("profile", []): to_tr.append(p.get("v", ""))
                        for sk in obj.get("skills", []):
                            if sk.get("name"): to_tr.append(sk["name"])
                            for lv in sk.get("levels", []):
                                for para in lv:
                                    for seg in para:
                                        if seg.get("t"): to_tr.append(seg["t"])
                        tm = _translate_many_zh(to_tr)
                        for p in obj.get("profile", []): p["v_zh"] = tm.get(p.get("v", ""), p.get("v", ""))
                        for sk in obj.get("skills", []):
                            if sk.get("name"): sk["name_zh"] = tm.get(sk["name"], sk["name"])
                            for lv in sk.get("levels", []):
                                for para in lv:
                                    for seg in para:
                                        if seg.get("t"): seg["t_zh"] = tm.get(seg["t"], seg["t"])
                    fp.write_text(json.dumps(obj, ensure_ascii=False), encoding="utf-8")
                    baked += 1
                except Exception:
                    pass
                if idx_f % 40 == 0 and files:
                    _emit_pack(True, 15 + int(80 * idx_f / len(files)), f"正在套用繁中翻譯：{idx_f}/{len(files)}…")
            _emit_pack(False, 100, f"繁體中文翻譯包套用完成（共 {baked} 份離線詳情）✦")
            print(json.dumps({"ok": True, "baked": baked}, ensure_ascii=False))
            return

        # precache or pack-ja: download all missing pages in parallel
        if cmd == "pack-ja":
            global _bing_translate_chunk
            _bing_translate_chunk = lambda text, retry=True: ""
        _emit_pack(True, 5, "正在建立日文資料包索引…")
        idx = build_slug_index()
        CACHE_DIR.mkdir(parents=True, exist_ok=True)
        if cmd != "pack-ja":
            _get_bing_session(force=True)

        jobs = []
        # 1. Characters (22)
        for slug, meta in idx.get("char_meta", {}).items():
            safe = re.sub(r"[^a-zA-Z0-9_-]", "_", slug)
            if not (CACHE_DIR / f"char_{safe}.json").is_file():
                jobs.append(("char", slug, meta))
        # 2. Gears (from local gear_opt_data.json + all indexed gears)
        for slug in sorted(set(idx.get("gear_by_name", {}).values())):
            safe = re.sub(r"[^a-zA-Z0-9_-]", "_", slug)
            if not (CACHE_DIR / f"gear_{safe}.json").is_file():
                jobs.append(("gear", slug, None))
        # 3. Foods (77)
        for href in sorted(set(idx.get("food_by_name", {}).values())):
            tail = href.rstrip("/").split("/")[-1]
            safe = re.sub(r"[^a-zA-Z0-9_-]", "_", tail)
            if not (CACHE_DIR / f"food_{safe}.json").is_file():
                jobs.append(("food", href, None))
        # 4. Kibos (208 in local kibos_full.json)
        kf_path = WIKI_DIR / "kibos_full.json"
        kibo_slugs = set()
        if kf_path.is_file():
            try:
                for k in json.loads(kf_path.read_text(encoding="utf-8")):
                    s = (
                        idx.get("kibo_by_id", {}).get(str(k.get("gameId", "")))
                        or idx.get("kibo_by_name", {}).get(k.get("nameJa", ""))
                        or idx.get("kibo_by_codex", {}).get(str(k.get("no", "")))
                    )
                    if s:
                        kibo_slugs.add(s)
            except Exception:
                pass
        if not kibo_slugs:
            kibo_slugs = set(idx.get("kibo_by_id", {}).values())
        for slug in sorted(kibo_slugs):
            safe = re.sub(r"[^a-zA-Z0-9_-]", "_", slug)
            if not (CACHE_DIR / f"kibo_{safe}.json").is_file():
                jobs.append(("kibo", slug, None))

        done = 0
        errs = 0
        def _run_job(j):
            kind, arg, meta = j
            if kind == "char":
                fetch_char_detail(arg, meta)
            elif kind == "gear":
                fetch_gear_detail(arg)
            elif kind == "food":
                fetch_food_detail(arg)
            elif kind == "kibo":
                fetch_kibo_detail(arg)

        with ThreadPoolExecutor(max_workers=16) as ex:
            futs = [ex.submit(_run_job, j) for j in jobs]
            for fut in futs:
                try:
                    fut.result()
                    done += 1
                except Exception:
                    errs += 1
                if jobs and done % 20 == 0:
                    _emit_pack(True, 10 + int(85 * done / len(jobs)), f"正在下載日文資料包：{done}/{len(jobs)}…")
        _emit_pack(False, 100, f"日文離線資料包下載完成（新增 {done} 頁，失敗 {errs}）✦")
        print(json.dumps({"ok": True, "queued": len(jobs), "done": done, "errors": errs}, ensure_ascii=False))
        return

    idx = load_slug_index()
    if cmd == "kibo":
        kid = sys.argv[2] if len(sys.argv) > 2 else ""
        kname = sys.argv[3] if len(sys.argv) > 3 else ""
        kno = sys.argv[4] if len(sys.argv) > 4 else ""
        slug = (
            idx.get("kibo_by_id", {}).get(str(kid))
            or idx.get("kibo_by_name", {}).get(kname)
            or idx.get("kibo_by_codex", {}).get(str(kno))
        )
        if not slug:
            print(json.dumps({"error": "kibo slug not found", "id": kid, "name": kname}, ensure_ascii=False))
            return
        print(json.dumps(fetch_kibo_detail(slug), ensure_ascii=False))
    elif cmd == "gear":
        gname = sys.argv[2] if len(sys.argv) > 2 else ""
        slug = idx.get("gear_by_name", {}).get(gname)
        if not slug:
            for k, v in idx.get("gear_by_name", {}).items():
                if gname and (gname in k or k in gname):
                    slug = v
                    break
        if not slug:
            print(json.dumps({"error": "gear slug not found", "name": gname}, ensure_ascii=False))
            return
        print(json.dumps(fetch_gear_detail(slug), ensure_ascii=False))
    elif cmd == "food":
        fname = sys.argv[2] if len(sys.argv) > 2 else ""
        href = idx.get("food_by_name", {}).get(fname)
        if not href:
            for k, v in idx.get("food_by_name", {}).items():
                if fname and (fname in k or k in fname):
                    href = v
                    break
        if not href:
            print(json.dumps({"error": "food slug not found", "name": fname}, ensure_ascii=False))
            return
        print(json.dumps(fetch_food_detail(href), ensure_ascii=False))
    elif cmd == "char":
        cname = sys.argv[2] if len(sys.argv) > 2 else ""
        slug = idx.get("char_by_name", {}).get(cname)
        if not slug:
            for k, v in idx.get("char_by_name", {}).items():
                if cname and (cname in k or k in cname):
                    slug = v
                    break
        if not slug:
            print(json.dumps({"error": "char slug not found", "name": cname}, ensure_ascii=False))
            return
        print(json.dumps(fetch_char_detail(slug, idx.get("char_meta", {}).get(slug)), ensure_ascii=False))


if __name__ == "__main__":
    main()
