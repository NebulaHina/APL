const state = {
  uid: null,
  data: null,
  roi: null,
  activeTool: "list_box",
  shotDataUrl: null,
  shotImg: null,
  dragging: false,
  dragStart: null,
  lastTestRecords: [],
  pollTimer: null,
};

const $ = (id) => document.getElementById(id);

function toast(msg) {
  const el = $("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove("show"), 2800);
}

async function api(url, opts = {}) {
  const { headers: extraHeaders, ...restOpts } = opts;
  const headers = {
    "Content-Type": "application/json",
    ...(extraHeaders || {}),
  };
  if (window.__APL_TOKEN__) {
    headers["X-APL-Token"] = window.__APL_TOKEN__;
  }
  const res = await fetch(url, {
    ...restOpts,
    headers,
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(txt || res.statusText);
  }
  return res.json();
}

function pityColor(pity, soft, hard) {
  const ratio = pity / hard;
  if (pity >= soft) return "linear-gradient(90deg, #f59e0b, #fb7185)";
  if (ratio >= 0.45) return "linear-gradient(90deg, #818cf8, #f59e0b)";
  return "linear-gradient(90deg, #34d399, #60a5fa)";
}

function fiveBarColor(pity, soft) {
  if (pity <= 35) return "#34d399";
  if (pity < soft) return "#fbbf24";
  return "#fb7185";
}

async function loadState(uid = state.uid) {
  const qs = uid ? `?uid=${encodeURIComponent(uid)}` : "";
  const res = await api(`/api/state${qs}`);
  state.data = res;
  state.uid = res.analytics.uid;
  state.roi = res.roi;
  renderAll();
}

function renderAll() {
  const { profiles, analytics, pools, roi, capture } = state.data;
  const isZh = typeof currentLang !== "undefined" ? currentLang === "zh" : true;
  const LUCK_ZH = {
    "データなし": "尚無資料",
    "まだ記録がありません": "尚無紀錄",
    "星海の愛し子（超神引き）": "星海寵兒（超級歐皇）",
    "星界の覇者（超神引き）": "星界霸主（超級歐皇）",
    "光輝の観測者（大吉）": "光輝觀測者（大吉歐皇）",
    "安定した星運（やや欧）": "穩定星運（微歐）",
    "標準的な星運": "標準星運（一般）",
    "次回に期待（やや非）": "靜待轉運（微非）",
    "天井常連（要お祓い）": "保底常客（極度非酋）",
  };

  // Profile dropdown
  const sel = $("profileSelect");
  sel.innerHTML = profiles
    .map((p) => {
      const nick = isZh
        ? String(p.nickname).replace("メインアカウント", "主帳號")
        : String(p.nickname).replace("主帳號", "メインアカウント").replace("預設帳號", "メインアカウント");
      return `<option value="${p.uid}" ${p.uid === state.uid ? "selected" : ""}>${escapeHtml(nick)} (${p.count})</option>`;
    })
    .join("");

  $("demoBadge").style.display = analytics.is_demo ? "inline-flex" : "none";
  $("demoBadge").textContent = isZh ? "範例資料預覽中" : "デモデータ表示中";
  $("emptyHero").style.display = analytics.summary.total_pulls === 0 ? "flex" : "none";

  // OCR Administrator Elevation Notice
  const admBox = $("ocrAdminBanner");
  if (admBox) {
    const isAdmin = Boolean(state.data.is_admin);
    if (isAdmin) {
      admBox.innerHTML = `<div style="display:flex;align-items:center;gap:8px;padding:8px 11px;border-radius:10px;background:rgba(52,211,153,0.10);border:1px solid rgba(52,211,153,0.32);font-size:12px;color:#34d399">
        <span>🛡️</span>
        <span>${isZh ? "已以系統管理員身分執行 — 自動點擊翻頁與畫面偵測已就緒✦" : "管理者権限で実行中 — 自動クリック＆画面認識が有効です✦"}</span>
      </div>`;
    } else {
      admBox.innerHTML = `<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:10px 12px;border-radius:10px;background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.45);font-size:12px;line-height:1.55;color:#fbbf24">
        <div style="flex:1;min-width:210px">
          <strong>⚠️ ${isZh ? "自動翻頁採集需以「系統管理員身分」啟動" : "自動ページ送り採集は「管理者として実行」が必要です"}</strong><br/>
          <span style="color:var(--text);opacity:0.88">${isZh ? "因遊戲本體以管理員權限運行，未提權時 Windows 會攔截自動點擊（無法自動翻頁）。請點擊右側按鈕提權重啟，或改用「🖐️ 手動翻頁常時監視」。" : "ゲームが管理者権限で起動しているため、通常起動では自動クリックが Windows にブロックされます。右のボタンで管理者として再起動するか、「🖐️ 手動めくり常時監視」をご利用ください。"}</span>
        </div>
        <button id="btnRelaunchAdmin" class="btn btn-sm btn-gold" style="white-space:nowrap">🛡️ ${isZh ? "以管理員身分重啟" : "管理者権限で再起動"}</button>
      </div>`;
      const btnAdm = $("btnRelaunchAdmin");
      if (btnAdm) {
        btnAdm.addEventListener("click", async () => {
          try {
            toast(isZh ? "正在請求 UAC 系統管理員權限並重新啟動…" : "UAC 管理者権限で再起動しています…");
            await api("/api/system/relaunch-admin", { method: "POST" });
          } catch (e) {
            toast((isZh ? "提權取消或失敗：" : "管理者起動がキャンセルされました：") + e.message);
          }
        });
      }
    }
  }

  // KPIs
  const s = analytics.summary;
  $("kpiTotal").textContent = s.total_pulls.toLocaleString();
  $("kpiBreakdown").textContent = `★5: ${s.total_5} / ★4: ${s.total_4} / ★3: ${s.total_3}`;
  $("kpiFive").textContent = s.total_5.toLocaleString();
  $("kpiRate").textContent = isZh ? `綜合出貨率 ${s.rate_5.toFixed(2)}%` : `総合出現率 ${s.rate_5.toFixed(2)}%`;
  $("kpiAvg").textContent = s.avg_5_pity > 0 ? `${s.avg_5_pity} ${isZh ? "抽" : "連"}` : "-";
  $("kpiGrade").textContent = s.luck_grade;
  $("kpiGradeLabel").textContent = isZh ? (LUCK_ZH[s.luck_label] || s.luck_label) : s.luck_label;

  // Pools Grid
  $("poolGrid").innerHTML = analytics.pools
    .map((p) => {
      const pct = Math.min(100, Math.round((p.current_pity / p.pity_hard) * 100));
      const fiveHtml = p.five_stars.length
        ? p.five_stars
            .map((f) => {
              const barPct = Math.max(12, Math.min(100, Math.round((f.pity / p.pity_hard) * 100)));
              const col = fiveBarColor(f.pity, p.pity_soft);
              const vis = resolveGachaItemVisual(f.name);
              const avHtml = renderGachaAvatarHtml(vis, 5, "five-avatar", col);
              return `
                <div class="five-item">
                  ${avHtml}
                  <div class="five-bar-wrap">
                    <div class="five-bar-fill" style="width:${barPct}%;background:${col}"></div>
                    <div class="five-bar-text">
                      <span style="color:${col}">★</span>
                      <span title="${escapeHtml(f.name)}">${escapeHtml(vis.displayName)}</span>
                      ${f.is_up ? `<span class="up-tag">UP</span>` : ""}
                    </div>
                  </div>
                  <div class="five-pity-num" style="color:${col}">${f.pity}${isZh ? "抽" : "連"}</div>
                </div>`;
            })
            .join("")
        : `<div style="font-size:12px;color:var(--muted);padding:10px 0">${isZh ? "尚未有 ★5 紀錄" : "まだ ★5 履歴がありません"}</div>`;

      const titleMain = isZh ? p.name_zh : p.name_jp;
      const titleSub = isZh ? `硬保底 ${p.pity_hard} 抽（軟保底 ${p.pity_soft} 抽起）` : `ハード天井 ${p.pity_hard} 連（仮天井 ${p.pity_soft} 連）`;
      return `
        <div class="card pool-card">
          <div class="pool-head">
            <div>
              <div class="pool-name" style="color:${p.accent}">${escapeHtml(titleMain)}</div>
              <div class="pool-sub">${escapeHtml(titleSub)}</div>
            </div>
            <div class="pool-total">
              <strong>${p.total}</strong>
              <span>${isZh ? "累計抽數" : "累計回数"}</span>
            </div>
          </div>
          <div>
            <div class="pity-row">
              <span>${isZh ? "目前保底計數" : "現在の天井カウント"}</span>
              <span><strong>${p.current_pity}</strong> / ${p.pity_hard}（${isZh ? "剩餘" : "残り"} ${Math.max(0, p.pity_hard - p.current_pity)}）</span>
            </div>
            <div class="pity-track">
              <div class="pity-fill" style="width:${pct}%;background:${pityColor(p.current_pity, p.pity_soft, p.pity_hard)}"></div>
            </div>
          </div>
          <div class="mini-stats">
            <div class="mini-stat"><span>${isZh ? "★5 獲得" : "★5 獲得"}</span><strong style="color:var(--gold)">${p.count_5} (${p.rate_5}%)</strong></div>
            <div class="mini-stat"><span>${isZh ? "平均 ★5" : "平均 ★5"}</span><strong>${p.avg_5_pity > 0 ? p.avg_5_pity + (isZh ? "抽" : "連") : "-"}</strong></div>
            <div class="mini-stat"><span>${isZh ? "★4 獲得" : "★4 獲得"}</span><strong style="color:var(--purple)">${p.count_4} (${p.rate_4}%)</strong></div>
          </div>
          <div class="five-list">${fiveHtml}</div>
        </div>`;
    })
    .join("");

  // Populate pool filters (always keep current language & selection)
  const prevFilterPool = $("filterPool").value || "all";
  const prevOcrPool = $("ocrPoolSelect").value || pools[0]?.id || "character_event";
  const poolOpts = pools.map((p) => `<option value="${p.id}">${escapeHtml(isZh ? p.name_zh : p.name_jp)}</option>`).join("");
  $("filterPool").innerHTML = `<option value="all">${isZh ? "全部卡池" : "すべてのガチャ"}</option>${poolOpts}`;
  $("filterPool").value = prevFilterPool;
  if ($("filterBanner")) {
    const prevBanner = $("filterBanner").value || "all";
    const bStats = Array.isArray(analytics.banner_stats) ? analytics.banner_stats : [];
    const totalUnclassified = (analytics.recent_records || []).filter((r) => !r.banner_name).length;
    const bannerOpts = bStats
      .map((b) => `<option value="${escapeHtml(b.name)}">${escapeHtml(b.name)} (${b.count})</option>`)
      .join("");
    const unclsOpt =
      totalUnclassified > 0
        ? `<option value="__none__">${isZh ? `未分類／舊紀錄 (${totalUnclassified})` : `未分類・旧記録 (${totalUnclassified})`}</option>`
        : "";
    $("filterBanner").innerHTML =
      `<option value="all">${isZh ? "全部具體卡池" : "すべてのガチャ名"}</option>${bannerOpts}${unclsOpt}`;
    if ([...$("filterBanner").options].some((o) => o.value === prevBanner)) {
      $("filterBanner").value = prevBanner;
    } else {
      $("filterBanner").value = "all";
    }
  }
  $("ocrPoolSelect").innerHTML = poolOpts;
  $("ocrPoolSelect").value = prevOcrPool;

  // ROI controls
  $("roiRows").value = roi.rows_per_page ?? 5;
  $("roiDelay").value = roi.click_delay_sec ?? 0.85;
  drawRoiCanvas();

  // History table
  renderHistory();

  // Capture logs & page/pull stats
  if (capture.logs && capture.logs.length) {
    $("ocrLogBox").textContent = capture.logs.join("\n");
    $("ocrLogBox").scrollTop = $("ocrLogBox").scrollHeight;
  }
  if (capture.progress && typeof renderOcrPageStats === "function") {
    renderOcrPageStats(capture.progress);
  }
}

function resolveGachaItemVisual(rawName) {
  const isZh = typeof currentLang !== "undefined" ? currentLang === "zh" : true;
  const clean = String(rawName || "")
    .replace(/[（(]?\s*[★☆]\s*[345]\s*[）)]?/g, "")
    .trim();
  // Strip any leftover banner subtitle suffixes from legacy OCR records
  const stripBanner = (s) =>
    s
      .replace(/(?:花霞を胸に|孤剣は鞘へ|孤劍は鞘へ|焔心を秘めし刀|焰心を秘めし刀|焔心を秘めし|桃花の契り|挑花の契り|星弦の観測|絆心の観測|始源の観測|恒常観測|恒序観測)/g, "")
      .trim();
  const stripped = stripBanner(clean);
  const trSafe = (s) => (typeof trData === "function" ? trData(s) : s);

  // 1. Match Characters (built-in + synced Wiki characters)
  const baseChars = typeof getGameData === "function" ? (getGameData().characters || []) : [];
  const wikiChars =
    typeof enneadState !== "undefined" && enneadState.data && Array.isArray(enneadState.data.characters)
      ? enneadState.data.characters
      : [];
  const chars = [...baseChars, ...wikiChars];
  let matchedChar = chars.find(
    (c) =>
      c &&
      (c.name === clean ||
        c.name === stripped ||
        c.name_zh === clean ||
        c.name_zh === stripped ||
        (typeof HERO_NAME_ZH !== "undefined" && (HERO_NAME_ZH[c.name] === clean || HERO_NAME_ZH[c.name] === stripped)))
  );
  if (!matchedChar && stripped.length >= 2) {
    matchedChar = chars
      .filter((c) => c && c.name && c.name.length >= 2 && (stripped.startsWith(c.name) || c.name.startsWith(stripped)))
      .sort((a, b) => b.name.length - a.name.length)[0];
  }
  if (matchedChar) {
    const src =
      matchedChar.avatar ||
      matchedChar.icon ||
      matchedChar.portrait ||
      matchedChar.img ||
      (matchedChar.id ? `/static/avatars/${matchedChar.id}.png` : "");
    const zhName =
      matchedChar.name_zh ||
      (typeof HERO_NAME_ZH !== "undefined" && HERO_NAME_ZH[matchedChar.name]) ||
      trSafe(matchedChar.name);
    return {
      kind: "char",
      src,
      displayName: isZh ? zhName : matchedChar.name,
    };
  }

  // 2. Match Animas (靈子 — synced from Wiki)
  const animas =
    typeof enneadState !== "undefined" && enneadState.data && Array.isArray(enneadState.data.animas)
      ? enneadState.data.animas
      : [];
  let matchedAnima = animas.find(
    (a) =>
      a &&
      (a.name === clean ||
        a.name === stripped ||
        trSafe(a.name) === clean ||
        trSafe(a.name) === stripped)
  );
  if (!matchedAnima && stripped.length >= 2) {
    matchedAnima = animas
      .filter((a) => a && a.name && a.name.length >= 2 && (stripped.startsWith(a.name) || a.name.startsWith(stripped)))
      .sort((a, b) => b.name.length - a.name.length)[0];
  }
  if (matchedAnima) {
    return {
      kind: "anima",
      src: matchedAnima.icon || matchedAnima.card || matchedAnima.face_art || matchedAnima.bg_art || matchedAnima.img || "",
      displayName: isZh ? trSafe(matchedAnima.name) : matchedAnima.name,
    };
  }

  return {
    kind: "unknown",
    src: "",
    displayName: isZh ? trSafe(stripped || clean || rawName) : stripped || clean || rawName,
  };
}

function renderGachaAvatarHtml(vis, rank, sizeClass, borderCol) {
  const rankCls = `rank-${rank || 3}`;
  const kindCls = vis.kind === "anima" ? "is-anima" : "is-char";
  const styleAttr = borderCol ? ` style="border-color:${borderCol};box-shadow:0 0 10px ${borderCol}33"` : "";
  if (vis && vis.src) {
    return `<span class="gacha-av-wrap ${sizeClass} ${rankCls} ${kindCls}"${styleAttr}><img src="${escapeHtml(vis.src)}" alt="${escapeHtml(vis.displayName)}" loading="lazy" onerror="this.style.display='none';this.nextElementSibling.style.display='flex'" /><span class="gacha-av-fallback" style="display:none">★</span></span>`;
  }
  return `<span class="gacha-av-wrap ${sizeClass} ${rankCls} is-fallback"${styleAttr}><span class="gacha-av-fallback">★</span></span>`;
}

function renderHistory() {
  if (!state.data) return;
  const isZh = typeof currentLang !== "undefined" ? currentLang === "zh" : true;
  const poolMap = Object.fromEntries(state.data.pools.map((p) => [p.id, isZh ? p.name_zh : p.name_jp]));
  const fp = $("filterPool").value;
  const fb = $("filterBanner") ? $("filterBanner").value : "all";
  const fr = $("filterRank").value;
  const fs = $("filterSort") ? $("filterSort").value : "time_desc";
  const q = $("filterSearch").value.trim().toLowerCase();

  const indexed = state.data.analytics.recent_records
    .map((r, idx) => ({ r, idx, vis: resolveGachaItemVisual(r.name) }))
    .filter(({ r, vis }) => {
      if (fp !== "all" && r.pool_id !== fp) return false;
      if (fb === "__none__") {
        if (r.banner_name && r.banner_name.trim()) return false;
      } else if (fb !== "all" && (r.banner_name || "").trim() !== fb) {
        return false;
      }
      if (fr !== "all" && String(r.rank) !== fr) return false;
      if (q) {
        const hay = `${r.name} ${vis.displayName} ${r.banner_name || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

  // recent_records is already newest-first (idx 0 = newest, idx N-1 = oldest)
  indexed.sort((a, b) => {
    const ta = String(a.r.time || "");
    const tb = String(b.r.time || "");
    if (fs === "time_asc") {
      return ta !== tb ? ta.localeCompare(tb) : b.idx - a.idx;
    }
    if (fs === "rank_desc") {
      if (b.r.rank !== a.r.rank) return b.r.rank - a.r.rank;
      return tb !== ta ? tb.localeCompare(ta) : a.idx - b.idx;
    }
    if (fs === "rank_asc") {
      if (a.r.rank !== b.r.rank) return a.r.rank - b.r.rank;
      return tb !== ta ? tb.localeCompare(ta) : a.idx - b.idx;
    }
    // Default: time_desc (newest -> oldest)
    return tb !== ta ? tb.localeCompare(ta) : a.idx - b.idx;
  });

  $("historyTbody").innerHTML = indexed.length
    ? indexed
        .map(
          ({ r, vis }) => `
        <tr>
          <td>${escapeHtml(poolMap[r.pool_id] || r.pool_id)}</td>
          <td>${
            r.banner_name
              ? `<span style="display:inline-block;padding:2px 8px;border-radius:999px;font-size:11.5px;background:rgba(129,140,248,0.14);border:1px solid rgba(129,140,248,0.3);color:#c7d2fe;white-space:nowrap">${escapeHtml(r.banner_name)}</span>`
              : `<span style="color:var(--muted);opacity:0.6">—</span>`
          }</td>
          <td><span class="rank-pill rank-${r.rank}">★${r.rank}</span></td>
          <td style="font-weight:${r.rank === 5 ? 700 : 500};color:${r.rank === 5 ? "var(--gold)" : r.rank === 4 ? "var(--purple)" : "var(--text)"}">
            <div class="hist-name-cell">
              ${renderGachaAvatarHtml(vis, r.rank, "hist-avatar")}
              <span title="${escapeHtml(r.name)}">${escapeHtml(vis.displayName)}</span>
              ${r.is_up ? '<span class="up-tag">UP</span>' : ""}
            </div>
          </td>
          <td style="color:var(--muted);font-variant-numeric:tabular-nums">${escapeHtml(r.time || "-")}</td>
          <td style="color:var(--muted)">${escapeHtml(r.source || "ocr")}</td>
          <td style="text-align:right">
            <button class="btn btn-sm" style="padding:2px 7px;background:rgba(244,63,94,.14);color:#fda4af;border:1px solid rgba(244,63,94,.28)" title="${isZh ? "刪除此筆紀錄" : "この履歴を削除"}" onclick="deleteGachaRecord('${escapeHtml(r.id)}')">✕</button>
          </td>
        </tr>`
        )
        .join("")
    : `<tr><td colspan="7" style="text-align:center;color:var(--muted);padding:26px">${isZh ? "目前沒有符合條件的紀錄" : "該当する履歴がありません"}</td></tr>`;
}

window.deleteGachaRecord = async function (recId) {
  if (!state.uid || !recId) return;
  const isZh = typeof currentLang !== "undefined" ? currentLang === "zh" : true;
  const res = await api(`/api/profile/${encodeURIComponent(state.uid)}/delete-record`, {
    method: "POST",
    body: JSON.stringify({ id: recId }),
  });
  if (res.ok && res.deleted) {
    toast(isZh ? "已刪除該筆紀錄" : "履歴を1件削除しました");
    await loadState(state.uid);
  }
};

if ($("btnClearProfileHist")) {
  $("btnClearProfileHist").addEventListener("click", async () => {
    if (!state.uid) return;
    const isZh = typeof currentLang !== "undefined" ? currentLang === "zh" : true;
    const ok = confirm(
      isZh
        ? `確定要清空帳號「${state.uid}」的所有抽卡紀錄嗎？此動作無法復原。`
        : `アカウント「${state.uid}」のガチャ履歴をすべて削除しますか？`
    );
    if (!ok) return;
    await api(`/api/profile/${encodeURIComponent(state.uid)}/clear`, { method: "POST" });
    toast(isZh ? `已清空帳號 ${state.uid} 的抽卡紀錄✦` : `${state.uid} の履歴をクリアしました✦`);
    await loadState(state.uid);
  });
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

/* ROI Canvas Drawing */
function drawRoiCanvas() {
  const canvas = $("roiCanvas");
  if (!state.shotImg || !state.roi) return;
  canvas.style.display = "block";
  $("canvasEmpty").style.display = "none";

  const img = state.shotImg;
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0);

  const w = canvas.width;
  const h = canvas.height;
  const roi = state.roi;

  // Draw list_box + row dividers
  const lb = roi.list_box;
  ctx.strokeStyle = "#38bdf8";
  ctx.lineWidth = Math.max(3, w / 400);
  ctx.fillStyle = "rgba(56, 189, 248, 0.14)";
  ctx.fillRect(lb.x * w, lb.y * h, lb.w * w, lb.h * h);
  ctx.strokeRect(lb.x * w, lb.y * h, lb.w * w, lb.h * h);

  const rows = Math.max(1, parseInt($("roiRows").value || roi.rows_per_page || 5, 10));
  ctx.setLineDash([8, 6]);
  ctx.lineWidth = Math.max(1.5, w / 700);
  for (let i = 1; i < rows; i++) {
    const ry = (lb.y + (lb.h * i) / rows) * h;
    ctx.beginPath();
    ctx.moveTo(lb.x * w, ry);
    ctx.lineTo((lb.x + lb.w) * w, ry);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Draw page_box
  const pb = roi.page_box;
  ctx.strokeStyle = "#c084fc";
  ctx.lineWidth = Math.max(3, w / 400);
  ctx.fillStyle = "rgba(192, 132, 252, 0.16)";
  ctx.fillRect(pb.x * w, pb.y * h, pb.w * w, pb.h * h);
  ctx.strokeRect(pb.x * w, pb.y * h, pb.w * w, pb.h * h);

  // Draw uid_box (green)
  if (roi.uid_box) {
    const ub = roi.uid_box;
    ctx.strokeStyle = "#34d399";
    ctx.lineWidth = Math.max(3, w / 400);
    ctx.fillStyle = "rgba(52, 211, 153, 0.16)";
    ctx.fillRect(ub.x * w, ub.y * h, ub.w * w, ub.h * h);
    ctx.strokeRect(ub.x * w, ub.y * h, ub.w * w, ub.h * h);
    ctx.fillStyle = "#34d399";
    ctx.font = `bold ${Math.max(14, Math.round(w / 85))}px sans-serif`;
    ctx.fillText("UID", ub.x * w + 6, Math.max(20, ub.y * h - 6));
  }

  // Draw pool_box (pink, 5 left-sidebar pool tabs)
  if (roi.pool_box) {
    const plb = roi.pool_box;
    ctx.strokeStyle = "#f472b6";
    ctx.lineWidth = Math.max(3, w / 400);
    ctx.fillStyle = "rgba(244, 114, 182, 0.14)";
    ctx.fillRect(plb.x * w, plb.y * h, plb.w * w, plb.h * h);
    ctx.strokeRect(plb.x * w, plb.y * h, plb.w * w, plb.h * h);
    ctx.setLineDash([6, 5]);
    ctx.lineWidth = Math.max(1.2, w / 800);
    for (let i = 1; i < 5; i++) {
      const py = (plb.y + (plb.h * i) / 5) * h;
      ctx.beginPath();
      ctx.moveTo(plb.x * w, py);
      ctx.lineTo((plb.x + plb.w) * w, py);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.fillStyle = "#f472b6";
    ctx.font = `bold ${Math.max(13, Math.round(w / 90))}px sans-serif`;
    ctx.fillText("POOL", plb.x * w + 4, Math.max(20, plb.y * h - 6));
  }

  // Draw next_btn crosshair
  const nb = roi.next_btn;
  const nx = nb.x * w;
  const ny = nb.y * h;
  const r = Math.max(10, w / 95);
  ctx.fillStyle = "rgba(251, 191, 36, 0.9)";
  ctx.beginPath();
  ctx.arc(nx, ny, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#111827";
  ctx.lineWidth = 3;
  ctx.stroke();
}

function loadShotToCanvas(dataUrl) {
  state.shotDataUrl = dataUrl;
  const img = new Image();
  img.onload = () => {
    state.shotImg = img;
    drawRoiCanvas();
  };
  img.src = dataUrl;
}

function loadCanvasImgSafe(url) {
  return new Promise((resolve) => {
    if (!url) return resolve(null);
    const img = new Image();
    img.crossOrigin = "anonymous";
    let done = false;
    const finish = (v) => {
      if (!done) {
        done = true;
        resolve(v);
      }
    };
    const timer = setTimeout(() => finish(null), 2500);
    img.onload = () => {
      clearTimeout(timer);
      finish(img.naturalWidth > 0 ? img : null);
    };
    img.onerror = () => {
      clearTimeout(timer);
      finish(null);
    };
    img.src = url;
  });
}

/* PNG Long-Image Card Export */
async function exportSummaryPng() {
  if (!state.data) return;
  const { analytics } = state.data;
  const s = analytics.summary;
  const pools = analytics.pools;

  const W = 1200;
  const isZh = currentLang === "zh";
  const fontFam = "'Microsoft JhengHei', 'Yu Gothic UI', 'Segoe UI', sans-serif";

  // Preload unique 5-star avatars
  const avatarUrls = new Set();
  pools.forEach((p) => {
    (p.five_stars || []).forEach((f) => {
      const vis = resolveGachaItemVisual(f.name);
      if (vis.src) avatarUrls.add(vis.src);
    });
  });
  const loadedImgs = new Map();
  await Promise.all(
    [...avatarUrls].map(async (u) => {
      const im = await loadCanvasImgSafe(u);
      if (im) loadedImgs.set(u, im);
    })
  );

  // Pre-compute chip rows per pool so height is always exact and compact
  const tmpCanvas = document.createElement("canvas");
  const tctx = tmpCanvas.getContext("2d");
  tctx.font = `bold 15px ${fontFam}`;
  const innerW = W - 156;
  const poolLayouts = pools.map((p) => {
    const chips = (p.five_stars || []).map((f) => {
      const vis = resolveGachaItemVisual(f.name);
      const img = vis.src ? loadedImgs.get(vis.src) || null : null;
      const lbl = `${vis.displayName}${f.is_up ? " ✦" : ""}`;
      const pityTxt = `${f.pity}`;
      const avPad = img ? 36 : 0;
      const w = avPad + Math.ceil(tctx.measureText(lbl).width) + Math.ceil(tctx.measureText(pityTxt).width) + 54;
      return { f, vis, img, lbl, pityTxt, w: Math.min(w, innerW) };
    });
    const rows = [];
    let cur = [], cx = 0;
    for (const ch of chips) {
      if (cur.length && cx + ch.w > innerW) {
        rows.push(cur);
        cur = [ch];
        cx = ch.w + 10;
      } else {
        cur.push(ch);
        cx += ch.w + 10;
      }
    }
    if (cur.length) rows.push(cur);
    const chipAreaH = rows.length ? rows.length * 50 : 40;
    return { p, rows, h: 132 + chipAreaH + 18 };
  });

  const H = 350 + poolLayouts.reduce((a, b) => a + b.h + 18, 0) + 64;

  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d");

  // 1. Deep Starlight Nebula Background
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#070b18");
  bg.addColorStop(0.48, "#0f172e");
  bg.addColorStop(1, "#090d1c");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  const glow1 = ctx.createRadialGradient(220, 120, 20, 220, 120, 480);
  glow1.addColorStop(0, "rgba(129, 140, 248, 0.24)");
  glow1.addColorStop(1, "rgba(129, 140, 248, 0)");
  ctx.fillStyle = glow1;
  ctx.fillRect(0, 0, W, H);

  const glow2 = ctx.createRadialGradient(W - 180, 220, 20, W - 180, 220, 440);
  glow2.addColorStop(0, "rgba(56, 189, 248, 0.18)");
  glow2.addColorStop(1, "rgba(56, 189, 248, 0)");
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 0, W, H);

  const glow3 = ctx.createRadialGradient(W / 2, H - 140, 20, W / 2, H - 140, 520);
  glow3.addColorStop(0, "rgba(192, 132, 252, 0.14)");
  glow3.addColorStop(1, "rgba(192, 132, 252, 0)");
  ctx.fillStyle = glow3;
  ctx.fillRect(0, 0, W, H);

  // Subtle deterministic starfield dots
  for (let i = 0; i < 72; i++) {
    const sx = ((i * 197 + 53) % (W - 40)) + 20;
    const sy = ((i * 313 + 29) % (H - 40)) + 20;
    const sr = (i % 3 === 0 ? 1.8 : 1.0);
    ctx.fillStyle = i % 5 === 0 ? "rgba(253, 230, 138, 0.55)" : "rgba(226, 232, 240, 0.28)";
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
  }

  // Outer poster frame
  roundRect(ctx, 22, 22, W - 44, H - 44, 24, null, "rgba(148, 163, 184, 0.16)");

  // 2. Poster Header
  const titleGrad = ctx.createLinearGradient(52, 50, 580, 90);
  titleGrad.addColorStop(0, "#ffffff");
  titleGrad.addColorStop(0.55, "#c7d2fe");
  titleGrad.addColorStop(1, "#7dd3fc");
  ctx.fillStyle = titleGrad;
  ctx.font = `800 34px ${fontFam}`;
  ctx.fillText(isZh ? "✦ 藍色星原：旅謠 · 觀測戰績報告" : "✦ アズールプロミリア · 観測戦績レポート", 54, 86);

  // Metadata pill
  roundRect(ctx, 54, 106, 510, 32, 16, "rgba(15, 23, 42, 0.72)", "rgba(129, 140, 248, 0.28)");
  ctx.fillStyle = "#cbd5e1";
  ctx.font = `600 14px ${fontFam}`;
  ctx.fillText(`UID: ${analytics.uid}   ·   ${isZh ? "更新時間" : "更新"}: ${analytics.updated_at}`, 72, 127);

  // Right Luck Rank Badge Card
  const rankBadgeW = 240;
  const rankBadgeX = W - 54 - rankBadgeW;
  roundRect(ctx, rankBadgeX, 50, rankBadgeW, 88, 18, "rgba(16, 185, 129, 0.12)", "rgba(52, 211, 153, 0.42)");
  ctx.fillStyle = "#94a3b8";
  ctx.font = `700 12px ${fontFam}`;
  ctx.fillText(isZh ? "綜合星運評級" : "総合星運ランク", rankBadgeX + 20, 76);
  ctx.fillStyle = "#34d399";
  ctx.font = `800 32px ${fontFam}`;
  ctx.fillText(s.luck_grade || "-", rankBadgeX + 20, 118);
  ctx.fillStyle = "#e2e8f0";
  ctx.font = `700 15px ${fontFam}`;
  ctx.fillText((s.luck_label || "").split("（")[0], rankBadgeX + 94, 114);

  // 3. Four Premium KPI Glass Cards
  const kpis = [
    { lbl: isZh ? "累計觀測次數" : "累計観測回数", val: `${s.total_pulls}`, unit: isZh ? "抽" : "連", sub: isZh ? "全部卡池合計" : "全ガチャ合計", col: "#818cf8" },
    { lbl: isZh ? "★5 獲得數" : "★5 獲得数", val: `${s.total_5}`, unit: `(${s.rate_5}%)`, sub: isZh ? "基礎機率 0.8% / 1.2%" : "基本確率 0.8% / 1.2%", col: "#fbbf24" },
    { lbl: isZh ? "★5 平均抽數" : "★5 平均回数", val: s.avg_5_pity > 0 ? `${s.avg_5_pity}` : "-", unit: s.avg_5_pity > 0 ? (isZh ? "抽" : "連") : "", sub: isZh ? "期望參考約 47–58 抽" : "期待値目安 47〜58連", col: "#c084fc" },
    { lbl: isZh ? "★4 獲得數" : "★4 獲得数", val: `${s.total_4 || 0}`, unit: s.total_pulls > 0 ? `(${(((s.total_4 || 0) / s.total_pulls) * 100).toFixed(1)}%)` : "", sub: isZh ? "10 抽必出 ★4 保底" : "10連★4確定", col: "#38bdf8" },
  ];
  const kpiGap = 16;
  const kpiW = Math.floor((W - 108 - kpiGap * 3) / 4);
  kpis.forEach((k, idx) => {
    const kx = 54 + idx * (kpiW + kpiGap);
    const ky = 168;
    roundRect(ctx, kx, ky, kpiW, 134, 18, "rgba(18, 25, 46, 0.88)", "rgba(148, 163, 184, 0.18)");
    // Top color accent bar
    roundRect(ctx, kx + 18, ky, kpiW - 36, 4, 2, k.col);
    ctx.fillStyle = "#94a3b8";
    ctx.font = `700 14px ${fontFam}`;
    ctx.fillText(k.lbl, kx + 22, ky + 36);
    ctx.fillStyle = k.col;
    ctx.font = `800 34px ${fontFam}`;
    ctx.fillText(k.val, kx + 22, ky + 82);
    if (k.unit) {
      const vw = ctx.measureText(k.val).width;
      ctx.fillStyle = "#cbd5e1";
      ctx.font = `700 16px ${fontFam}`;
      ctx.fillText(k.unit, kx + 28 + vw, ky + 80);
    }
    ctx.fillStyle = "#64748b";
    ctx.font = `600 12px ${fontFam}`;
    ctx.fillText(k.sub, kx + 22, ky + 112);
  });

  // 4. Pool Cards with Flowing Color Chips
  let y = 326;
  poolLayouts.forEach(({ p, rows, h }) => {
    roundRect(ctx, 54, y, W - 108, h, 20, "rgba(15, 22, 42, 0.88)", "rgba(148, 163, 184, 0.18)");
    // Left vertical accent pill
    roundRect(ctx, 54, y + 18, 5, h - 36, 3, p.accent || p.color || "#818cf8");

    const poolTitle = isZh ? (p.name_zh || p.name_jp) : p.name_jp;
    ctx.fillStyle = "#f8fafc";
    ctx.font = `800 22px ${fontFam}`;
    ctx.fillText(poolTitle, 80, y + 42);

    // Stats summary on right of header
    const statTxt = isZh
      ? `累計 ${p.total} 抽   ·   ★5: ${p.count_5}   ·   均抽: ${p.avg_5_pity || "-"}`
      : `累計 ${p.total} 連   ·   ★5: ${p.count_5}   ·   平均: ${p.avg_5_pity || "-"}`;
    ctx.fillStyle = "#94a3b8";
    ctx.font = `600 14px ${fontFam}`;
    ctx.fillText(statTxt, 80, y + 70);

    // Pity counter pill on top-right
    const pityPillTxt = `${isZh ? "已墊" : "天井"} ${p.current_pity} / ${p.pity_hard}`;
    ctx.font = `800 14px ${fontFam}`;
    const ppw = ctx.measureText(pityPillTxt).width + 28;
    roundRect(ctx, W - 80 - ppw, y + 20, ppw, 30, 15, "rgba(30, 41, 59, 0.9)", p.accent || "#818cf8");
    ctx.fillStyle = p.accent || "#f8fafc";
    ctx.fillText(pityPillTxt, W - 80 - ppw + 14, y + 40);

    // Glowing progress bar
    const barW = W - 160;
    roundRect(ctx, 80, y + 86, barW, 10, 5, "rgba(2, 6, 23, 0.8)");
    const pct = Math.min(1, p.current_pity / Math.max(1, p.pity_hard));
    if (pct > 0) {
      const fillW = Math.max(12, Math.round(pct * barW));
      const pg = ctx.createLinearGradient(80, 0, 80 + fillW, 0);
      pg.addColorStop(0, p.color || "#6366f1");
      pg.addColorStop(1, p.accent || "#38bdf8");
      roundRect(ctx, 80, y + 86, fillW, 10, 5, pg);
    }

    // Flowing 5-star chips (with circular character/anima portraits)
    let fy = y + 116;
    if (!rows.length) {
      ctx.fillStyle = "#64748b";
      ctx.font = `600 14px ${fontFam}`;
      ctx.fillText(isZh ? "尚無 ★5 觀測出貨紀錄" : "★5 獲得履歴なし", 80, fy + 20);
    } else {
      rows.forEach((row) => {
        let cx = 80;
        row.forEach((ch) => {
          const col = fiveBarColor(ch.f.pity, p.pity_soft);
          roundRect(ctx, cx, fy, ch.w, 40, 12, "rgba(9, 14, 28, 0.86)", col);
          let textX = cx + 14;
          if (ch.img) {
            const avSize = 30;
            const ax = cx + 6;
            const ay = fy + 5;
            ctx.save();
            ctx.beginPath();
            ctx.arc(ax + avSize / 2, ay + avSize / 2, avSize / 2, 0, Math.PI * 2);
            ctx.closePath();
            ctx.clip();
            ctx.fillStyle = "#0f172a";
            ctx.fillRect(ax, ay, avSize, avSize);
            if (ch.vis && ch.vis.kind === "anima") {
              ctx.drawImage(ch.img, ax + 2, ay + 2, avSize - 4, avSize - 4);
            } else {
              // Cover crop centered on upper portrait
              const iw = ch.img.naturalWidth;
              const ih = ch.img.naturalHeight;
              const side = Math.min(iw, ih);
              const sx = (iw - side) / 2;
              const sy = Math.max(0, (ih - side) * 0.15);
              ctx.drawImage(ch.img, sx, sy, side, side, ax, ay, avSize, avSize);
            }
            ctx.restore();
            ctx.beginPath();
            ctx.arc(ax + avSize / 2, ay + avSize / 2, avSize / 2, 0, Math.PI * 2);
            ctx.strokeStyle = col;
            ctx.lineWidth = 1.6;
            ctx.stroke();
            textX = cx + 44;
          }
          ctx.fillStyle = "#f8fafc";
          ctx.font = `700 14px ${fontFam}`;
          ctx.fillText(ch.lbl, textX, fy + 25);

          // Pity number pill inside chip
          ctx.font = `800 13px ${fontFam}`;
          const numW = ctx.measureText(ch.pityTxt).width + 16;
          roundRect(ctx, cx + ch.w - numW - 6, fy + 8, numW, 24, 7, col);
          ctx.fillStyle = "#080c18";
          ctx.fillText(ch.pityTxt, cx + ch.w - numW + 2, fy + 25);
          cx += ch.w + 10;
        });
        fy += 50;
      });
    }
    y += h + 18;
  });

  // 5. Footer
  ctx.strokeStyle = "rgba(148, 163, 184, 0.14)";
  ctx.beginPath();
  ctx.moveTo(54, H - 52);
  ctx.lineTo(W - 54, H - 52);
  ctx.stroke();
  ctx.fillStyle = "#64748b";
  ctx.font = `600 13px ${fontFam}`;
  ctx.fillText("✦ AzurPromilia Lab · Local Starlight Report", 54, H - 28);
  const footR = isZh ? "本地原生生成 · 資料僅存於本機" : "ローカル生成 · データは端末内のみ保存";
  ctx.fillText(footR, W - 54 - ctx.measureText(footR).width, H - 28);

  const fname = `azurpromilia_lab_${analytics.uid}_report.png`;
  const dataUrl = c.toDataURL("image/png");
  api("/api/save-export", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ filename: fname, data_base64: dataUrl }),
  })
    .then((res) => {
      showExportSavedToast(res.filename || fname, currentLang === "zh" ? "PNG 戰績長圖已儲存✦" : "PNG 戦績長図を保存しました✦");
    })
    .catch((e) => {
      toast((currentLang === "zh" ? "儲存失敗：" : "保存失敗：") + e.message);
    });
}

function showExportSavedToast(filename, title) {
  const t = $("toast");
  if (!t) return;
  const isZh = currentLang === "zh";
  const escFn = String(filename || "").replace(/'/g, "\\'");
  t.innerHTML = `
    <div style="display:flex;align-items:center;gap:10px">
      <span>${escapeHtml(title)} <code style="font-size:11px;opacity:.85">exports/${escapeHtml(filename)}</code></span>
      <button type="button" class="btn btn-sm btn-primary" style="padding:4px 10px;font-size:11.5px;cursor:pointer;pointer-events:auto" onclick="revealExportedFile('${escFn}')">📂 ${isZh ? "開啟資料夾" : "フォルダを開く"}</button>
    </div>`;
  t.classList.add("show");
  clearTimeout(t._t);
  t._t = setTimeout(() => t.classList.remove("show"), 8500);
}

window.revealExportedFile = (filename) => {
  api("/api/reveal-file", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ filename }),
  }).catch(() => {});
};

function roundRect(ctx, x, y, w, h, r, fill, stroke) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
}

/* Event Wiring */
document.querySelectorAll(".nav-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".nav-btn").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
    btn.classList.add("active");
    const v = btn.dataset.view;
    $(`view-${v}`).classList.add("active");
    $("pageTitleText").textContent = btn.textContent.replace(/^[^\s]+\s/, "");
    const topAct = document.querySelector(".topbar-actions");
    if (topAct) {
      topAct.style.display = ["dashboard", "history", "ocr", "backup"].includes(v) ? "flex" : "none";
    }
    if (v === "map" && (!fullSyncState.mapAreaData || $("mapImg").style.display === "none")) {
      requestAnimationFrame(() => loadSelectedMap());
    }
  });
});

$("profileSelect").addEventListener("change", (e) => loadState(e.target.value));

function openFormModal({ title, subtitle = "", fields = [], okText, cancelText, danger = false }) {
  return new Promise((resolve) => {
    const isZh = typeof currentLang !== "undefined" ? currentLang === "zh" : true;
    const root = $("modalRoot");
    if (!root) return resolve(null);

    const fieldsHtml = fields
      .map((f, idx) => {
        const fid = `apModalField_${idx}`;
        if (f.type === "select") {
          const opts = (f.options || [])
            .map((o) => `<option value="${escapeHtml(String(o.value))}" ${String(o.value) === String(f.value ?? "") ? "selected" : ""}>${escapeHtml(o.label)}</option>`)
            .join("");
          return `<div class="ap-modal-field"><label for="${fid}">${escapeHtml(f.label)}</label><select id="${fid}" class="select">${opts}</select></div>`;
        }
        if (f.type === "checkbox") {
          return `<label class="ap-modal-check"><input id="${fid}" type="checkbox" ${f.value ? "checked" : ""} /><span>${escapeHtml(f.label)}</span></label>`;
        }
        return `<div class="ap-modal-field"><label for="${fid}">${escapeHtml(f.label)}</label><input id="${fid}" type="${f.type || "text"}" class="input" value="${escapeHtml(String(f.value ?? ""))}" placeholder="${escapeHtml(f.placeholder || "")}" /></div>`;
      })
      .join("");

    root.innerHTML = `
      <div class="ap-modal-backdrop" id="apModalBackdrop">
        <form class="ap-modal-box" id="apModalForm" autocomplete="off">
          <div class="ap-modal-top-bar ${danger ? "danger" : ""}"></div>
          <div class="ap-modal-head">
            <div class="ap-modal-title">${escapeHtml(title)}</div>
            <button type="button" class="ap-modal-close" id="apModalClose">✕</button>
          </div>
          <div class="ap-modal-body">
            ${subtitle ? `<div class="ap-modal-sub">${escapeHtml(subtitle)}</div>` : ""}
            ${fieldsHtml}
          </div>
          <div class="ap-modal-foot">
            <button type="button" class="btn btn-sm" id="apModalCancel">${escapeHtml(cancelText || (isZh ? "取消" : "キャンセル"))}</button>
            <button type="submit" class="btn btn-sm ${danger ? "btn-danger" : "btn-primary"}" id="apModalOk">${escapeHtml(okText || (isZh ? "確定" : "確定"))}</button>
          </div>
        </form>
      </div>`;

    const close = (val) => {
      document.removeEventListener("keydown", onKey);
      root.innerHTML = "";
      resolve(val);
    };
    const onKey = (e) => {
      if (e.key === "Escape") close(null);
    };
    document.addEventListener("keydown", onKey);
    $("apModalClose").addEventListener("click", () => close(null));
    $("apModalCancel").addEventListener("click", () => close(null));
    $("apModalBackdrop").addEventListener("click", (e) => {
      if (e.target === $("apModalBackdrop")) close(null);
    });
    $("apModalForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const out = {};
      for (let i = 0; i < fields.length; i++) {
        const f = fields[i];
        const el = $(`apModalField_${i}`);
        if (f.type === "checkbox") out[f.name] = !!el.checked;
        else {
          const v = el.value.trim();
          if (f.required && !v) {
            el.focus();
            toast(isZh ? `請填寫「${f.label}」` : `「${f.label}」を入力してください`);
            return;
          }
          out[f.name] = v;
        }
      }
      close(out);
    });
    const firstInput = root.querySelector("input, select");
    if (firstInput) setTimeout(() => firstInput.focus(), 30);
  });
}

$("btnNewProfile").addEventListener("click", async () => {
  const isZh = typeof currentLang !== "undefined" ? currentLang === "zh" : true;
  const res = await openFormModal({
    title: isZh ? "✦ 新增觀測 UID 帳號" : "✦ 新規観測 UID 作成",
    subtitle: isZh
      ? "每個 UID 會獨立保存自己的抽卡紀錄與 UIGF 備份，支援多帳號快速切換。"
      : "UID ごとに抽卡記録と UIGF バックアップを独立して保存できます。",
    fields: [
      { name: "uid", label: isZh ? "日服 UID（必填）" : "日服 UID（必須）", placeholder: "例：JP-10023456", required: true },
      { name: "nickname", label: isZh ? "顯示暱稱（選填）" : "表示名（任意）", placeholder: isZh ? "例：小號 / 主帳" : "例：サブ垢 / メイン" },
    ],
    okText: isZh ? "建立帳號" : "作成する",
  });
  if (!res) return;
  const uid = res.uid;
  const nickname = res.nickname || uid;
  await api("/api/profile/create", { method: "POST", body: JSON.stringify({ uid, nickname }) });
  toast(isZh ? `已建立帳號 ${uid} ✦` : `アカウント ${uid} を作成しました✦`);
  await loadState(uid);
});

$("filterPool").addEventListener("change", renderHistory);
if ($("filterBanner")) $("filterBanner").addEventListener("change", renderHistory);
$("filterRank").addEventListener("change", renderHistory);
if ($("filterSort")) $("filterSort").addEventListener("change", renderHistory);
$("filterSearch").addEventListener("input", renderHistory);

$("btnManualAdd").addEventListener("click", async () => {
  const isZh = typeof currentLang !== "undefined" ? currentLang === "zh" : true;
  const defaultPool = $("filterPool").value !== "all" ? $("filterPool").value : "character_event";
  const poolOpts = (state.data?.pools || []).map((p) => ({
    value: p.id,
    label: isZh ? (p.name_zh || p.name_jp) : p.name_jp,
  }));
  const res = await openFormModal({
    title: isZh ? "＋ 手動新增 1 筆觀測紀錄" : "＋ 1件手動追加",
    fields: [
      { name: "pool_id", label: isZh ? "觀測卡池" : "ガチャ種別", type: "select", value: defaultPool, options: poolOpts },
      { name: "name", label: isZh ? "角色／星靈名稱（必填）" : "アイテム／キャラ名（必須）", placeholder: isZh ? "例：塗山小玉 / 夏露" : "例：塗山小玉 / シャル", required: true },
      {
        name: "rank",
        label: isZh ? "稀有度" : "レアリティ",
        type: "select",
        value: "5",
        options: [
          { value: "5", label: "★5" },
          { value: "4", label: "★4" },
          { value: "3", label: "★3" },
        ],
      },
      { name: "is_up", label: isZh ? "為當期限定 UP 角色／星靈" : "限定ピックアップ（UP）対象", type: "checkbox", value: true },
    ],
    okText: isZh ? "新增紀錄" : "追加する",
  });
  if (!res) return;
  const rank = parseInt(res.rank || "5", 10);
  const time = new Date().toISOString().replace("T", " ").slice(0, 19);
  await api(`/api/profile/${encodeURIComponent(state.uid)}/manual-add`, {
    method: "POST",
    body: JSON.stringify({
      pool_id: res.pool_id || "character_event",
      name: res.name,
      rank,
      is_up: rank === 5 ? !!res.is_up : false,
      time,
      source: "manual",
    }),
  });
  toast(isZh ? "已新增 1 筆觀測紀錄✦" : "1件追加しました✦");
  await loadState();
});

const triggerExportJson = async () => {
  try {
    const resp = await fetch(`/api/export/uigf?uid=${encodeURIComponent(state.uid)}`, {
      headers: window.__APL_TOKEN__ ? { "X-APL-Token": window.__APL_TOKEN__ } : {},
    });
    const txt = await resp.text();
    const fname = `azurpromilia_lab_uigf_${state.uid}.json`;
    const res = await api("/api/save-export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ filename: fname, text: txt }),
    });
    showExportSavedToast(res.filename || fname, currentLang === "zh" ? "UIGF v4.0 JSON 已匯出✦" : "UIGF v4.0 JSON を保存しました✦");
  } catch (e) {
    toast((currentLang === "zh" ? "匯出失敗：" : "エクスポート失敗：") + e.message);
  }
};
$("btnExportJson").addEventListener("click", triggerExportJson);
$("btnBackupExport").addEventListener("click", triggerExportJson);
$("btnExportPng").addEventListener("click", exportSummaryPng);

const triggerImport = () => $("jsonFileInput").click();
$("btnQuickImport").addEventListener("click", triggerImport);
$("btnBackupImport").addEventListener("click", triggerImport);

$("jsonFileInput").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const text = await file.text();
    const json = JSON.parse(text);
    const res = await api(`/api/import/json?uid=${encodeURIComponent(state.uid)}`, {
      method: "POST",
      body: JSON.stringify(json),
    });
    toast(`インポート完了：新規 ${res.added} 件を追加（合計 ${res.total} 件）`);
    await loadState(res.uid);
  } catch (err) {
    toast(`インポート失敗：${err.message}`);
  }
  e.target.value = "";
});

const triggerDemo = async () => {
  const res = await api("/api/profile/load-demo", { method: "POST" });
  toast("見本データ（デモ）を読み込みました");
  await loadState(res.uid);
};
$("btnResetDemo").addEventListener("click", triggerDemo);
$("btnHeroDemo").addEventListener("click", triggerDemo);
$("btnHeroImport").addEventListener("click", triggerImport);
$("btnGoOcr").addEventListener("click", () => {
  document.querySelector('.nav-btn[data-view="ocr"]').click();
});

$("btnClearRecords").addEventListener("click", async () => {
  const isZh = typeof currentLang !== "undefined" ? currentLang === "zh" : true;
  const ok = await openFormModal({
    title: isZh ? "⚠️ 清除所有觀測紀錄" : "⚠️ 観測記録を全消去",
    subtitle: isZh
      ? `確定要清除帳號「${state.uid}」的所有抽卡紀錄嗎？此操作無法復原（建議先匯出 UIGF JSON 備份）。`
      : `UID「${state.uid}」の抽卡記録をすべて消去しますか？この操作は元に戻せません。`,
    okText: isZh ? "確認全清" : "すべて消去",
    danger: true,
  });
  if (!ok) return;
  await api(`/api/profile/${encodeURIComponent(state.uid)}/clear`, { method: "POST" });
  toast(isZh ? "已清空該帳號紀錄" : "記録を消去しました");
  await loadState();
});

/* OCR Studio Interactions */
document.querySelectorAll(".tool-pill").forEach((pill) => {
  pill.addEventListener("click", () => {
    document.querySelectorAll(".tool-pill").forEach((p) => p.classList.remove("active"));
    pill.classList.add("active");
    state.activeTool = pill.dataset.tool;
  });
});

$("roiRows").addEventListener("input", drawRoiCanvas);

$("btnSnapScreen").addEventListener("click", async () => {
  toast("メイン画面をキャプチャ中…");
  const res = await api("/api/capture/screen", { method: "POST" });
  loadShotToCanvas(res.image);
  toast(`キャプチャ完了 (${res.width}×${res.height})`);
});

$("btnUploadShot").addEventListener("click", () => $("shotFileInput").click());
$("shotFileInput").addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => loadShotToCanvas(reader.result);
  reader.readAsDataURL(file);
  e.target.value = "";
});

function canvasRelPos(evt) {
  const rect = $("roiCanvas").getBoundingClientRect();
  return {
    x: Math.max(0, Math.min(1, (evt.clientX - rect.left) / rect.width)),
    y: Math.max(0, Math.min(1, (evt.clientY - rect.top) / rect.height)),
  };
}

$("roiCanvas").addEventListener("mousedown", (e) => {
  if (!state.roi) return;
  const pos = canvasRelPos(e);
  if (state.activeTool === "next_btn") {
    state.roi.next_btn = pos;
    drawRoiCanvas();
    return;
  }
  state.dragging = true;
  state.dragStart = pos;
});

$("roiCanvas").addEventListener("mousemove", (e) => {
  if (!state.dragging || !state.dragStart) return;
  const pos = canvasRelPos(e);
  const box = {
    x: Math.min(state.dragStart.x, pos.x),
    y: Math.min(state.dragStart.y, pos.y),
    w: Math.max(0.02, Math.abs(pos.x - state.dragStart.x)),
    h: Math.max(0.02, Math.abs(pos.y - state.dragStart.y)),
  };
  state.roi[state.activeTool] = box;
  drawRoiCanvas();
});

window.addEventListener("mouseup", () => {
  state.dragging = false;
  state.dragStart = null;
});

$("btnResetRoi").addEventListener("click", async () => {
  state.roi = await api("/api/roi/reset", { method: "POST" });
  $("roiRows").value = state.roi.rows_per_page ?? 5;
  $("roiDelay").value = state.roi.click_delay_sec ?? 0.9;
  const isZh = typeof currentLang !== "undefined" ? currentLang === "zh" : true;
  drawRoiCanvas();
  toast(isZh ? "已套用 16:9 預設座標✦" : "16:9 既定座標を適用しました✦");
});

$("btnSaveRoi").addEventListener("click", async () => {
  const isZh = typeof currentLang !== "undefined" ? currentLang === "zh" : true;
  state.roi.rows_per_page = parseInt($("roiRows").value || "5", 10);
  state.roi.click_delay_sec = parseFloat($("roiDelay").value || "0.85");
  await api("/api/roi", { method: "POST", body: JSON.stringify(state.roi) });
  toast(isZh ? "ROI 座標已儲存✦" : "ROI 座標を保存しました✦");
});

if ($("btnDetectUid")) {
  $("btnDetectUid").addEventListener("click", async () => {
    const isZh = typeof currentLang !== "undefined" ? currentLang === "zh" : true;
    await api("/api/roi", {
      method: "POST",
      body: JSON.stringify({
        ...state.roi,
        rows_per_page: parseInt($("roiRows").value || "5", 10),
        click_delay_sec: parseFloat($("roiDelay").value || "0.85"),
      }),
    });
    toast(isZh ? "正在識別畫面 UID…" : "UID を認識中…");
    try {
      const res = await api("/api/capture/detect-uid", {
        method: "POST",
        body: JSON.stringify({ image: state.shotDataUrl || "", auto_create: true }),
      });
      if (res.ok && res.uid) {
        toast(
          isZh
            ? `識別到 UID：${res.uid}（${res.created ? "已自動建立新存檔並切換" : "已切換至既有存檔"}）✦`
            : `UID 認識成功：${res.uid}（${res.created ? "新規作成＆切替" : "既存データに切替"}）✦`
        );
        await loadState(res.uid);
      } else {
        toast(
          (isZh ? "未識別到 UID：" : "UID 未検出：") +
            (res.uid_text ? `OCR="${res.uid_text}"` : res.error || (isZh ? "請拖曳綠色 UID 框對齊遊戲畫面 UID" : "緑枠を UID に合わせてください"))
        );
      }
    } catch (e) {
      toast((isZh ? "UID 識別失敗：" : "UID 認識失敗：") + e.message);
    }
  });
}

$("btnTestOcr").addEventListener("click", async () => {
  const isZh = typeof currentLang !== "undefined" ? currentLang === "zh" : true;
  if (!state.shotDataUrl) {
    toast(isZh ? "請先載入截圖或擷取螢幕" : "先にスクショを読み込むか画面キャプチャしてください");
    return;
  }
  await api("/api/roi", {
    method: "POST",
    body: JSON.stringify({
      ...state.roi,
      rows_per_page: parseInt($("roiRows").value || "5", 10),
      click_delay_sec: parseFloat($("roiDelay").value || "0.85"),
    }),
  });
  $("ocrTestResult").textContent = isZh ? "正在使用 Windows WinRT OCR 解析中…" : "Windows WinRT 日文 OCR で解析中…";
  const res = await api("/api/capture/scan-image", {
    method: "POST",
    body: JSON.stringify({
      image: state.shotDataUrl,
      pool_id: $("ocrPoolSelect").value,
      uid: state.uid,
      save: false,
      auto_pool: $("chkAutoPool") ? $("chkAutoPool").checked : true,
    }),
  });
  state.lastTestRecords = res.records || [];
  $("btnCommitTest").style.display = state.lastTestRecords.length ? "inline-flex" : "none";
  const uidLine = res.detected_uid
    ? `<div style="margin-bottom:6px;color:#34d399;font-weight:700">🆔 ${isZh ? "識別到 UID" : "検出 UID"}: ${escapeHtml(res.detected_uid)}</div>`
    : `<div style="margin-bottom:6px;color:var(--muted);font-size:11.5px">🆔 UID: ${isZh ? "未偵測（可拖曳綠色 UID 框對齊）" : "未検出（緑枠を調整してください）"}${res.uid_text ? ` [${escapeHtml(res.uid_text)}]` : ""}</div>`;
  const poolLine = res.detected_pool_label
    ? `<div style="margin-bottom:6px;color:#f472b6;font-weight:700">🎯 ${isZh ? "偵測到左側卡池" : "左側ガチャ自動検出"}: ${escapeHtml(res.detected_pool_label)} <span style="font-weight:400;opacity:0.8">(${escapeHtml(res.effective_pool || "")})</span></div>`
    : `<div style="margin-bottom:6px;color:var(--muted);font-size:11.5px">🎯 ${isZh ? "左側卡池：未偵測（將使用下拉選單所選卡池）" : "左側ガチャ：未検出（選択中の対象ガチャを使用）"}</div>`;
  const warnLines = (res.warnings || [])
    .map((w) => `<div style="margin-bottom:5px;color:#fbbf24;font-size:12px">⚠️ ${escapeHtml(w)}</div>`)
    .join("");
  const skipInfo =
    res.skipped > 0
      ? ` <span style="color:var(--muted);font-size:11.5px">(${isZh ? `已過濾 ${res.skipped} 筆無效／無時間戳雜訊` : `無効行 ${res.skipped} 件を除外`})</span>`
      : "";
  if (!state.lastTestRecords.length) {
    $("ocrTestResult").innerHTML =
      uidLine +
      poolLine +
      warnLines +
      (isZh
        ? `未偵測到有效抽卡紀錄（需包含完整時間戳），請確認藍框對齊遊戲抽卡清單後再試。${skipInfo}`
        : `有効なガチャ履歴（日時付き）が検出されませんでした。青枠の位置を調整して再試行してください。${skipInfo}`);
    return;
  }
  if (typeof renderOcrPageStats === "function") {
    renderOcrPageStats({
      active_pool: res.effective_pool || $("ocrPoolSelect")?.value,
      active_pool_label: res.detected_pool_label || null,
      current_page: res.page_cur,
      max_pages: res.page_total,
      rows_per_page: res.rows_per_page || parseInt($("roiRows")?.value || "5", 10),
      estimated_max_pulls: res.estimated_max_pulls,
      estimated_min_pulls: res.estimated_min_pulls,
      last_page_rows: state.lastTestRecords.length,
      missing_row_pages: res.is_short_non_last_page ? 1 : 0,
    });
  }
  const estLine =
    res.page_total && res.estimated_max_pulls
      ? ` <span style="color:#fbbf24;font-weight:700">｜${
          isZh
            ? `最大總抽數：${res.rows_per_page || 5}×${res.page_total} = ${res.estimated_max_pulls} 抽（合理 ${res.estimated_min_pulls}～${res.estimated_max_pulls}）`
            : `最大総回数：${res.rows_per_page || 5}×${res.page_total} = ${res.estimated_max_pulls} 回（範囲 ${res.estimated_min_pulls}～${res.estimated_max_pulls}）`
        }</span>`
      : "";
  $("ocrTestResult").innerHTML =
    uidLine +
    poolLine +
    warnLines +
    `<div style="margin-bottom:8px;color:var(--accent)">${isZh ? "頁碼顯示" : "ページ表示"}: ${escapeHtml(res.page_text || (isZh ? "(未偵測)" : "(未検出)"))}${estLine}${skipInfo}</div>` +
    state.lastTestRecords
      .map(
        (r) =>
          `<div style="margin-bottom:4px"><span class="rank-pill rank-${r.rank}">★${r.rank}</span> <strong>${escapeHtml(r.name)}</strong>${r.banner_name ? ` <span style="padding:1px 6px;border-radius:6px;font-size:11px;background:rgba(129,140,248,0.16);color:#c7d2fe">${escapeHtml(r.banner_name)}</span>` : ""} <span style="color:var(--muted)">${escapeHtml(r.time)}</span></div>`
      )
      .join("");
});

$("btnCommitTest").addEventListener("click", async () => {
  if (!state.shotDataUrl) return;
  const isZh = typeof currentLang !== "undefined" ? currentLang === "zh" : true;
  const res = await api("/api/capture/scan-image", {
    method: "POST",
    body: JSON.stringify({
      image: state.shotDataUrl,
      pool_id: $("ocrPoolSelect").value,
      uid: state.uid,
      save: true,
      auto_uid: $("chkAutoUid") ? $("chkAutoUid").checked : true,
      auto_pool: $("chkAutoPool") ? $("chkAutoPool").checked : true,
    }),
  });
  const targetUid = res.saved_uid || state.uid;
  toast(isZh ? `已存入帳號 ${targetUid}（新增 ${res.added} 筆）✦` : `${targetUid} に新規 ${res.added} 件を保存しました✦`);
  await loadState(targetUid);
});

let lastOcrProgress = null;

function renderOcrPageStats(prog) {
  if (!prog) return;
  lastOcrProgress = prog;
  const maxEl = $("ocrStatMaxPages");
  const pullsEl = $("ocrStatMaxPulls");
  const intEl = $("ocrStatIntegrity");
  if (!maxEl || !pullsEl || !intEl) return;

  const isZh = typeof currentLang !== "undefined" ? currentLang === "zh" : true;
  const rowsPerPage = prog.rows_per_page || parseInt($("roiRows")?.value || "5", 10) || 5;
  const cur = prog.current_page;
  const tot = prog.max_pages;

  if (tot && tot > 0) {
    maxEl.textContent = cur ? `${cur} / ${tot}` : `— / ${tot}`;
    const estMax = prog.estimated_max_pulls || tot * rowsPerPage;
    const estMin = prog.estimated_min_pulls || (tot - 1) * rowsPerPage + 1;
    pullsEl.innerHTML = `${estMax}<span style="font-size:11px;font-weight:500;color:var(--muted);margin-left:4px">(${rowsPerPage}×${tot})</span>`;

    const activePoolId = prog.active_pool || $("ocrPoolSelect")?.value;
    const poolObj = (state.data?.analytics?.pools || []).find((p) => p.id === activePoolId);
    const saved = poolObj ? poolObj.total || 0 : null;

    if (prog.missing_row_pages > 0) {
      intEl.style.color = "#f97316";
      intEl.textContent = isZh
        ? `⚠️ ${prog.missing_row_pages} 頁不足 ${rowsPerPage} 格`
        : `⚠️ ${prog.missing_row_pages}頁で${rowsPerPage}件未満`;
    } else if (saved !== null && saved < estMin) {
      const diff = estMin - saved;
      intEl.style.color = "#f87171";
      intEl.textContent = isZh
        ? `⚠️ 疑似漏抽（已存 ${saved}／至少 ${estMin}，缺≥${diff}）`
        : `⚠️ 抜け疑い（保存${saved}／最低${estMin}・不足≥${diff}）`;
    } else if (saved !== null && saved >= estMin && saved <= estMax) {
      intEl.style.color = "#34d399";
      intEl.textContent = isZh ? `✅ 抽數完整（已存 ${saved} 抽）` : `✅ 完全一致（保存 ${saved} 回）`;
    } else if (saved !== null && saved > estMax) {
      intEl.style.color = "#fbbf24";
      intEl.textContent = isZh
        ? `ℹ️ 已存 ${saved} 抽（大於目前頁數上限 ${estMax}）`
        : `ℹ️ 保存 ${saved} 回（上限 ${estMax} 超）`;
    } else {
      intEl.style.color = "#34d399";
      intEl.textContent = isZh ? `合理範圍 ${estMin}～${estMax} 抽` : `範囲 ${estMin}～${estMax} 回`;
    }
  } else if (cur) {
    maxEl.textContent = `${cur} / ?`;
    pullsEl.textContent = "—";
    intEl.style.color = "var(--muted)";
    intEl.textContent = isZh ? "未讀到總頁數（請確認紫框）" : "総頁数未検出（紫枠を確認）";
  } else {
    maxEl.textContent = "— / —";
    pullsEl.textContent = "—";
    intEl.style.color = "var(--muted)";
    intEl.textContent = isZh ? "尚未偵測頁碼" : "ページ未検出";
  }
}

async function startCaptureMode(watchOnly, scanAllPools = false, scanToEnd = false) {
  const isZh = typeof currentLang !== "undefined" ? currentLang === "zh" : true;
  await api("/api/roi", {
    method: "POST",
    body: JSON.stringify({
      ...state.roi,
      rows_per_page: parseInt($("roiRows").value || "5", 10),
      click_delay_sec: parseFloat($("roiDelay").value || "0.9"),
    }),
  });
  const stopCaughtUp = scanToEnd ? false : $("chkStopCaughtUp").checked;
  const maxPagesVal = scanToEnd ? 999 : parseInt($("ocrMaxPages").value || "50", 10);
  await api("/api/capture/start", {
    method: "POST",
    body: JSON.stringify({
      uid: state.uid,
      pool_id: $("ocrPoolSelect").value,
      max_pages: maxPagesVal,
      stop_on_caught_up: stopCaughtUp,
      watch_only: watchOnly,
      auto_uid: $("chkAutoUid") ? $("chkAutoUid").checked : true,
      auto_pool: $("chkAutoPool") ? $("chkAutoPool").checked : true,
      scan_all_pools: scanAllPools,
      scan_to_end: scanToEnd || (scanAllPools && !stopCaughtUp),
    }),
  });
  toast(
    scanToEnd
      ? isZh
        ? "⚡ 已啟動「一次掃到底」（將依右下最大頁數一路掃到最後並補齊漏抽）✦"
        : "⚡ 「最終頁まで一気取得」を開始しました（最大ページまで全走査）✦"
      : scanAllPools
      ? isZh
        ? "已啟動「全卡池一鍵連掃」（請於 3 秒內切回遊戲抽卡紀錄畫面）✦"
        : "「全ガチャ一括連掃」を開始しました（3秒以内に履歴画面へ）✦"
      : watchOnly
      ? isZh
        ? "已啟動手動翻頁常時監視（按停止鍵結束）✦"
        : "手動めくり常時監視を開始しました（停止するまで継続）✦"
      : isZh
      ? "已啟動自動翻頁採集（請於 3 秒內切回遊戲畫面）✦"
      : "自動採集を開始しました（3秒以内にゲーム画面へ）"
  );
  startPolling();
}

if ($("btnStartToEnd")) {
  $("btnStartToEnd").addEventListener("click", () => startCaptureMode(false, false, true));
}
if ($("btnStartAllPools")) {
  $("btnStartAllPools").addEventListener("click", () => startCaptureMode(false, true, false));
}

$("btnStartAuto").addEventListener("click", () => startCaptureMode(false, false, false));
$("btnStartWatch").addEventListener("click", () => startCaptureMode(true, false, false));

$("btnStopAuto").addEventListener("click", async () => {
  const isZh = typeof currentLang !== "undefined" ? currentLang === "zh" : true;
  await api("/api/capture/stop", { method: "POST" });
  toast(isZh ? "已發送停止訊號" : "停止シグナルを送信しました");
});

function startPolling() {
  clearInterval(state.pollTimer);
  state.pollTimer = setInterval(async () => {
    const st = await api("/api/capture/status");
    $("ocrLogBox").textContent = (st.logs || []).join("\n");
    $("ocrLogBox").scrollTop = $("ocrLogBox").scrollHeight;
    if (st.progress) {
      renderOcrPageStats(st.progress);
    }
    if (!st.running) {
      clearInterval(state.pollTimer);
      await loadState(st.detected_uid || state.uid);
    }
  }, 900);
}

loadState();


/* =====================================================================
   v0.3 Native Strategy Modules: Dex, Team Coverage, Gear Calc, Simulator
   ===================================================================== */
const wikiState = {
  team: [null, null, null],
  planA: null,
  sim: { total: 0, pity: 0, fiveUp: 0, fiveOff: 0, guaranteed: false },
  initialized: false,
};

function getGameData() {
  const base = state.data?.gamedata || { elements: [], characters: [] };
  const syncedChars = state.data?.wiki?.ennead_data?.characters || [];
  if (!syncedChars.length) return base;
  const existingNames = new Set((base.characters || []).map((c) => c.name));
  const extra = syncedChars
    .filter((sc) => sc && sc.name && !existingNames.has(sc.name) && sc.name !== "星臨者")
    .map((sc) => ({
      id: sc.slug || sc.id,
      slug: sc.slug || sc.id,
      name: sc.name,
      name_zh: sc.name_zh || sc.name,
      reading: sc.reading || sc.slug || "",
      rarity: sc.rarity || sc.stars || 5,
      role: sc.role || "猛攻",
      main_el: sc.main_el || "none",
      sub_el: sc.sub_el || null,
      base_atk: sc.base_atk || 900,
      base_crit: sc.base_crit || 8.0,
      base_cdmg: sc.base_cdmg || 50.0,
      avatar: sc.avatar || "",
    }));
  if (!extra.length) return base;
  return { elements: base.elements, characters: [...extra, ...(base.characters || [])] };
}

function elMap() {
  return Object.fromEntries(getGameData().elements.map((e) => [e.id, e]));
}

function elMultiplier(atkElId, defElId) {
  const em = elMap();
  const atk = em[atkElId];
  if (!atk || atkElId === "none" || defElId === "none") return 1.0;
  if (atk.strong_against.includes(defElId)) return 1.25;
  if (atk.weak_against.includes(defElId)) return 0.75;
  return 1.0;
}

function elBadgeHtml(elId) {
  const e = elMap()[elId];
  if (!e) return "";
  return `<span class="el-badge" style="color:${e.color};border-color:${e.color}55">${e.name}</span>`;
}

function initWikiModules() {
  if (wikiState.initialized || !state.data?.gamedata) return;
  wikiState.initialized = true;
  const { elements, characters } = getGameData();

  // Populate element filter
  $("dexElement").innerHTML =
    `<option value="all">全属性</option>` +
    elements.map((e) => `<option value="${e.id}">${e.name}</option>`).join("");

  // Populate gear char selector (legacy guard)
  if ($("gearCharSelect")) {
    $("gearCharSelect").innerHTML = characters
      .map((c) => `<option value="${c.id}">★${c.rarity} ${c.name}（${c.role}）</option>`)
      .join("");
  }

  if ($("simUpSelect")) {
    const fives = characters.filter((c) => c.rarity === 5);
    $("simUpSelect").innerHTML = fives
      .map((c) => `<option value="${c.id}">PU: ${c.name}</option>`)
      .join("");
  }

  // Default 2 characters in team so coverage analyzer is immediately interactive
  wikiState.team = ["kodama", "rubina", null];

  renderDex();
  renderTeam();
  renderMatrix();
  if ($("gBaseAtk")) applyGearChar(characters[0]?.id);
}

/* 1. Character Dex */
function renderDex() {
  const { characters } = getGameData();
  const q = $("dexSearch").value.trim().toLowerCase();
  const rFilter = $("dexRarity").value;
  const roleFilter = $("dexRole").value;
  const elFilter = $("dexElement").value;
  const em = elMap();

  const filtered = characters.filter((c) => {
    if (rFilter !== "all" && String(c.rarity) !== rFilter) return false;
    if (roleFilter !== "all" && c.role !== roleFilter) return false;
    if (elFilter !== "all" && c.main_el !== elFilter && c.sub_el !== elFilter) return false;
    if (q && !c.name.toLowerCase().includes(q) && !c.reading.toLowerCase().includes(q)) return false;
    return true;
  });

  $("dexCount").textContent = `${filtered.length} / ${characters.length} 名`;
  $("charGrid").innerHTML = filtered
    .map((c) => {
      const mainE = em[c.main_el] || { color: "#818cf8", strong_against: [] };
      const advNames = (mainE.strong_against || []).map((id) => em[id]?.name).filter(Boolean).join("・") || "なし";
      return `
        <div class="card char-card" style="--char-el-color:${mainE.color}">
          <div class="char-top">
            <img class="char-avatar av-${c.rarity}" src="/static/avatars/${c.id}.png" alt="${escapeHtml(c.name)}" />
            <div style="min-width:0;flex:1">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px">
                <span class="rank-pill rank-${c.rarity}">★${c.rarity}</span>
                <span class="role-badge">${c.role}</span>
              </div>
              <div style="font-size:16px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(c.name)}</div>
              <div style="font-size:11px;color:var(--muted)">${escapeHtml(c.reading)}</div>
            </div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            ${elBadgeHtml(c.main_el)}
            ${c.sub_el ? elBadgeHtml(c.sub_el) : ""}
          </div>
          <div style="font-size:11.5px;color:var(--muted)">有利属性: <strong style="color:#6ee7b7">${advNames}</strong></div>
          <div style="display:flex;gap:6px;margin-top:auto">
            <button class="btn btn-sm" style="flex:1" onclick="addCharToTeam('${c.id}')">＋ 編成へ</button>
            <button class="btn btn-sm" onclick="openGearForChar('${c.id}')">🛡️ 計算</button>
          </div>
        </div>`;
    })
    .join("");
}

window.addCharToTeam = (charId) => {
  const isZh = typeof currentLang !== "undefined" ? currentLang === "zh" : true;
  if (wikiState.team.includes(charId)) {
    toast(isZh ? "該角色已在編隊中" : "すでに編成に入っています");
    return;
  }
  const idx = wikiState.team.indexOf(null);
  if (idx === -1) wikiState.team[2] = charId;
  else wikiState.team[idx] = charId;
  renderTeam();
  toast(isZh ? "已加入編隊✦" : "編成に追加しました✦");
};

window.openGearForChar = (charId) => {
  const isZh = typeof currentLang !== "undefined" ? currentLang === "zh" : true;
  document.querySelector('.nav-btn[data-view="gear"]')?.click();
  const data = typeof fullSyncState !== "undefined" ? fullSyncState.gearOpt : null;
  if (data && Array.isArray(data.heroes)) {
    const ch = (getGameData().characters || []).find((c) => c.id === charId);
    const heroIdx = data.heroes.findIndex(
      (h) => (typeof HERO_NAME_TO_AVATAR_ID !== "undefined" && HERO_NAME_TO_AVATAR_ID[h.name] === charId) || (ch && h.name === ch.name)
    );
    if (heroIdx >= 0 && typeof window.selectGoptHero === "function") {
      window.selectGoptHero(heroIdx);
      toast(isZh ? `已切換至「${charDisplayName(ch) || data.heroes[heroIdx].name}」裝備傷害最佳化✦` : `「${data.heroes[heroIdx].name}」の装備最適化を開きました✦`);
      return;
    }
    const nm = ch ? charDisplayName(ch) : charId;
    toast(
      isZh
        ? `「${nm}」尚未收錄於官方傷害最佳化曲線，已開啟裝備最佳化頁面`
        : `「${nm}」はダメージ最適化対象外のため、最適化ページを開きました`
    );
  }
};

/* 2. Element Matrix & Team Coverage */
function teamCoverageFor(teamIds) {
  const { elements, characters } = getGameData();
  const cmap = Object.fromEntries(characters.map((c) => [c.id, c]));
  const atkEls = [];
  teamIds.forEach((id) => {
    const c = cmap[id];
    if (!c) return;
    atkEls.push(c.main_el);
    if (c.sub_el) atkEls.push(c.sub_el);
  });

  return elements.map((defEl) => {
    if (!atkEls.length) return { el: defEl, best: 1.0 };
    let best = 0.0;
    atkEls.forEach((a) => {
      best = Math.max(best, elMultiplier(a, defEl.id));
    });
    return { el: defEl, best };
  });
}

function renderTeam() {
  const { characters } = getGameData();
  const cmap = Object.fromEntries(characters.map((c) => [c.id, c]));
  const charOpts =
    `<option value="">（空きスロット）</option>` +
    characters.map((c) => `<option value="${c.id}">★${c.rarity} ${c.name}（${c.role}）</option>`).join("");

  $("teamSlots").innerHTML = wikiState.team
    .map((cid, idx) => {
      const c = cmap[cid];
      return `
        <div class="team-slot ${c ? "filled" : ""}">
          <div style="font-size:11.5px;color:var(--muted)">スロット ${idx + 1}</div>
          <select class="select" onchange="setTeamSlot(${idx}, this.value)">
            ${charOpts.replace(`value="${cid || ""}"`, `value="${cid || ""}" selected`)}
          </select>
          <div style="display:flex;gap:10px;min-height:46px;align-items:center">
            ${c ? `<img class="team-avatar av-${c.rarity}" src="/static/avatars/${c.id}.png" alt="${escapeHtml(c.name)}" /> <div style="display:flex;gap:6px;flex-wrap:wrap">${elBadgeHtml(c.main_el)} ${c.sub_el ? elBadgeHtml(c.sub_el) : ""} <span class="role-badge">${c.role}</span></div>` : `<span style="font-size:11.5px;color:#64748b">キャラを選択してください</span>`}
          </div>
        </div>`;
    })
    .join("");

  const cov = teamCoverageFor(wikiState.team);
  const advCount = cov.filter((x) => x.el.id !== "none" && x.best > 1.0).length;
  $("covHeadline").textContent = `弱点カバー率：${advCount} / 9 属性（${Math.round((advCount / 9) * 100)}%）`;

  // Smart recommendation for empty or last slot
  const emptyIdx = wikiState.team.indexOf(null);
  if (emptyIdx !== -1 && advCount < 9) {
    let bestChar = null;
    let bestGain = 0;
    for (const cand of characters) {
      if (wikiState.team.includes(cand.id)) continue;
      const trial = [...wikiState.team];
      trial[emptyIdx] = cand.id;
      const gain = teamCoverageFor(trial).filter((x) => x.el.id !== "none" && x.best > 1.0).length - advCount;
      if (gain > bestGain) {
        bestGain = gain;
        bestChar = cand;
      }
    }
    $("covRecommend").textContent = bestChar
      ? `おすすめ補完：${bestChar.name}（弱点カバー +${bestGain} 属性）`
      : "";
  } else {
    $("covRecommend").textContent = advCount === 9 ? "✦ 全9属性の弱点を完全カバー中！" : "";
  }

  $("covGrid").innerHTML = cov
    .map(({ el, best }) => {
      const cls = best > 1.0 ? "cov-adv" : best < 1.0 ? "cov-dis" : "cov-neu";
      const label = best > 1.0 ? "1.25× 有利" : best < 1.0 ? "0.75× 不利" : "1.00× 等倍";
      return `
        <div class="cov-cell ${cls}">
          <div style="font-size:13px;font-weight:700;color:${el.color}">敵：${el.name}</div>
          <div style="font-size:12px;margin-top:4px;font-weight:700">${label}</div>
        </div>`;
    })
    .join("");
}

window.setTeamSlot = (idx, val) => {
  wikiState.team[idx] = val || null;
  renderTeam();
};

function renderMatrix() {
  const { elements } = getGameData();
  const head = `<tr><th>攻 \\ 敵</th>${elements.map((e) => `<th style="color:${e.color}">${e.name}</th>`).join("")}</tr>`;
  const body = elements
    .map((atk) => {
      const cells = elements
        .map((def) => {
          const m = elMultiplier(atk.id, def.id);
          const cls = m > 1.0 ? "m-adv" : m < 1.0 ? "m-dis" : "m-neu";
          const txt = m > 1.0 ? "1.25" : m < 1.0 ? "0.75" : "1.0";
          return `<td class="${cls}">${txt}</td>`;
        })
        .join("");
      return `<tr><th style="color:${atk.color}">${atk.name}</th>${cells}</tr>`;
    })
    .join("");
  $("matrixTable").innerHTML = `<thead>${head}</thead><tbody>${body}</tbody>`;
}

/* 3. Gear Damage Calculator */
function readGearInputs() {
  return {
    baseAtk: parseFloat($("gBaseAtk").value) || 0,
    flatAtk: parseFloat($("gFlatAtk").value) || 0,
    atkPct: parseFloat($("gAtkPct").value) || 0,
    dmgPct: parseFloat($("gDmgPct").value) || 0,
    crit: Math.max(0, Math.min(100, parseFloat($("gCrit").value) || 0)),
    cdmg: parseFloat($("gCdmg").value) || 0,
    skillPct: parseFloat($("gSkillPct").value) || 100,
    defMult: parseFloat($("gDefMult").value) || 0.5,
  };
}

function calcDamage(st) {
  const totalAtk = st.baseAtk * (1 + st.atkPct / 100) + st.flatAtk;
  const normal = totalAtk * (st.skillPct / 100) * (1 + st.dmgPct / 100) * st.defMult;
  const critHit = normal * (1 + st.cdmg / 100);
  const expected = normal * (1 + (st.crit / 100) * (st.cdmg / 100));
  return { totalAtk, normal, critHit, expected, adv: expected * 1.25 };
}

function applyGearChar(charId) {
  const c = getGameData().characters.find((x) => x.id === charId);
  if (c) {
    $("gBaseAtk").value = c.base_atk + 520; // Character + Levelled Weapon baseline
    $("gCrit").value = Math.min(100, c.base_crit + 52);
    $("gCdmg").value = c.base_cdmg + 95;
  }
  updateGearCalc();
}

function updateGearCalc() {
  const st = readGearInputs();
  const res = calcDamage(st);
  $("gOutExpected").textContent = Math.round(res.expected).toLocaleString();
  $("gOutAdv").textContent = `弱点 1.25×: ${Math.round(res.adv).toLocaleString()}`;
  $("gOutAtk").textContent = Math.round(res.totalAtk).toLocaleString();
  $("gOutNormal").textContent = Math.round(res.normal).toLocaleString();
  $("gOutCrit").textContent = Math.round(res.critHit).toLocaleString();

  if (wikiState.planA) {
    const diff = ((res.expected - wikiState.planA) / wikiState.planA) * 100;
    const sign = diff >= 0 ? "+" : "";
    const col = diff >= 0 ? "#34d399" : "#fb7185";
    $("gCompareBox").innerHTML = `案 A（${Math.round(wikiState.planA).toLocaleString()}）との差：<strong style="color:${col}">${sign}${diff.toFixed(2)}%</strong>`;
  } else {
    $("gCompareBox").textContent = "「案 A に保存」を押すと別装備との火力差を % で比較できます。";
  }

  // Marginal gain per standard substat roll
  const tests = [
    { label: "会心率 +3.5%", delta: calcDamage({ ...st, crit: Math.min(100, st.crit + 3.5) }).expected },
    { label: "会心ダメージ +7.0%", delta: calcDamage({ ...st, cdmg: st.cdmg + 7.0 }).expected },
    { label: "攻撃力 +5.0%", delta: calcDamage({ ...st, atkPct: st.atkPct + 5.0 }).expected },
    { label: "属性・与ダメ +5.0%", delta: calcDamage({ ...st, dmgPct: st.dmgPct + 5.0 }).expected },
  ]
    .map((t) => ({ ...t, pct: res.expected > 0 ? ((t.delta - res.expected) / res.expected) * 100 : 0 }))
    .sort((a, b) => b.pct - a.pct);

  $("gPriorityList").innerHTML = tests
    .map((t, i) => {
      const w = Math.min(100, Math.max(8, t.pct * 18));
      const col = i === 0 ? "#fbbf24" : "#818cf8";
      return `
        <div class="five-item" style="grid-template-columns:1fr 64px">
          <div class="five-bar-wrap">
            <div class="five-bar-fill" style="width:${w}%;background:${col}"></div>
            <div class="five-bar-text">${i === 0 ? "👑 " : ""}${t.label}</div>
          </div>
          <div class="five-pity-num" style="color:${col}">+${t.pct.toFixed(2)}%</div>
        </div>`;
    })
    .join("");
}

/* 4. Gacha Simulator (Official Rules: Char 0.8%/90 pity, Anima 1.2%/80 pity, 100% No 50/50 Loss, Real Anima Pool) */
var simPoolType = "char"; // "char" | "anima"

function getSimAnimasByRank(rank) {
  const list = (typeof enneadState !== "undefined" && enneadState.data && Array.isArray(enneadState.data.animas))
    ? enneadState.data.animas
    : [];
  return list.filter((a) => Number(a.rarity) === rank);
}

function updateSimHeaderUI() {
  const isZh = currentLang === "zh";
  const maxPity = simPoolType === "char" ? 90 : 80;
  if ($("simTabChar")) {
    $("simTabChar").textContent = isZh ? "角色（90抽）" : "キャラ（90天井）";
    $("simTabChar").classList.toggle("active", simPoolType === "char");
  }
  if ($("simTabAnima")) {
    $("simTabAnima").textContent = isZh ? "靈子（80抽）" : "アニマ（80天井）";
    $("simTabAnima").classList.toggle("active", simPoolType === "anima");
  }
  if ($("simUpPickerWrap")) {
    $("simUpPickerWrap").style.display = simPoolType === "char" ? "" : "none";
  }
  const st = wikiState.sim;
  const unit = isZh ? "抽" : "連";
  if ($("simTotal")) $("simTotal").textContent = `${st.total} ${unit}`;
  if ($("simPity")) $("simPity").textContent = `${st.pity} / ${maxPity}`;
  const fTotal = st.fiveUp;
  const avgStr = fTotal > 0 ? (st.fiveSum / fTotal).toFixed(1) : "-";
  if ($("simFive")) {
    $("simFive").textContent = isZh
      ? `${fTotal}（平均 ${avgStr} 抽）`
      : `${fTotal}（平均 ${avgStr} 連）`;
  }
  if ($("simGuarantee")) {
    $("simGuarantee").textContent = isZh ? "100% 不歪（UP 確定）✦" : "すり抜けなし（PU 確定）✦";
    $("simGuarantee").style.color = "#4ade80";
  }
}

function simPullOnce() {
  const isZh = currentLang === "zh";
  const { characters } = getGameData();
  const fives = characters.filter((c) => c.rarity === 5);
  const fours = characters.filter((c) => c.rarity === 4);
  const upChar = fives.find((c) => c.id === $("simUpSelect")?.value) || fives[0];

  const animas5 = getSimAnimasByRank(5);
  const animas4 = getSimAnimasByRank(4);
  const animas3 = getSimAnimasByRank(3);
  const fallback3 = ["暗星花", "疑心", "星辰の欠片", "微光", "夜露", "風紋"];

  wikiState.sim.total += 1;
  wikiState.sim.pity += 1;
  wikiState.sim.pity4 = (wikiState.sim.pity4 || 0) + 1;
  const p = wikiState.sim.pity;

  // Exact official soft & hard pity curve (matches azupuro.com/gacha/)
  const rate5 = gcSinglePullRate(simPoolType, p);
  const rate4 = wikiState.sim.pity4 >= 10 ? 1.0 : 0.06;

  const r = Math.random();
  if (r < rate5) {
    // 100% No 50/50 loss in limited banners!
    wikiState.sim.fiveSum = (wikiState.sim.fiveSum || 0) + p;
    wikiState.sim.pity = 0;
    wikiState.sim.pity4 = 0;
    wikiState.sim.fiveUp += 1;
    if (simPoolType === "char" && upChar) {
      return {
        img: `/static/avatars/${upChar.id}.png`,
        name: isZh ? (upChar.name_zh || upChar.name) : upChar.name,
        rank: 5,
        isUp: true,
        el: upChar.main_el,
        role: upChar.role,
      };
    } else {
      const pick = animas5[0] || { name: "限定アニマ", img: "" };
      return {
        img: pick.img ? `https://promilia.ennead.cc${pick.img}` : "",
        name: isZh ? trData(pick.name) : pick.name,
        rank: 5,
        isUp: true,
        el: "none",
        role: isZh ? "靈子" : "アニマ",
      };
    }
  } else if (r < rate5 + rate4) {
    wikiState.sim.pity4 = 0;
    if (simPoolType === "char" && fours.length && (Math.random() < 0.5 || !animas4.length)) {
      const pick = fours[Math.floor(Math.random() * fours.length)];
      return {
        img: `/static/avatars/${pick.id}.png`,
        name: isZh ? (pick.name_zh || pick.name) : pick.name,
        rank: 4,
        isUp: false,
        el: pick.main_el,
        role: pick.role,
      };
    }
    if (animas4.length) {
      const pick = animas4[Math.floor(Math.random() * animas4.length)];
      return {
        img: pick.img ? `https://promilia.ennead.cc${pick.img}` : "",
        name: isZh ? trData(pick.name) : pick.name,
        rank: 4,
        isUp: false,
        el: "none",
        role: isZh ? "靈子" : "アニマ",
      };
    }
    const pick = fours[Math.floor(Math.random() * fours.length)];
    return {
      img: pick ? `/static/avatars/${pick.id}.png` : "",
      name: pick ? (isZh ? (pick.name_zh || pick.name) : pick.name) : "★4",
      rank: 4,
      isUp: false,
      el: pick?.main_el || "none",
      role: pick?.role || "",
    };
  } else {
    if (animas3.length) {
      const pick = animas3[Math.floor(Math.random() * animas3.length)];
      return {
        img: pick.img ? `https://promilia.ennead.cc${pick.img}` : "",
        name: isZh ? trData(pick.name) : pick.name,
        rank: 3,
        isUp: false,
        el: "none",
        role: isZh ? "靈子" : "アニマ",
      };
    }
    const nm = fallback3[Math.floor(Math.random() * fallback3.length)];
    return { img: "", name: isZh ? trData(nm) : nm, rank: 3, isUp: false, el: "none", role: isZh ? "靈子" : "アニマ" };
  }
}

function runSim(count) {
  const results = [];
  for (let i = 0; i < count; i++) results.push(simPullOnce());
  updateSimHeaderUI();

  $("simCards").innerHTML = results
    .map(
      (item, idx) => `
      <div class="sim-card sim-${item.rank}" style="animation-delay:${idx * 35}ms">
        ${item.img ? `<img class="sim-avatar av-${item.rank}" src="${item.img}" alt="${escapeHtml(item.name)}" loading="lazy" />` : ""}
        <span class="rank-pill rank-${item.rank}">★${item.rank}</span>
        <div style="font-size:14px;font-weight:700;text-align:center">${escapeHtml(item.name)}</div>
        <div style="display:flex;gap:5px;align-items:center">
          ${item.el !== "none" ? elBadgeHtml(item.el) : ""}
          ${item.isUp ? `<span class="up-tag">UP</span>` : `<span class="role-badge">${escapeHtml(item.role)}</span>`}
        </div>
      </div>`
    )
    .join("");
}

/* Hook events for new modules */
["dexSearch", "dexRarity", "dexRole", "dexElement"].forEach((id) => {
  $(id).addEventListener("input", renderDex);
  $(id).addEventListener("change", renderDex);
});
$("btnTeamClear").addEventListener("click", () => {
  wikiState.team = [null, null, null];
  renderTeam();
});
if ($("gearCharSelect")) $("gearCharSelect").addEventListener("change", (e) => applyGearChar(e.target.value));
["gBaseAtk", "gFlatAtk", "gAtkPct", "gDmgPct", "gCrit", "gCdmg", "gSkillPct", "gDefMult"].forEach((id) => {
  if ($(id)) $(id).addEventListener("input", updateGearCalc);
});
if ($("btnPinPlanA")) $("btnPinPlanA").addEventListener("click", () => {
  wikiState.planA = calcDamage(readGearInputs()).expected;
  updateGearCalc();
  toast("現在のビルドを案 A に保存しました✦");
});
if ($("btnClearPlanA")) $("btnClearPlanA").addEventListener("click", () => {
  wikiState.planA = null;
  updateGearCalc();
});
if ($("btnSim1")) $("btnSim1").addEventListener("click", () => runSim(1));
if ($("btnSim10")) $("btnSim10").addEventListener("click", () => runSim(10));
if ($("btnSimReset")) $("btnSimReset").addEventListener("click", () => {
  wikiState.sim = { total: 0, pity: 0, pity4: 0, fiveUp: 0, fiveOff: 0, fiveSum: 0, guaranteed: false };
  updateSimHeaderUI();
  if ($("simCards")) $("simCards").innerHTML = "";
});
document.querySelectorAll("#simPoolTabs .gc-tab-btn").forEach((b) => {
  b.addEventListener("click", () => {
    simPoolType = b.dataset.spool === "anima" ? "anima" : "char";
    wikiState.sim = { total: 0, pity: 0, pity4: 0, fiveUp: 0, fiveOff: 0, fiveSum: 0, guaranteed: false };
    updateSimHeaderUI();
    if ($("simCards")) $("simCards").innerHTML = "";
  });
});

// Hook into renderAll so wiki modules initialize right after first /api/state
const _origRenderAll = renderAll;
renderAll = function () {
  _origRenderAll();
  initWikiModules();
};


/* =====================================================================
   v0.4 Bilingual i18n (zh-TW BWIKI terms / ja-JP) + Stage 1 Calculators
   ===================================================================== */
const I18N = {
  ja: {
    grp_gacha: "観測・ガチャ",
    nav_dashboard: "✦ 統計ダッシュボード",
    nav_history: "📜 観測履歴一覧",
    nav_ocr: "📷 OCR 自動採集",
    nav_sim: "🎲 観測シミュレーター",
    grp_dex: "図鑑",
    nav_dex: "📖 キャラ図鑑",
    grp_egg: "タマゴ",
    nav_egg: "🥚 タマゴと孵化計算",
    grp_explore: "探索",
    nav_map: "🗺️ 探索マップ",
    grp_team: "編成と相性",
    nav_team: "⚔️ 属性相性・編成カバー率",
    nav_gear: "🛡️ 装備ダメージ最適化",
    grp_kf: "キボファイト",
    nav_kf: "🐾 編成ビルダー・ルール",
    grp_calc: "ガチャと計算",
    nav_pity: "⭐ 天井・確率計算",
    nav_market: "📈 取引所の値上がり計算",
    grp_sys: "システム",
    nav_backup: "💾 JSON / UIGF 管理",
    btn_png: "🖼️ PNG 戦績長図",
    btn_export: "📤 UIGF JSON",
    btn_import: "📥 JSON 読込",
    egg_title: "🥚 タマゴ孵化時間・色違い確率計算",
    egg_grade: "タマゴ品質",
    egg_count: "孵化数（個）",
    egg_slots: "孵化スロット数",
    egg_speed: "ホーム加速バフ (%)",
    egg_shiny: "1個あたりの色違い確率 (%)",
    egg_res_one: "1個あたり所要時間",
    egg_res_total: "全完了までの合計時間",
    egg_res_shiny: "1体以上色違いが出る確率",
    map_title: "🗺️ 探索マップビューア（ホイール拡大・ドラッグ移動・ダブルクリックでピン設置）",
    map_load: "ローカル地図を読込",
    map_reset: "視点リセット",
    map_clear_pins: "ピン全消去",
    kf_title: "🐾 キボファイト 編成コストビルダー",
    kf_sub: "星冠杯向けのコスト予算・前衛/遠距離/支援のバランスを設計します。",
    pity_title: "⭐ ガチャ天井・確率計算機（80連天井／65連仮天井）",
    pity_cur: "現在の天井カウント (0–79)",
    pity_pulls: "手持ちチケット回数",
    pity_stones: "所持星石 (160/連で自動加算)",
    pity_guar: "現在のすり抜け状態",
    mkt_title: "📈 取引所の値上がり・手数料利益計算機",
  },
  zh: {
    grp_gacha: "觀測（抽卡）",
    nav_dashboard: "✦ 觀測儀表板",
    nav_history: "📜 觀測紀錄一覽",
    nav_ocr: "📷 OCR 自動採集",
    nav_sim: "🎲 觀測模擬器",
    grp_dex: "圖鑑",
    nav_dex: "📖 角色圖鑑",
    grp_egg: "奇波蛋",
    nav_egg: "🥚 奇波蛋孵化計算",
    grp_explore: "探索",
    nav_map: "🗺️ 探索大圖",
    grp_team: "編隊與元素克制",
    nav_team: "⚔️ 元素相剋・編隊覆蓋率",
    nav_gear: "🛡️ 裝備傷害最佳化",
    grp_kf: "奇波對決",
    nav_kf: "🐾 奇波編隊建構器",
    grp_calc: "計算工具",
    nav_pity: "⭐ 觀測保底機率計算",
    nav_market: "📈 交易所漲幅利潤計算",
    grp_sys: "系統",
    nav_backup: "💾 JSON / UIGF 備份",
    btn_png: "🖼️ 下載 PNG 戰績長圖",
    btn_export: "📤 匯出 UIGF JSON",
    btn_import: "📥 匯入 JSON",
    egg_title: "🥚 奇波蛋孵化時間與異色（閃光）機率計算器",
    egg_grade: "奇波蛋品質",
    egg_count: "孵化數量（顆）",
    egg_slots: "家園孵化巢數量",
    egg_speed: "家園加速加成 (%)",
    egg_shiny: "單顆閃光／異色機率 (%)",
    egg_res_one: "單顆孵化耗時",
    egg_res_total: "全部孵完總耗時",
    egg_res_shiny: "至少孵出 1 隻閃光機率",
    map_title: "🗺️ 探索大圖檢視器（滾輪縮放・拖曳移動・雙擊放置採蛋／刷閃標記）",
    map_load: "載入本機高清大圖",
    map_reset: "重設視角",
    map_clear_pins: "清除標記",
    kf_title: "🐾 奇波對決（星冠盃）編隊 Cost 建構器",
    kf_sub: "規劃出戰奇波的 Cost 預算、前排承傷／輸出／輔助定位平衡。",
    pity_title: "⭐ 觀測保底與星石機率計算器（80 抽大保底／65 抽軟保底）",
    pity_cur: "目前墊抽數 (0–79)",
    pity_pulls: "手邊抽卡券次數",
    pity_stones: "現有星石 (160/抽 自動計入)",
    pity_guar: "目前保底狀態",
    mkt_title: "📈 交易所漲幅與手續費淨利計算器",
  },
};

let currentLang = localStorage.getItem("ap_gacha_lang") || "zh";

function charDisplayName(c) {
  if (!c) return "";
  return currentLang === "zh" ? (c.name_zh || c.name) : c.name;
}

function elDisplayName(el) {
  if (!el) return "";
  return currentLang === "zh" ? (el.name_zh || el.name) : el.name;
}

function applyLang(lang) {
  currentLang = lang === "ja" ? "ja" : "zh";
  localStorage.setItem("ap_gacha_lang", currentLang);
  $("btnLangZh").classList.toggle("active", currentLang === "zh");
  $("btnLangJa").classList.toggle("active", currentLang === "ja");

  const dict = I18N[currentLang];
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const k = el.getAttribute("data-i18n");
    if (dict[k]) el.textContent = dict[k];
  });
  const activeNav = document.querySelector(".nav-btn.active");
  if (activeNav) $("pageTitleText").textContent = activeNav.textContent.replace(/^[^\s]+\s/, "");
  document.title = currentLang === "zh" ? "AzurPromilia Lab ✦ 藍色星原・旅謠 工具箱" : "AzurPromilia Lab ✦ アズールプロミリア ツール";

  if (state.data?.gamedata) {
    renderDexLocalized();
    renderTeamLocalized();
    renderMatrixLocalized();
  }
}

function renderDexLocalized() {
  const { characters } = getGameData();
  const q = $("dexSearch").value.trim().toLowerCase();
  const rFilter = $("dexRarity").value;
  const roleFilter = $("dexRole").value;
  const elFilter = $("dexElement").value;
  const em = elMap();

  const filtered = characters.filter((c) => {
    if (rFilter !== "all" && String(c.rarity) !== rFilter) return false;
    if (roleFilter !== "all" && c.role !== roleFilter) return false;
    if (elFilter !== "all" && c.main_el !== elFilter && c.sub_el !== elFilter) return false;
    if (
      q &&
      !c.name.toLowerCase().includes(q) &&
      !(c.name_zh || "").toLowerCase().includes(q) &&
      !c.reading.toLowerCase().includes(q)
    )
      return false;
    return true;
  });

  $("dexCount").textContent = `${filtered.length} / ${characters.length}`;
  $("charGrid").innerHTML = filtered
    .map((c) => {
      const mainE = em[c.main_el] || { color: "#818cf8", strong_against: [] };
      const advNames =
        (mainE.strong_against || [])
          .map((id) => elDisplayName(em[id]))
          .filter(Boolean)
          .join("・") || (currentLang === "zh" ? "無" : "なし");
      const subName = currentLang === "zh" ? c.name : c.reading;
      return `
        <div class="card char-card" style="--char-el-color:${mainE.color};cursor:pointer" onclick="openCharWikiModal('${c.id}')" role="button" tabindex="0">
          <div class="char-top">
            <img class="char-avatar av-${c.rarity}" src="${escapeHtml(c.avatar || `/static/avatars/${c.id}.png`)}" alt="${escapeHtml(charDisplayName(c))}" />
            <div style="min-width:0;flex:1">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px">
                <span class="rank-pill rank-${c.rarity}">★${c.rarity}</span>
                <span class="role-badge">${escapeHtml(currentLang === "zh" ? trData(c.role) : c.role)}</span>
              </div>
              <div style="font-size:16px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(charDisplayName(c))}</div>
              <div style="font-size:11px;color:var(--muted)">${escapeHtml(subName)}</div>
            </div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            <span class="el-badge" style="color:${mainE.color};border-color:${mainE.color}55">${elDisplayName(mainE)}</span>
            ${c.sub_el ? `<span class="el-badge" style="color:${em[c.sub_el].color};border-color:${em[c.sub_el].color}55">${elDisplayName(em[c.sub_el])}</span>` : ""}
          </div>
          <div style="font-size:11.5px;color:var(--muted)">${currentLang === "zh" ? "克制元素" : "有利属性"}: <strong style="color:#6ee7b7">${advNames}</strong></div>
          <div style="display:flex;gap:6px;margin-top:auto">
            <button type="button" class="btn btn-sm" style="flex:1" onclick="event.stopPropagation(); addCharToTeam('${c.id}')">${currentLang === "zh" ? "＋ 加入編隊" : "＋ 編成へ"}</button>
            <button type="button" class="btn btn-sm" onclick="event.stopPropagation(); openGearForChar('${c.id}')">${currentLang === "zh" ? "🛡️ 算傷" : "🛡️ 計算"}</button>
          </div>
        </div>`;
    })
    .join("");
}

function renderTeamLocalized() {
  renderTeam();
}

function renderMatrixLocalized() {
  const { elements } = getGameData();
  const head = `<tr><th>${currentLang === "zh" ? "攻 \\ 敵" : "攻 \\ 敵"}</th>${elements.map((e) => `<th style="color:${e.color}">${elDisplayName(e)}</th>`).join("")}</tr>`;
  const body = elements
    .map((atk) => {
      const cells = elements
        .map((def) => {
          const m = elMultiplier(atk.id, def.id);
          const cls = m > 1.0 ? "m-adv" : m < 1.0 ? "m-dis" : "m-neu";
          const txt = m > 1.0 ? "1.25" : m < 1.0 ? "0.75" : "1.0";
          return `<td class="${cls}">${txt}</td>`;
        })
        .join("");
      return `<tr><th style="color:${atk.color}">${elDisplayName(atk)}</th>${cells}</tr>`;
    })
    .join("");
  $("matrixTable").innerHTML = `<thead>${head}</thead><tbody>${body}</tbody>`;
}

/* Egg Calculator */
function updateEggCalc() {
  if (!$("eggGrade")) return;
  const baseMin = parseFloat($("eggGrade").value) || 60;
  const count = Math.max(1, parseInt($("eggCount").value || "1", 10));
  const slots = Math.max(1, parseInt($("eggSlots").value || "1", 10));
  const speed = Math.max(0, parseFloat($("eggSpeed").value || "0"));
  const shinyP = Math.max(0, Math.min(100, parseFloat($("eggShinyRate").value || "1.5"))) / 100;

  const oneMin = baseMin / (1 + speed / 100);
  const batches = Math.ceil(count / slots);
  const totalMin = oneMin * batches;
  const atLeastOne = (1 - Math.pow(1 - shinyP, count)) * 100;

  const fmtTime = (m) => (m >= 60 ? `${Math.floor(m / 60)}h ${Math.round(m % 60)}m` : `${Math.round(m)}m`);
  $("eggOutOne").textContent = fmtTime(oneMin);
  $("eggOutTotal").textContent = fmtTime(totalMin);
  $("eggOutShiny").textContent = `${atLeastOne.toFixed(2)}%`;
}

/* 1:1 Gacha Probability & Pity Calculator (azupuro.com/gacha/)
 *   - Character: base 0.8%, 71-80 +2%/pull (80th = 20.8%), 81-89 +8%/pull, 90th = 100%
 *   - Anima:     base 1.2%, 61-70 +2%/pull (70th = 21.2%), 71-79 +8%/pull, 80th = 100%
 */
var gcPoolType = "anima"; // "char" | "anima"

function gcSinglePullRate(poolType, pullNum) {
  if (poolType === "char") {
    if (pullNum >= 90) return 1.0;
    if (pullNum <= 70) return 0.008;
    if (pullNum <= 80) return Math.min(1.0, 0.008 + (pullNum - 70) * 0.02);
    return Math.min(1.0, 0.208 + (pullNum - 80) * 0.08);
  }
  if (pullNum >= 80) return 1.0;
  if (pullNum <= 60) return 0.012;
  if (pullNum <= 70) return Math.min(1.0, 0.012 + (pullNum - 60) * 0.02);
  return Math.min(1.0, 0.212 + (pullNum - 70) * 0.08);
}

function gcAtLeastOneProb(poolType, startPity, pulls) {
  const ceiling = poolType === "char" ? 90 : 80;
  const remain = Math.max(0, ceiling - startPity);
  if (pulls <= 0) return 0;
  if (pulls >= remain) return 1.0;
  let miss = 1.0;
  for (let i = 1; i <= pulls; i++) {
    miss *= 1 - gcSinglePullRate(poolType, startPity + i);
  }
  return Math.max(0, Math.min(1, 1 - miss));
}

function gcExpectedRemain(poolType, startPity) {
  const ceiling = poolType === "char" ? 90 : 80;
  let surv = 1.0;
  let exp = 0.0;
  for (let n = startPity + 1; n <= ceiling; n++) {
    exp += surv;
    surv *= 1 - gcSinglePullRate(poolType, n);
  }
  return exp;
}

function updatePityCalc() {
  const curInput = $("pcCurPity");
  const pullsInput = $("pcPulls");
  if (!curInput || !pullsInput) return;

  const isZh = currentLang === "zh";
  const ceiling = gcPoolType === "char" ? 90 : 80;
  curInput.max = String(ceiling - 1);

  let startPity = parseInt(curInput.value || "0", 10);
  if (isNaN(startPity) || startPity < 0) startPity = 0;
  if (startPity >= ceiling) {
    startPity = ceiling - 1;
    curInput.value = String(startPity);
  }

  let pulls = parseInt(pullsInput.value || "0", 10);
  if (isNaN(pulls) || pulls < 0) pulls = 0;

  // Localized labels
  if ($("gcTitle")) $("gcTitle").textContent = isZh ? "⭐ 觀測機率・保底天井計算機" : "⭐ ガチャ確率・天井計算機";
  if ($("gcSub"))
    $("gcSub").textContent = isZh
      ? "輸入目前未出 ★5 的已抽次數與接下來要抽的次數，即可算出出 ★5 機率與距離天井的剩餘抽數。★5 基礎機率為角色 0.8%、靈子 1.2%，天井分別為 90 抽與 80 抽。"
      : "★5が出ていない回数と、これから引く回数を入れると、★5が出る確率と天井までの残りがわかります。★5の確率はキャラが0.8%、アニマが1.2%で、天井は90回と80回です。";
  if ($("gcGemNote"))
    $("gcGemNote").textContent = isZh
      ? "觀測 1 次需消耗 160 個秘虹晶（1 個星虹可兌換 1 個秘虹晶）。"
      : "ガチャは秘虹晶160個で1回です。星虹は1個を秘虹晶1個に換えられます。";
  if ($("gcPoolLbl")) $("gcPoolLbl").textContent = isZh ? "選擇卡池" : "引くガチャ";
  if ($("gcTabChar")) {
    $("gcTabChar").textContent = isZh ? "角色" : "キャラ";
    $("gcTabChar").classList.toggle("active", gcPoolType === "char");
  }
  if ($("gcTabAnima")) {
    $("gcTabAnima").textContent = isZh ? "靈子" : "アニマ";
    $("gcTabAnima").classList.toggle("active", gcPoolType === "anima");
  }
  if ($("gcPoolHint")) {
    $("gcPoolHint").textContent =
      gcPoolType === "char"
        ? isZh
          ? "以星弦觀測（角色卡池・0.8%／90 抽天井）的機率計算。"
          : "星弦の観測（キャラガチャ・0.8%／90回天井）の確率で計算します。"
        : isZh
        ? "以絆心觀測・恆序觀測（靈子卡池・1.2%／80 抽天井）的機率計算。"
        : "絆心の観測・恒序観測（アニマ・1.2%／80回天井）の確率で計算します。";
  }
  if ($("gcCurLbl")) $("gcCurLbl").textContent = isZh ? "★5 未出次數" : "★5が出ていない回数";
  if ($("gcCurHint")) $("gcCurHint").textContent = isZh ? "自上次獲得 ★5 後累計已抽次數。" : "最後に★5が出てから引いた回数です。";
  if ($("gcPullsLbl")) $("gcPullsLbl").textContent = isZh ? "接下來要抽的次數" : "これから引く回数";
  if ($("gcPullsHint")) $("gcPullsHint").textContent = isZh ? "輸入預計投入的抽數（1 抽 = 160 秘虹晶）。" : "これから引く予定の回数を入れてください。";
  if ($("gcUnit1")) $("gcUnit1").textContent = isZh ? "回" : "回";
  if ($("gcUnit2")) $("gcUnit2").textContent = isZh ? "回" : "回";
  if ($("gcTableTitle")) $("gcTableTitle").textContent = isZh ? "依抽數別的機率" : "引く回数ごとの確率";
  if ($("gcThPulls")) $("gcThPulls").textContent = isZh ? "接下來抽數" : "これから引く回数";
  if ($("gcThProb")) $("gcThProb").textContent = isZh ? "出 ★5 機率" : "★5が出る確率";
  if ($("gcThGems")) $("gcThGems").textContent = isZh ? "秘虹晶" : "秘虹晶";

  // Main result banner
  const remain = Math.max(0, ceiling - startPity);
  const prob = gcAtLeastOneProb(gcPoolType, startPity, pulls);
  const expRemain = gcExpectedRemain(gcPoolType, startPity);
  const ceilingGems = (remain * 160).toLocaleString("ja-JP");
  const isGuar = pulls >= remain && remain > 0;

  if ($("gcMainPct")) {
    $("gcMainPct").textContent = isGuar ? (isZh ? "確定 (100%)" : "確定") : `${(prob * 100).toFixed(2)}%`;
    $("gcMainPct").classList.toggle("is-guar", isGuar);
  }
  if ($("gcMainDesc")) {
    $("gcMainDesc").textContent = isZh
      ? `抽 ${pulls} 回至少出 1 隻 ★5 的機率`
      : `${pulls}回引いて★5が1回以上出る確率`;
  }
  if ($("gcRemainLine")) {
    $("gcRemainLine").textContent = isZh
      ? `距離天井還剩 ${remain} 回。平均來說，再抽 ${expRemain.toFixed(1)} 回會出 ★5。`
      : `天井まであと${remain}回です。平均すると、あと${expRemain.toFixed(1)}回で★5が出ます。`;
  }
  if ($("gcGemLine")) {
    $("gcGemLine").textContent = isZh
      ? `抽到天井所需的秘虹晶為 ${ceilingGems} 個。`
      : `天井まで引くのに要る秘虹晶は${ceilingGems}個です。`;
  }

  // Step table (every 10 pulls up to remaining ceiling, plus exact remaining ceiling if not multiple of 10)
  const stepTbody = $("gcStepTbody");
  if (stepTbody) {
    const steps = [];
    for (let s = 10; s <= remain; s += 10) steps.push(s);
    if (remain > 0 && (steps.length === 0 || steps[steps.length - 1] !== remain)) {
      steps.push(remain);
    }
    stepTbody.innerHTML = steps
      .map((s) => {
        const p = gcAtLeastOneProb(gcPoolType, startPity, s);
        const guar = s >= remain;
        const gems = (s * 160).toLocaleString("ja-JP");
        return `
          <tr>
            <td>${s}${isZh ? "回" : "回"}</td>
            <td class="${guar ? "gc-cell-guar" : ""}">${guar ? (isZh ? "確定" : "確定") : `${(p * 100).toFixed(2)}%`}</td>
            <td>${gems}${isZh ? "個" : "個"}</td>
          </tr>`;
      })
      .join("");
  }

  // How It Works section
  if ($("gcHowTitle")) $("gcHowTitle").textContent = isZh ? "這個計算機的運作方式" : "この計算機が何をしているか";
  if ($("gcHowDesc"))
    $("gcHowDesc").textContent = isZh
      ? "單抽 ★5 的基礎機率為：角色 0.8%、靈子 1.2%。當連續未出 ★5 達到門檻後，機率會逐抽遞增；本計算機將每一抽的機率逐次代入累乘，算出至少出 1 隻 ★5 的累計機率。"
      : "1回ごとの★5の確率は、キャラが0.8%、アニマが1.2%です。★5が出ないまま回数が増えると、途中から確率が上がります。この計算機は、その上がり方を1回ずつ入れて、1回以上★5が出る確率を出しています。";
  if ($("gcRuleThPity")) $("gcRuleThPity").textContent = isZh ? "★5 未出次數" : "★5が出ていない回数";
  if ($("gcRuleThChar")) $("gcRuleThChar").textContent = isZh ? "角色" : "キャラ";
  if ($("gcRuleThAnima")) $("gcRuleThAnima").textContent = isZh ? "靈子" : "アニマ";
  if ($("gcHowFoot"))
    $("gcHowFoot").textContent = isZh
      ? "從 0 抽開始計算時，出 ★5 的平均抽數約為角色 58.3 回（中位數 73 回、滿命 7 體平均 407.8 回）、靈子 46.7 回；恆常觀測初回累計 50 抽可自選 1 位常駐 ★5 角色。此為期望值參考，也可能 10 抽內就出貨或抽到保底才出。"
      : "0回から引き始めたとき、★5が出るまでの平均はキャラが約58.3回（中央値73回・完凸7体平均407.8回）、アニマが約46.7回です。恒常観測では初回累計50連で好きな恒常★5を1体選択できます。";

  const ruleTbody = $("gcRuleTbody");
  if (ruleTbody) {
    const rows = isZh
      ? [
          ["1～60 回", "0.8%", "1.2%", false, false],
          ["61～70 回", "0.8%", "每抽 +2%", false, false],
          ["71～79 回", "每抽 +2%", "每抽 +8%", false, false],
          ["80 回", "20.8%", "確定", false, true],
          ["81～89 回", "每抽 +8%", "—", false, false],
          ["90 回", "確定", "—", true, false],
        ]
      : [
          ["1〜60回目", "0.8%", "1.2%", false, false],
          ["61〜70回目", "0.8%", "1回ごとに+2%", false, false],
          ["71〜79回目", "1回ごとに+2%", "1回ごとに+8%", false, false],
          ["80回目", "20.8%", "確定", false, true],
          ["81〜89回目", "1回ごとに+8%", "—", false, false],
          ["90回目", "確定", "—", true, false],
        ];
    ruleTbody.innerHTML = rows
      .map(
        ([range, cVal, aVal, cGuar, aGuar]) => `
        <tr>
          <td>${range}</td>
          <td class="${cGuar ? "gc-cell-guar" : ""}">${cVal}</td>
          <td class="${aGuar ? "gc-cell-guar" : ""}">${aVal}</td>
        </tr>`
      )
      .join("");
  }
  if (typeof updateForgeCalc === "function") updateForgeCalc();
}

/* Equipment Forging Quality Probability Calculator (ProjectALE / KR Official 12/17 Verified) */
function updateForgeCalc() {
  const inp = $("fgScoreInput");
  const grid = $("fgResultGrid");
  if (!inp || !grid) return;
  const isZh = typeof currentLang !== "undefined" ? currentLang === "zh" : true;
  const s = Math.max(0, Math.min(100, Math.round(Number(inp.value) || 0)));

  if ($("fgTitle")) $("fgTitle").textContent = isZh ? "裝備鍛造品質機率計算器（裝備配方・5 階品質）" : "装備鍛造クオリティ確率計算機（織物のレシピ・5グレード）";
  if ($("fgSub")) $("fgSub").textContent = isZh
    ? "依韓國官方 12/17 機率開示與 ProjectALE 驗證公式，輸入農園配置奇波的「鍛造適性分數（0–100）」，即時試算 5 階裝備各品質排出率與傳說期望鍛造次數。"
    : "韓国NEXON公式12/17確率開示およびProjectALE検証式に基づき、配置キボの「鍛造適性スコア（0〜100）」から5グレード装備の品質確率とレジェンド期待制作回数を算出します。";
  if ($("fgScoreLbl")) $("fgScoreLbl").textContent = isZh ? "奇波鍛造適性分數" : "キボ鍛造適性スコア";
  if ($("fgBtn0")) $("fgBtn0").textContent = isZh ? "未配置 (0)" : "未配置 (0)";
  if ($("fgBtn80")) $("fgBtn80").textContent = isZh ? "80（轉折點）" : "80（変曲点）";
  if ($("fgBtn88")) $("fgBtn88").textContent = isZh ? "88（現行上限）" : "88（現行最大）";
  if ($("fgTipNote")) {
    $("fgTipNote").innerHTML = isZh
      ? "💡 <strong>80 分轉折點</strong>：鍛造分數達 80 時，普通品質權重觸底固定為 1，傳說機率由未配置 2.50%（期望 40.0 次）躍升至 9.54%（期望 10.5 次）；80→88 分僅微增 +0.44pt。建議於 <strong>世界等級 WL4 以上</strong>再集中嚴選高適性奇波（80+ 出現率較 WL3 高約 43 倍）。"
      : "💡 <strong>80点の壁（変曲点）</strong>：スコア80でノーマル枠の重みが下限1に到達し、レジェンド率は未配置2.50%（期待40.0回）から9.54%（期待10.5回）へ上昇します（80→88点は+0.44ptのみ）。高適性キボ厳選は <strong>世界ランク WL4以上</strong> が圧倒的に効率的です（80点以上の出現率がWL3比で約43倍）。";
  }

  // Official weights: s=0 -> [250, 325, 300, 100, 25]; s=1..100 -> [max(1, 240-3s), 335+s, 311+s, 99+s, 24+s]
  const w = s === 0
    ? [250, 325, 300, 100, 25]
    : [Math.max(1, 240 - 3 * s), 335 + s, 311 + s, 99 + s, 24 + s];
  const total = w.reduce((a, b) => a + b, 0);
  const probs = w.map((x) => (x / total) * 100);
  const expLeg = total / w[4];

  const items = [
    { label: isZh ? "傳說 (Legend)" : "レジェンド", val: `${probs[4].toFixed(2)}%`, sub: isZh ? `期望約 ${expLeg.toFixed(1)} 次` : `期待 約${expLeg.toFixed(1)}回`, color: "#fbbf24", bg: "rgba(251,191,36,0.12)", bd: "rgba(251,191,36,0.38)" },
    { label: isZh ? "史詩 (Epic)" : "エピック", val: `${probs[3].toFixed(2)}%`, sub: isZh ? `權重 ${w[3]}` : `重み ${w[3]}`, color: "#c084fc", bg: "rgba(192,132,252,0.10)", bd: "rgba(192,132,252,0.30)" },
    { label: isZh ? "稀有 (Rare)" : "レア", val: `${probs[2].toFixed(2)}%`, sub: isZh ? `權重 ${w[2]}` : `重み ${w[2]}`, color: "#60a5fa", bg: "rgba(96,165,250,0.10)", bd: "rgba(96,165,250,0.28)" },
    { label: isZh ? "精良 (Uncommon)" : "アンコモン", val: `${probs[1].toFixed(2)}%`, sub: isZh ? `權重 ${w[1]}` : `重み ${w[1]}`, color: "#34d399", bg: "rgba(52,211,153,0.10)", bd: "rgba(52,211,153,0.28)" },
    { label: isZh ? "普通 (Normal)" : "ノーマル", val: `${probs[0].toFixed(2)}%`, sub: isZh ? `權重 ${w[0]}` : `重み ${w[0]}`, color: "#94a3b8", bg: "rgba(148,163,184,0.08)", bd: "rgba(148,163,184,0.24)" },
  ];
  grid.innerHTML = items.map((it) => `
    <div style="padding:10px 12px;border-radius:10px;background:${it.bg};border:1px solid ${it.bd};display:flex;flex-direction:column;gap:3px">
      <div style="font-size:11.5px;font-weight:700;color:${it.color}">${it.label}</div>
      <div style="font-size:20px;font-weight:900;color:${it.color};font-variant-numeric:tabular-nums">${it.val}</div>
      <div style="font-size:11px;color:var(--muted)">${it.sub}</div>
    </div>`).join("");

  document.querySelectorAll("#fgPresets button[data-fgscore]").forEach((btn) => {
    const active = Number(btn.dataset.fgscore) === s;
    btn.classList.toggle("btn-primary", active);
  });
}

/* Legacy stub kept as no-op; replaced by 1:1 azupuro.com Market Surge Planner below */
function updateMarketCalc() {
  if (typeof renderMarketPlanner === "function") renderMarketPlanner();
}

/* Kibo Fight Cost Builder */
const kfUnits = [
  { name: "前排坦奇波（例）", role: "前排承傷", cost: 4 },
  { name: "主力輸出奇波（例）", role: "爆發輸出", cost: 5 },
  { name: "支援治療奇波（例）", role: "輔助支援", cost: 3 },
];

function renderKf() {
  const maxC = Math.max(1, parseInt($("kfMaxCost").value || "15", 10));
  const used = kfUnits.reduce((a, b) => a + b.cost, 0);
  const rem = maxC - used;
  $("kfUsedCost").textContent = `${used} / ${maxC}`;
  $("kfRemCost").textContent = String(rem);
  $("kfRemCost").style.color = rem < 0 ? "#fb7185" : "#34d399";
  $("kfCount").textContent = `${kfUnits.length}`;
  $("kfList").innerHTML = kfUnits
    .map(
      (u, idx) => `
      <div class="card" style="padding:10px 14px;display:flex;align-items:center;gap:10px">
        <span class="role-badge">${escapeHtml(u.role)}</span>
        <strong style="flex:1;font-size:13.5px">${escapeHtml(u.name)}</strong>
        <span class="rank-pill rank-5">Cost ${u.cost}</span>
        <button class="btn btn-sm btn-danger" onclick="removeKf(${idx})">✕</button>
      </div>`
    )
    .join("");
}

window.removeKf = (idx) => {
  kfUnits.splice(idx, 1);
  if ($("kfMaxCost")) renderKf();
};

/* Interactive Local Map Viewer */
const mapView = { scale: 0.25, x: 0, y: 0, drag: false, sx: 0, sy: 0, pins: [] };

function applyMapTransform() {
  const stage = $("mapStage");
  if (stage) {
    stage.style.transform = `translate(${mapView.x}px, ${mapView.y}px) scale(${mapView.scale})`;
    const inv = Math.max(0.75, Math.min(4.0, 1 / Math.max(0.15, mapView.scale)));
    stage.style.setProperty("--map-inv-scale", inv.toFixed(3));
  }
  if ($("mapZoomBadge")) {
    $("mapZoomBadge").textContent = `${Math.round(mapView.scale * 100)}%`;
  }
}

function renderMapPins() {
  const isZh = currentLang === "zh";
  $("mapPinsLayer").innerHTML = mapView.pins
    .map((p, idx) => `<div class="map-pin" style="left:${p.x}px;top:${p.y}px" title="${escapeHtml(p.label)} (${isZh ? "點一下刪除" : "クリックで削除"})" onclick="removeMapPin(${idx})"></div>`)
    .join("");
}

window.removeMapPin = (idx) => {
  mapView.pins.splice(idx, 1);
  localStorage.setItem(`ap_pins_${$("mapSelect").value}`, JSON.stringify(mapView.pins));
  renderMapPins();
};

function loadSelectedMap() {
  const name = $("mapSelect").value;
  $("mapHint").style.display = "block";
  $("mapHint").textContent = currentLang === "zh" ? "正在載入本機高清大圖…" : "ローカル高解像度マップを読み込み中…";
  const img = $("mapImg");
  img.onload = () => {
    $("mapHint").style.display = "none";
    img.style.display = "block";
    const vp = $("mapViewport");
    mapView.scale = Math.min(vp.clientWidth / img.naturalWidth, vp.clientHeight / img.naturalHeight);
    mapView.x = (vp.clientWidth - img.naturalWidth * mapView.scale) / 2;
    mapView.y = (vp.clientHeight - img.naturalHeight * mapView.scale) / 2;
    mapView.pins = JSON.parse(localStorage.getItem(`ap_pins_${name}`) || "[]");
    applyMapTransform();
    renderMapPins();
    toast(currentLang === "zh" ? "高清大圖載入完成✦" : "マップの読み込みが完了しました✦");
  };
  img.onerror = () => {
    img.style.display = "none";
    $("mapHint").textContent = currentLang === "zh"
      ? "找不到本機大圖，請點擊左側「⬇️ 下載」取得離線地圖✦"
      : "ローカルマップが見つかりません。左の「⬇️ ダウンロード」から取得してください✦";
  };
  img.src = `/api/map/image?name=${encodeURIComponent(name)}&t=${Date.now()}`;
}

/* Wire Stage 1 & i18n listeners */
$("btnLangZh").addEventListener("click", () => applyLang("zh"));
$("btnLangJa").addEventListener("click", () => applyLang("ja"));
["eggGrade", "eggCount", "eggSlots", "eggSpeed", "eggShinyRate"].forEach((id) => {
  if ($(id)) {
    $(id).addEventListener("input", updateEggCalc);
    $(id).addEventListener("change", updateEggCalc);
  }
});
["pcCurPity", "pcPulls"].forEach((id) => {
  if ($(id)) {
    $(id).addEventListener("input", updatePityCalc);
    $(id).addEventListener("change", updatePityCalc);
  }
});
document.querySelectorAll("#gcPoolTabs .gc-tab-btn").forEach((b) => {
  b.addEventListener("click", () => {
    gcPoolType = b.dataset.gpool === "char" ? "char" : "anima";
    updatePityCalc();
  });
});
if ($("fgScoreInput")) {
  $("fgScoreInput").addEventListener("input", updateForgeCalc);
  $("fgScoreInput").addEventListener("change", updateForgeCalc);
}
document.querySelectorAll("#fgPresets button[data-fgscore]").forEach((btn) => {
  btn.addEventListener("click", () => {
    if ($("fgScoreInput")) $("fgScoreInput").value = btn.dataset.fgscore;
    updateForgeCalc();
  });
});
["mkBuy", "mkSell", "mkQty", "mkTax"].forEach((id) => {
  if ($(id)) $(id).addEventListener("input", updateMarketCalc);
});
if ($("kfMaxCost")) $("kfMaxCost").addEventListener("input", renderKf);
if ($("btnKfAdd")) $("btnKfAdd").addEventListener("click", () => {
  const name = prompt("輸入奇波名稱");
  if (!name) return;
  const role = prompt("輸入定位（前排承傷 / 爆發輸出 / 遠程輸出 / 輔助支援）", "爆發輸出") || "輸出";
  const cost = Math.max(1, parseInt(prompt("輸入 Cost（1–10）", "4") || "4", 10));
  kfUnits.push({ name, role, cost });
  if ($("kfMaxCost")) renderKf();
});

$("btnMapLoad").addEventListener("click", () => loadSelectedMap());
$("btnMapReset").addEventListener("click", () => loadSelectedMap());
if ($("mapSelect")) $("mapSelect").addEventListener("change", () => loadSelectedMap());
$("btnMapClearPins").addEventListener("click", () => {
  mapView.pins = [];
  localStorage.setItem(`ap_pins_${$("mapSelect").value}`, "[]");
  renderMapPins();
});
$("mapViewport").addEventListener("wheel", (e) => {
  e.preventDefault();
  const factor = e.deltaY < 0 ? 1.15 : 0.87;
  mapView.scale = Math.max(0.08, Math.min(3.0, mapView.scale * factor));
  applyMapTransform();
});
$("mapViewport").addEventListener("mousedown", (e) => {
  mapView.drag = true;
  mapView.sx = e.clientX - mapView.x;
  mapView.sy = e.clientY - mapView.y;
});
window.addEventListener("mousemove", (e) => {
  if (!mapView.drag) return;
  mapView.x = e.clientX - mapView.sx;
  mapView.y = e.clientY - mapView.sy;
  applyMapTransform();
});
window.addEventListener("mouseup", () => { mapView.drag = false; });
$("mapViewport").addEventListener("dblclick", async (e) => {
  const rect = $("mapViewport").getBoundingClientRect();
  const mx = (e.clientX - rect.left - mapView.x) / mapView.scale;
  const my = (e.clientY - rect.top - mapView.y) / mapView.scale;
  const isZh = typeof currentLang !== "undefined" ? currentLang === "zh" : true;
  const res = await openFormModal({
    title: isZh ? "📍 新增自訂地圖標記" : "📍 カスタムピンを追加",
    fields: [
      {
        name: "label",
        label: isZh ? "標記名稱" : "ピン名",
        value: isZh ? "奇波蛋" : "タマゴ",
        placeholder: isZh ? "例如：奇波蛋 / 刷閃點 / 寶箱" : "例：タマゴ / 色違いスポット",
        required: true,
      },
    ],
    okText: isZh ? "放置標記" : "ピンを設置",
  });
  if (!res) return;
  mapView.pins.push({ x: Math.round(mx), y: Math.round(my), label: res.label });
  localStorage.setItem(`ap_pins_${$("mapSelect").value}`, JSON.stringify(mapView.pins));
  renderMapPins();
});

// Override renderDex so filter events keep current language
renderDex = renderDexLocalized;
renderMatrix = renderMatrixLocalized;

updateEggCalc();
updatePityCalc();
updateMarketCalc();
if ($("kfMaxCost")) renderKf();
applyLang(currentLang);


/* =====================================================================
   v0.4.1 Custom Avatar Dropdown Picker for Team / Gear / Simulator
   ===================================================================== */
function buildAvatarPickerHtml({ pickerId, items, selectedId, allowEmpty, emptyLabel, onSelectFn }) {
  const sel = items.find((c) => c.id === selectedId);
  const em = elMap();
  const btnInner = sel
    ? `<img class="av-picker-thumb av-${sel.rarity}" src="/static/avatars/${sel.id}.png" alt="" />
       <span style="flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">★${sel.rarity} ${escapeHtml(charDisplayName(sel))} <span style="color:var(--muted);font-weight:500">(${sel.role})</span></span>
       <span style="color:var(--muted);font-size:11px">▾</span>`
    : `<span style="width:26px;height:26px;border-radius:7px;background:rgba(148,163,184,0.14);display:grid;place-items:center;font-size:12px;color:var(--muted)">＋</span>
       <span style="flex:1;color:var(--muted)">${escapeHtml(emptyLabel)}</span>
       <span style="color:var(--muted);font-size:11px">▾</span>`;

  const emptyOpt = allowEmpty
    ? `<button type="button" class="av-picker-item ${!selectedId ? "selected" : ""}" onclick="${onSelectFn}(''); closeAllPickers();">
         <span style="width:26px;height:26px;border-radius:7px;background:rgba(148,163,184,0.12);display:grid;place-items:center;font-size:11px;color:var(--muted)">—</span>
         <span>${escapeHtml(emptyLabel)}</span>
       </button>`
    : "";

  const optsHtml = items
    .map((c) => {
      const me = em[c.main_el];
      const col = me ? me.color : "#818cf8";
      return `
        <button type="button" class="av-picker-item ${c.id === selectedId ? "selected" : ""}" onclick="${onSelectFn}('${c.id}'); closeAllPickers();">
          <img class="av-picker-thumb av-${c.rarity}" src="/static/avatars/${c.id}.png" alt="" />
          <span style="flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">
            <span style="color:${c.rarity === 5 ? "var(--gold)" : "var(--purple)"};font-weight:700">★${c.rarity}</span>
            ${escapeHtml(charDisplayName(c))}
            <span style="color:var(--muted);font-size:11px">(${c.role})</span>
          </span>
          <span class="el-badge" style="color:${col};border-color:${col}55;font-size:10px;padding:1px 6px">${elDisplayName(me)}</span>
        </button>`;
    })
    .join("");

  return `
    <div class="av-picker" id="${pickerId}">
      <button type="button" class="av-picker-btn" onclick="toggleAvatarPicker('${pickerId}', event)">${btnInner}</button>
      <div class="av-picker-menu">${emptyOpt}${optsHtml}</div>
    </div>`;
}

window.closeAllPickers = () => {
  document.querySelectorAll(".av-picker.open").forEach((el) => el.classList.remove("open"));
};

window.toggleAvatarPicker = (id, ev) => {
  ev.stopPropagation();
  const target = $(id);
  const wasOpen = target.classList.contains("open");
  closeAllPickers();
  if (!wasOpen) target.classList.add("open");
};

document.addEventListener("click", () => closeAllPickers());

function renderExtraAvatarPickers() {
  const { characters } = getGameData();
  if (!characters.length) return;
  const fives = characters.filter((c) => c.rarity === 5);

  if ($("simUpSelect") && $("simUpPickerWrap")) {
    const curSim = $("simUpSelect").value || fives[0]?.id;
    $("simUpPickerWrap").innerHTML = buildAvatarPickerHtml({
      pickerId: "picker-sim-up",
      items: fives,
      selectedId: curSim,
      allowEmpty: false,
      emptyLabel: "PU キャラ",
      onSelectFn: "selectSimUpChar",
    });
  }

  if ($("gearCharSelect") && $("gearCharPickerWrap")) {
    const curGear = $("gearCharSelect").value || characters[0]?.id;
    $("gearCharPickerWrap").innerHTML = buildAvatarPickerHtml({
      pickerId: "picker-gear-char",
      items: characters,
      selectedId: curGear,
      allowEmpty: false,
      emptyLabel: "キャラ選択",
      onSelectFn: "selectGearChar",
    });
  }
}

window.selectSimUpChar = (id) => {
  $("simUpSelect").value = id;
  renderExtraAvatarPickers();
};

window.selectGearChar = (id) => {
  $("gearCharSelect").value = id;
  applyGearChar(id);
  renderExtraAvatarPickers();
};

const _origRenderTeam = renderTeam;
renderTeam = function () {
  const { characters } = getGameData();
  const cmap = Object.fromEntries(characters.map((c) => [c.id, c]));
  const em = elMap();

  $("teamSlots").innerHTML = wikiState.team
    .map((cid, idx) => {
      const c = cmap[cid];
      const pickerHtml = buildAvatarPickerHtml({
        pickerId: `picker-team-${idx}`,
        items: characters,
        selectedId: cid || "",
        allowEmpty: true,
        emptyLabel: currentLang === "zh" ? "（空位）" : "（空きスロット）",
        onSelectFn: `setTeamSlot_${idx}`,
      });
      window[`setTeamSlot_${idx}`] = (val) => window.setTeamSlot(idx, val);
      return `
        <div class="team-slot ${c ? "filled" : ""}">
          <div style="font-size:11.5px;color:var(--muted)">${currentLang === "zh" ? `編隊位置 ${idx + 1}` : `スロット ${idx + 1}`}</div>
          ${pickerHtml}
          <div style="display:flex;gap:10px;min-height:46px;align-items:center">
            ${
              c
                ? `<img class="team-avatar av-${c.rarity}" src="/static/avatars/${c.id}.png" alt="${escapeHtml(charDisplayName(c))}" />
                   <div style="display:flex;gap:6px;flex-wrap:wrap">
                     <span class="el-badge" style="color:${em[c.main_el].color};border-color:${em[c.main_el].color}55">${elDisplayName(em[c.main_el])}</span>
                     ${c.sub_el ? `<span class="el-badge" style="color:${em[c.sub_el].color};border-color:${em[c.sub_el].color}55">${elDisplayName(em[c.sub_el])}</span>` : ""}
                     <span class="role-badge">${c.role}</span>
                   </div>`
                : `<span style="font-size:11.5px;color:#64748b">${currentLang === "zh" ? "點擊上方選擇角色" : "キャラを選択してください"}</span>`
            }
          </div>
        </div>`;
    })
    .join("");

  const cov = teamCoverageFor(wikiState.team);
  const advCount = cov.filter((x) => x.el.id !== "none" && x.best > 1.0).length;
  $("covHeadline").textContent =
    currentLang === "zh"
      ? `弱點覆蓋率：${advCount} / 9 元素（${Math.round((advCount / 9) * 100)}%）`
      : `弱点カバー率：${advCount} / 9 属性（${Math.round((advCount / 9) * 100)}%）`;

  const emptyIdx = wikiState.team.indexOf(null);
  if (emptyIdx !== -1 && advCount < 9) {
    let bestChar = null;
    let bestGain = 0;
    for (const cand of characters) {
      if (wikiState.team.includes(cand.id)) continue;
      const trial = [...wikiState.team];
      trial[emptyIdx] = cand.id;
      const gain = teamCoverageFor(trial).filter((x) => x.el.id !== "none" && x.best > 1.0).length - advCount;
      if (gain > bestGain) {
        bestGain = gain;
        bestChar = cand;
      }
    }
    $("covRecommend").textContent = bestChar
      ? (currentLang === "zh"
          ? `推薦補位：${charDisplayName(bestChar)}（弱點覆蓋 +${bestGain} 元素）`
          : `おすすめ補完：${charDisplayName(bestChar)}（弱点カバー +${bestGain} 属性）`)
      : "";
  } else {
    $("covRecommend").textContent = advCount === 9 ? (currentLang === "zh" ? "✦ 已完全覆蓋全 9 種元素弱點！" : "✦ 全9属性の弱点を完全カバー中！") : "";
  }

  $("covGrid").innerHTML = cov
    .map(({ el, best }) => {
      const cls = best > 1.0 ? "cov-adv" : best < 1.0 ? "cov-dis" : "cov-neu";
      const label =
        best > 1.0
          ? (currentLang === "zh" ? "1.25× 克制" : "1.25× 有利")
          : best < 1.0
          ? (currentLang === "zh" ? "0.75× 被克" : "0.75× 不利")
          : (currentLang === "zh" ? "1.00× 等倍" : "1.00× 等倍");
      return `
        <div class="cov-cell ${cls}">
          <div style="font-size:13px;font-weight:700;color:${el.color}">${currentLang === "zh" ? "敵：" : "敵："}${elDisplayName(el)}</div>
          <div style="font-size:12px;margin-top:4px;font-weight:700">${label}</div>
        </div>`;
    })
    .join("");

  renderExtraAvatarPickers();
};

const _origApplyLang = applyLang;
applyLang = function (lang) {
  _origApplyLang(lang);
  if (state.data?.gamedata) {
    renderTeam();
  }
};


/* =====================================================================
   v0.5 Stage 2 & 3 Hot-Reloadable Wiki Pages (Kibo, Gear, Routes, Tier)
   ===================================================================== */
Object.assign(I18N.ja, {
  nav_kibodex: "🐾 キボ図鑑",
  nav_gearset: "🛡️ 装備セット図鑑",
  nav_eggroute: "📍 タマゴの取得ルート",
  nav_shinyroute: "✨ キボ厳選ルート",
  nav_kftier: "🏆 キボのティア",
  nav_kfteams: "📋 編成一覧・星冠杯ルール",
  nav_kfskills: "💥 技の威力表",
  nav_kfopp: "👥 対戦相手の編成",
  nav_guide: "📘 ガイド・アプリについて",
  grp_sys: "読みもの・システム",
  gearset_title: "🛡️ 装備セット図鑑（2セット／4セット効果）",
  eggroute_title: "📍 タマゴ高効率取得ルート",
  shinyroute_title: "✨ キボ厳選・色違い周回ルート",
  kftier_title: "🏆 キボファイト（星冠杯）ティア表",
  kfrules_title: "👑 星冠杯ルール・役割とコスト",
  kfteams_title: "📋 おすすめキボファイト編成一覧",
  kfskills_title: "💥 技の威力・クールタイム対照表",
  kfopp_title: "👥 対戦相手の編成と弱点対策",
  guide_title: "📘 AzurPromilia Lab ガイド・このアプリについて",
});

Object.assign(I18N.zh, {
  nav_kibodex: "🐾 奇波圖鑑",
  nav_gearset: "🛡️ 裝備套裝圖鑑",
  nav_eggroute: "📍 奇波蛋取得路線",
  nav_shinyroute: "✨ 奇波嚴選刷閃路線",
  nav_kftier: "🏆 奇波 Tier 榜",
  nav_kfteams: "📋 推薦編隊・星冠盃規則",
  nav_kfskills: "💥 技能威力表",
  nav_kfopp: "👥 對手陣容對策",
  nav_guide: "📘 攻略指南・關於本軟體",
  grp_sys: "指南與系統",
  gearset_title: "🛡️ 裝備套裝圖鑑（2 件／4 件套效果與獲取途徑）",
  eggroute_title: "📍 奇波蛋高效採集路線",
  shinyroute_title: "✨ 奇波嚴選・刷閃循環路線",
  kftier_title: "🏆 奇波對決（星冠盃）Tier 評級表",
  kfrules_title: "👑 星冠盃規則・定位與 Cost 說明",
  kfteams_title: "📋 推薦奇波對決編隊一覽",
  kfskills_title: "💥 奇波技能威力・冷卻時間對照表",
  kfopp_title: "👥 星冠盃對手陣容與弱點對策",
  guide_title: "📘 AzurPromilia Lab 攻略指南 & 關於本軟體",
});

function getWiki() {
  return state.data?.wiki || { kibos: [], gear_sets: [], skills: [], egg_routes: [], shiny_routes: [], kf_teams: [], kf_opponents: [] };
}

window.openWikiFolder = async () => {
  await api("/api/wiki/open-folder", { method: "POST" });
  toast(currentLang === "zh" ? "已開啟 data/wiki 資料夾✦" : "data/wiki フォルダを開きました✦");
};

window.reloadWikiDb = async () => {
  const w = await api("/api/wiki/reload", { method: "POST" });
  if (state.data) state.data.wiki = w;
  renderAllWikiPages();
  toast(currentLang === "zh" ? "已重新載入 data/wiki/database.json ✦" : "data/wiki/database.json を再読み込みしました✦");
};

window.jumpToMap = (mapId) => {
  $("mapSelect").value = mapId;
  document.querySelector('.nav-btn[data-view="map"]').click();
  loadSelectedMap();
};

function renderKiboDex() {
  const { kibos } = getWiki();
  const em = elMap();
  if ($("kiboElFilter").options.length <= 1) {
    $("kiboElFilter").innerHTML =
      `<option value="all">${currentLang === "zh" ? "全元素" : "全属性"}</option>` +
      getGameData().elements.map((e) => `<option value="${e.id}">${elDisplayName(e)}</option>`).join("");
  }
  const q = $("kiboSearch").value.trim().toLowerCase();
  const ef = $("kiboElFilter").value;
  const mf = $("kiboMountFilter").value;

  const list = kibos.filter((k) => {
    if (ef !== "all" && k.el !== ef) return false;
    if (mf !== "all" && k.mount !== mf) return false;
    if (q && !k.name_jp.toLowerCase().includes(q) && !k.name_zh.toLowerCase().includes(q)) return false;
    return true;
  });

  $("kiboGrid").innerHTML = list
    .map((k) => {
      const e = em[k.el] || { color: "#818cf8", name: k.el, name_zh: k.el };
      const title = currentLang === "zh" ? k.name_zh : k.name_jp;
      const sub = currentLang === "zh" ? k.name_jp : "";
      return `
        <div class="card char-card" style="--char-el-color:${e.color}">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <span class="rank-pill rank-${k.tier === "SS" ? 5 : k.tier === "S" ? 4 : 3}">Tier ${k.tier}</span>
            <span class="role-badge">Cost ${k.kf_cost}・${k.kf_role}</span>
          </div>
          <div>
            <div style="font-size:15.5px;font-weight:700">${escapeHtml(title)}</div>
            <div style="font-size:11px;color:var(--muted)">${escapeHtml(sub)}｜${k.stage}</div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            <span class="el-badge" style="color:${e.color};border-color:${e.color}55">${elDisplayName(e)}</span>
            <span class="role-badge">座騎: ${k.mount}</span>
          </div>
          <div style="font-size:11.5px;color:var(--muted);line-height:1.5">
            家園工種: <strong style="color:#cbd5e1">${k.work}</strong><br />
            推薦因子: <strong style="color:var(--gold)">${k.factors}</strong>
          </div>
        </div>`;
    })
    .join("");
}

function renderAllWikiPages() {
  const w = getWiki();
  const em = elMap();
  const isZh = currentLang === "zh";

  renderKiboDex();

  // Gear Sets
  $("gearSetGrid").innerHTML = (w.gear_sets || [])
    .map(
      (g) => `
      <div class="card" style="display:flex;flex-direction:column;gap:8px">
        <div style="display:flex;justify-content:space-between;align-items:center">
          <strong style="font-size:15.5px;color:var(--gold)">${escapeHtml(isZh ? g.name_zh : g.name_jp)}</strong>
          <span class="role-badge">${escapeHtml(g.role)}</span>
        </div>
        <div style="font-size:11.5px;color:var(--muted)">${isZh ? "獲取途徑" : "入手先"}：${escapeHtml(isZh ? g.source_zh : g.source_jp)}</div>
        <div style="font-size:12.5px"><strong>2 件套：</strong>${escapeHtml(isZh ? g.bonus2_zh : g.bonus2_jp)}</div>
        <div style="font-size:12.5px;color:#cbd5e1"><strong>4 件套：</strong>${escapeHtml(isZh ? g.bonus4_zh : g.bonus4_jp)}</div>
      </div>`
    )
    .join("");

  // Egg Routes
  if ($("eggRouteList")) $("eggRouteList").innerHTML = (w.egg_routes || [])
    .map(
      (r) => `
      <div class="card" style="display:flex;flex-direction:column;gap:8px">
        <div style="display:flex;justify-content:space-between;align-items:center">
          <strong style="font-size:15px;color:var(--accent)">${escapeHtml(isZh ? r.title_zh : r.title_jp)}</strong>
          <span class="rank-pill rank-4">${r.eggs} / ~${r.est_min}m</span>
        </div>
        <div style="font-size:12.5px;color:#cbd5e1;line-height:1.6">${escapeHtml(isZh ? r.steps_zh : r.steps_jp)}</div>
        <div><button class="btn btn-sm btn-primary" onclick="jumpToMap('${r.map}')">🗺️ ${isZh ? "在探索大圖查看" : "マップで開く"}</button></div>
      </div>`
    )
    .join("");

  // Shiny Routes
  if ($("shinyRouteList")) $("shinyRouteList").innerHTML = (w.shiny_routes || [])
    .map(
      (r) => `
      <div class="card" style="display:flex;flex-direction:column;gap:8px">
        <strong style="font-size:15px;color:var(--gold)">${escapeHtml(isZh ? r.title_zh : r.title_jp)}</strong>
        <div style="font-size:12px;color:var(--muted)">${isZh ? "主要目標" : "主な対象"}：${escapeHtml(r.target)}</div>
        <div style="font-size:12.5px;color:#cbd5e1;line-height:1.6">${escapeHtml(isZh ? r.tips_zh : r.tips_jp)}</div>
        <div><button class="btn btn-sm btn-primary" onclick="jumpToMap('${r.map}')">🗺️ ${isZh ? "開啟對應地圖" : "マップで開く"}</button></div>
      </div>`
    )
    .join("");

  // Kibo Tier Board
  $("kfTierBoard").innerHTML = ["SS", "S", "A"]
    .map((tier) => {
      const items = (w.kibos || []).filter((k) => k.tier === tier);
      const col = tier === "SS" ? "#fbbf24" : tier === "S" ? "#c084fc" : "#60a5fa";
      return `
        <div style="display:grid;grid-template-columns:76px 1fr;gap:12px;align-items:center;background:rgba(7,10,18,0.65);border:1px solid var(--border);border-radius:12px;padding:12px">
          <div style="font-size:22px;font-weight:900;text-align:center;color:${col}">${tier}</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            ${items
              .map((k) => {
                const e = em[k.el] || { color: "#818cf8" };
                return `<span class="el-badge" style="color:${e.color};border-color:${e.color}66;padding:5px 10px;font-size:12.5px">${escapeHtml(isZh ? k.name_zh : k.name_jp)} (C${k.kf_cost})</span>`;
              })
              .join("")}
          </div>
        </div>`;
    })
    .join("");

  // Kibo Fight Teams
  $("kfTeamsGrid").innerHTML = (w.kf_teams || [])
    .map(
      (t) => `
      <div class="card" style="display:flex;flex-direction:column;gap:8px">
        <div style="display:flex;justify-content:space-between;align-items:center">
          <strong style="font-size:15px">${escapeHtml(isZh ? t.name_zh : t.name_jp)}</strong>
          <span class="rank-pill rank-5">Cost ${t.cost}</span>
        </div>
        <div style="font-size:12.5px;color:var(--accent)">${escapeHtml(t.members)}</div>
        <div style="font-size:12.5px;color:#cbd5e1;line-height:1.6">${escapeHtml(isZh ? t.strategy_zh : t.strategy_jp)}</div>
      </div>`
    )
    .join("");

  // Skills Table (legacy fallback if present)
  if ($("kfSkillsTbody")) {
    $("kfSkillsTbody").innerHTML = (w.skills || [])
      .slice()
      .sort((a, b) => b.power - a.power)
      .map((s) => {
        const e = em[s.el] || { color: "#818cf8", name: s.el, name_zh: s.el };
        return `
          <tr>
            <td style="font-weight:700">${escapeHtml(isZh ? s.name_zh : s.name_jp)}</td>
            <td><span class="el-badge" style="color:${e.color};border-color:${e.color}55">${elDisplayName(e)}</span></td>
            <td style="color:var(--gold);font-weight:700">${s.power}</td>
            <td>${s.cd}s</td>
            <td style="color:var(--muted)">${escapeHtml(isZh ? s.type_zh : s.type_jp)}</td>
          </tr>`;
      })
      .join("");
  }

  // Opponents
  if ($("kfOppGrid")) $("kfOppGrid").innerHTML = (w.kf_opponents || [])
    .map((o) => {
      const me = em[o.main_el] || { color: "#818cf8" };
      const ce = em[o.counter_el] || { color: "#34d399" };
      return `
        <div class="card" style="display:flex;flex-direction:column;gap:8px">
          <strong style="font-size:15px">${escapeHtml(isZh ? o.name_zh : o.name_jp)}</strong>
          <div style="display:flex;gap:8px;align-items:center;font-size:12px">
            <span>${isZh ? "敵方主力" : "敵主力"}:</span>
            <span class="el-badge" style="color:${me.color};border-color:${me.color}55">${elDisplayName(me)}</span>
            <span>→ ${isZh ? "推薦克制" : "有利対策"}:</span>
            <span class="el-badge" style="color:${ce.color};border-color:${ce.color}55">${elDisplayName(ce)}</span>
          </div>
          <div style="font-size:12.5px;color:#cbd5e1;line-height:1.6">${escapeHtml(isZh ? o.tips_zh : o.tips_jp)}</div>
        </div>`;
    })
    .join("");
}

["kiboSearch", "kiboElFilter", "kiboRoleFilter", "kiboCostFilter"].forEach((id) => {
  if ($(id)) {
    $(id).addEventListener("input", renderKiboDex);
    $(id).addEventListener("change", renderKiboDex);
  }
});

// Hook into renderAll & applyLang
const _origRenderAllV5 = renderAll;
renderAll = function () {
  _origRenderAllV5();
  renderAllWikiPages();
};

const _origApplyLangV5 = applyLang;
applyLang = function (lang) {
  _origApplyLangV5(lang);
  if (state.data?.wiki) renderAllWikiPages();
};


/* =====================================================================
   v0.6 Full Sync Suite: 208 Kibos + Gear Optimizer + In-App Map Download + Full i18n
   ===================================================================== */
Object.assign(I18N.ja, {
  brand_sub: "アズールプロミリア ツールラボ",
  lbl_account: "観測アカウント",
  lbl_jp_pill: "全サーバー対応",
  btn_new_uid: "＋ 新規 UID 作成",
  sidebar_footer: "Rust Native ✦ メモリ非干渉<br />Windows WinRT 日本語 OCR + HSV<br />UIGF v4.0 互換エクスポート対応",
  nav_kibodex: "🐾 キボ図鑑 (208)",
  nav_gearset: "🛡️ 装備図鑑 (87)",
  nav_kf: "⚔️ キボ編成ビルダー",
  map_dl: "⬇️ 地図をダウンロード・更新",
  map_load: "地図を表示",
  map_clear_pins: "自訂ピン消去",
  btn_open_wiki: "📂 data/wiki を開く",
  btn_reload_wiki: "🔄 JSON 再読込",
  btn_reset: "リセット",
  opt_all_el: "全属性",
  opt_all_role: "全役割",
  opt_all_cost: "全コスト",
  gopt_hero: "キャラ選択",
  gopt_anima: "アニマ",
  gopt_asc: "突破の段階",
  gopt_hlv: "キャラ Lv",
  gopt_alv: "アニマ Lv",
  gopt_cond: "計算に入れる効果",
  gopt_cond1: "いつでも効くものだけ",
  gopt_cond2: "技を使うと効くものまで",
  gopt_cond3: "被弾やジャスト回避で効くものも",
  gopt_excluded: "持っていない装備",
  gopt_excl_hint: "右の装備の ✕ を押すと除外して再計算します。",
  gopt_top5: "✦ 装備の組み合わせ上位 5 案",
  gopt_rank: "順位",
  slot_0: "武器",
  slot_1: "頭",
  slot_2: "胴",
  slot_3: "脚",
  slot_4: "指輪",
  gopt_dmg: "ダメージ",
  gopt_tip: "行を押すと下に詳細ステータスと技ごとのダメージ比率が出ます。黄色枠は1位と違う装備です。",
  gopt_stats: "ステータス比較",
  gopt_st_base: "装備なし",
  gopt_st_eq: "装備後",
  gopt_st_bat: "戦闘中",
  gopt_skill_share: "技ごとのダメージ",
  geardex_all: "全装備一覧 (87件)",
  kd_sort_ca: "コストの軽い順",
  kd_sort_cd: "コストの重い順",
  kd_sort_ud: "必殺威力が高い順",
  kd_sort_no: "図鑑番号順",
  kd_my_team: "いまの編成",
  kd_clear_all: "全部外す",
  kd_role_stat: "役割",
  kd_el_stat: "属性",
});

Object.assign(I18N.zh, {
  brand_sub: "藍色星原・旅謠 工具箱",
  lbl_account: "觀測帳號",
  lbl_jp_pill: "全服適用",
  btn_new_uid: "＋ 新增 UID 帳號",
  sidebar_footer: "Rust Native ✦ 不干涉遊戲記憶體<br />Windows WinRT 日文 OCR + HSV<br />支援 UIGF v4.0 標準匯出",
  nav_kibodex: "🐾 奇波圖鑑 (208)",
  nav_gearset: "🛡️ 裝備圖鑑 (87)",
  nav_kf: "⚔️ 奇波編隊建構器",
  map_dl: "⬇️ 下載 / 更新地圖",
  map_load: "載入大圖",
  map_clear_pins: "清除自訂標記",
  btn_open_wiki: "📂 開啟 data/wiki",
  btn_reload_wiki: "🔄 熱重載 JSON",
  btn_reset: "重設",
  opt_all_el: "全元素",
  opt_all_role: "全定位",
  opt_all_cost: "全 Cost",
  gopt_hero: "角色選擇",
  gopt_anima: "靈子",
  gopt_asc: "突破階段",
  gopt_hlv: "角色等級",
  gopt_alv: "星靈等級",
  gopt_cond: "納入計算的效果條件",
  gopt_cond1: "僅常駐生效效果",
  gopt_cond2: "含施放技能觸發效果",
  gopt_cond3: "含受擊與極限閃避效果",
  gopt_excluded: "排除未持有裝備",
  gopt_excl_hint: "點擊右側裝備圖示右上角的 ✕ 即可排除未持有裝備並重算。",
  gopt_top5: "✦ 最佳配裝上位 5 案（武器・頭・胴・腳・指輪）",
  gopt_rank: "順位",
  slot_0: "武器",
  slot_1: "頭",
  slot_2: "胴",
  slot_3: "腳",
  slot_4: "指輪",
  gopt_dmg: "預期總傷",
  gopt_tip: "提示：點選任一排名可檢視下方詳細面板與各技能傷害佔比；黃色高亮格代表與第 1 名不同的部位。",
  gopt_stats: "面板數值對比",
  gopt_st_base: "裝備前",
  gopt_st_eq: "裝備後",
  gopt_st_bat: "戰鬥中",
  gopt_skill_share: "各技能傷害佔比",
  geardex_all: "全裝備一覽 (87 件)",
  kd_sort_ca: "Cost 低 → 高",
  kd_sort_cd: "Cost 高 → 低",
  kd_sort_ud: "大招威力 高 → 低",
  kd_sort_no: "圖鑑編號排序",
  kd_my_team: "目前編隊",
  kd_clear_all: "全部移除",
  kd_role_stat: "定位分佈",
  kd_el_stat: "元素分佈",
});

// Complete i18n apply including data-i18n-html & profile dropdown localization
const _origApplyLangV6 = applyLang;
applyLang = function (lang) {
  _origApplyLangV6(lang);
  const dict = I18N[currentLang];
  document.querySelectorAll("[data-i18n-html]").forEach((el) => {
    const k = el.getAttribute("data-i18n-html");
    if (dict[k]) el.innerHTML = dict[k];
  });
  // Localize default JP profile nickname in selector
  const ps = $("profileSelect");
  if (ps) {
    Array.from(ps.options).forEach((opt) => {
      if (currentLang === "zh") {
        opt.textContent = opt.textContent.replace("メインアカウント", "主帳號").replace("件)", "筆)");
      } else {
        opt.textContent = opt.textContent.replace("主帳號", "メインアカウント").replace("筆)", "件)");
      }
    });
  }
  if (fullSyncState.kibos.length) {
    renderKiboDuelBuilder();
    renderKiboDexFull();
    renderFullSkillsTable();
  }
  if (fullSyncState.gearOpt) {
    renderGearOptimizer();
    renderGearDexFull();
  }
};

const EL_META_JA = {
  火: { zh: "火", color: "#f97316" },
  水: { zh: "水", color: "#38bdf8" },
  雷: { zh: "雷", color: "#eab308" },
  地: { zh: "地", color: "#d97706" },
  風: { zh: "風", color: "#2dd4bf" },
  木: { zh: "木", color: "#4ade80" },
  氷: { zh: "冰", color: "#67e8f9" },
  光: { zh: "光", color: "#fde047" },
  闇: { zh: "暗", color: "#c084fc" },
  無: { zh: "無", color: "#94a3b8" },
};
const ROLE_ZH = { 近接: "近戰", 遠隔: "遠程", 生存: "生存", 回復: "治療", 支援: "支援" };
const HERO_NAME_TO_AVATAR_ID = {
  "アビィ": "abby",
  "キャスベル": "casbell",
  "ファランタ": "faranta",
  "ノノ": "nono",
  "モーレン": "moren",
  "ルビーナ": "rubina",
  "塗山小玉": "kodama",
  "シンフォーリア": "symphoria",
  "テララ": "terara",
  "ペイペイ": "peipei",
  "シャル": "charle",
};
const HERO_NAME_ZH = {
  "アビィ": "阿比",
  "キャスベル": "姬瑟貝露",
  "ファランタ": "法蘭塔",
  "ノノ": "諾諾",
  "モーレン": "末音",
  "ルビーナ": "紅寶石",
  "塗山小玉": "塗山小玉",
  "シンフォーリア": "西芙莉雅",
  "テララ": "忒拉拉",
  "ペイペイ": "佩佩",
  "シャル": "夏兒",
};

const fullSyncState = {
  loaded: false,
  kibos: [],
  gearOpt: null,
  // Kibo Duel Builder state
  kdSelectedId: null,
  kdEl: "all",
  kdRole: "all",
  kdCost: "all",
  kdTeam: [], // array of kibo gameId (max 8, max cost 30)
  // Gear Optimizer state
  goHeroIdx: 10, // default シャル (Shalle)
  goAnimaId: null,
  goAsc: 0,
  goHeroLv: 100,
  goAnimaLv: 100,
  goCond: 2,
  goExcluded: new Set(),
  goSelectedRank: 0,
  goLastPlans: [],
  // Map real points
  mapAreaData: null,
  mapActiveCats: new Set(),
};

function elJaLabel(elJa) {
  const m = EL_META_JA[elJa] || { zh: elJa, color: "#818cf8" };
  return currentLang === "zh" ? m.zh : elJa;
}
function elJaColor(elJa) {
  return (EL_META_JA[elJa] || { color: "#818cf8" }).color;
}
function roleLabel(r) {
  return currentLang === "zh" ? (ROLE_ZH[r] || r) : r;
}

let zhDataDict = {};
function trData(str) {
  if (str == null) return "";
  const s = String(str);
  if (currentLang !== "zh") return s;
  const trimmed = s.trim();
  if (!trimmed) return s;
  if (zhDataDict[trimmed]) return zhDataDict[trimmed];
  if (trimmed.includes("\n")) {
    return trimmed
      .split("\n")
      .map((line) => {
        const lt = line.trim();
        return zhDataDict[lt] || line;
      })
      .join("\n");
  }
  return s;
}

async function loadFullSyncedDatabases() {
  if (fullSyncState.loaded) return;
  fullSyncState.loaded = true;
  try {
    const [kibos, gearOpt, zhDict] = await Promise.all([
      api("/api/wiki/kibos-full").catch(() => []),
      api("/api/wiki/gear-opt").catch(() => null),
      api("/api/wiki/zh-dict").catch(() => ({})),
    ]);
    if (zhDict && typeof zhDict === "object") {
      zhDataDict = zhDict;
    }
    if (Array.isArray(kibos) && kibos.length > 0) {
      fullSyncState.kibos = kibos;
      fullSyncState.kdSelectedId = kibos[0].gameId;
      renderKiboDuelBuilder();
      renderKiboDexFull();
      renderFullSkillsTable();
    }
    if (gearOpt && Array.isArray(gearOpt.heroes) && gearOpt.heroes.length > 0) {
      fullSyncState.gearOpt = gearOpt;
      const shalleIdx = gearOpt.heroes.findIndex((h) => h.name === "シャル");
      fullSyncState.goHeroIdx = shalleIdx >= 0 ? shalleIdx : 0;
      fullSyncState.goAnimaId = gearOpt.heroes[fullSyncState.goHeroIdx].soul || gearOpt.animas[0]?.id;
      renderGearOptimizer();
      renderGearDexFull();
    }
    if (typeof duelMetaState !== "undefined" && duelMetaState.data) {
      renderSyncedTierBoard();
      renderSyncedTeams();
      renderSyncedOpponents();
    }
  } catch (e) {
    console.error("Failed loading full synced DBs:", e);
  }
}

/* ===== 1. Kibo Duel Builder (208 Kibos, synced with azupuro.com/kibo-duel/) ===== */
function renderKiboDuelInspector() {
  const box = $("kdInspector");
  if (!box) return;
  const k = fullSyncState.kibos.find((x) => x.gameId === fullSyncState.kdSelectedId) || fullSyncState.kibos[0];
  if (!k) return;
  const isZh = currentLang === "zh";
  const inTeam = fullSyncState.kdTeam.includes(k.gameId);
  const elsHtml = (k.elementsJa || [])
    .map((e) => `<span class="el-badge" style="color:${elJaColor(e)};border-color:${elJaColor(e)}55">${elJaLabel(e)}</span>`)
    .join("");
  const skillsHtml = (k.duelSkills || [])
    .map(
      (s) => `
      <div class="kd-skill-card">
        <div class="kd-skill-head">
          <span>${escapeHtml(trData(s.nameJa || s.slot))}</span>
          ${s.power ? `<span class="kd-skill-pow">${isZh ? "威力" : "威力"} ${s.power}%</span>` : ""}
        </div>
        <div class="kd-skill-desc">${escapeHtml(trData(s.descJa || ""))}</div>
      </div>`
    )
    .join("");

  box.innerHTML = `
    <div class="kd-ins-head">
      <img class="kd-ins-avatar" src="/api/asset/kibo/${k.gameId}.webp" alt="${escapeHtml(trData(k.nameJa))}" />
      <div style="min-width:0;flex:1">
        <div style="font-size:11px;color:var(--muted)">No.${escapeHtml(k.no || "")} · ${escapeHtml(k.nameEn || "")}</div>
        <div style="font-size:16px;font-weight:800;margin:2px 0">${escapeHtml(trData(k.nameJa))}</div>
        <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center">
          <span class="rank-pill rank-5">Cost ${k.cost}</span>
          <span class="role-badge">${escapeHtml(roleLabel(k.duelRoleJa))}・${escapeHtml(trData(k.styleJa || ""))}</span>
          ${elsHtml}
        </div>
      </div>
    </div>
    <button class="btn ${inTeam ? "btn-danger" : "btn-primary"}" style="width:100%" onclick="toggleKdTeam('${k.gameId}')">
      ${inTeam ? (isZh ? "✕ 從編隊移除" : "✕ 編成から外す") : (isZh ? "＋ 加入編隊" : "＋ 編成に追加")}
    </button>
    ${skillsHtml}
    ${
      k.trait
        ? `<div class="kd-skill-card" style="border-color:rgba(251,191,36,0.3)">
             <div class="kd-skill-head" style="color:var(--gold)"><span>★ ${isZh ? "特性" : "特性"}</span></div>
             <div class="kd-skill-desc">${escapeHtml(trData(k.trait))}</div>
           </div>`
        : ""
    }
  `;
}

function renderKiboDuelTeam() {
  const slotsEl = $("kdTeamSlots");
  if (!slotsEl) return;
  const kmap = Object.fromEntries(fullSyncState.kibos.map((k) => [k.gameId, k]));
  const members = fullSyncState.kdTeam.map((id) => kmap[id]).filter(Boolean);
  const totalCost = members.reduce((a, b) => a + (b.cost || 0), 0);

  $("kdTeamCount").textContent = `${members.length} / 8`;
  $("kdTeamCost").textContent = `Cost ${totalCost} / 30`;
  $("kdTeamCost").style.color = totalCost > 30 ? "var(--rose)" : "var(--gold)";

  let html = "";
  for (let i = 0; i < 8; i++) {
    const m = members[i];
    if (m) {
      html += `
        <div class="kd-slot filled" title="${escapeHtml(trData(m.nameJa))} (${currentLang === "zh" ? "點擊移除" : "クリックで外す"})" onclick="toggleKdTeam('${m.gameId}')">
          <img src="/api/asset/kibo/${m.gameId}.webp" alt="${escapeHtml(trData(m.nameJa))}" />
          <span class="kd-slot-cost">${m.cost}</span>
        </div>`;
    } else {
      html += `<div class="kd-slot">＋</div>`;
    }
  }
  slotsEl.innerHTML = html;

  const roles = ["近接", "遠隔", "生存", "回復", "支援"];
  $("kdRoleStats").innerHTML = roles
    .map((r) => {
      const cnt = members.filter((m) => m.duelRoleJa === r).length;
      return `<div class="kd-role-stat">${escapeHtml(roleLabel(r))}<strong>${cnt}</strong></div>`;
    })
    .join("");

  const els = ["火", "水", "雷", "地", "風", "木", "氷", "光", "闇"];
  $("kdElStats").innerHTML = els
    .map((e) => {
      const cnt = members.filter((m) => (m.elementsJa || []).includes(e)).length;
      return `<span class="el-badge" style="color:${elJaColor(e)};border-color:${elJaColor(e)}${cnt ? "aa" : "33"};opacity:${cnt ? 1 : 0.45}">${elJaLabel(e)} ${cnt}</span>`;
    })
    .join("");
}

function renderKiboDuelBuilder() {
  if (!$("kdGrid") || !fullSyncState.kibos.length) return;
  const isZh = currentLang === "zh";

  // Element chips
  const els = ["all", "火", "水", "雷", "地", "風", "木", "氷", "光", "闇"];
  $("kdElBar").innerHTML = els
    .map((e) => {
      const act = fullSyncState.kdEl === e ? "active" : "";
      const lbl = e === "all" ? (isZh ? "全元素" : "全属性") : elJaLabel(e);
      const col = e === "all" ? "" : `style="color:${elJaColor(e)}"`;
      return `<button class="kd-chip ${act}" ${col} onclick="setKdFilter('el','${e}')">${lbl}</button>`;
    })
    .join("");

  // Role chips
  const roles = ["all", "近接", "遠隔", "生存", "回復", "支援"];
  $("kdRoleBar").innerHTML = roles
    .map((r) => {
      const act = fullSyncState.kdRole === r ? "active" : "";
      const lbl = r === "all" ? (isZh ? "全定位" : "全役割") : roleLabel(r);
      return `<button class="kd-chip ${act}" onclick="setKdFilter('role','${r}')">${lbl}</button>`;
    })
    .join("");

  // Cost chips
  const costs = ["all", 1, 2, 3, 4, 5];
  $("kdCostBar").innerHTML = costs
    .map((c) => {
      const act = String(fullSyncState.kdCost) === String(c) ? "active" : "";
      const lbl = c === "all" ? "All Cost" : `C${c}`;
      return `<button class="kd-chip ${act}" onclick="setKdFilter('cost','${c}')">${lbl}</button>`;
    })
    .join("");

  const q = ($("kdSearch")?.value || "").trim().toLowerCase();
  const sortBy = $("kdSort")?.value || "cost_asc";

  let list = fullSyncState.kibos.filter((k) => {
    if (fullSyncState.kdEl !== "all" && !(k.elementsJa || []).includes(fullSyncState.kdEl)) return false;
    if (fullSyncState.kdRole !== "all" && k.duelRoleJa !== fullSyncState.kdRole) return false;
    if (fullSyncState.kdCost !== "all" && String(k.cost) !== String(fullSyncState.kdCost)) return false;
    if (q) {
      const hay = `${k.nameJa} ${trData(k.nameJa)} ${k.nameEn || ""} ${k.trait || ""} ${trData(k.trait || "")} ${(k.duelSkills || []).map((s) => s.nameJa + " " + trData(s.nameJa) + " " + s.descJa + " " + trData(s.descJa)).join(" ")}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  list = list.slice().sort((a, b) => {
    if (sortBy === "cost_asc") return a.cost - b.cost || Number(a.no) - Number(b.no);
    if (sortBy === "cost_desc") return b.cost - a.cost || Number(a.no) - Number(b.no);
    if (sortBy === "ult_desc") return (b.ult || 0) - (a.ult || 0);
    return Number(a.no) - Number(b.no);
  });

  $("kdCount").textContent = `${list.length} ${isZh ? "隻" : "体"}`;

  $("kdGrid").innerHTML = list
    .map((k) => {
      const sel = k.gameId === fullSyncState.kdSelectedId ? "selected" : "";
      const inT = fullSyncState.kdTeam.includes(k.gameId);
      const el = (k.elementsJa || [])[0] || "無";
      return `
        <div class="kd-card ${sel} ${inT ? "in-team" : ""}" onclick="selectKdKibo('${k.gameId}')">
          <div class="kd-thumb-wrap">
            <img class="kd-thumb" loading="lazy" src="/api/asset/kibo/${k.gameId}.webp" alt="${escapeHtml(trData(k.nameJa))}" />
            <span class="kd-cost-tag">${k.cost}</span>
          </div>
          <div class="kd-card-info">
            <div class="kd-card-name">${escapeHtml(trData(k.nameJa))}</div>
            <div class="kd-card-sub">
              <span style="color:${elJaColor(el)};font-weight:700">${elJaLabel(el)}</span>
              <span>${escapeHtml(roleLabel(k.duelRoleJa))}・${escapeHtml(trData(k.styleJa || ""))}</span>
            </div>
          </div>
          <button type="button" class="kd-plus-btn" onclick="event.stopPropagation(); toggleKdTeam('${k.gameId}')">${inT ? "✓" : "＋"}</button>
        </div>`;
    })
    .join("");

  renderKiboDuelInspector();
  renderKiboDuelTeam();
}

window.setKdFilter = (kind, val) => {
  if (kind === "el") fullSyncState.kdEl = val;
  if (kind === "role") fullSyncState.kdRole = val;
  if (kind === "cost") fullSyncState.kdCost = val;
  renderKiboDuelBuilder();
};
window.selectKdKibo = (gid) => {
  fullSyncState.kdSelectedId = gid;
  renderKiboDuelBuilder();
};
window.toggleKdTeam = (gid) => {
  const idx = fullSyncState.kdTeam.indexOf(gid);
  if (idx >= 0) {
    fullSyncState.kdTeam.splice(idx, 1);
  } else {
    if (fullSyncState.kdTeam.length >= 8) {
      toast(currentLang === "zh" ? "編隊上限為 8 隻奇波！" : "編成は最大 8 体までです！");
      return;
    }
    const k = fullSyncState.kibos.find((x) => x.gameId === gid);
    const curCost = fullSyncState.kdTeam.reduce((s, id) => s + (fullSyncState.kibos.find((x) => x.gameId === id)?.cost || 0), 0);
    if (k && curCost + k.cost > 30) {
      toast(currentLang === "zh" ? "總 Cost 超過 30 上限！" : "合計コストが 30 を超えています！");
      return;
    }
    fullSyncState.kdTeam.push(gid);
  }
  renderKiboDuelBuilder();
};

if ($("kdSearch")) $("kdSearch").addEventListener("input", renderKiboDuelBuilder);
if ($("kdSort")) $("kdSort").addEventListener("change", renderKiboDuelBuilder);
if ($("btnKdClear")) $("btnKdClear").addEventListener("click", () => {
  fullSyncState.kdTeam = [];
  renderKiboDuelBuilder();
});

/* ===== 2. Full 208 Kibo Dex (with Real Avatars!) & Full Skills Table ===== */
function renderKiboDexFull() {
  if (!$("kiboGrid") || !fullSyncState.kibos.length) return;
  const isZh = currentLang === "zh";
  const elSel = $("kiboElFilter");
  if (elSel && elSel.options.length <= 1) {
    const els = ["火", "水", "雷", "地", "風", "木", "氷", "光", "闇"];
    elSel.innerHTML = `<option value="all">${isZh ? "全元素" : "全属性"}</option>` +
      els.map((e) => `<option value="${e}">${elJaLabel(e)}</option>`).join("");
  }
  const q = ($("kiboSearch")?.value || "").trim().toLowerCase();
  const ef = $("kiboElFilter")?.value || "all";
  const rf = $("kiboRoleFilter")?.value || "all";
  const cf = $("kiboCostFilter")?.value || "all";

  const list = fullSyncState.kibos.filter((k) => {
    if (ef !== "all" && !(k.elementsJa || []).includes(ef)) return false;
    if (rf !== "all" && k.duelRoleJa !== rf) return false;
    if (cf !== "all" && String(k.cost) !== cf) return false;
    if (q) {
      const hay = `${k.no} ${k.nameJa} ${trData(k.nameJa)} ${k.nameEn || ""} ${(k.duelSkills || []).map((s) => s.nameJa + " " + trData(s.nameJa)).join(" ")}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if ($("kiboDexCount")) $("kiboDexCount").textContent = `${list.length} / ${fullSyncState.kibos.length}`;

  $("kiboGrid").innerHTML = list
    .map((k) => {
      const elsHtml = (k.elementsJa || [])
        .map((e) => `<span class="el-badge" style="color:${elJaColor(e)};border-color:${elJaColor(e)}55">${elJaLabel(e)}</span>`)
        .join("");
      const elCol = elJaColor((k.elementsJa || [])[0] || "");
      const ult = (k.duelSkills || [])[2] || (k.duelSkills || [])[0];
      return `
        <div class="kibo-dex-card" style="--glow-c:${elCol};--glow-c2:${elCol}" onclick="openKiboWikiModal('${k.gameId}')" role="button" tabindex="0">
          <div class="kibo-dex-head">
            <img class="kibo-dex-avatar" loading="lazy" src="/api/asset/kibo/${k.gameId}.webp" alt="${escapeHtml(trData(k.nameJa))}" />
            <div style="min-width:0;flex:1">
              <div style="display:flex;justify-content:space-between;align-items:center">
                <span style="font-size:11px;color:var(--muted)">No.${escapeHtml(k.no || "")}</span>
                <span class="rank-pill rank-5">Cost ${k.cost}</span>
              </div>
              <div style="font-size:14.5px;font-weight:700;margin:2px 0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(trData(k.nameJa))}</div>
              <div style="display:flex;gap:4px;flex-wrap:wrap;align-items:center">
                ${elsHtml}
                <span class="role-badge">${escapeHtml(roleLabel(k.duelRoleJa))}</span>
              </div>
            </div>
          </div>
          <div style="font-size:11.5px;color:#cbd5e1;display:flex;justify-content:space-between;align-items:center;gap:6px">
            <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:1">${escapeHtml(trData(ult?.nameJa || ""))}</span>
            <strong style="color:var(--gold);flex-shrink:0">${k.ult ? `${isZh ? "大招" : "必殺"} ${k.ult}%` : ""}</strong>
            <button type="button" class="kd-quick-add-btn" onclick="event.stopPropagation(); quickAddKiboToTeam('${k.gameId}')" title="${isZh ? "加入奇波對決隊伍" : "編成に追加"}">${isZh ? "＋ 加入隊伍" : "＋ 編成"}</button>
          </div>
        </div>`;
    })
    .join("");
}

window.quickAddKiboToTeam = (gid) => {
  const isZh = currentLang === "zh";
  const k = fullSyncState.kibos.find((x) => String(x.gameId) === String(gid));
  if (!k) return;
  if (typeof kdToggleTeam === "function") {
    if (!fullSyncState.kdTeam.includes(String(gid))) {
      kdToggleTeam(String(gid));
    } else {
      toast(isZh ? `${trData(k.nameJa)} 已在對決隊伍中✦` : `${k.nameJa} はすでに編成済みです✦`);
    }
  } else {
    openKiboInBuilder(gid);
  }
};

const _wikiDetailMemCache = { kibo: {}, gear: {} };
const _KIBO_STAT_ZH = {
  "HP": "生命 (HP)",
  "攻撃": "攻擊",
  "防御": "防禦",
  "ブレイク値": "失衡值",
  "会心率": "暴擊率",
  "EX強度": "超限強度",
  "会心ダメージ": "暴擊傷害",
};
const _KIBO_PROF_ZH = {
  "入手方法": "取得方式",
  "農場作業": "農場作業",
  "分類・系統": "分類・系統",
  "成長段階": "成長階段",
  "身長": "身高",
  "農場サイズ": "農場體型",
  "戦闘スタイル": "戰鬥風格",
};
const _KIBO_CAT_ZH = {
  "固有スキル": "固有技能",
  "アクティブスキル": "主動技能",
  "ブレイクスキル": "破盾技能",
  "通常攻撃": "普通攻擊",
};

window.openKiboWikiModal = async (gid) => {
  const k = fullSyncState.kibos.find((x) => String(x.gameId) === String(gid));
  if (!k) return;
  const root = $("modalRoot");
  if (!root) return;
  const isZh = currentLang === "zh";
  const nm = trData(k.nameJa);
  const elsHtml = (k.elementsJa || [])
    .map((e) => `<span class="el-badge" style="color:${elJaColor(e)};border-color:${elJaColor(e)}55">${elJaLabel(e)}</span>`)
    .join("");
  const duelSkillsHtml = (k.duelSkills || []).map((s, idx) => `
    <div class="kwm-duel-card">
      <div class="kwm-duel-head">
        <strong>${escapeHtml(trData(s.nameJa || ""))}</strong>
        <span class="kwm-duel-tag">${idx === 2 ? (isZh ? "大招" : "必殺") : (isZh ? `技能 ${idx + 1}` : `技 ${idx + 1}`)} ${s.power ? `· ${s.power}%` : ""} ${s.cd ? `· CD ${s.cd}s` : ""}</span>
      </div>
      <div class="kwm-duel-desc">${escapeHtml(trData(s.descJa || ""))}</div>
    </div>`).join("");

  let pixelTimer = null;
  const closeModal = () => {
    if (pixelTimer) { clearInterval(pixelTimer); pixelTimer = null; }
    root.innerHTML = "";
  };

  root.innerHTML = `
    <div class="ap-modal-backdrop" id="kwmBackdrop">
      <div class="ap-modal kwm-modal" role="dialog" aria-modal="true">
        <div class="kwm-header">
          <div class="kwm-head-left">
            <span class="kwm-no">No.${escapeHtml(k.no || "")}</span>
            <h2 class="kwm-title">${escapeHtml(nm)}</h2>
            ${isZh && nm !== k.nameJa ? `<span class="kwm-ja">${escapeHtml(k.nameJa)}</span>` : ""}
            <span class="kwm-en" id="kwmNameEn">${escapeHtml(k.nameEn || "")}</span>
            ${elsHtml}
            <span class="role-badge">${escapeHtml(roleLabel(k.duelRoleJa))}</span>
            <span class="rank-pill rank-5">Cost ${k.cost}</span>
          </div>
          <div class="kwm-head-right">
            <button type="button" class="btn btn-sm btn-primary" onclick="quickAddKiboToTeam('${k.gameId}')">${isZh ? "＋ 加入隊伍" : "＋ 編成に追加"}</button>
            <a id="kwmExtLink" class="anm-ext-btn" href="https://promilia.ennead.cc/ja/kibo" target="_blank" rel="noopener noreferrer">🌐 ${isZh ? "原站頁面" : "元ページ"}</a>
            <button type="button" class="ap-modal-close" id="kwmCloseBtn" aria-label="Close">✕</button>
          </div>
        </div>

        <div class="kwm-body">
          <div class="kwm-top-grid">
            <!-- Left: Artwork Switcher + Profile -->
            <div class="kwm-left-col">
              <div class="kwm-art-box" id="kwmArtBox">
                <div class="kwm-art-tabs" id="kwmArtTabs">
                  <button type="button" class="kwm-art-tab active" data-mode="scene">${isZh ? "場景" : "シーン"}</button>
                  <button type="button" class="kwm-art-tab" data-mode="card">${isZh ? "立繪" : "イラスト"}</button>
                  <button type="button" class="kwm-art-tab" data-mode="pixel">${isZh ? "像素" : "ドット絵"}</button>
                </div>
                <div class="kwm-art-stage" id="kwmArtStage">
                  <img class="kwm-art-img" src="/api/asset/kibo/${k.gameId}.webp" alt="${escapeHtml(nm)}" />
                </div>
              </div>
              <div class="kwm-prof-box" id="kwmProfBox">
                <div class="kwm-loading-hint">${isZh ? "⏳ 正在載入完整圖鑑檔案…" : "⏳ 詳細データを読み込み中…"}</div>
              </div>
            </div>

            <!-- Right: Lore + Interactive Stats + Combat Skills -->
            <div class="kwm-right-col">
              <div class="kwm-lore-box" id="kwmLoreBox">
                <div class="kwm-loading-hint">${isZh ? "正在同步 Ennead Wiki 詳細資料（首次載入約 0.5 秒，之後自動快取離線秒開）✦" : "Ennead Wiki から詳細データを取得中（初回のみ約0.5秒・以降はキャッシュで即時表示）✦"}</div>
              </div>

              <div class="kwm-panel" id="kwmStatsPanel">
                <div class="kwm-panel-head">
                  <span class="kwm-panel-title">📊 ${isZh ? "基礎數值與潛力評級" : "ステータス"}</span>
                  <span class="kwm-lv-badge" id="kwmLvBadge">Lv 100</span>
                </div>
                <div id="kwmStatsBody" class="kwm-loading-hint">${isZh ? "載入中…" : "読み込み中…"}</div>
              </div>
            </div>
          </div>

          <!-- Combat Skills (Lv 1..5 interactive) -->
          <div class="kwm-section" id="kwmCombatSec">
            <div class="kwm-sec-title">⚔️ ${isZh ? "戰鬥技能（滑動切換 Lv.1–5）" : "スキル（Lv.1–5 切替）"}</div>
            <div class="kwm-skills-grid" id="kwmCombatGrid">
              <div class="kwm-loading-hint">${isZh ? "載入技能資料中…" : "スキルを読み込み中…"}</div>
            </div>
          </div>

          <!-- Kibo Duel Skills & Traits (Always ready from local DB!) -->
          <div class="kwm-section">
            <div class="kwm-sec-title">🏆 ${isZh ? "奇波對決（星冠盃）技能與特性" : "キボデュエル 技・特性"}</div>
            ${k.traitJa ? `<div class="kwm-trait-bar"><strong>${isZh ? "✦ 對決特性" : "✦ 特性"}：</strong>${escapeHtml(trData(k.traitJa))}</div>` : ""}
            <div class="kwm-duel-grid">${duelSkillsHtml || `<div class="kwm-loading-hint">${isZh ? "無對決技能資料" : "データなし"}</div>`}</div>
          </div>
        </div>
      </div>
    </div>`;

  $("kwmCloseBtn")?.addEventListener("click", closeModal);
  $("kwmBackdrop")?.addEventListener("click", (e) => {
    if (e.target && e.target.id === "kwmBackdrop") closeModal();
  });

  // Fetch cached or live Ennead Kibo detail
  let det = _wikiDetailMemCache.kibo[gid];
  if (!det) {
    try {
      const qs = new URLSearchParams({ id: String(k.gameId || ""), name: k.nameJa || "", no: String(k.no || "") });
      det = await api(`/api/wiki/kibo-detail?${qs.toString()}`);
      if (det && !det.error) _wikiDetailMemCache.kibo[gid] = det;
    } catch (_) {
      det = { error: true };
    }
  }
  if (!$("kwmBackdrop")) return; // closed while loading

  if (det && !det.error) {
    if (det.url && $("kwmExtLink")) $("kwmExtLink").setAttribute("href", det.url);
    if (det.name_en && $("kwmNameEn")) $("kwmNameEn").textContent = det.name_en;

    // Lore
    const loreBox = $("kwmLoreBox");
    if (loreBox) {
      const loreTxt = isZh ? (det.lore_zh || trData(det.lore || "")) : (det.lore || "");
      loreBox.innerHTML = loreTxt
        ? `<p class="kwm-lore-txt">${escapeHtml(loreTxt)}</p>`
        : `<div class="kwm-loading-hint">${isZh ? "暫無生態介紹" : "紹介文なし"}</div>`;
    }

    // Profile
    const profBox = $("kwmProfBox");
    if (profBox) {
      const profs = det.profile || [];
      profBox.innerHTML = profs.length
        ? `<div class="kwm-prof-grid">${profs.map((p) => `
            <div class="kwm-prof-item">
              <div class="kwm-prof-k">${escapeHtml(isZh ? (_KIBO_PROF_ZH[p.k] || trData(p.k)) : p.k)}</div>
              <div class="kwm-prof-v">${escapeHtml(isZh ? (p.v_zh || trData(p.v)) : p.v)}</div>
            </div>`).join("")}</div>`
        : `<div class="kwm-loading-hint">${isZh ? "無額外檔案資訊" : "プロフィールなし"}</div>`;
    }

    // Artwork Switcher (Scene / Card / Pixel Animation)
    const art = det.artwork || {};
    const stage = $("kwmArtStage");
    function setArtMode(mode) {
      if (pixelTimer) { clearInterval(pixelTimer); pixelTimer = null; }
      document.querySelectorAll("#kwmArtTabs .kwm-art-tab").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
      if (!stage) return;
      if (mode === "scene" && (art.bg || art.card)) {
        stage.innerHTML = `
          ${art.bg ? `<img class="kwm-art-bg" src="${escapeHtml(art.bg)}" alt="" />` : ""}
          <img class="kwm-art-img" src="${escapeHtml(art.card || art.icon || `/api/asset/kibo/${k.gameId}.webp`)}" alt="${escapeHtml(nm)}" />`;
      } else if (mode === "card") {
        stage.innerHTML = `<img class="kwm-art-img" src="${escapeHtml(art.card || art.icon || `/api/asset/kibo/${k.gameId}.webp`)}" alt="${escapeHtml(nm)}" />`;
      } else if (mode === "pixel" && art.frames && art.frames.length) {
        stage.innerHTML = `<img class="kwm-art-pixel" id="kwmPixelImg" src="${escapeHtml(art.frames[0])}" alt="${escapeHtml(nm)}" />`;
        let fi = 0;
        pixelTimer = setInterval(() => {
          const img = $("kwmPixelImg");
          if (!img) { clearInterval(pixelTimer); pixelTimer = null; return; }
          fi = (fi + 1) % art.frames.length;
          img.src = art.frames[fi];
        }, 160);
      } else {
        stage.innerHTML = `<img class="kwm-art-img" src="${escapeHtml(art.icon || `/api/asset/kibo/${k.gameId}.webp`)}" alt="${escapeHtml(nm)}" />`;
      }
    }
    document.querySelectorAll("#kwmArtTabs .kwm-art-tab").forEach((b) => {
      b.addEventListener("click", () => setArtMode(b.dataset.mode));
    });
    setArtMode("scene");

    // Interactive Stats (Lv 1..100 + Grades F..SSS)
    const st = det.stats;
    const stBody = $("kwmStatsBody");
    if (st && st.growth && st.growth.length && stBody) {
      const maxLv = st.growth.length;
      let curLv = maxLv;
      let curGradeIdx = typeof st.defaultGrade === "number" ? st.defaultGrade : 2;
      const grades = st.grades || [{ grade: "D", multiplier: 1, crit: 100 }];

      stBody.innerHTML = `
        <input type="range" class="anm-slider" id="kwmLvSlider" min="1" max="${maxLv}" value="${curLv}" />
        <div class="kwm-grade-bar" id="kwmGradeBar">
          <span class="kwm-grade-lbl">${isZh ? "潛力評級" : "一括設定"}</span>
          ${grades.map((g, gi) => `
            <button type="button" class="kwm-grade-btn ${gi === curGradeIdx ? "active" : ""}" data-gi="${gi}" title="${escapeHtml(g.grade)} (×${g.multiplier})">
              ${g.icon ? `<img src="${escapeHtml(g.icon)}" alt="${escapeHtml(g.grade)}" />` : escapeHtml(g.grade)}
            </button>`).join("")}
        </div>
        <div class="kwm-stat-grid" id="kwmStatGrid"></div>`;

      function renderKiboStats() {
        if ($("kwmLvBadge")) $("kwmLvBadge").textContent = `Lv ${curLv}`;
        const row = st.growth[Math.max(0, Math.min(maxLv - 1, curLv - 1))] || [];
        const g = grades[curGradeIdx] || { grade: "D", multiplier: 1, crit: 0 };
        const factors = st.factors || [];
        const cells = (st.columns || []).map((col, ci) => {
          const base = Number(row[ci] || 0);
          const fac = factors[ci] ? Number(factors[ci]) / 10000 : 1;
          const val = Math.round(base * fac * Number(g.multiplier || 1));
          const lbl = isZh ? (_KIBO_STAT_ZH[col.label] || trData(col.label)) : col.label;
          return `<div class="anm-stat-item"><div class="anm-stat-lbl">${escapeHtml(lbl)}</div><div class="anm-stat-val"><span class="kwm-g-tag">${escapeHtml(g.grade)}</span> ${val.toLocaleString()}</div></div>`;
        });
        const critVal = ((Number(st.crit || 0) + Number(g.crit || 0)) / 100).toFixed(1) + "%";
        const cdmgVal = Math.round(Number(st.critDmg || 15000) / 100) + "%";
        cells.push(`<div class="anm-stat-item"><div class="anm-stat-lbl">${isZh ? "暴擊率" : (st.critLabel || "会心率")}</div><div class="anm-stat-val"><span class="kwm-g-tag">${escapeHtml(g.grade)}</span> ${critVal}</div></div>`);
        cells.push(`<div class="anm-stat-item"><div class="anm-stat-lbl">${isZh ? "暴擊傷害" : (st.critDmgLabel || "会心ダメージ")}</div><div class="anm-stat-val">${cdmgVal}</div></div>`);
        if ($("kwmStatGrid")) $("kwmStatGrid").innerHTML = cells.join("");
      }

      $("kwmLvSlider")?.addEventListener("input", (e) => { curLv = Number(e.target.value) || 1; renderKiboStats(); });
      document.querySelectorAll("#kwmGradeBar .kwm-grade-btn").forEach((b) => {
        b.addEventListener("click", () => {
          curGradeIdx = Number(b.dataset.gi) || 0;
          document.querySelectorAll("#kwmGradeBar .kwm-grade-btn").forEach((x) => x.classList.toggle("active", Number(x.dataset.gi) === curGradeIdx));
          renderKiboStats();
        });
      });
      renderKiboStats();
    } else if (stBody) {
      stBody.innerHTML = `<div class="kwm-loading-hint">${isZh ? "暫無等級數值曲線" : "ステータスデータなし"}</div>`;
    }

    // Combat Skills (interactive Lv 1..5)
    const cGrid = $("kwmCombatGrid");
    const cSkills = det.combat_skills || [];
    if (cGrid) {
      if (!cSkills.length) {
        cGrid.innerHTML = `<div class="kwm-loading-hint">${isZh ? "無戰鬥技能資料" : "戦闘スキルなし"}</div>`;
      } else {
        cGrid.innerHTML = cSkills.map((sk, si) => {
          const maxL = Math.max(1, (sk.levels || []).length);
          const catLbl = isZh ? (_KIBO_CAT_ZH[sk.category] || trData(sk.category)) : sk.category;
          return `
            <div class="kwm-skill-card" data-si="${si}">
              <div class="kwm-skill-top">
                ${sk.icon ? `<img class="kwm-skill-icon" src="${escapeHtml(sk.icon)}" alt="" />` : `<div class="kwm-skill-icon kwm-skill-ph">✦</div>`}
                <div style="min-width:0;flex:1">
                  <div class="kwm-skill-cat">${escapeHtml(catLbl)}</div>
                  <div class="kwm-skill-name">${escapeHtml(isZh ? (sk.name_zh || trData(sk.name)) : sk.name)}</div>
                </div>
                <span class="kwm-sk-lv" id="kwmSkLv_${si}">Lv 1</span>
              </div>
              ${maxL > 1 ? `<input type="range" class="anm-slider kwm-sk-slider" data-si="${si}" min="1" max="${maxL}" value="1" />` : ""}
              <div class="kwm-skill-desc" id="kwmSkDesc_${si}"></div>
              ${sk.footnote ? `<div class="kwm-skill-foot">${escapeHtml(isZh ? (sk.footnote_zh || trData(sk.footnote)) : sk.footnote)}</div>` : ""}
            </div>`;
        }).join("");

        function renderCombatSkill(si, lv) {
          const sk = cSkills[si];
          const el = $(`kwmSkDesc_${si}`);
          const lvEl = $(`kwmSkLv_${si}`);
          if (lvEl) lvEl.textContent = `Lv ${lv}`;
          if (!el || !sk) return;
          const paras = (sk.levels && sk.levels[lv - 1]) || (sk.levels && sk.levels[0]) || [];
          el.innerHTML = paras.map((segs) => `<p>${segs.map((seg) => {
            const txt = isZh ? (seg.t_zh || trData(seg.t)) : seg.t;
            if (seg.c) return `<span style="color:${escapeHtml(seg.c)};font-weight:700">${escapeHtml(txt)}</span>`;
            return seg.b ? `<strong>${escapeHtml(txt)}</strong>` : escapeHtml(txt);
          }).join("")}</p>`).join("");
        }

        cSkills.forEach((_, si) => renderCombatSkill(si, 1));
        cGrid.querySelectorAll(".kwm-sk-slider").forEach((sl) => {
          sl.addEventListener("input", (e) => renderCombatSkill(Number(sl.dataset.si), Number(e.target.value) || 1));
        });
      }
    }
  } else {
    if ($("kwmLoreBox")) $("kwmLoreBox").innerHTML = `<div class="kwm-loading-hint">${isZh ? "目前僅顯示本地奇波對決資料（Ennead 尚未收錄此奇波詳細頁面）。" : "ローカルのキボデュエル情報のみ表示しています。"}</div>`;
    if ($("kwmProfBox")) $("kwmProfBox").innerHTML = "";
    if ($("kwmStatsBody")) $("kwmStatsBody").innerHTML = `<div class="kwm-loading-hint">—</div>`;
    if ($("kwmCombatGrid")) $("kwmCombatGrid").innerHTML = `<div class="kwm-loading-hint">—</div>`;
  }
};

window.openKiboInBuilder = (gid) => {
  fullSyncState.kdSelectedId = gid;
  document.querySelector('.nav-btn[data-view="kibofight"]')?.click();
  renderKiboDuelBuilder();
};

/* 1:1 Synced with https://azupuro.com/kibo-duel/damage/ */
const dmgRankState = { cost: "all", role: "all", expanded: new Set() };

function renderFullSkillsTable() {
  const grid = $("dmgElGrid");
  if (!grid || !fullSyncState.kibos.length) return;
  const isZh = currentLang === "zh";

  if ($("dmgCostBar")) {
    const costs = ["all", 1, 2, 3, 4, 5];
    $("dmgCostBar").innerHTML = costs
      .map((c) => {
        const act = String(dmgRankState.cost) === String(c) ? "active" : "";
        const lbl = c === "all" ? (isZh ? "全部" : "すべて") : String(c);
        return `<button type="button" class="kd-chip ${act}" onclick="setDmgFilter('cost','${c}')">${lbl}</button>`;
      })
      .join("");
  }
  if ($("dmgRoleBar")) {
    const roles = ["all", "近接", "遠隔", "生存", "回復", "支援"];
    $("dmgRoleBar").innerHTML = roles
      .map((r) => {
        const act = dmgRankState.role === r ? "active" : "";
        const lbl = r === "all" ? (isZh ? "全部" : "すべて") : roleLabel(r);
        return `<button type="button" class="kd-chip ${act}" onclick="setDmgFilter('role','${r}')">${lbl}</button>`;
      })
      .join("");
  }

  const q = ($("dmgSearch")?.value || "").trim().toLowerCase();
  const EL_ORDER = ["火", "風", "地", "木", "氷", "水", "雷", "光", "闇"];

  const filtered = fullSyncState.kibos.filter((k) => {
    const ultSkill = (k.duelSkills || []).find((s) => s.slot === "特殊") || (k.duelSkills || [])[2];
    const pow = (ultSkill && ultSkill.power) || k.ult || 0;
    if (pow <= 0) return false;
    if (dmgRankState.cost !== "all" && String(k.cost) !== String(dmgRankState.cost)) return false;
    if (dmgRankState.role !== "all" && k.duelRoleJa !== dmgRankState.role) return false;
    if (q) {
      const hay = `${k.nameJa} ${trData(k.nameJa)} ${ultSkill?.nameJa || ""} ${trData(ultSkill?.nameJa || "")}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  grid.innerHTML = EL_ORDER.map((el) => {
    const col = elJaColor(el);
    const list = filtered
      .filter((k) => (k.elementsJa || []).includes(el))
      .map((k) => {
        const ultSkill = (k.duelSkills || []).find((s) => s.slot === "特殊") || (k.duelSkills || [])[2];
        const pow = (ultSkill && ultSkill.power) || k.ult || 0;
        return { k, ultSkill, pow };
      })
      .sort((a, b) => b.pow - a.pow || a.k.cost - b.k.cost || Number(a.k.no) - Number(b.k.no));

    const maxPow = list[0]?.pow || 1;
    const isExp = dmgRankState.expanded.has(el);
    const visible = isExp ? list : list.slice(0, 5);

    const rowsHtml = visible.length
      ? visible
          .map((item, idx) => {
            const rank = idx + 1;
            const rCls = rank === 1 ? "r1" : rank === 2 ? "r2" : rank === 3 ? "r3" : "";
            const pct = Math.max(8, Math.min(100, (item.pow / maxPow) * 100));
            const kName = trData(item.k.nameJa);
            const sName = trData(item.ultSkill?.nameJa || "");
            return `
              <div class="dmg-row" onclick="showKiboSkillsModal('${item.k.gameId}')">
                <div class="dmg-rank ${rCls}">${rank}</div>
                <img class="dmg-av" loading="lazy" src="/api/asset/kibo/${item.k.gameId}.webp" alt="${escapeHtml(kName)}" />
                <div class="dmg-mid">
                  <div class="dmg-kname">${escapeHtml(kName)}</div>
                  <div class="dmg-sname">${escapeHtml(sName)}</div>
                  <div class="dmg-bar-track"><div class="dmg-bar-fill" style="width:${pct.toFixed(1)}%"></div></div>
                </div>
                <div class="dmg-right">
                  <div class="dmg-pow">${item.pow}%</div>
                  <div class="dmg-cost">${isZh ? `Cost ${item.k.cost}` : `コスト${item.k.cost}`}</div>
                </div>
              </div>`;
          })
          .join("")
      : `<div style="padding:18px;text-align:center;font-size:12px;color:var(--muted)">${isZh ? "無符合條件的奇波" : "該当するキボがいません"}</div>`;

    const expandBtn =
      list.length > 5
        ? `<div class="dmg-expand-wrap">
             <button type="button" class="dmg-expand-btn" onclick="toggleDmgExpand('${el}')">
               ${isExp ? (isZh ? "收合為前 5 名" : "上位5体に戻す") : (isZh ? `查看全部 ${list.length} 隻` : `${list.length}体すべて見る`)}
             </button>
           </div>`
        : "";

    const elTitle = isZh ? `${elJaLabel(el)}屬性` : `${el}属性`;
    const cntText = isZh ? `${list.length} 隻` : `${list.length}体`;

    return `
      <div class="dmg-el-card" style="--el-col:${col}">
        <div class="dmg-el-head">
          <div class="dmg-el-title"><span class="dmg-el-dot"></span><span>${elTitle}</span></div>
          <div class="dmg-el-count">${cntText}</div>
        </div>
        <div class="dmg-el-list">${rowsHtml}</div>
        ${expandBtn}
      </div>`;
  }).join("");
}

window.setDmgFilter = (kind, val) => {
  if (kind === "cost") dmgRankState.cost = val;
  if (kind === "role") dmgRankState.role = val;
  renderFullSkillsTable();
};
window.toggleDmgExpand = (el) => {
  if (dmgRankState.expanded.has(el)) dmgRankState.expanded.delete(el);
  else dmgRankState.expanded.add(el);
  renderFullSkillsTable();
};
window.showKiboSkillsModal = (gid) => {
  const k = fullSyncState.kibos.find((x) => x.gameId === gid);
  const root = $("modalRoot");
  if (!k || !root) return;
  const isZh = currentLang === "zh";
  const elsHtml = (k.elementsJa || [])
    .map((e) => `<span class="el-badge" style="color:${elJaColor(e)};border-color:${elJaColor(e)}55">${elJaLabel(e)}</span>`)
    .join("");
  const skillsHtml = (k.duelSkills || [])
    .map(
      (s) => `
      <div class="kd-skill-card">
        <div class="kd-skill-head">
          <span>${escapeHtml(trData(s.nameJa || s.slot))} <small style="color:var(--muted);font-weight:500">(${escapeHtml(trData(s.slot || ""))})</small></span>
          ${s.power ? `<span class="kd-skill-pow">${isZh ? "威力" : "威力"} ${s.power}%</span>` : ""}
        </div>
        <div class="kd-skill-desc">${escapeHtml(trData(s.descJa || ""))}</div>
      </div>`
    )
    .join("");

  root.innerHTML = `
    <div class="ap-modal-backdrop" id="kiboSkillModalBg">
      <div class="ap-modal-box" style="max-width:500px">
        <div class="ap-modal-top-bar"></div>
        <div class="ap-modal-head">
          <div class="ap-modal-title">
            <img src="/api/asset/kibo/${k.gameId}.webp" style="width:40px;height:40px;border-radius:9px;object-fit:cover;border:1.5px solid ${elJaColor((k.elementsJa||[])[0])}" />
            <div>
              <div>${escapeHtml(trData(k.nameJa))}</div>
              <div style="font-size:11px;color:var(--muted);font-weight:500">No.${escapeHtml(k.no || "")} · Cost ${k.cost} · ${escapeHtml(roleLabel(k.duelRoleJa))}</div>
            </div>
          </div>
          <button type="button" class="ap-modal-close" onclick="$('modalRoot').innerHTML=''">✕</button>
        </div>
        <div class="ap-modal-body" style="max-height:70vh;overflow-y:auto">
          <div style="display:flex;gap:6px;flex-wrap:wrap">${elsHtml}<span class="role-badge">${escapeHtml(trData(k.styleJa || ""))}</span></div>
          ${skillsHtml}
          ${k.trait ? `<div class="kd-skill-card" style="border-color:rgba(251,191,36,0.3)"><div class="kd-skill-head" style="color:var(--gold)"><span>★ ${isZh ? "特性" : "特性"}</span></div><div class="kd-skill-desc">${escapeHtml(trData(k.trait))}</div></div>` : ""}
        </div>
        <div class="ap-modal-foot">
          <button type="button" class="btn btn-sm" onclick="$('modalRoot').innerHTML=''">${isZh ? "關閉" : "閉じる"}</button>
          <button type="button" class="btn btn-sm btn-primary" onclick="$('modalRoot').innerHTML=''; openKiboInBuilder('${k.gameId}')">${isZh ? "在編隊建構器開啟" : "編成ビルダーで開く"}</button>
        </div>
      </div>
    </div>`;
  $("kiboSkillModalBg").addEventListener("click", (e) => {
    if (e.target === $("kiboSkillModalBg")) root.innerHTML = "";
  });
};
if ($("dmgSearch")) $("dmgSearch").addEventListener("input", renderFullSkillsTable);

// Override old renderKiboDex so filters call the full 208-kibo renderer
renderKiboDex = function () {
  if (fullSyncState.kibos.length) renderKiboDexFull();
};

/* ===== 3. Gear Optimizer Engine (Synced with azupuro.com/gear/optimize/) ===== */
const STAT_CODE_MAP = { 1001: "atkp", 2001: "atkf", 1229: "exp", 2229: "exf", 7: "cr", 8: "cd", 231: "exc", 29: "pen", 21: "dmg" };
const EL_STAT_CODE = { 火: 52, 風: 53, 地: 54, 木: 55, 氷: 56, 水: 57, 雷: 58, 光: 59, 闇: 60 };
const ACT_LABEL_ZH = { charge: "蓄力攻擊", ult: "星極技能", reso: "星響技能", normal: "普通攻擊", flash: "星閃技能" };
const ACT_LABEL_JA = { charge: "チャージ攻撃", ult: "星極スキル", reso: "星響スキル", normal: "通常攻撃", flash: "星閃スキル" };

function evalGearCombo(hero, anima, gears5, data, asc, heroLv, animaLv, condMax) {
  const lvIdx = Math.max(0, Math.min(hero.base.length - 1, heroLv - 1));
  const [baseAtkHero, , baseExHero] = hero.base[lvIdx] || [1800, 10000, 300, 0];

  // Anima base stats via curves
  let animaAtkf = 0, animaAtkp = 0, animaCr = 0, animaCd = 0, animaExf = 0;
  if (anima && Array.isArray(anima.st)) {
    anima.st.forEach(([code, curveIdx]) => {
      const curve = data.curves[curveIdx] || [];
      const val = curve[Math.max(0, Math.min(curve.length - 1, animaLv - 1))] || 0;
      if (code === 2001) animaAtkf += val;
      else if (code === 1001) animaAtkp += val / 100;
      else if (code === 7) animaCr += val / 100;
      else if (code === 8) animaCd += val / 100;
      else if (code === 2229) animaExf += val;
    });
  }

  const baseAtk = baseAtkHero + animaAtkf;
  const stEq = { atkp: animaAtkp, atkf: 0, cr: 5 + animaCr, cd: 150 + animaCd, dmg: 0, pen: 0, exp: 0, exf: baseExHero + animaExf, el: {} };
  const stBat = { atkp: 0, cr: 0, cd: 0, dmg: 0, pen: 0, exp: 0, el: {}, byAct: {} };

  const applyPairs = (pairs, target) => {
    (pairs || []).forEach(([code, val]) => {
      const k = STAT_CODE_MAP[code];
      if (k) target[k] = (target[k] || 0) + (code >= 2000 ? val : val / 100);
      else {
        for (const [elName, elCode] of Object.entries(EL_STAT_CODE)) {
          if (elCode === code) target.el[elName] = (target.el[elName] || 0) + val / 100;
        }
      }
    });
  };
  const applyFx = (fxList, target, mult = 1) => {
    (fxList || []).forEach((fx) => {
      // [key, valOrArr, cond, ...]
      const key = fx[0];
      const rawV = fx[1];
      const cond = fx[2] || 1;
      if (cond > condMax) return;
      const v = Array.isArray(rawV) ? (rawV[Math.min(rawV.length - 1, asc)] || 0) : rawV;
      if (key.includes(":")) {
        const [stat, sub] = key.split(":");
        if (stat === "el") target.el[sub] = (target.el[sub] || 0) + v * mult;
        else {
          target.byAct[sub] = target.byAct[sub] || { dmg: 0, cr: 0, cd: 0 };
          target.byAct[sub][stat] = (target.byAct[sub][stat] || 0) + v * mult;
        }
      } else if (key in target) {
        target[key] += v * mult;
      }
    });
  };

  // Hero trait & Anima fx
  applyFx(hero.trait, stBat);
  if (anima) applyFx(anima.fx, stBat);

  // Gears main stats, affix levels, and set counts
  const affixLevels = {};
  const setCounts = {};
  gears5.forEach((g) => {
    applyPairs(g.a, stEq);
    (g.e || []).forEach(([aid, lv]) => { affixLevels[aid] = (affixLevels[aid] || 0) + lv; });
    if (g.s) setCounts[g.s] = (setCounts[g.s] || 0) + 1;
  });

  // Affix bonuses
  for (const [aid, lv] of Object.entries(affixLevels)) {
    const af = data.affix[aid];
    if (!af || !af.lv) continue;
    const entry = af.lv[Math.min(af.lv.length - 1, Math.max(0, lv - 1))];
    if (entry) {
      applyPairs(entry[0], stEq);
      applyFx(entry[1], stBat);
    }
  }

  // Set bonuses (2pc & 4pc)
  for (const [sid, cnt] of Object.entries(setCounts)) {
    const s = data.sets[sid];
    if (!s) continue;
    if (cnt >= 2) applyPairs(s.a, stEq);
    if (cnt >= 4) applyFx(s.b, stBat);
  }

  const eqAtk = baseAtk * (1 + stEq.atkp / 100) + stEq.atkf;
  const batAtk = baseAtk * (1 + (stEq.atkp + stBat.atkp) / 100) + stEq.atkf;
  const batCr = Math.min(100, stEq.cr + stBat.cr);
  const batCd = stEq.cd + stBat.cd;
  const defFactor = 0.5 / (1 - Math.min(0.45, (stEq.pen + stBat.pen) / 100) * 0.5);

  let totalDmg = 0;
  const actDamages = {};
  (hero.acts || []).forEach((act) => {
    const actBonus = stBat.byAct[act.k] || { dmg: 0, cr: 0, cd: 0 };
    const cr = Math.min(100, batCr + actBonus.cr) / 100;
    const cd = (batCd + actBonus.cd) / 100;
    const critMult = 1 + cr * (cd - 1);
    let actSum = 0;
    (act.h || []).forEach(([el, pct]) => {
      const elBonus = (stEq.el[el] || 0) + (stBat.el[el] || 0);
      const dmgMult = 1 + (stEq.dmg + stBat.dmg + actBonus.dmg + elBonus) / 100;
      actSum += batAtk * (pct / 100) * dmgMult * critMult * defFactor;
    });
    const weighted = actSum * (act.n || 1);
    actDamages[act.k] = (actDamages[act.k] || 0) + weighted;
    totalDmg += weighted;
  });

  return {
    gears: gears5,
    totalDmg,
    actDamages,
    stats: {
      baseAtk: Math.round(baseAtk),
      eqAtk: Math.round(eqAtk),
      batAtk: Math.round(batAtk),
      eqCr: stEq.cr,
      batCr,
      eqCd: stEq.cd,
      batCd,
    },
  };
}

function optimizeGearForHero() {
  const data = fullSyncState.gearOpt;
  if (!data) return;
  const hero = data.heroes[fullSyncState.goHeroIdx] || data.heroes[0];
  const anima = data.animas.find((a) => a.id === fullSyncState.goAnimaId) || data.animas[0];
  const heroEls = new Set(hero.els || []);

  // Filter candidate gears per slot (keep matching element or elementless, excluding user-excluded)
  const slots = [0, 1, 2, 3, 4].map((t) =>
    data.gears.filter((g) => g.t === t && !fullSyncState.goExcluded.has(g.id) && (!g.el || heroEls.has(g.el)))
  );

  // Fast beam-pruning search: rank each slot individually first, take top candidates per slot, then full Cartesian search
  const topPerSlot = slots.map((list, idx) => {
    if (list.length <= 8) return list;
    // Score each single piece quickly
    return list
      .map((g) => ({
        g,
        sc: evalGearCombo(hero, anima, [g], data, fullSyncState.goAsc, fullSyncState.goHeroLv, fullSyncState.goAnimaLv, fullSyncState.goCond).totalDmg,
      }))
      .sort((a, b) => b.sc - a.sc)
      .slice(0, idx === 0 ? 5 : 6)
      .map((x) => x.g);
  });

  const best = [];
  for (const w of topPerSlot[0]) {
    for (const h of topPerSlot[1]) {
      for (const b of topPerSlot[2]) {
        for (const l of topPerSlot[3]) {
          for (const r of topPerSlot[4]) {
            const res = evalGearCombo(
              hero, anima, [w, h, b, l, r], data,
              fullSyncState.goAsc, fullSyncState.goHeroLv, fullSyncState.goAnimaLv, fullSyncState.goCond
            );
            if (best.length < 5 || res.totalDmg > best[best.length - 1].totalDmg) {
              best.push(res);
              best.sort((a, b2) => b2.totalDmg - a.totalDmg);
              if (best.length > 5) best.pop();
            }
          }
        }
      }
    }
  }

  // Also evaluate official game recommendation
  const recGears = (hero.rec || []).map((id) => data.gears.find((g) => g.id === id)).filter(Boolean);
  let recPlan = null;
  if (recGears.length === 5) {
    recPlan = evalGearCombo(
      hero, anima, recGears, data,
      fullSyncState.goAsc, fullSyncState.goHeroLv, fullSyncState.goAnimaLv, fullSyncState.goCond
    );
    recPlan.isRec = true;
  }

  fullSyncState.goLastPlans = recPlan ? [...best, recPlan] : best;
  if (fullSyncState.goSelectedRank >= fullSyncState.goLastPlans.length) fullSyncState.goSelectedRank = 0;
}

function renderGearOptimizer() {
  const data = fullSyncState.gearOpt;
  if (!data || !$("goptHeroGrid")) return;
  const isZh = currentLang === "zh";
  const hero = data.heroes[fullSyncState.goHeroIdx] || data.heroes[0];
  const avId = HERO_NAME_TO_AVATAR_ID[hero.name] || "charle";
  const hName = isZh ? (HERO_NAME_ZH[hero.name] || hero.name) : hero.name;

  // Hero Header
  $("goptHeroHeader").innerHTML = `
    <img src="/static/avatars/${avId}.png" alt="${escapeHtml(hName)}" />
    <div>
      <div style="font-size:15.5px;font-weight:800">${escapeHtml(hName)}</div>
      <div style="display:flex;gap:5px;margin-top:4px;flex-wrap:wrap">
        ${(hero.els || []).map((e) => `<span class="el-badge" style="color:${elJaColor(e)};border-color:${elJaColor(e)}55">${elJaLabel(e)}</span>`).join("")}
        <span class="role-badge">${escapeHtml(hero.role)}</span>
      </div>
    </div>`;

  // Hero Grid
  $("goptHeroGrid").innerHTML = data.heroes
    .map((h, idx) => {
      const id = HERO_NAME_TO_AVATAR_ID[h.name] || "charle";
      const nm = isZh ? (HERO_NAME_ZH[h.name] || h.name) : h.name;
      return `<button type="button" class="gopt-hero-btn ${idx === fullSyncState.goHeroIdx ? "active" : ""}" title="${escapeHtml(nm)}" onclick="selectGoptHero(${idx})"><img src="/static/avatars/${id}.png" alt="${escapeHtml(nm)}" /></button>`;
    })
    .join("");

  // Anima Picker (prioritize hero's signature & same role)
  const animasSorted = data.animas.slice().sort((a, b) => {
    const sa = (a.id === hero.soul ? 100 : 0) + (a.role === hero.role ? 20 : 0) + a.r;
    const sb = (b.id === hero.soul ? 100 : 0) + (b.role === hero.role ? 20 : 0) + b.r;
    return sb - sa;
  });
  const curAnima = data.animas.find((a) => a.id === fullSyncState.goAnimaId) || animasSorted[0];
  fullSyncState.goAnimaId = curAnima.id;

  $("goptAnimaPicker").innerHTML = `
    <div style="display:flex;gap:8px;align-items:center">
      <img src="/api/asset/anima/${curAnima.id}.webp" style="width:42px;height:42px;border-radius:9px;object-fit:cover;background:rgba(15,23,42,0.8);border:1px solid rgba(148,163,184,0.3)" />
      <select class="select" style="flex:1" onchange="selectGoptAnima(Number(this.value))">
        ${animasSorted
          .map((a) => `<option value="${a.id}" ${a.id === curAnima.id ? "selected" : ""}>★${a.r} ${escapeHtml(trData(a.n))}${a.hero === hero.name ? (isZh ? " ★專武" : " ★専用") : ""}</option>`)
          .join("")}
      </select>
    </div>`;

  // Excluded list display
  if (fullSyncState.goExcluded.size === 0) {
    $("goptExclList").textContent = I18N[currentLang].gopt_excl_hint;
  } else {
    $("goptExclList").innerHTML = Array.from(fullSyncState.goExcluded)
      .map((gid) => {
        const g = data.gears.find((x) => x.id === gid);
        return `<span class="kd-chip" style="margin:2px" onclick="toggleExcludeGear(${gid})">${escapeHtml(trData(g?.n || String(gid)))} ✕</span>`;
      })
      .join("");
  }

  optimizeGearForHero();
  const plans = fullSyncState.goLastPlans;
  if (!plans.length) {
    $("goptTopTbody").innerHTML = `<tr><td colspan="7" style="padding:24px;color:var(--muted)">${currentLang === "zh" ? "無符合條件的配裝組合" : "条件に一致する装備構成がありません"}</td></tr>`;
    return;
  }

  const top1 = plans[0];
  const top1Ids = top1.gears.map((g) => g.id);
  const recPlan = plans.find((p) => p.isRec);
  const sameAsRec = recPlan && recPlan.gears.every((g, i) => g.id === top1Ids[i]);
  $("goptRecNote").textContent = sameAsRec
    ? (isZh ? "✦ 第 1 名與遊戲內官方推薦完全一致" : "✦ 1位はゲームのおすすめと同じ組み合わせです")
    : "";

  $("goptTopTbody").innerHTML = plans
    .map((p, idx) => {
      const pct = top1.totalDmg > 0 ? (p.totalDmg / top1.totalDmg) * 100 : 100;
      const rankLbl = p.isRec ? (isZh ? "官方推薦" : "ゲームおすすめ") : `${idx + 1}`;
      const cells = p.gears
        .map((g, slotIdx) => {
          const isDiff = idx > 0 && g.id !== top1Ids[slotIdx];
          const setName = g.s && data.sets[g.s] ? trData(data.sets[g.s].n) : (isZh ? "無套裝" : "セットなし");
          const gName = trData(g.n);
          return `
            <td>
              <div class="gopt-gear-cell ${isDiff ? "diff" : ""}" style="cursor:pointer" title="${isZh ? "點擊檢視裝備詳情" : "クリックで装備詳細"}" onclick="event.stopPropagation(); openGearWikiModal('${g.id}')">
                <button type="button" class="gopt-excl-x" title="${isZh ? "排除此裝備" : "持っていない"}" onclick="event.stopPropagation(); toggleExcludeGear(${g.id})">✕</button>
                <img class="gopt-gear-icon" src="/api/asset/gear/${g.id}.webp" alt="${escapeHtml(gName)}" />
                <div class="gopt-gear-name">${escapeHtml(gName)}</div>
                <div class="gopt-gear-set">${escapeHtml(setName)}</div>
              </div>
            </td>`;
        })
        .join("");

      return `
        <tr class="gopt-row ${idx === fullSyncState.goSelectedRank ? "selected" : ""}" onclick="selectGoptRank(${idx})">
          <td style="font-weight:800;font-size:${p.isRec ? "11.5px" : "17px"};color:${idx === 0 ? "var(--gold)" : "#cbd5e1"}">${rankLbl}</td>
          ${cells}
          <td style="text-align:right">
            <div style="font-size:15px;font-weight:800;color:${idx === 0 ? "var(--gold)" : "#f8fafc"}">${pct.toFixed(1)}%</div>
            <div style="font-size:11.5px;color:var(--muted)">${Math.round(p.totalDmg).toLocaleString()}</div>
          </td>
        </tr>`;
    })
    .join("");

  // Render Detail Stats & Skill Share Bars for selected rank
  const selPlan = plans[fullSyncState.goSelectedRank] || top1;
  const selLbl = selPlan.isRec ? (isZh ? "官方推薦" : "ゲームおすすめ") : (isZh ? `第 ${fullSyncState.goSelectedRank + 1} 名` : `${fullSyncState.goSelectedRank + 1}位`);
  $("goptDetailTitle").textContent = `${selLbl} ${isZh ? "詳細面板與技能佔比" : "の中身"}`;

  const st = selPlan.stats;
  $("goptStatTbody").innerHTML = `
    <tr><td>${isZh ? "攻擊力" : "攻撃力"}</td><td>${st.baseAtk.toLocaleString()}</td><td style="font-weight:700;color:#fff">${st.eqAtk.toLocaleString()}</td><td style="font-weight:700;color:var(--gold)">${st.batAtk.toLocaleString()}</td></tr>
    <tr><td>${isZh ? "暴擊率" : "会心率"}</td><td>5.0%</td><td style="font-weight:700;color:#fff">${st.eqCr.toFixed(1)}%</td><td style="font-weight:700;color:var(--gold)">${st.batCr.toFixed(1)}%</td></tr>
    <tr><td>${isZh ? "暴擊傷害" : "会心ダメージ"}</td><td>150%</td><td style="font-weight:700;color:#fff">${st.eqCd.toFixed(0)}%</td><td style="font-weight:700;color:var(--gold)">${st.batCd.toFixed(0)}%</td></tr>
  `;

  const actEntries = Object.entries(selPlan.actDamages).sort((a, b) => b[1] - a[1]);
  const maxAct = actEntries[0]?.[1] || 1;
  $("goptSkillBars").innerHTML = actEntries
    .map(([k, val]) => {
      const share = selPlan.totalDmg > 0 ? (val / selPlan.totalDmg) * 100 : 0;
      const w = (val / maxAct) * 100;
      const lbl = isZh ? (ACT_LABEL_ZH[k] || k) : (ACT_LABEL_JA[k] || k);
      return `
        <div class="gopt-bar-row">
          <span style="color:#cbd5e1">${lbl}</span>
          <div class="gopt-bar-track"><div class="gopt-bar-fill" style="width:${w.toFixed(1)}%"></div></div>
          <strong style="text-align:right;color:#f8fafc">${share.toFixed(1)}%</strong>
        </div>`;
    })
    .join("");
}

window.selectGoptHero = (idx) => {
  fullSyncState.goHeroIdx = idx;
  fullSyncState.goSelectedRank = 0;
  const h = fullSyncState.gearOpt?.heroes[idx];
  if (h?.soul) fullSyncState.goAnimaId = h.soul;
  renderGearOptimizer();
};
window.selectGoptAnima = (aid) => {
  fullSyncState.goAnimaId = aid;
  renderGearOptimizer();
};
window.selectGoptRank = (idx) => {
  fullSyncState.goSelectedRank = idx;
  renderGearOptimizer();
};
window.toggleExcludeGear = (gid) => {
  if (fullSyncState.goExcluded.has(gid)) fullSyncState.goExcluded.delete(gid);
  else fullSyncState.goExcluded.add(gid);
  renderGearOptimizer();
};

if ($("goptAscBtns")) {
  $("goptAscBtns").querySelectorAll(".gopt-seg").forEach((btn) => {
    btn.addEventListener("click", () => {
      $("goptAscBtns").querySelectorAll(".gopt-seg").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      fullSyncState.goAsc = Number(btn.dataset.asc);
      renderGearOptimizer();
    });
  });
}
if ($("goptCondBtns")) {
  $("goptCondBtns").querySelectorAll(".gopt-cond-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      $("goptCondBtns").querySelectorAll(".gopt-cond-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      fullSyncState.goCond = Number(btn.dataset.cond);
      renderGearOptimizer();
    });
  });
}
if ($("goptHeroLv")) $("goptHeroLv").addEventListener("input", (e) => { fullSyncState.goHeroLv = Number(e.target.value) || 100; renderGearOptimizer(); });
if ($("goptAnimaLv")) $("goptAnimaLv").addEventListener("input", (e) => { fullSyncState.goAnimaLv = Number(e.target.value) || 100; renderGearOptimizer(); });
if ($("btnGoptClearExcl")) $("btnGoptClearExcl").addEventListener("click", () => { fullSyncState.goExcluded.clear(); renderGearOptimizer(); });

/* ===== 4. Full Gear Dex (87 Real Gears + 10 Sets with Icons) ===== */
function renderGearDexFull() {
  const data = fullSyncState.gearOpt;
  if (!data || !$("gearSetGrid")) return;
  const isZh = currentLang === "zh";
  const slotNames = isZh ? ["武器", "頭", "胴", "腳", "指輪"] : ["武器", "頭", "胴", "脚", "指輪"];

  if ($("gearSetSummary")) {
    $("gearSetSummary").innerHTML = Object.entries(data.sets || {})
      .map(([, s]) => `
        <div class="card" style="display:flex;flex-direction:column;gap:6px;padding:12px">
          <strong style="font-size:14.5px;color:var(--gold)">${escapeHtml(trData(s.n))}</strong>
          <div style="font-size:12px"><strong>2${isZh ? "件套" : "セット"}：</strong>${escapeHtml(trData(s.t2 || ""))}</div>
          <div style="font-size:12px;color:#cbd5e1"><strong>4${isZh ? "件套" : "セット"}：</strong>${escapeHtml(trData(s.t4 || ""))}</div>
        </div>`)
      .join("");
  }

  const q = ($("gearDexSearch")?.value || "").trim().toLowerCase();
  const sf = $("gearSlotFilter")?.value || "all";
  const list = (data.gears || []).filter((g) => {
    if (sf !== "all" && String(g.t) !== sf) return false;
    const setName = g.s && data.sets[g.s] ? `${data.sets[g.s].n} ${trData(data.sets[g.s].n)}` : "";
    if (q && !`${g.n} ${trData(g.n)} ${setName}`.toLowerCase().includes(q)) return false;
    return true;
  });

  $("gearSetGrid").innerHTML = list
    .map((g) => {
      const setName = g.s && data.sets[g.s] ? trData(data.sets[g.s].n) : (isZh ? "散件" : "セットなし");
      const affixes = (g.e || []).map(([aid, lv]) => `${trData(data.affix[aid]?.n || String(aid))}+${lv}`).join(" / ");
      const gName = trData(g.n);
      return `
        <div class="gear-dex-card" onclick="openGearWikiModal('${g.id}')" role="button" tabindex="0">
          <img class="gopt-gear-icon" loading="lazy" src="/api/asset/gear/${g.id}.webp" alt="${escapeHtml(gName)}" />
          <div style="min-width:0;flex:1">
            <div style="display:flex;gap:5px;align-items:center">
              <strong style="font-size:13.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(gName)}</strong>
              <span class="role-badge">${slotNames[g.t] || ""}</span>
              ${g.el ? `<span class="el-badge" style="color:${elJaColor(g.el)};border-color:${elJaColor(g.el)}55;font-size:10px;padding:1px 5px">${elJaLabel(g.el)}</span>` : ""}
            </div>
            <div style="font-size:11px;color:var(--gold);margin-top:2px">${escapeHtml(setName)}</div>
            <div style="font-size:11px;color:var(--muted);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(affixes)}</div>
          </div>
        </div>`;
    })
    .join("");
}

window.openGearWikiModal = async (gearId) => {
  const data = fullSyncState.gearOpt;
  const g = (data?.gears || []).find((x) => String(x.id) === String(gearId));
  if (!g) return;
  const root = $("modalRoot");
  if (!root) return;
  const isZh = currentLang === "zh";
  const slotNames = isZh ? ["武器", "頭部", "身體", "腳部", "戒指"] : ["武器", "頭", "胴", "脚", "指輪"];
  const gName = trData(g.n);
  const setObj = g.s && data.sets ? data.sets[g.s] : null;
  const affixesHtml = (g.e || []).map(([aid, lv]) => `
    <span class="anm-pill">${escapeHtml(trData(data.affix?.[aid]?.n || String(aid)))} <strong>+${lv}</strong></span>`).join("");

  const closeModal = () => { root.innerHTML = ""; };

  root.innerHTML = `
    <div class="ap-modal-backdrop" id="gwmBackdrop">
      <div class="ap-modal kwm-modal gwm-modal" role="dialog" aria-modal="true">
        <div class="kwm-header">
          <div class="kwm-head-left">
            <h2 class="kwm-title">${escapeHtml(gName)}</h2>
            ${isZh && gName !== g.n ? `<span class="kwm-ja">${escapeHtml(g.n)}</span>` : ""}
            <span class="kwm-en" id="gwmNameEn"></span>
            <span class="role-badge">${escapeHtml(slotNames[g.t] || "")}</span>
            ${g.el ? `<span class="el-badge" style="color:${elJaColor(g.el)};border-color:${elJaColor(g.el)}55">${elJaLabel(g.el)}</span>` : ""}
          </div>
          <div class="kwm-head-right">
            <a id="gwmExtLink" class="anm-ext-btn" href="https://promilia.ennead.cc/ja/gear" target="_blank" rel="noopener noreferrer">🌐 ${isZh ? "原站頁面" : "元ページ"}</a>
            <button type="button" class="ap-modal-close" id="gwmCloseBtn" aria-label="Close">✕</button>
          </div>
        </div>

        <div class="kwm-body">
          <div class="gwm-hero">
            <div class="gwm-icon-box">
              <img id="gwmIconImg" src="/api/asset/gear/${g.id}.webp" alt="${escapeHtml(gName)}" />
            </div>
            <div class="gwm-hero-info">
              <div id="gwmLore" class="kwm-lore-txt" style="margin-bottom:10px">${isZh ? "⏳ 正在載入裝備詳細資料（主屬性／取得方式／強化消耗／星級突破）…" : "⏳ 装備の詳細データを読み込み中…"}</div>
              ${affixesHtml ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">${affixesHtml}</div>` : ""}
              <div id="gwmMainStats"></div>
              ${setObj ? `
                <div class="gwm-set-box">
                  <div style="font-weight:800;color:var(--gold);margin-bottom:4px">✦ ${escapeHtml(trData(setObj.n))}</div>
                  <div><strong>2${isZh ? "件套" : "セット"}：</strong>${escapeHtml(trData(setObj.t2 || ""))}</div>
                  <div style="margin-top:3px"><strong>4${isZh ? "件套" : "セット"}：</strong>${escapeHtml(trData(setObj.t4 || ""))}</div>
                </div>` : ""}
            </div>
          </div>

          <div class="kwm-section">
            <div class="kwm-sec-title">📦 ${isZh ? "取得方式（製作／寶箱／掉落）" : "入手方法"}</div>
            <div id="gwmObtain" class="gwm-blocks"><div class="kwm-loading-hint">${isZh ? "載入中…" : "読み込み中…"}</div></div>
          </div>

          <div class="kwm-section">
            <div class="kwm-sec-title">⚒️ ${isZh ? "強化消耗（各階段與總計）" : "強化費用"}</div>
            <div id="gwmEnhance" class="anm-table-wrap"><div class="kwm-loading-hint">${isZh ? "載入中…" : "読み込み中…"}</div></div>
          </div>

          <div class="kwm-section">
            <div class="kwm-sec-title">⭐ ${isZh ? "星級突破（★ 升星）" : "★ランクアップ"}</div>
            <div id="gwmRankUp" class="anm-mat-box"><div class="kwm-loading-hint">${isZh ? "載入中…" : "読み込み中…"}</div></div>
          </div>
        </div>
      </div>
    </div>`;

  $("gwmCloseBtn")?.addEventListener("click", closeModal);
  $("gwmBackdrop")?.addEventListener("click", (e) => {
    if (e.target && e.target.id === "gwmBackdrop") closeModal();
  });

  let det = _wikiDetailMemCache.gear[g.n];
  if (!det) {
    try {
      const qs = new URLSearchParams({ name: g.n || "" });
      det = await api(`/api/wiki/gear-detail?${qs.toString()}`);
      if (det && !det.error) _wikiDetailMemCache.gear[g.n] = det;
    } catch (_) {
      det = { error: true };
    }
  }
  if (!$("gwmBackdrop")) return;

  if (det && !det.error) {
    if (det.url && $("gwmExtLink")) $("gwmExtLink").setAttribute("href", det.url);
    if (det.name_en && $("gwmNameEn")) $("gwmNameEn").textContent = det.name_en;
    if (det.icon && $("gwmIconImg")) $("gwmIconImg").src = det.icon;
    if ($("gwmLore")) {
      const gl = isZh ? (det.lore_zh || trData(det.lore || "")) : (det.lore || "");
      $("gwmLore").textContent = gl || (isZh ? "無裝備說明" : "説明なし");
    }

    // Main Stats table
    const msEl = $("gwmMainStats");
    if (msEl && det.main_stats && det.main_stats.rows && det.main_stats.rows.length) {
      const hdrs = det.main_stats.headers || [];
      const msRows = (isZh && det.main_stats.rows_zh && det.main_stats.rows_zh.length) ? det.main_stats.rows_zh : det.main_stats.rows;
      msEl.innerHTML = `
        <table class="anm-table" style="max-width:440px">
          <thead><tr>${hdrs.map((h) => `<th>${escapeHtml(isZh && h === "メインステータス" ? "主屬性" : h)}</th>`).join("")}</tr></thead>
          <tbody>
            ${msRows.map((r) => `<tr>${r.map((c, ci) => `<td class="${ci > 0 ? "anm-mono anm-gold" : ""}">${escapeHtml(ci === 0 && isZh ? (_KIBO_STAT_ZH[c] || trData(c)) : c)}</td>`).join("")}</tr>`).join("")}
          </tbody>
        </table>`;
    }

    // Obtain blocks
    const obEl = $("gwmObtain");
    if (obEl) {
      const blocks = det.obtain_blocks || [];
      obEl.innerHTML = blocks.length
        ? blocks.map((b) => `
            <div class="gwm-obtain-card">
              <div class="gwm-obtain-title">${escapeHtml(isZh ? (b.title_zh || trData(b.title)) : b.title)}</div>
              <div class="gwm-obtain-txt">${escapeHtml(isZh ? (b.text_zh || trData(b.text)) : b.text)}</div>
            </div>`).join("")
        : `<div class="kwm-loading-hint">${isZh ? "暫無取得途徑資料" : "入手方法データなし"}</div>`;
    }

    // Enhance table
    const enhEl = $("gwmEnhance");
    if (enhEl) {
      const rows = det.enhance_rows || [];
      enhEl.innerHTML = rows.length
        ? `<table class="anm-table">
            <thead><tr><th style="width:120px">${isZh ? "強化階段" : "レベル"}</th><th>${isZh ? "所需素材" : "素材"}</th></tr></thead>
            <tbody>
              ${rows.map((r) => `
                <tr>
                  <td class="anm-mono">${escapeHtml(isZh ? r.level.replace("までの合計", " 總計") : r.level)}</td>
                  <td>
                    ${r.mats && r.mats.length
                      ? `<div class="gwm-mat-chips">${r.mats.map((m) => `<span class="gwm-mat-chip">${m.icon ? `<img src="${escapeHtml(m.icon)}" alt="" />` : ""}<span>${escapeHtml(isZh ? (m.text_zh || trData(m.text)) : m.text)}</span></span>`).join("")}</div>`
                      : escapeHtml(isZh ? (r.text_zh || trData(r.text)) : r.text)}
                  </td>
                </tr>`).join("")}
            </tbody>
          </table>`
        : `<div class="kwm-loading-hint">${isZh ? "暫無強化費用資料" : "強化費用データなし"}</div>`;
    }

    // Rank up
    const ruEl = $("gwmRankUp");
    if (ruEl) {
      const lines = (isZh && det.rank_up_lines_zh && det.rank_up_lines_zh.length) ? det.rank_up_lines_zh : (det.rank_up_lines || []);
      ruEl.innerHTML = lines.length
        ? lines.map((l) => `<div>${escapeHtml(isZh ? trData(l) : l)}</div>`).join("")
        : `<div class="kwm-loading-hint">${isZh ? "暫無星級突破資料" : "ランクアップデータなし"}</div>`;
    }
  } else {
    if ($("gwmLore")) $("gwmLore").textContent = isZh ? "此裝備目前顯示本地詞條與套裝資料（Ennead 尚未收錄對應頁面）。" : "ローカルの装備データのみ表示しています。";
    if ($("gwmObtain")) $("gwmObtain").innerHTML = `<div class="kwm-loading-hint">—</div>`;
    if ($("gwmEnhance")) $("gwmEnhance").innerHTML = `<div class="kwm-loading-hint">—</div>`;
    if ($("gwmRankUp")) $("gwmRankUp").innerHTML = `<div class="kwm-loading-hint">—</div>`;
  }
};

if ($("gearDexSearch")) $("gearDexSearch").addEventListener("input", renderGearDexFull);
if ($("gearSlotFilter")) $("gearSlotFilter").addEventListener("change", renderGearDexFull);

/* ===== 5. In-App Map Download + Real Points Overlay ===== */
const PIN_COLORS = ["#fbbf24", "#38bdf8", "#4ade80", "#f472b6", "#c084fc", "#fb923c", "#2dd4bf", "#f87171", "#a3e635", "#60a5fa", "#e879f9", "#facc15"];

const bmapState = {
  expandedCats: new Set(["landmark"]),
  hiddenSubKeys: new Set(), // "catKey|itemLabel"
  sideTab: "items", // items | favs
  search: "",
  selectedPinId: null,
};

function bmapAbsIcon(url) {
  if (!url) return "";
  if (url.startsWith("http")) return url;
  return `https://azupuro.com${url.startsWith("/") ? "" : "/"}${url}`;
}

function bmapGetFavs() {
  try {
    const raw = localStorage.getItem("ap_bmap_favs_v1");
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr : []);
  } catch (_) {
    return new Set();
  }
}

function bmapGetFound() {
  try {
    const raw = localStorage.getItem("ap_bmap_found_v1");
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr : []);
  } catch (_) {
    return new Set();
  }
}

window.mapToggleExpandCat = (key) => {
  if (bmapState.expandedCats.has(key)) bmapState.expandedCats.delete(key);
  else bmapState.expandedCats.add(key);
  renderMapCategoryBar();
};

window.mapToggleCatSwitch = (ev, key) => {
  if (ev) ev.stopPropagation();
  if (fullSyncState.mapActiveCats.has(key)) {
    fullSyncState.mapActiveCats.delete(key);
  } else {
    fullSyncState.mapActiveCats.add(key);
    bmapState.expandedCats.add(key);
  }
  renderMapCategoryBar();
  renderMapDataPins();
};

window.mapToggleSubItem = (catKey, label) => {
  const k = `${catKey}|${label}`;
  if (!fullSyncState.mapActiveCats.has(catKey)) {
    // Enable category and hide all others except this one
    fullSyncState.mapActiveCats.add(catKey);
    const cat = (fullSyncState.mapAreaData?.categories || []).find((c) => c.key === catKey);
    for (const nm of cat?.names || []) {
      if (nm.label !== label) bmapState.hiddenSubKeys.add(`${catKey}|${nm.label}`);
    }
    bmapState.hiddenSubKeys.delete(k);
  } else if (bmapState.hiddenSubKeys.has(k)) {
    bmapState.hiddenSubKeys.delete(k);
  } else {
    bmapState.hiddenSubKeys.add(k);
  }
  renderMapCategoryBar();
  renderMapDataPins();
};

window.mapToggleSubFav = (ev, catKey, label) => {
  if (ev) ev.stopPropagation();
  const favs = bmapGetFavs();
  const k = `${catKey}|${label}`;
  if (favs.has(k)) favs.delete(k);
  else favs.add(k);
  try {
    localStorage.setItem("ap_bmap_favs_v1", JSON.stringify([...favs]));
  } catch (_) {}
  renderMapCategoryBar();
};

window.mapSetSideTab = (tab) => {
  bmapState.sideTab = tab === "favs" ? "favs" : "items";
  if ($("bmTabItems")) $("bmTabItems").classList.toggle("active", bmapState.sideTab === "items");
  if ($("bmTabFavs")) $("bmTabFavs").classList.toggle("active", bmapState.sideTab === "favs");
  renderMapCategoryBar();
};

window.mapPresetExplore = () => {
  fullSyncState.mapActiveCats.clear();
  bmapState.hiddenSubKeys.clear();
  fullSyncState.mapActiveCats.add("landmark");
  fullSyncState.mapActiveCats.add("explore");
  fullSyncState.mapActiveCats.add("chest");
  fullSyncState.mapActiveCats.add("collect");
  bmapState.expandedCats = new Set(["landmark", "explore"]);
  renderMapCategoryBar();
  renderMapDataPins();
};

window.mapPresetHideAll = () => {
  fullSyncState.mapActiveCats.clear();
  bmapState.hiddenSubKeys.clear();
  if ($("mapPinCard")) $("mapPinCard").style.display = "none";
  renderMapCategoryBar();
  renderMapDataPins();
};

window.mapTogglePinFound = (pinId) => {
  const f = bmapGetFound();
  const key = String(pinId);
  if (f.has(key)) f.delete(key);
  else f.add(key);
  try {
    localStorage.setItem("ap_bmap_found_v1", JSON.stringify([...f]));
  } catch (_) {}
  renderMapDataPins();
  if (bmapState.selectedPinId !== null) mapOpenPinCard(bmapState.selectedPinId);
};

window.mapOpenPinCard = (pinId) => {
  const card = $("mapPinCard");
  const area = fullSyncState.mapAreaData;
  if (!card || !area) return;
  const p = (area.points || []).find((x) => x.i === pinId);
  if (!p) {
    card.style.display = "none";
    return;
  }
  bmapState.selectedPinId = pinId;
  const isZh = currentLang === "zh";
  const ic = p.k && area.icons ? area.icons[String(p.k)] : null;
  const cat = (area.categories || []).find((c) => c.key === p.c);
  const iconUrl = bmapAbsIcon(ic?.url || cat?.icon || "");
  const title = isZh ? trData(p.n || cat?.label || p.c) : (p.n || cat?.label || p.c);
  const note = p.w ? (isZh ? trData(p.w) : p.w) : "";
  const isFound = bmapGetFound().has(String(pinId));
  card.style.display = "flex";
  card.innerHTML = `
    <div style="display:flex;align-items:center;gap:10px">
      ${iconUrl ? `<img src="${iconUrl}" style="width:36px;height:36px;object-fit:contain;flex-shrink:0" alt="" />` : ""}
      <div style="min-width:0;flex:1">
        <div style="font-size:14px;font-weight:800">${escapeHtml(title)}</div>
        <div style="font-size:11px;color:var(--muted)">${escapeHtml(mapCatLabel(cat?.label || p.c))} · (${Math.round(p.x)}, ${Math.round(p.y)})</div>
      </div>
      <button type="button" class="btn btn-sm" style="padding:2px 7px" onclick="$('mapPinCard').style.display='none'">✕</button>
    </div>
    ${note ? `<div style="font-size:12px;color:#cbd5e1;line-height:1.5">${escapeHtml(note)}</div>` : ""}
    <div style="display:flex;gap:8px;align-items:center">
      <button type="button" class="btn btn-sm ${isFound ? "btn-primary" : ""}" onclick="mapTogglePinFound(${pinId})">
        ${isFound ? (isZh ? "✅ 已標記找到（點擊取消）" : "✅ 発見済み") : (isZh ? "☑️ 標記為已找到" : "☑️ 発見済みにする")}
      </button>
    </div>`;
};

if ($("mapPointSearch")) {
  $("mapPointSearch").addEventListener("input", () => {
    bmapState.search = ($("mapPointSearch").value || "").trim().toLowerCase();
    renderMapCategoryBar();
    renderMapDataPins();
  });
}

function renderMapDataPins() {
  const layer = $("mapDataPinsLayer");
  const img = $("mapImg");
  const area = fullSyncState.mapAreaData;
  if (!layer || !img || !area || !img.naturalWidth) {
    if (layer) layer.innerHTML = "";
    if ($("bmShownCount")) $("bmShownCount").textContent = "0 / 0";
    return;
  }
  const size = area.size || 2048;
  const sx = img.naturalWidth / size;
  const sy = img.naturalHeight / size;
  const icons = area.icons || {};
  const catMap = Object.fromEntries((area.categories || []).map((c) => [c.key, c]));
  const foundSet = bmapGetFound();
  const q = bmapState.search;
  const isZh = currentLang === "zh";

  const pts = (area.points || []).filter((p) => {
    if (q) {
      const nm = p.n || "";
      const hay = `${nm} ${trData(nm)} ${p.c}`.toLowerCase();
      return hay.includes(q);
    }
    if (!fullSyncState.mapActiveCats.has(p.c)) return false;
    if (p.n && bmapState.hiddenSubKeys.has(`${p.c}|${p.n}`)) return false;
    return true;
  });

  if ($("bmShownCount")) {
    $("bmShownCount").textContent = `${pts.length.toLocaleString()} / ${(area.points || []).length.toLocaleString()}`;
  }

  const capped = pts.slice(0, 1200);
  layer.innerHTML = capped
    .map((p) => {
      const px = (p.x || 0) * sx;
      const py = (p.y || 0) * sy;
      const ic = p.k ? icons[String(p.k)] : null;
      const url = bmapAbsIcon(ic?.url || catMap[p.c]?.icon || "");
      const isPin = !!(ic && ic.pin);
      const isFound = foundSet.has(String(p.i));
      const label = isZh ? trData(p.n || catMap[p.c]?.label || p.c) : (p.n || catMap[p.c]?.label || p.c);
      if (url) {
        return `<div class="map-img-pin ${isPin ? "is-pin" : ""} ${isFound ? "found" : ""}" style="left:${px}px;top:${py}px" data-label="${escapeHtml(label)}" onclick="mapOpenPinCard(${p.i})"><img src="${url}" loading="lazy" alt="" /></div>`;
      }
      return `<div class="map-data-pin dot-pin" style="left:${px}px;top:${py}px;--pin-col:${catMap[p.c]?.color || "#fbbf24"}" data-label="${escapeHtml(label)}" onclick="mapOpenPinCard(${p.i})"></div>`;
    })
    .join("");
}

const MAP_CAT_ZH = {
  "探索": "探索",
  "宝箱": "寶箱",
  "キボ完全体": "奇波完全體",
  "キボ": "奇波",
  "敵対": "敵對怪物",
  "採集-果実": "採集-果實",
  "採集-薬草": "採集-藥草",
  "採集-建材": "採集-建材",
  "採集-鉱石": "採集-礦石",
  "採集-その他": "採集-其他",
  "採集-花": "採集-花卉",
  "採集-食材": "採集-食材",
  "収集物": "收集物",
  "地標": "地標",
  "ワープ": "傳送點",
  "NPC": "NPC",
};

function mapCatLabel(raw) {
  if (currentLang !== "zh") return raw;
  return MAP_CAT_ZH[raw] || trData(raw);
}

function renderMapCategoryBar() {
  const bar = $("mapCatBar");
  const area = fullSyncState.mapAreaData;
  const isZh = currentLang === "zh";
  const favs = bmapGetFavs();
  if ($("bmFavNum")) $("bmFavNum").textContent = String(favs.size);
  if ($("bmAreaName0")) $("bmAreaName0").textContent = isZh ? "新芽山谷" : "芽吹の谷";
  if ($("bmAreaName1")) $("bmAreaName1").textContent = isZh ? "弗利斯" : "フリス";
  if ($("bmAreaName2")) $("bmAreaName2").textContent = isZh ? "夏露露村" : "シャルル村";
  if ($("btnMapOnlyExplore")) $("btnMapOnlyExplore").textContent = isZh ? "只看探索" : "探索だけ";
  if ($("btnMapHideAll")) $("btnMapHideAll").textContent = isZh ? "全部隱藏" : "すべて隠す";
  if ($("bmFooterLbl")) $("bmFooterLbl").textContent = isZh ? "地圖顯示中的地點" : "地図に出している地点";

  if (!bar) return;
  if (!area || !area.categories) {
    bar.innerHTML = `<div style="font-size:12px;color:var(--muted);padding:14px;text-align:center">${isZh ? "正在載入區域地點資料…" : "地点データ読込中…"}</div>`;
    return;
  }

  const q = bmapState.search;
  if (bmapState.sideTab === "favs") {
    const favRows = [];
    for (const c of area.categories) {
      for (const nm of c.names || []) {
        const k = `${c.key}|${nm.label}`;
        if (!favs.has(k)) continue;
        const checked = fullSyncState.mapActiveCats.has(c.key) && !bmapState.hiddenSubKeys.has(k);
        const disp = isZh ? trData(nm.label) : nm.label;
        const escLbl = nm.label.replace(/'/g, "\\'");
        favRows.push(`
          <div class="bmap-item ${checked ? "" : "off"}" onclick="mapToggleSubItem('${c.key}','${escLbl}')">
            ${nm.icon ? `<img src="${bmapAbsIcon(nm.icon)}" loading="lazy" alt="" />` : ""}
            <span class="bmap-item-name">${escapeHtml(disp)}</span>
            <button type="button" class="bmap-item-fav on" onclick="mapToggleSubFav(event,'${c.key}','${escLbl}')">★</button>
            <span class="bmap-item-cnt">${nm.count || 0}</span>
            <input type="checkbox" ${checked ? "checked" : ""} onclick="event.stopPropagation(); mapToggleSubItem('${c.key}','${escLbl}')" />
          </div>`);
      }
    }
    bar.innerHTML = favRows.length
      ? favRows.join("")
      : `<div style="font-size:12px;color:var(--muted);padding:18px;text-align:center">${isZh ? "尚未收藏項目，點選項目旁的 ☆ 即可加入我的收藏✦" : "お気に入りはまだありません（☆で追加）"}</div>`;
    return;
  }

  bar.innerHTML = area.categories
    .map((c) => {
      const isOn = fullSyncState.mapActiveCats.has(c.key);
      const names = (c.names || []).filter((nm) => {
        if (!q) return true;
        return `${nm.label} ${trData(nm.label)}`.toLowerCase().includes(q);
      });
      if (q && !names.length && !`${c.label} ${mapCatLabel(c.label)}`.toLowerCase().includes(q)) {
        return "";
      }
      const isExp = !!q || bmapState.expandedCats.has(c.key);
      const subHtml = isExp && names.length
        ? `<div class="bmap-sublist">${names
            .map((nm) => {
              const k = `${c.key}|${nm.label}`;
              const checked = isOn && !bmapState.hiddenSubKeys.has(k);
              const isFav = favs.has(k);
              const disp = isZh ? trData(nm.label) : nm.label;
              const escLbl = nm.label.replace(/'/g, "\\'");
              return `
                <div class="bmap-item ${checked ? "" : "off"}" onclick="mapToggleSubItem('${c.key}','${escLbl}')">
                  ${nm.icon ? `<img src="${bmapAbsIcon(nm.icon)}" loading="lazy" alt="" />` : ""}
                  <span class="bmap-item-name" title="${escapeHtml(disp)}">${escapeHtml(disp)}</span>
                  <button type="button" class="bmap-item-fav ${isFav ? "on" : ""}" onclick="mapToggleSubFav(event,'${c.key}','${escLbl}')">${isFav ? "★" : "☆"}</button>
                  <span class="bmap-item-cnt">${nm.count || 0}</span>
                  <input type="checkbox" ${checked ? "checked" : ""} onclick="event.stopPropagation(); mapToggleSubItem('${c.key}','${escLbl}')" />
                </div>`;
            })
            .join("")}</div>`
        : "";
      return `
        <div class="bmap-cat">
          <div class="bmap-cat-head" onclick="mapToggleExpandCat('${c.key}')">
            ${c.icon ? `<img class="bmap-cat-icon" src="${bmapAbsIcon(c.icon)}" loading="lazy" alt="" />` : ""}
            <span class="bmap-cat-title">${escapeHtml(mapCatLabel(c.label || c.key))}</span>
            <span class="bmap-cat-meta">${c.count || 0} ${isZh ? "地點" : "地点"} ${isExp ? "▴" : "▾"}</span>
            <button type="button" class="bmap-switch ${isOn ? "on" : ""}" onclick="mapToggleCatSwitch(event,'${c.key}')" aria-label="toggle"></button>
          </div>
          ${subHtml}
        </div>`;
    })
    .join("");
}

window.toggleMapCat = (key) => {
  if (fullSyncState.mapActiveCats.has(key)) fullSyncState.mapActiveCats.delete(key);
  else fullSyncState.mapActiveCats.add(key);
  renderMapCategoryBar();
  renderMapDataPins();
};

let _mapLoadSeq = 0;
const _origLoadSelectedMap = loadSelectedMap;
loadSelectedMap = async function () {
  const seq = ++_mapLoadSeq;
  const name = $("mapSelect").value;
  fullSyncState.mapAreaData = null;
  fullSyncState.mapActiveCats.clear();
  renderMapCategoryBar();
  renderMapDataPins();
  _origLoadSelectedMap();
  try {
    const pts = await api(`/api/map/points?name=${encodeURIComponent(name)}`);
    if (seq !== _mapLoadSeq || $("mapSelect").value !== name) return;
    if (pts && Array.isArray(pts.categories)) {
      fullSyncState.mapAreaData = pts;
      // Enable first category by default if present
      if (pts.categories[0]) fullSyncState.mapActiveCats.add(pts.categories[0].key);
      renderMapCategoryBar();
      const img = $("mapImg");
      const draw = () => {
        if (seq === _mapLoadSeq && $("mapSelect").value === name) renderMapDataPins();
      };
      if (img.complete && img.naturalWidth > 0) draw();
      img.addEventListener("load", draw, { once: true });
    }
  } catch {
    // Points optional if map not yet downloaded
  }
};

if ($("btnMapDownload")) {
  $("btnMapDownload").addEventListener("click", async () => {
    const btn = $("btnMapDownload");
    const name = $("mapSelect").value;
    btn.disabled = true;
    const orig = btn.textContent;
    btn.textContent = currentLang === "zh" ? "⏳ 下載地圖與標點中…" : "⏳ ダウンロード中…";
    try {
      const res = await api("/api/map/download", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      toast(
        currentLang === "zh"
          ? `地圖下載完成 (${res.size_kb} KB)✦ 正在載入…`
          : `地図のダウンロード完了 (${res.size_kb} KB)✦`
      );
      loadSelectedMap();
    } catch (e) {
      toast((currentLang === "zh" ? "下載失敗：" : "ダウンロード失敗：") + e.message);
    } finally {
      btn.disabled = false;
      btn.textContent = orig;
    }
  });
}

// Override old renderAllWikiPages so gearset/kibodex don't get overwritten by tiny sample arrays
const _origRenderAllWikiV6 = renderAllWikiPages;
renderAllWikiPages = function () {
  _origRenderAllWikiV6();
  if (fullSyncState.kibos.length) {
    renderKiboDexFull();
    renderFullSkillsTable();
  }
  if (fullSyncState.gearOpt) {
    renderGearDexFull();
  }
};

// Trigger full DB load right after startup
loadFullSyncedDatabases();
applyLang(currentLang);


/* =====================================================================
   v0.6.1 Complete i18n Dictionary (Zero leftover Japanese in zh-TW mode)
   ===================================================================== */
Object.assign(I18N.zh, {
  kpi_total_lbl: "累計觀測次數",
  kpi_five_lbl: "★5 獲得數・出貨率",
  kpi_avg_lbl: "★5 平均出貨抽數",
  kpi_avg_sub: "越低代表運氣越好",
  kpi_grade_lbl: "星運等級評價",
  kpi_no_data: "尚無資料",
  empty_title: "尚未有觀測紀錄",
  empty_desc: "使用遊戲「履歷」OCR 自動採集，或匯入現有的 UIGF JSON 檔案，這裡就會顯示保底計數、★5 出貨統計與星運評價✦",
  empty_btn_ocr: "📷 前往 OCR 採集",
  empty_btn_imp: "📥 匯入 JSON 檔案",
  empty_btn_demo: "✨ 載入範例資料預覽",
  hist_all_pools: "全部卡池",
  hist_all_banners: "全部具體卡池",
  hist_all_ranks: "全部稀有度",
  hist_r5: "僅 ★5",
  hist_r4: "僅 ★4",
  hist_r3: "僅 ★3",
  hist_sort_new: "時間：最新 → 最舊",
  hist_sort_old: "時間：最舊 → 最新",
  hist_sort_r5: "星級：★5 → ★3",
  hist_sort_r3: "星級：★3 → ★5",
  hist_clear_profile: "🗑️ 清除本帳號紀錄",
  role_burst: "爆發",
  role_break: "破壞",
  role_amp: "增幅",
  kd_pick_hint: "點選中間任一奇波即可檢視 3 個對決技能與特性✦",
  mk_sort_gain: "淨利潤",
  mk_sort_time: "單位時間",
  mk_sort_ratio: "倍率",
  bl_all_r: "全部品質",
  bl_r5: "金色 (★5)",
  bl_r4: "紫色 (★4)",
  bl_r3: "藍色 (★3)",
  bl_r2: "綠色 (★2)",
  bl_r1: "白色 (★1)",
  all_categories: "全部分類",
  tp_r1: "一般奇波 (Rare 1)",
  tp_r2: "稀有奇波 (Rare 2)",
  tp_r3: "史詩奇波 (Rare 3)",
  tp_r4: "傳說奇波 (Rare 4)",
  hist_search_ph: "搜尋角色／星靈名稱…",
  hist_manual_add: "＋ 手動新增 1 筆",
  th_pool: "觀測卡池",
  th_banner: "具體卡池",
  th_rank: "星級",
  th_name: "名稱",
  th_time: "時間",
  th_src: "來源",
  ocr_sec1: "1. 辨識區域校準（自動對應 1080p / 2K）",
  ocr_sec1_sub: "載入抽卡紀錄截圖，拖曳框線對齊清單區域並儲存座標。",
  ocr_snap: "🖥️ 擷取螢幕",
  ocr_upload: "🖼️ 載入截圖",
  ocr_tool_list: "🟦 紀錄清單框（拖曳）",
  ocr_tool_page: "🟪 頁碼區域框（拖曳）",
  ocr_tool_pool: "🩷 卡池區域框（拖曳）",
  ocr_tool_next: "🟡 下一頁按鈕（點擊）",
  ocr_canvas_empty: "尚未載入截圖。<br />點擊上方 <strong>「🖼️ 載入截圖」</strong> 或 <strong>「🖥️ 擷取螢幕」</strong>，<br />即可直接在圖片上拖曳對齊抽卡紀錄區域✦",
  ocr_rows_lbl: "每頁行數:",
  ocr_delay_lbl: "翻頁間隔(秒):",
  ocr_reset_roi: "🎯 16:9 預設座標",
  ocr_save_roi: "💾 儲存座標",
  ocr_test: "🔍 測試辨識此圖",
  ocr_sec2: "2. 自動翻頁 OCR 採集",
  ocr_sec2_sub: "開啟遊戲「觀測紀錄」第 1 頁後按下開始，3 秒後會自動辨識並翻頁。（若遊戲以系統管理員啟動，本工具也請以系統管理員執行）",
  ocr_pool_lbl: "目標卡池",
  ocr_maxp_lbl: "最大頁數",
  ocr_caughtup: "遇整頁重複時提前停止（預設關閉：已存在紀錄自動 Skip 並繼續翻下一頁核對到底）",
  ocr_autopool: "🎯 自動偵測左側卡池分頁（免手動切換目標卡池）",
  ocr_stat_maxp: "偵測最大頁數",
  ocr_stat_maxpulls: "最大總抽數（格×頁）",
  ocr_stat_integrity: "抽數完整度",
  ocr_stat_idle: "尚未偵測頁碼",
  ocr_btn_toend: "⚡ 一次掃到底（全頁）",
  ocr_btn_allpools: "🚀 全卡池一鍵連掃",
  ocr_btn_auto: "▶ 自動翻頁採集",
  ocr_btn_watch: "🖐️ 手動翻頁常時監視",
  ocr_btn_stop: "■ 停止 (F8)",
  ocr_log_wait: "待機中… 請先校準座標後再開始採集。",
  ocr_preview_title: "測試 OCR 辨識結果預覽",
  ocr_commit: "＋ 儲存此辨識結果",
  ocr_preview_hint: "點擊「🔍 測試辨識此圖」後，會以 HSV 色相判定 ★5/★4/★3 並顯示日文 OCR 辨識結果。",
  sim_title: "🎲 觀測模擬器（角色 90 抽／靈子 80 抽・100% 不歪）",
  sim_sub: "依照官方真實機率（角色 0.8%／90 天井、靈子 1.2%／80 天井、限定池出金 100% 不歪、10 連必出 ★4）與真實角色／靈子池模擬。",
  sim_btn1: "✦ 單抽觀測",
  sim_btn10: "✦ 十連觀測",
  sim_st_total: "累計模擬抽數",
  sim_st_pity: "目前保底計數",
  sim_st_five: "★5 獲得（平均抽數）",
  sim_st_guar: "限定池規則",
  dex_search_ph: "搜尋角色名稱…",
  dex_all_r: "全部星級",
  dex_all_role: "全部職業",
  team_title: "⚔️ 編隊覆蓋率分析（元素缺口檢查・3 人小隊）",
  team_sub: "依角色主／副元素自動計算對全 10 元素的最大倍率與最佳補位角色。",
  team_clear: "清空編隊",
  matrix_title: "10×10 元素相剋表（列＝我方攻擊 → 欄＝敵方元素｜克制 1.25× / 被克 0.75×）",
  bak_title: "UIGF v4.0 / JSON 備份管理",
  bak_sub: "所有觀測紀錄皆以 JSON 儲存在本機 <code>data/profiles/</code> 資料夾。建議在遊戲超過 180 天清除舊紀錄前定期匯出備份。",
  bak_exp: "📤 匯出 UIGF v4.0 JSON",
  bak_imp: "📥 匯入 JSON 檔案",
  bak_demo: "✨ 載入範例資料預覽",
  bak_clear: "🗑️ 清空目前 UID 所有紀錄",
});

Object.assign(I18N.ja, {
  kpi_total_lbl: "累計観測回数",
  kpi_five_lbl: "★5 獲得数・出現率",
  kpi_avg_lbl: "★5 平均獲得回数",
  kpi_avg_sub: "低いほど神引き傾向",
  kpi_grade_lbl: "星運ランク評価",
  kpi_no_data: "データなし",
  empty_title: "まだ観測記録がありません",
  empty_desc: "ゲームの「履歴」画面を OCR で自動採集するか、既存の UIGF JSON ファイルを読み込むと、ここに天井カウント・★5 推移・星運ランクが表示されます✦",
  empty_btn_ocr: "📷 OCR 採集へ進む",
  empty_btn_imp: "📥 JSON を読み込む",
  empty_btn_demo: "✨ 見本データで表示を確認",
  hist_all_pools: "すべてのガチャ",
  hist_all_banners: "すべてのガチャ名",
  hist_all_ranks: "全レアリティ",
  hist_r5: "★5 のみ",
  hist_r4: "★4 のみ",
  hist_r3: "★3 のみ",
  hist_sort_new: "日時：新しい順",
  hist_sort_old: "日時：古い順",
  hist_sort_r5: "レア度：★5 → ★3",
  hist_sort_r3: "レア度：★3 → ★5",
  hist_clear_profile: "🗑️ このアカウントの履歴を全消去",
  role_burst: "爆発",
  role_break: "破壊",
  role_amp: "増幅",
  kd_pick_hint: "中央のキボを選択すると、3つのデュエル技と特性が表示されます✦",
  mk_sort_gain: "純利益",
  mk_sort_time: "単位時間",
  mk_sort_ratio: "倍率",
  bl_all_r: "全レアリティ",
  bl_r5: "金 (★5)",
  bl_r4: "紫 (★4)",
  bl_r3: "青 (★3)",
  bl_r2: "緑 (★2)",
  bl_r1: "白 (★1)",
  all_categories: "全カテゴリ",
  tp_r1: "一般キボ (Rare 1)",
  tp_r2: "レアキボ (Rare 2)",
  tp_r3: "エピックキボ (Rare 3)",
  tp_r4: "レジェンドキボ (Rare 4)",
  hist_search_ph: "名前で検索…",
  hist_manual_add: "＋ 1件手動追加",
  th_pool: "ガチャ種別",
  th_banner: "ガチャ名",
  th_rank: "レア",
  th_name: "名前",
  th_time: "日時",
  th_src: "取得元",
  ocr_sec1: "1. 認識エリア校準（1080p / 2K 自動対応）",
  ocr_sec1_sub: "履歴画面のスクショを読み込み、枠をドラッグして座標を保存します。",
  ocr_snap: "🖥️ 画面キャプチャ",
  ocr_upload: "🖼️ スクショ読込",
  ocr_tool_list: "🟦 履歴リスト枠（ドラッグ）",
  ocr_tool_page: "🟪 ページ番号枠（ドラッグ）",
  ocr_tool_pool: "🩷 ガチャ種別枠（ドラッグ）",
  ocr_tool_next: "🟡 次ページボタン（クリック）",
  ocr_canvas_empty: "まだスクショが読み込まれていません。<br />上の <strong>「🖼️ スクショ読込」</strong> または <strong>「🖥️ 画面キャプチャ」</strong> を押すと、<br />画像上で直接ドラッグして履歴エリアを合わせられます✦",
  ocr_rows_lbl: "1ページの行数:",
  ocr_delay_lbl: "ページ送り間隔(秒):",
  ocr_reset_roi: "🎯 16:9 既定座標",
  ocr_save_roi: "💾 座標を保存",
  ocr_test: "🔍 この画像をテスト OCR",
  ocr_sec2: "2. 自動ページ送り OCR 採集",
  ocr_sec2_sub: "ゲームの「履歴」1ページ目を開いた状態で開始すると、3秒後に自動で読み取り＆ページ送りを行います。（ゲームが管理者権限の場合は本ツールも管理者で起動してください）",
  ocr_pool_lbl: "対象ガチャ",
  ocr_maxp_lbl: "最大ページ",
  ocr_caughtup: "全件重複ページで途中停止（既定OFF：既存記録はスキップして次ページへ継続照合）",
  ocr_autopool: "🎯 左側のガチャタブを自動検出（手動切替不要）",
  ocr_stat_maxp: "検出最大ページ",
  ocr_stat_maxpulls: "最大総回数（枠×頁）",
  ocr_stat_integrity: "取得完全性",
  ocr_stat_idle: "ページ未検出",
  ocr_btn_toend: "⚡ 最終頁まで一気取得",
  ocr_btn_allpools: "🚀 全ガチャ一括取得",
  ocr_btn_auto: "▶ 自動めくり取得",
  ocr_btn_watch: "🖐️ 手動めくり常時監視",
  ocr_btn_stop: "■ 停止 (F8)",
  ocr_log_wait: "待機中… 座標を校準してから開始してください。",
  ocr_preview_title: "テスト OCR 結果プレビュー",
  ocr_commit: "＋ この結果を保存",
  ocr_preview_hint: "「🔍 この画像をテスト OCR」を押すと、HSV 色相による ★5/★4/★3 判定と日本語テキスト認識結果がここに表示されます。",
  sim_title: "🎲 観測シミュレーター（キャラ 90 天井／アニマ 80 天井・すり抜けなし）",
  sim_sub: "公式仕様（キャラ 0.8%・90天井／アニマ 1.2%・80天井・限定ガチャすり抜けなし・10連★4確定）と実キャラ／アニマで模擬します。",
  sim_btn1: "✦ 1回観測",
  sim_btn10: "✦ 10連観測",
  sim_st_total: "累計模擬回数",
  sim_st_pity: "現在天井カウント",
  sim_st_five: "★5 獲得（平均回数）",
  sim_st_guar: "限定ガチャ仕様",
  dex_search_ph: "キャラ名・読みで検索…",
  dex_all_r: "全レア",
  dex_all_role: "全職業",
  team_title: "⚔️ 編成カバー率分析（属性穴チェック・3人小隊）",
  team_sub: "キャラのメイン＋サブ属性から全10属性への最大ダメージ倍率と最適な補完キャラを自動計算します。",
  team_clear: "編成クリア",
  matrix_title: "10×10 属性相性マトリクス（行＝攻撃側 → 列＝敵側｜有利 1.25× / 不利 0.75×）",
  bak_title: "UIGF v4.0 / JSON バックアップ管理",
  bak_sub: "すべてのガチャ履歴はローカルの <code>data/profiles/</code> に JSON で保存されます。180日を過ぎてゲーム内から消える前に定期的にエクスポートしておくと安心です。",
  bak_exp: "📤 UIGF v4.0 JSON を保存",
  bak_imp: "📥 JSON ファイルをインポート",
  bak_demo: "✨ 見本データ（デモ）を読み込む",
  bak_clear: "🗑️ 現在UIDの記録を全消去",
});

const _origApplyLangV61 = applyLang;
applyLang = function (lang) {
  _origApplyLangV61(lang);
  const dict = I18N[currentLang];
  document.querySelectorAll("[data-i18n-ph]").forEach((el) => {
    const k = el.getAttribute("data-i18n-ph");
    if (dict[k]) el.setAttribute("placeholder", dict[k]);
  });
  if (state.data) {
    renderAll();
  }
};
applyLang(currentLang);


/* =====================================================================
   v0.6.2 1:1 Synced Kibo Duel Tier (21 Masters), 32 Meta Teams & 90 Opponents
   ===================================================================== */
Object.assign(I18N.zh, {
  kftier_desc: "統計星冠盃大師段位以上 21 名玩家的實戰採用人數分級（越多人採用段位越高）。點擊奇波頭貼可查看特性與最常搭配的隊友✦",
  lbl_el_filter: "元素",
  lbl_role_filter: "定位",
  lbl_cost_filter: "Cost",
  kfopp_title: "👥 星冠盃對手陣容與弱點對策（90 位 NPC）",
  kfskills_title: "💥 技能威力排行",
  kfskills_desc: "依元素由高到低排列奇波對決的特殊技能威力。雙屬性奇波會同時出現在兩個元素排行中，點擊任一奇波可檢視完整 3 招技能與特性✦",
  dmg_search_ph: "搜尋奇波 / 技能名…",
  dmg_ranking_head: "各屬性威力排行",
});
Object.assign(I18N.ja, {
  kftier_desc: "星冠杯でマスター以上に届いた21人のうち、何人が使っていたかで段を付けました。キボを押すと、特性と一緒に使われるキボが見られます。",
  lbl_el_filter: "属性",
  lbl_role_filter: "役割",
  lbl_cost_filter: "コスト",
  kfopp_title: "👥 対戦相手の編成と弱点対策（90名）",
  kfskills_title: "💥 技の威力ランキング",
  kfskills_desc: "キボファイトで使う特殊スキルの威力を、属性ごとに強い順で並べました。2属性のキボは両方に出ます。",
  dmg_search_ph: "キボ名・技名で検索…",
  dmg_ranking_head: "属性ごとの順位",
});

const duelMetaState = {
  data: null,
  tierEl: "all",
  tierRole: "all",
};

async function loadKiboDuelMeta() {
  try {
    const res = await api("/api/wiki/kibo-duel-meta");
    if (res && Array.isArray(res.tier) && res.tier.length) {
      duelMetaState.data = res;
      renderSyncedTierBoard();
      renderSyncedTeams();
      renderSyncedOpponents();
    }
  } catch (e) {
    console.error("Failed loading kibo_duel_meta:", e);
  }
}

function renderSyncedTierBoard() {
  const meta = duelMetaState.data;
  if (!meta || !$("kfTierBoard")) return;
  const isZh = currentLang === "zh";
  const totalUsers = meta.tier_total_users || 21;

  // Filter bars
  if ($("tierElBar")) {
    const els = ["all", "火", "水", "雷", "地", "風", "木", "氷", "光", "闇"];
    $("tierElBar").innerHTML = els
      .map((e) => {
        const act = duelMetaState.tierEl === e ? "active" : "";
        const lbl = e === "all" ? (isZh ? "全部" : "すべて") : elJaLabel(e);
        const col = e === "all" ? "" : `style="color:${elJaColor(e)}"`;
        return `<button type="button" class="kd-chip ${act}" ${col} onclick="setTierFilter('el','${e}')">${lbl}</button>`;
      })
      .join("");
  }
  if ($("tierRoleBar")) {
    const roles = ["all", "近接", "遠隔", "生存", "回復", "支援"];
    $("tierRoleBar").innerHTML = roles
      .map((r) => {
        const act = duelMetaState.tierRole === r ? "active" : "";
        const lbl = r === "all" ? (isZh ? "全部" : "すべて") : roleLabel(r);
        return `<button type="button" class="kd-chip ${act}" onclick="setTierFilter('role','${r}')">${lbl}</button>`;
      })
      .join("");
  }

  const tierDefs = [
    { key: "S", subZh: "半數以上採用", subJa: "半数を超える" },
    { key: "A", subZh: "4 人以上", subJa: "4人以上" },
    { key: "B", subZh: "2–3 人", subJa: "2〜3人" },
    { key: "C", subZh: "1 人", subJa: "1人" },
  ];

  $("kfTierBoard").innerHTML = tierDefs
    .map((td) => {
      const items = meta.tier.filter((k) => {
        if (k.tier !== td.key) return false;
        if (duelMetaState.tierEl !== "all" && !(k.el || []).includes(duelMetaState.tierEl)) return false;
        if (duelMetaState.tierRole !== "all" && k.role !== duelMetaState.tierRole) return false;
        return true;
      });
      if (!items.length) return "";

      const cardsHtml = items
        .map((k) => {
          const elCol = elJaColor((k.el || [])[0] || "無");
          const pct = Math.min(100, Math.round((k.count / totalUsers) * 100));
          const kName = trData(k.n);
          const kJob = trData(k.job || "");
          const kGet = k.get ? trData(typeof k.get === "string" ? k.get : "") : "";
          return `
            <div class="tier-card" style="--tier-el-col:${elCol}" onclick="showTierKiboDetail('${k.id}')">
              <div class="tier-img-box">
                <img loading="lazy" src="/api/asset/kibo/${k.id}.webp" alt="${escapeHtml(kName)}" />
                <span class="tier-cost-corner">${k.c}</span>
              </div>
              <div class="tier-kibo-name">${escapeHtml(kName)}</div>
              <div class="tier-usage">${k.count}<small> / ${totalUsers}${isZh ? "人" : "人"}</small></div>
              <div class="tier-bar"><div class="tier-bar-fill" style="width:${pct}%"></div></div>
              <div class="tier-job">${escapeHtml(kJob)}</div>
              ${kGet ? `<span class="tier-get-pill">${escapeHtml(kGet)}</span>` : ""}
            </div>`;
        })
        .join("");

      return `
        <div class="tier-row">
          <div class="tier-badge-col tier-${td.key}">
            <div class="tier-letter">${td.key}</div>
            <div class="tier-sub-lbl">${isZh ? td.subZh : td.subJa}</div>
          </div>
          <div class="tier-cards">${cardsHtml}</div>
        </div>`;
    })
    .join("");
}

window.setTierFilter = (kind, val) => {
  if (kind === "el") duelMetaState.tierEl = val;
  if (kind === "role") duelMetaState.tierRole = val;
  renderSyncedTierBoard();
};

window.showTierKiboDetail = (kid) => {
  const meta = duelMetaState.data;
  if (!meta) return;
  const k = meta.tier.find((x) => x.id === kid);
  if (!k) return;
  const isZh = currentLang === "zh";
  const matesHtml = (k.mates || [])
    .slice(0, 6)
    .map(([idx, cnt]) => {
      const m = meta.tier[idx];
      if (!m) return "";
      return `
        <div style="display:flex;flex-direction:column;align-items:center;gap:3px;width:62px;cursor:pointer" onclick="showTierKiboDetail('${m.id}')">
          <img src="/api/asset/kibo/${m.id}.webp" style="width:48px;height:48px;border-radius:9px;object-fit:cover;border:1.5px solid ${elJaColor((m.el||[])[0])}" />
          <div style="font-size:10.5px;color:#f8fafc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;width:100%;text-align:center">${escapeHtml(trData(m.n))}</div>
          <div style="font-size:10px;color:var(--gold)">${cnt} ${isZh ? "人同隊" : "人同席"}</div>
        </div>`;
    })
    .join("");

  const root = $("modalRoot");
  if (!root) return;
  root.innerHTML = `
    <div class="ap-modal-backdrop" id="tierModalBg">
      <div class="ap-modal-box" style="max-width:480px">
        <div class="ap-modal-top-bar"></div>
        <div class="ap-modal-head">
          <div class="ap-modal-title">
            <img src="/api/asset/kibo/${k.id}.webp" style="width:36px;height:36px;border-radius:8px;object-fit:cover;border:1.5px solid ${elJaColor((k.el||[])[0])}" />
            <span>${escapeHtml(trData(k.n))}</span>
            <span class="rank-pill rank-5">Tier ${k.tier} · Cost ${k.c}</span>
          </div>
          <button type="button" class="ap-modal-close" onclick="$('modalRoot').innerHTML=''">✕</button>
        </div>
        <div class="ap-modal-body">
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
            ${(k.el || []).map((e) => `<span class="el-badge" style="color:${elJaColor(e)};border-color:${elJaColor(e)}55">${elJaLabel(e)}</span>`).join("")}
            <span class="role-badge">${escapeHtml(roleLabel(k.role))}</span>
            <span class="role-badge">${isZh ? "採用" : "採用"} ${k.count} / 21${isZh ? "人" : "人"}</span>
            <span class="role-badge">${isZh ? "傳說段位" : "レジェンド"} ${k.legend || 0}</span>
          </div>
          <div class="kd-skill-card" style="border-color:rgba(251,191,36,0.3)">
            <div class="kd-skill-head" style="color:var(--gold)"><span>★ ${isZh ? "強點與特性" : "強み・特性"}</span></div>
            <div style="font-size:12.5px;font-weight:700;color:#fff;margin-bottom:4px">${escapeHtml(trData(k.job || ""))}</div>
            <div class="kd-skill-desc">${escapeHtml(trData(k.trait || ""))}</div>
          </div>
          ${matesHtml ? `<div><div style="font-size:12px;font-weight:700;color:var(--muted);margin-bottom:8px">${isZh ? "最常一起搭配的奇波" : "一緒によく使われるキボ"}</div><div style="display:flex;gap:8px;flex-wrap:wrap">${matesHtml}</div></div>` : ""}
        </div>
        <div class="ap-modal-foot">
          <button type="button" class="btn btn-sm" onclick="$('modalRoot').innerHTML=''">${isZh ? "關閉" : "閉じる"}</button>
          <button type="button" class="btn btn-sm btn-primary" onclick="$('modalRoot').innerHTML=''; openKiboInBuilder('${k.id}')">${isZh ? "在建構器檢視完整 3 技能" : "ビルダーで技を見る"}</button>
        </div>
      </div>
    </div>`;
  $("tierModalBg").addEventListener("click", (e) => {
    if (e.target === $("tierModalBg")) root.innerHTML = "";
  });
};

function renderSyncedTeams() {
  const meta = duelMetaState.data;
  if (!meta || !$("kfTeamsGrid")) return;
  const isZh = currentLang === "zh";
  const kmap = Object.fromEntries(fullSyncState.kibos.map((k) => [k.gameId, k]));

  $("kfTeamsGrid").innerHTML = (meta.teams || [])
    .map((t, idx) => {
      const avs = (t.ids || [])
        .map((id) => {
          const kb = kmap[id];
          return `
            <div class="team-av-mini" title="${escapeHtml(trData(kb?.nameJa || id))} (C${kb?.cost || "?"})">
              <img loading="lazy" src="/api/asset/kibo/${id}.webp" alt="" />
              ${kb ? `<span>${kb.cost}</span>` : ""}
            </div>`;
        })
        .join("");
      return `
        <div class="card" style="display:flex;flex-direction:column;gap:8px">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap">
            <strong style="font-size:15px">${escapeHtml(trData(t.name))}</strong>
            <div style="display:flex;gap:5px;align-items:center">
              <span class="role-badge">${escapeHtml(trData(t.rank || ""))}</span>
              ${t.rate ? `<span class="rank-pill rank-4">${isZh ? "勝率" : "勝率"} ${t.rate}%</span>` : ""}
              <span class="rank-pill rank-5">Cost ${t.cost || 30}</span>
            </div>
          </div>
          <div class="team-av-strip">${avs}</div>
          <div style="font-size:12.5px;color:#cbd5e1;line-height:1.55">${escapeHtml(trData(t.note || ""))}</div>
          <div style="margin-top:auto;padding-top:4px">
            <button type="button" class="btn btn-sm btn-primary" onclick="applyMetaTeamToBuilder(${idx})">⚡ ${isZh ? "一鍵套用到編隊建構器" : "編成ビルダーに読み込む"}</button>
          </div>
        </div>`;
    })
    .join("");
}

window.applyMetaTeamToBuilder = (idx) => {
  const t = duelMetaState.data?.teams?.[idx];
  if (!t) return;
  fullSyncState.kdTeam = (t.ids || []).slice(0, 8);
  if (fullSyncState.kdTeam[0]) fullSyncState.kdSelectedId = fullSyncState.kdTeam[0];
  document.querySelector('.nav-btn[data-view="kibofight"]')?.click();
  renderKiboDuelBuilder();
  toast(currentLang === "zh" ? `已套用編隊「${t.name}」✦` : `編成「${t.name}」を読み込みました✦`);
};

function renderSyncedOpponents() {
  const meta = duelMetaState.data;
  if (!meta || !$("kfOppGrid")) return;
  const isZh = currentLang === "zh";
  const q = ($("oppSearch")?.value || "").trim().toLowerCase();
  const list = (meta.opponents || []).filter((o) => {
    if (!q) return true;
    const hay = `${o.title} ${trData(o.title)} ${o.npc} ${trData(o.npc)} ${o.area} ${trData(o.area)} ${(o.team || []).map((m) => m.n + " " + trData(m.n)).join(" ")}`.toLowerCase();
    return hay.includes(q);
  });
  if ($("oppCount")) $("oppCount").textContent = `${list.length} / ${(meta.opponents || []).length}`;

  $("kfOppGrid").innerHTML = list
    .map((o) => {
      const avs = (o.team || [])
        .map(
          (m) => `
          <div class="team-av-mini" title="${escapeHtml(trData(m.n))} (C${m.c})">
            <img loading="lazy" src="/api/asset/kibo/${m.id}.webp" alt="${escapeHtml(trData(m.n))}" />
            <span>${m.c}</span>
          </div>`
        )
        .join("");
      const els = (o.els || [])
        .map(([el, cnt]) => `<span class="el-badge" style="color:${elJaColor(el)};border-color:${elJaColor(el)}55;font-size:10.5px">${elJaLabel(el)}×${cnt}</span>`)
        .join("");
      return `
        <div class="card" style="display:flex;flex-direction:column;gap:8px">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
            <strong style="font-size:14.5px">#${o.no} ${escapeHtml(trData(o.title))}</strong>
            <span class="rank-pill rank-4">Lv.${o.lv}</span>
          </div>
          <div style="font-size:12px;color:var(--muted)">NPC: <strong style="color:#e2e8f0">${escapeHtml(trData(o.npc))}</strong> · ${escapeHtml(trData(o.area))}</div>
          <div style="display:flex;gap:5px;flex-wrap:wrap">${els}</div>
          <div class="team-av-strip">${avs}</div>
        </div>`;
    })
    .join("");
}

if ($("oppSearch")) $("oppSearch").addEventListener("input", renderSyncedOpponents);

const _origRenderAllWikiV62 = renderAllWikiPages;
renderAllWikiPages = function () {
  _origRenderAllWikiV62();
  if (duelMetaState.data) {
    renderSyncedTierBoard();
    renderSyncedTeams();
    renderSyncedOpponents();
  }
};

const _origApplyLangV62 = applyLang;
applyLang = function (lang) {
  _origApplyLangV62(lang);
  if (fullSyncState.kibos.length) {
    renderKiboDuelBuilder();
    renderKiboDexFull();
    renderFullSkillsTable();
  }
  if (fullSyncState.gearOpt) {
    renderGearOptimizer();
    renderGearDexFull();
  }
  if (duelMetaState.data) {
    renderSyncedTierBoard();
    renderSyncedTeams();
    renderSyncedOpponents();
  }
};

loadKiboDuelMeta();
applyLang(currentLang);


/* =====================================================================
   v0.7.0 Auto Sync Center (azupuro.com + Bwiki Official Glossary + Incremental ZH)
   ===================================================================== */
Object.assign(I18N.zh, {
  btn_sync_center: "🔄 同步資料",
  ocr_tool_uid: "🟢 UID 區域框（拖曳）",
  ocr_detect_uid: "🆔 識別 UID 建檔",
  ocr_autouid: "🆔 自動識別畫面 UID 並存檔至對應帳號（新 UID 自動建檔）",
});
Object.assign(I18N.ja, {
  btn_sync_center: "🔄 データ同期",
  ocr_tool_uid: "🟢 UID エリア枠（ドラッグ）",
  ocr_detect_uid: "🆔 UID 認識＆保存",
  ocr_autouid: "🆔 画面の UID を自動認識して該当アカウントへ保存（新規自動作成）",
});

let syncPollTimer = null;

async function reloadAllSyncedData() {
  fullSyncState.loaded = false;
  await loadFullSyncedDatabases();
  await loadKiboDuelMeta();
  await loadEnneadData();
  await loadMarketData();
  applyLang(currentLang);
}

async function openSyncCenterModal() {
  const root = $("modalRoot");
  if (!root) return;
  const isZh = currentLang === "zh";
  const [st, gl] = await Promise.all([
    api("/api/sync/status").catch(() => ({ running: false, progress: 0, logs: [], summary: {} })),
    api("/api/wiki/glossary").catch(() => ({ user: {}, bwiki_count: 0 })),
  ]);

  const userEntries = Object.entries(gl.user || {});
  const userRowsHtml = userEntries.length
    ? userEntries
        .map(
          ([ja, zh]) => `
        <div style="display:flex;align-items:center;gap:8px;padding:5px 8px;border-radius:7px;background:rgba(15,23,42,0.7);font-size:12px">
          <span style="color:var(--muted);flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(ja)}</span>
          <span style="color:#64748b">→</span>
          <strong style="color:#f8fafc;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(zh)}</strong>
          <button type="button" class="btn btn-sm btn-danger" style="padding:2px 7px;font-size:11px" onclick="deleteUserGlossary('${escapeHtml(ja).replace(/'/g, "\\'")}')">✕</button>
        </div>`
        )
        .join("")
    : `<div style="font-size:11.5px;color:var(--muted)">${isZh ? "尚未設定自訂詞彙（自訂詞彙擁有最高優先權，同步時永不覆蓋）" : "カスタム用語はまだありません"}</div>`;

  root.innerHTML = `
    <div class="ap-modal-backdrop" id="syncModalBg">
      <div class="ap-modal-box" style="max-width:600px">
        <div class="ap-modal-top-bar"></div>
        <div class="ap-modal-head">
          <div class="ap-modal-title">🔄 ${isZh ? "全自動資料同步中心（azupuro + Ennead + Bwiki + ProjectALE）" : "自動データ同期センター (azupuro + Ennead + Bwiki + ProjectALE)"}</div>
          <button type="button" class="ap-modal-close" onclick="closeSyncModal()">✕</button>
        </div>
        <div class="ap-modal-body" style="max-height:74vh;overflow-y:auto;gap:14px">
          <div style="font-size:12.5px;color:#cbd5e1;line-height:1.6">
            ${
              isZh
                ? "一鍵自動抓取 <strong>azupuro.com</strong> 與 <strong>Ennead</strong> 最新奇波、對決 Tier、推薦編隊、裝備最佳化與圖示，並連線 <strong>Bwiki 官方 API</strong> 與 <strong>ProjectALE（日／繁中／英多語系）</strong> 對照譯名，僅對新增日文詞條進行增量翻譯，完成後自動熱重載✦"
                : "<strong>azupuro.com</strong>・<strong>Ennead</strong> から最新データ・画像を自動取得し、<strong>Bwiki API</strong> と <strong>ProjectALE（日/繁/英 多言語）</strong> の用語照合・増分翻訳を実行して即座に反映します✦"
            }
          </div>

          <div class="auto-sync-bar">
            <label class="auto-sync-toggle">
              <input type="checkbox" id="chkAutoSync" ${isAutoSyncEnabled() ? "checked" : ""} onchange="toggleAutoSync(this.checked)" />
              <span>${isZh ? "⚡ 啟動時與每小時自動檢查網頁／版本更新，偵測到更新即背景自動同步" : "⚡ 起動時・1時間ごとにWeb更新を自動検知してバックグラウンド同期"}</span>
            </label>
            <button type="button" id="btnCheckRemoteUpdate" class="btn btn-sm" onclick="runAutoUpdateCheck(true)">
              ${isZh ? "🔍 立即檢查更新" : "🔍 更新を確認"}
            </button>
          </div>

          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:10px 12px;border-radius:10px;background:rgba(15,23,42,0.75);border:1px solid var(--border)">
            <div style="font-size:12px;color:var(--muted)">
              ${isZh ? "上次同步" : "最終同期"}：<strong id="syncLastAt" style="color:#f8fafc">${escapeHtml(st.last_sync_at || (isZh ? "尚未執行" : "未実行"))}</strong>
              <span style="margin-left:10px">Bwiki ${isZh ? "官方譯名" : "公式用語"}：<strong style="color:var(--gold)">${gl.bwiki_count || 0}</strong></span>
              <span style="margin-left:10px">ProjectALE ${isZh ? "多語詞彙" : "多言語"}：<strong style="color:#38bdf8">${gl.projectale_count || 0}</strong></span>
            </div>
            <button type="button" id="btnRunAutoSync" class="btn btn-primary btn-sm" onclick="startAutoSync()" ${st.running ? "disabled" : ""}>
              ${st.running ? (isZh ? "⏳ 同步執行中…" : "⏳ 同期中…") : (isZh ? "⚡ 立即一鍵同步最新資料" : "⚡ 今すぐ最新データを同期")}
            </button>
          </div>

          <div>
            <div style="display:flex;justify-content:space-between;font-size:11.5px;color:var(--muted);margin-bottom:5px">
              <span id="syncStageLbl">${escapeHtml((!st.running && !st.error && st.stage === "detail_precache") ? "done" : (st.stage || "idle"))}</span>
              <strong id="syncPctLbl" style="color:var(--gold)">${(!st.running && !st.error && (st.progress || 0) >= 98) ? 100 : (st.progress || 0)}%</strong>
            </div>
            <div class="tier-bar" style="height:7px;margin:0"><div id="syncBarFill" class="tier-bar-fill" style="width:${(!st.running && !st.error && (st.progress || 0) >= 98) ? 100 : (st.progress || 0)}%"></div></div>
          </div>

          <pre id="syncLogBox" style="margin:0;padding:10px 12px;border-radius:10px;background:#050814;border:1px solid var(--border);color:#cbd5e1;font-size:11.5px;line-height:1.55;max-height:175px;overflow-y:auto;white-space:pre-wrap">${escapeHtml((st.logs || []).join("\n") || (isZh ? "待機中… 點擊上方按鈕即可自動同步 azupuro.com、Ennead、Bwiki 與 ProjectALE 多語最新資料。" : "待機中… 上のボタンから azupuro / Ennead / Bwiki / ProjectALE の最新データを同期できます。"))}</pre>

          <div style="border-top:1px solid var(--border);padding-top:12px;display:flex;flex-direction:column;gap:8px">
            <div style="font-size:13px;font-weight:700;color:#f8fafc">🏷️ ${isZh ? "自訂繁中詞彙覆寫（永不被同步覆蓋）" : "カスタム用語上書き"}</div>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <input id="glJaInput" class="input" style="flex:1;min-width:140px" placeholder="${isZh ? "日文原文（例：ネビュリオン）" : "日本語原文"}" />
              <input id="glZhInput" class="input" style="flex:1;min-width:140px" placeholder="${isZh ? "繁中譯名（例：星雲獸）" : "繁体字訳"}" />
              <button type="button" class="btn btn-sm btn-primary" onclick="saveUserGlossary()">${isZh ? "＋ 儲存覆寫" : "＋ 保存"}</button>
            </div>
            <div id="glUserList" style="display:flex;flex-direction:column;gap:5px;max-height:120px;overflow-y:auto">${userRowsHtml}</div>
          </div>
        </div>
        <div class="ap-modal-foot">
          <button type="button" class="btn btn-sm" onclick="closeSyncModal()">${isZh ? "關閉" : "閉じる"}</button>
        </div>
      </div>
    </div>`;

  $("syncModalBg").addEventListener("click", (e) => {
    if (e.target === $("syncModalBg")) closeSyncModal();
  });

  if (st.running) startSyncPolling();
}

window.closeSyncModal = () => {
  if (syncPollTimer) {
    clearInterval(syncPollTimer);
    syncPollTimer = null;
  }
  const root = $("modalRoot");
  if (root) root.innerHTML = "";
};

function startSyncPolling() {
  if (syncPollTimer) clearInterval(syncPollTimer);
  syncPollTimer = setInterval(async () => {
    try {
      const st = await api("/api/sync/status");
      const dispPct = !st.running && !st.error && (st.progress || 0) >= 98 ? 100 : (st.progress || 0);
      const dispStage = !st.running && !st.error && st.stage === "detail_precache" ? "done" : (st.stage || "");
      if ($("syncBarFill")) $("syncBarFill").style.width = `${dispPct}%`;
      if ($("syncPctLbl")) $("syncPctLbl").textContent = `${dispPct}%`;
      if ($("syncStageLbl")) $("syncStageLbl").textContent = dispStage;
      if ($("syncLogBox")) {
        $("syncLogBox").textContent = (st.logs || []).join("\n");
        $("syncLogBox").scrollTop = $("syncLogBox").scrollHeight;
      }
      if ($("syncLastAt") && st.last_sync_at) $("syncLastAt").textContent = st.last_sync_at;

      if (!st.running) {
        clearInterval(syncPollTimer);
        syncPollTimer = null;
        if ($("btnRunAutoSync")) {
          $("btnRunAutoSync").disabled = false;
          $("btnRunAutoSync").textContent = currentLang === "zh" ? "⚡ 立即一鍵同步最新資料" : "⚡ 今すぐ最新データを同期";
        }
        if (st.error) {
          toast((currentLang === "zh" ? "同步發生錯誤：" : "同期エラー：") + st.error);
        } else {
          await reloadAllSyncedData();
          toast(currentLang === "zh" ? "同步完成並已熱重載最新資料✦" : "同期完了・最新データを反映しました✦");
        }
      }
    } catch {
      // ignore transient poll error
    }
  }, 1200);
}

window.startAutoSync = async () => {
  const btn = $("btnRunAutoSync");
  if (btn) {
    btn.disabled = true;
    btn.textContent = currentLang === "zh" ? "⏳ 同步執行中…" : "⏳ 同期中…";
  }
  try {
    await api("/api/sync/start", { method: "POST" });
    startSyncPolling();
  } catch (e) {
    toast((currentLang === "zh" ? "無法啟動同步：" : "同期開始失敗：") + e.message);
    if (btn) btn.disabled = false;
  }
};

window.saveUserGlossary = async () => {
  const ja = ($("glJaInput")?.value || "").trim();
  const zh = ($("glZhInput")?.value || "").trim();
  if (!ja || !zh) {
    toast(currentLang === "zh" ? "請輸入日文原文與繁中譯名" : "原文と訳語を入力してください");
    return;
  }
  try {
    await api("/api/wiki/glossary", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ja, zh }),
    });
    zhDataDict[ja] = zh;
    applyLang(currentLang);
    toast(currentLang === "zh" ? `已覆寫「${ja} → ${zh}」✦` : `保存しました：${ja} → ${zh}`);
    openSyncCenterModal();
  } catch (e) {
    toast(e.message);
  }
};

window.deleteUserGlossary = async (ja) => {
  try {
    await api("/api/wiki/glossary", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ja, delete: true }),
    });
    toast(currentLang === "zh" ? `已移除自訂覆寫「${ja}」` : `削除しました：${ja}`);
    openSyncCenterModal();
  } catch (e) {
    toast(e.message);
  }
};

if ($("btnOpenSync")) $("btnOpenSync").addEventListener("click", openSyncCenterModal);

function isAutoSyncEnabled() {
  try {
    return localStorage.getItem("ap_auto_sync") !== "0";
  } catch (_) {
    return true;
  }
}

window.toggleAutoSync = (on) => {
  try {
    localStorage.setItem("ap_auto_sync", on ? "1" : "0");
  } catch (_) {}
  toast(
    currentLang === "zh"
      ? on
        ? "已開啟「自動偵測網頁／版本更新並背景同步」✦"
        : "已關閉自動背景同步（仍可手動一鍵同步）"
      : on
      ? "自動更新チェック＆同期をオンにしました✦"
      : "自動同期をオフにしました"
  );
};

let bgSyncTimer = null;
function startBgSyncMonitor() {
  if (bgSyncTimer) return;
  const btn = $("btnOpenSync");
  bgSyncTimer = setInterval(async () => {
    try {
      const st = await api("/api/sync/status");
      if (st.running) {
        if (btn) {
          btn.textContent = currentLang === "zh" ? `🔄 自動同步 ${st.progress || 0}%` : `🔄 自動同期 ${st.progress || 0}%`;
        }
      } else {
        clearInterval(bgSyncTimer);
        bgSyncTimer = null;
        if (btn) btn.textContent = currentLang === "zh" ? "🔄 同步資料" : "🔄 データ同期";
        if (!st.error) {
          await reloadAllSyncedData();
          toast(currentLang === "zh" ? "✨ 偵測到遠端資料／版本更新，已自動同步完成✦" : "✨ 最新データへの自動同期が完了しました✦");
        }
      }
    } catch (_) {}
  }, 2500);
}

window.runAutoUpdateCheck = async (manual = false) => {
  const chkBtn = $("btnCheckRemoteUpdate");
  if (manual && chkBtn) {
    chkBtn.disabled = true;
    chkBtn.textContent = currentLang === "zh" ? "🔍 檢查中…" : "🔍 確認中…";
  }
  try {
    const st = await api("/api/sync/status");
    if (st && st.running) {
      startBgSyncMonitor();
      return;
    }
    const res = await api("/api/sync/check");
    if (res && res.has_update) {
      const srcs = (res.changed_sources || []).join(" / ") || "azupuro / ennead / projectale";
      toast(
        currentLang === "zh"
          ? `✨ 偵測到遠端網頁更新（${srcs}），正在背景自動同步…`
          : `✨ 更新を検知しました（${srcs}）。バックグラウンド同期を開始します…`
      );
      await api("/api/sync/start", { method: "POST" });
      startBgSyncMonitor();
      if ($("syncModalBg")) startSyncPolling();
    } else if (manual) {
      toast(
        currentLang === "zh"
          ? "✅ 目前已是最新網頁資料，無需重新同步✦"
          : "✅ すでに最新データです✦"
      );
    }
  } catch (_) {
    if (manual) toast(currentLang === "zh" ? "暫時無法連線至遠端檢查更新" : "更新確認に接続できませんでした");
  } finally {
    if (manual && chkBtn) {
      chkBtn.disabled = false;
      chkBtn.textContent = currentLang === "zh" ? "🔍 立即檢查更新" : "🔍 更新を確認";
    }
  }
};

// Startup silent check + hourly auto-check
setTimeout(() => {
  if (isAutoSyncEnabled()) runAutoUpdateCheck(false);
}, 3200);
setInterval(() => {
  if (isAutoSyncEnabled()) runAutoUpdateCheck(false);
}, 60 * 60 * 1000);

/* =====================================================================
 * Ennead Wiki Integration (promilia.ennead.cc/ja/):
 *   - 77 Animas (靈子圖鑑)
 *   - 122 Factor Families (奇波因子圖鑑)
 *   - 76 Star Blessings (星祝圖鑑)
 *   - 77 Food Recipes (料理食譜圖鑑)
 * ===================================================================== */
Object.assign(I18N.zh, {
  nav_anima: "✨ 靈子圖鑑 (77)",
  nav_factors: "🧬 奇波因子 (122)",
  nav_blessings: "🌟 星祝圖鑑 (76)",
  nav_food: "🍳 料理食譜 (77)",
  anima_title: "✨ 靈子圖鑑（全 77 件・同步 promilia.ennead.cc）",
  factors_title: "🧬 奇波因子／詞條圖鑑（全 122 族）",
  blessings_title: "🌟 星祝（星之祝福）圖鑑（全 76 件）",
  food_title: "🍳 料理食譜與 Buff 圖鑑（全 77 道）",
});
Object.assign(I18N.ja, {
  nav_anima: "✨ アニマ図鑑 (77)",
  nav_factors: "🧬 因子図鑑 (122)",
  nav_blessings: "🌟 星祝図鑑 (76)",
  nav_food: "🍳 料理図鑑 (77)",
  anima_title: "✨ アニマ図鑑（全 77 件・promilia.ennead.cc 同期）",
  factors_title: "🧬 キボ因子図鑑（全 122 系統）",
  blessings_title: "🌟 星祝図鑑（全 76 件）",
  food_title: "🍳 料理・バフ図鑑（全 77 種）",
});

const enneadState = {
  data: { animas: [], factors: [], factor_types: [], blessings: [], food: [], food_types: [] },
};

async function loadEnneadData() {
  try {
    const d = await api("/api/wiki/ennead");
    if (d && typeof d === "object") {
      enneadState.data = {
        characters: d.characters || [],
        animas: d.animas || [],
        factors: d.factors || [],
        factor_types: d.factor_types || [],
        factor_type_meta: d.factor_type_meta || [],
        factor_elements: d.factor_elements || [],
        blessings: d.blessings || [],
        food: d.food || [],
        food_types: d.food_types || [],
      };
      populateEnneadFilters();
      renderAllEnneadViews();
      if (state.data) renderAll();
    }
  } catch (_) {}
}

function populateEnneadFilters() {
  const isZh = currentLang === "zh";
  const ftSel = $("factorType");
  if (ftSel) {
    const prev = ftSel.value || "all";
    ftSel.innerHTML =
      `<option value="all">${isZh ? "全部分類" : "すべての系統"}</option>` +
      enneadState.data.factor_types
        .map((t) => `<option value="${escapeHtml(t)}">${escapeHtml(trData(t))}</option>`)
        .join("");
    ftSel.value = prev;
  }
  const fdSel = $("foodType");
  if (fdSel) {
    const prev = fdSel.value || "all";
    fdSel.innerHTML =
      `<option value="all">${isZh ? "全部分類" : "すべてのカテゴリ"}</option>` +
      enneadState.data.food_types
        .map((t) => `<option value="${escapeHtml(t)}">${escapeHtml(trData(t))}</option>`)
        .join("");
    fdSel.value = prev;
  }
}

function renderAllEnneadViews() {
  renderAnimaDex();
  renderFactorsDex();
  renderBlessingsDex();
  renderFoodDex();
}

function highlightDexNums(text) {
  const safe = escapeHtml(text || "");
  return safe.replace(/([+\-]?\d+(?:\.\d+)?(?:%|秒間?|秒|回|層|スタック|個|點|点)?)/g, '<span class="dex-num">$1</span>');
}

const ANIMA_ROLE_STYLE = {
  "爆発": { bg: "rgba(244,63,94,0.22)", bd: "rgba(251,113,133,0.48)", fg: "#fda4af" },
  "猛攻": { bg: "rgba(249,115,22,0.22)", bd: "rgba(251,146,60,0.48)", fg: "#fdba74" },
  "破壊": { bg: "rgba(245,158,11,0.22)", bd: "rgba(251,191,36,0.48)", fg: "#fde68a" },
  "増幅": { bg: "rgba(168,85,247,0.24)", bd: "rgba(192,132,252,0.5)", fg: "#e9d5ff" },
  "支援": { bg: "rgba(16,185,129,0.22)", bd: "rgba(52,211,153,0.48)", fg: "#6ee7b7" },
};

function factorTypeAccent(type) {
  const t = String(type || "");
  if (t.includes("ダメージ") || t.includes("攻撃")) return { accent: "#fb7185", bg: "rgba(244,63,94,0.18)", fg: "#fda4af" };
  if (t.includes("生存") || t.includes("防御") || t.includes("HP") || t.includes("回復")) return { accent: "#34d399", bg: "rgba(16,185,129,0.18)", fg: "#6ee7b7" };
  if (t.includes("機能") || t.includes("補助") || t.includes("速度") || t.includes("エネルギー")) return { accent: "#38bdf8", bg: "rgba(56,189,248,0.18)", fg: "#7dd3fc" };
  if (t.includes("属性") || t.includes("元素")) return { accent: "#c084fc", bg: "rgba(168,85,247,0.2)", fg: "#e9d5ff" };
  return { accent: "#818cf8", bg: "rgba(99,102,241,0.2)", fg: "#c7d2fe" };
}

function renderAnimaDex() {
  const grid = $("animaGrid");
  if (!grid) return;
  const isZh = currentLang === "zh";
  const q = ($("animaSearch")?.value || "").trim().toLowerCase();
  const star = $("animaStar")?.value || "all";
  const role = $("animaRole")?.value || "all";

  const list = enneadState.data.animas.filter((a) => {
    if (star !== "all" && String(a.stars) !== star) return false;
    if (role !== "all" && a.role !== role) return false;
    if (q) {
      const hay = `${a.name} ${trData(a.name)} ${a.featured || ""} ${trData(a.featured || "")}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if ($("animaCount")) $("animaCount").textContent = `${list.length} / ${enneadState.data.animas.length}`;
  grid.innerHTML = list.length
    ? list
        .map((a) => {
          const nm = trData(a.name);
          const feat = a.featured ? trData(a.featured) : "";
          const srcs = (a.sources || []).map((s) => trData(s)).join("・");
          const sCls = a.stars >= 5 ? "5" : a.stars === 4 ? "4" : "3";
          const rSty = ANIMA_ROLE_STYLE[a.role] || { bg: "rgba(148,163,184,0.2)", bd: "rgba(148,163,184,0.4)", fg: "#e2e8f0" };
          return `
            <div class="an-card star-${sCls}" onclick="openAnimaDetailModal(${Number(a.id)})" role="button" tabindex="0">
              <div class="an-hero">
                ${a.icon ? `<img class="an-hero-bg" src="${escapeHtml(a.icon)}" loading="lazy" alt="" />` : ""}
                <span class="an-star-badge s${sCls}">★${a.stars}</span>
                ${a.role ? `<span class="an-role-badge" style="background:${rSty.bg};border-color:${rSty.bd};color:${rSty.fg}">${escapeHtml(trData(a.role))}</span>` : ""}
                ${a.icon ? `<img class="an-art" src="${escapeHtml(a.icon)}" loading="lazy" alt="${escapeHtml(nm)}" />` : ""}
              </div>
              <div class="an-body">
                <div>
                  <div class="an-title">${escapeHtml(nm)}</div>
                  ${isZh && nm !== a.name ? `<div class="an-sub">${escapeHtml(a.name)}</div>` : ""}
                </div>
                <div class="an-meta-row">
                  ${feat ? `<div class="an-feat-pill"><span>✦</span><span>${isZh ? "專武" : "対象"}: ${escapeHtml(feat)}</span></div>` : ""}
                  <div class="an-src-tag"><span>◈</span><span>${escapeHtml(srcs || (isZh ? "常駐取得" : "常設"))}</span></div>
                </div>
              </div>
            </div>`;
        })
        .join("")
    : `<div style="color:var(--muted);padding:20px">${isZh ? "沒有符合條件的靈子" : "該当するアニマがありません"}</div>`;
}

const ANIMA_STAT_ZH = {
  "攻撃": "攻擊",
  "攻撃力": "攻擊力",
  "防御": "防禦",
  "防御力": "防禦力",
  "HP": "生命 (HP)",
  "会心率": "暴擊率",
  "会心ダメージ": "暴擊傷害",
  "チャージ効率": "充能效率",
  "治療効果": "治療加成",
  "ブレイク効率": "失衡效率",
  "属性ダメージ": "屬性傷害",
};

function openAnimaDetailModal(animaId) {
  const a = (enneadState.data.animas || []).find((x) => Number(x.id) === Number(animaId));
  if (!a) return;
  const root = $("modalRoot");
  if (!root) return;
  const isZh = currentLang === "zh";
  const nm = trData(a.name);
  const feat = a.featured ? trData(a.featured) : "";
  const rarLabel = a.stars >= 5 ? "SSR" : a.stars === 4 ? "SR" : "R";
  const rarCls = a.stars >= 5 ? "ssr" : a.stars === 4 ? "sr" : "r";
  const bgUrl = a.bg_art || a.full_art || a.card || a.icon || "";
  const cardUrl = a.card || a.icon || "";
  const srcs = (a.sources || []).map((s) => `<span class="anm-pill">${escapeHtml(trData(s))}</span>`).join("")
    || `<span class="anm-pill">${isZh ? "常駐取得" : "常設"}</span>`;
  const enneadUrl = a.slug ? `https://promilia.ennead.cc/ja/anima/${encodeURIComponent(a.slug)}` : "https://promilia.ennead.cc/ja/anima";

  const skill = a.skill || null;
  const stats = a.stats || null;
  const caps = (stats && Array.isArray(stats.caps) && stats.caps.length) ? stats.caps : [30, 50, 60, 70, 80, 90, 100];
  const maxLv = (stats && stats.rows && stats.rows[0] && stats.rows[0].values) ? stats.rows[0].values.length : 100;
  let curStar = skill && skill.levels ? Math.max(0, skill.levels.length - 1) : 0;
  let curLv = maxLv;

  const matText = (() => {
    const raw = a.material || "";
    if (!raw) return isZh ? "無特殊素材用途資訊。" : "素材情報はありません。";
    if (isZh && raw.includes("強化素材にも分解にも使えません")) return "無法作為強化素材，亦無法進行分解。";
    return isZh ? trData(raw) : raw;
  })();

  const ascHtml = (a.ascension && a.ascension.length)
    ? `<table class="anm-table">
        <thead>
          <tr>
            <th>${isZh ? "階級" : "ランク"}</th>
            <th>${isZh ? "等級上限" : "レベル上限"}</th>
            <th>${isZh ? "突破所需尤尼" : "突破に必要なユニ"}</th>
            <th>${isZh ? "玩家等級" : "プレイヤーレベル"}</th>
          </tr>
        </thead>
        <tbody>
          ${a.ascension.map((r) => `
            <tr>
              <td><span class="anm-rank-dot">${escapeHtml(r.rank)}</span></td>
              <td class="anm-mono">${escapeHtml(r.cap)}</td>
              <td class="anm-mono anm-gold">${escapeHtml(r.gold)}</td>
              <td class="anm-mono">${escapeHtml(r.plv)}</td>
            </tr>`).join("")}
        </tbody>
      </table>`
    : `<div class="anm-muted">${isZh ? "暫無突破資料" : "突破データなし"}</div>`;

  root.innerHTML = `
    <div class="ap-modal-backdrop" id="anmBackdrop">
      <div class="ap-modal anm-modal" role="dialog" aria-modal="true">
        <div class="anm-hero anm-rar-${rarCls}">
          ${bgUrl ? `<img class="anm-hero-bg" src="${escapeHtml(bgUrl)}" alt="" />` : ""}
          <div class="anm-hero-scrim"></div>
          ${a.face_art ? `<img class="anm-hero-face" src="${escapeHtml(a.face_art)}" alt="" />` : ""}

          <div class="anm-hero-top">
            <div class="anm-badges">
              <span class="anm-rar-badge ${rarCls}">${rarLabel}</span>
              ${a.in_codex === false ? `<span class="anm-codex-pill">${isZh ? "未收錄於靈子圖鑑" : "アニマ図鑑に未掲載"}</span>` : ""}
            </div>
            <div class="anm-top-actions">
              <a class="anm-ext-btn" href="${escapeHtml(enneadUrl)}" target="_blank" rel="noopener noreferrer">🌐 ${isZh ? "原站頁面" : "元ページ"}</a>
              <button type="button" class="ap-modal-close" id="anmCloseBtn" aria-label="Close">✕</button>
            </div>
          </div>

          <div class="anm-hero-grid">
            <div class="anm-hero-info">
              <h2 class="anm-title">${escapeHtml(nm)}</h2>
              <div class="anm-sub-row">
                ${isZh && nm !== a.name ? `<span>${escapeHtml(a.name)}</span>` : ""}
                ${a.name_en ? `<span class="anm-en">${escapeHtml(a.name_en)}</span>` : ""}
              </div>

              <div class="anm-meta-grid">
                <div>
                  <div class="anm-meta-lbl">${isZh ? "適用定位" : "ロール"}</div>
                  <div class="anm-meta-val">
                    <span class="anm-role-chip">
                      ${a.role_icon ? `<img src="${escapeHtml(a.role_icon)}" alt="" />` : ""}
                      <span>${escapeHtml(trData(a.role || "-"))}</span>
                    </span>
                  </div>
                </div>
                ${feat ? `
                <div>
                  <div class="anm-meta-lbl">${isZh ? "登場角色" : "登場キャラ"}</div>
                  <div class="anm-meta-val anm-feat-name">${escapeHtml(feat)}</div>
                </div>` : ""}
                <div class="anm-meta-full">
                  <div class="anm-meta-lbl">${isZh ? "取得方式" : "入手方法"}</div>
                  <div class="anm-meta-val anm-src-list">${srcs}</div>
                </div>
              </div>

              ${a.lore ? `<p class="anm-lore">${escapeHtml(isZh ? trData(a.lore) : a.lore)}</p>` : ""}

              ${a.full_art ? `
                <div class="anm-fullart-wrap">
                  <img class="anm-fullart-img" id="anmFullArtImg" src="${escapeHtml(a.full_art)}" alt="${escapeHtml(nm)}" title="${isZh ? "點擊放大檢視完整插畫" : "クリックで拡大表示"}" />
                  <div class="anm-fullart-cap">${isZh ? "完整插畫（點擊放大）" : "全体イラスト（クリックで拡大）"}</div>
                </div>` : ""}
            </div>

            <div class="anm-hero-artcol">
              ${cardUrl ? `
                <div class="anm-card-frame anm-frame-${rarCls}">
                  <img src="${escapeHtml(cardUrl)}" alt="${escapeHtml(nm)}" />
                </div>` : ""}
            </div>
          </div>
        </div>

        <div class="anm-content">
          <div class="anm-two-col">
            <!-- Skill -->
            <div class="anm-section">
              <div class="anm-sec-head">
                <div class="anm-sec-title">${isZh ? "✦ 靈子技能" : "✦ アニマスキル"}</div>
                <div class="anm-sec-sub">${isZh ? "取得時為 0 星・技能 Lv.1。重複疊加可提升星數，最高 4 星・技能 Lv.5。" : "入手時は星0・スキルLv.1。同じアニマを重ねるごとに星が増え、最大で星4・スキルLv.5になります。"}</div>
              </div>
              ${skill ? `
                <div class="anm-skill-card">
                  <div class="anm-skill-top">
                    <div class="anm-skill-id">
                      ${skill.icon ? `<img class="anm-skill-icon" src="${escapeHtml(skill.icon)}" alt="" />` : `<div class="anm-skill-icon anm-skill-ph">✦</div>`}
                      <div>
                        <div class="anm-skill-lv" id="anmSkillLvLbl">${isZh ? "靈子技能" : "アニマスキル"}・Lv.${curStar + 1}</div>
                        <div class="anm-skill-name">${escapeHtml(trData(skill.name || a.name))}</div>
                      </div>
                    </div>
                    <div class="anm-star-picker" id="anmStarPicker"></div>
                  </div>
                  ${skill.applies_to ? `
                    <div class="anm-applies">
                      <span class="anm-applies-lbl">${isZh ? "生效對象" : "効果対象"}</span>
                      <span class="anm-role-chip sm">
                        ${skill.applies_icon ? `<img src="${escapeHtml(skill.applies_icon)}" alt="" />` : ""}
                        <span>${escapeHtml(trData(skill.applies_to))}</span>
                      </span>
                    </div>` : ""}
                  <div class="anm-skill-desc" id="anmSkillDesc"></div>
                </div>` : `<div class="anm-muted">${isZh ? "此靈子無附加技能效果" : "アニマスキルなし"}</div>`}
            </div>

            <!-- Stats -->
            <div class="anm-section">
              <div class="anm-sec-head">
                <div class="anm-sec-title">${isZh ? "📊 基礎數值" : "📊 ステータス"}</div>
                <div class="anm-sec-sub">${isZh ? "拖曳拉桿或點擊等級刻度，即時檢視各等級數值成長。" : "スライダーまたは上限目盛りで各レベルのステータスを確認できます。"}</div>
              </div>
              ${stats && stats.rows && stats.rows.length ? `
                <div class="anm-stat-card">
                  <div class="anm-lv-row">
                    <div class="anm-lv-val" id="anmLvText">Lv ${curLv}</div>
                    <div class="anm-lv-req" id="anmAscReq"></div>
                  </div>
                  <input type="range" class="anm-slider" id="anmLvSlider" min="1" max="${maxLv}" value="${curLv}" />
                  <div class="anm-caps-row" id="anmCapsRow">
                    ${caps.map((c) => `<button type="button" class="anm-cap-btn" data-lv="${c}">${c}</button>`).join("")}
                  </div>
                  <div class="anm-stat-grid" id="anmStatGrid"></div>
                </div>` : `<div class="anm-muted">${isZh ? "暫無數值資料" : "ステータスデータなし"}</div>`}
            </div>
          </div>

          <div class="anm-two-col">
            <!-- Ascension -->
            <div class="anm-section">
              <div class="anm-sec-head">
                <div class="anm-sec-title">${isZh ? "⬆️ 突破需求" : "⬆️ 突破"}</div>
              </div>
              <div class="anm-table-wrap">${ascHtml}</div>
            </div>

            <!-- Material -->
            <div class="anm-section">
              <div class="anm-sec-head">
                <div class="anm-sec-title">${isZh ? "🧪 作為素材" : "🧪 素材として"}</div>
              </div>
              <div class="anm-mat-box">${escapeHtml(matText)}</div>
            </div>
          </div>
        </div>
      </div>
    </div>`;

  const closeModal = () => { root.innerHTML = ""; };
  $("anmCloseBtn")?.addEventListener("click", closeModal);
  $("anmBackdrop")?.addEventListener("click", (e) => {
    if (e.target && e.target.id === "anmBackdrop") closeModal();
  });

  // Full art lightbox
  $("anmFullArtImg")?.addEventListener("click", () => {
    const lb = document.createElement("div");
    lb.className = "anm-lightbox";
    lb.innerHTML = `<img src="${escapeHtml(a.full_art)}" alt="${escapeHtml(nm)}" />`;
    lb.addEventListener("click", () => lb.remove());
    root.appendChild(lb);
  });

  // Render Skill interactive star picker (0..4)
  function renderSkillBody() {
    if (!skill || !skill.levels || !skill.levels.length) return;
    const maxStar = skill.levels.length - 1;
    const lvLbl = $("anmSkillLvLbl");
    if (lvLbl) lvLbl.textContent = `${isZh ? "靈子技能" : "アニマスキル"}・Lv.${curStar + 1}`;
    const picker = $("anmStarPicker");
    if (picker) {
      let starsHtml = "";
      for (let i = 1; i <= maxStar; i++) {
        const on = i <= curStar;
        starsHtml += `<button type="button" class="anm-star-btn ${on ? "on" : ""}" data-star="${i}" title="${i}/${maxStar}★">✦</button>`;
      }
      picker.innerHTML = `${starsHtml}<span class="anm-star-cnt">${curStar}/${maxStar}</span>`;
      picker.querySelectorAll(".anm-star-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const s = Number(btn.dataset.star);
          curStar = (curStar === s) ? s - 1 : s;
          renderSkillBody();
        });
      });
    }
    const descEl = $("anmSkillDesc");
    if (descEl) {
      const paras = skill.levels[curStar] || skill.levels[0] || [];
      descEl.innerHTML = paras.map((segs) =>
        `<p>${segs.map((seg) => {
          const txt = isZh ? trData(seg.t) : seg.t;
          if (seg.c) return `<span class="anm-hl-num">${escapeHtml(txt)}</span>`;
          return seg.b ? `<strong>${escapeHtml(txt)}</strong>` : escapeHtml(txt);
        }).join("")}</p>`
      ).join("");
    }
  }

  // Render Stats interactive slider
  function renderStatsBody() {
    if (!stats || !stats.rows || !stats.rows.length) return;
    const idx = Math.max(0, Math.min(maxLv - 1, curLv - 1));
    if ($("anmLvText")) $("anmLvText").textContent = `Lv ${curLv}`;
    let ascReq = 0;
    for (let i = 0; i < caps.length; i++) {
      if (curLv > caps[i]) ascReq = i + 1;
    }
    if ($("anmAscReq")) {
      $("anmAscReq").textContent = ascReq > 0
        ? (isZh ? `需突破 ${ascReq} 次` : `突破${ascReq}回が必要`)
        : (isZh ? "無需突破" : "突破不要");
    }
    document.querySelectorAll("#anmCapsRow .anm-cap-btn").forEach((b) => {
      b.classList.toggle("active", Number(b.dataset.lv) === curLv);
    });
    const sg = $("anmStatGrid");
    if (sg) {
      sg.innerHTML = stats.rows.map((r) => {
        const lbl = isZh ? (ANIMA_STAT_ZH[r.label] || trData(r.label)) : r.label;
        const val = (r.values && r.values[idx] !== undefined) ? r.values[idx] : "-";
        return `
          <div class="anm-stat-item">
            <div class="anm-stat-lbl">${escapeHtml(lbl)}</div>
            <div class="anm-stat-val">${escapeHtml(String(val))}</div>
          </div>`;
      }).join("");
    }
  }

  $("anmLvSlider")?.addEventListener("input", (e) => {
    curLv = Number(e.target.value) || 1;
    renderStatsBody();
  });
  document.querySelectorAll("#anmCapsRow .anm-cap-btn").forEach((b) => {
    b.addEventListener("click", () => {
      curLv = Number(b.dataset.lv) || 1;
      if ($("anmLvSlider")) $("anmLvSlider").value = String(curLv);
      renderStatsBody();
    });
  });

  renderSkillBody();
  renderStatsBody();
}

const factorFilterState = {
  type: "all",
  kind: "all",
  rarity: "all",
  tier: "all",
  element: "all",
};

const FC_TALENT_STAGES = [
  { n: 1, crown: "", ped: "https://promilia.ennead.cc/images/ui/icon/petpixelbase/tex_bg_pixelbase_t1.webp", range: "≤ -10" },
  { n: 2, crown: "", ped: "https://promilia.ennead.cc/images/ui/icon/petpixelbase/tex_bg_pixelbase_t2.webp", range: "-9 ~ -1" },
  { n: 3, crown: "https://promilia.ennead.cc/images/ui/icon/pettalent/tex_icon_pet_talent_crown02.webp", ped: "https://promilia.ennead.cc/images/ui/icon/petpixelbase/tex_bg_pixelbase_t3.webp", range: "0 ~ 3" },
  { n: 4, crown: "https://promilia.ennead.cc/images/ui/icon/pettalent/tex_icon_pet_talent_crown03.webp", ped: "https://promilia.ennead.cc/images/ui/icon/petpixelbase/tex_bg_pixelbase_t4.webp", range: "4 ~ 8" },
  { n: 5, crown: "https://promilia.ennead.cc/images/ui/icon/pettalent/tex_icon_pet_talent_crown04.webp", ped: "https://promilia.ennead.cc/images/ui/icon/petpixelbase/tex_bg_pixelbase_t5.webp", range: "9 ~ 12" },
  { n: 6, crown: "https://promilia.ennead.cc/images/ui/icon/pettalent/tex_icon_pet_talent_crown05.webp", ped: "https://promilia.ennead.cc/images/ui/icon/petpixelbase/tex_bg_pixelbase_t6.webp", range: "≥ 13" },
];

window.setFactorFilter = (key, val) => {
  factorFilterState[key] = (val !== "all" && factorFilterState[key] === val) ? "all" : val;
  renderFactorsDex();
};

window.resetFactorFilters = () => {
  factorFilterState.type = "all";
  factorFilterState.kind = "all";
  factorFilterState.rarity = "all";
  factorFilterState.tier = "all";
  factorFilterState.element = "all";
  if ($("factorSearch")) $("factorSearch").value = "";
  renderFactorsDex();
};

function renderFactorsDex() {
  const grid = $("factorsGrid");
  if (!grid) return;
  const isZh = currentLang === "zh";
  const q = ($("factorSearch")?.value || "").trim().toLowerCase();
  const allFactors = enneadState.data.factors || [];
  const totalTiers = allFactors.reduce((acc, f) => acc + (f.tiers || []).length, 0);

  if ($("fc1Sub")) {
    $("fc1Sub").textContent = isZh
      ? `共 ${totalTiers} 件因子（${allFactors.length} 組），同因子 I～III 整合於同一張卡片。`
      : `因子${totalTiers}件（${allFactors.length}グループ）。同じ因子のI〜IIIは1枚のカードにまとめています。`;
  }
  if ($("fc1RuleBox")) {
    $("fc1RuleBox").textContent = isZh
      ? "奇波最多可持有 8 個因子、最多 1 個閃耀因子。先天因子與閃耀因子無法使用因子之實替換；移除閃耀因子後閃耀演出也會消失。"
      : "キボは因子を最大8個、輝く因子を最大1個まで持てます。先天因子と輝く因子は因子の実で入れ替えられず、輝く因子を外すと輝く演出もなくなります。";
  }
  if ($("fc1TalentTitle")) $("fc1TalentTitle").textContent = isZh ? "天賦階段" : "天賦段階";
  if ($("fc1TalentSub")) {
    $("fc1TalentSub").textContent = isZh
      ? "依奇波個體的天賦值決定腳下底座與頭頂皇冠（天賦為個體數值，非種族固定）。"
      : "キボごとの天賦の値によって、立つ台座と頭上の冠が決まります。天賦は種族ではなく個体ごとの値です。";
  }

  // Talent 6 stages
  const tGrid = $("fc1TalentGrid");
  if (tGrid) {
    tGrid.innerHTML = FC_TALENT_STAGES.map((st) => `
      <div class="fc1-stage-item">
        <div class="fc1-stage-crown">
          ${st.crown ? `<img src="${st.crown}" loading="lazy" alt="" />` : `<span>${isZh ? "無皇冠" : "冠なし"}</span>`}
        </div>
        <img class="fc1-stage-ped" src="${st.ped}" loading="lazy" alt="" />
        <div class="fc1-stage-lbl">${isZh ? `階段 ${st.n}` : `段階${st.n}`}</div>
        <div class="fc1-stage-rng">${isZh ? `天賦 ${st.range}` : `天賦 ${st.range}`}</div>
      </div>`).join("");
  }

  // 5-Row Pill Filters
  const fRows = $("fc1FilterRows");
  const typeMeta = (enneadState.data.factor_type_meta && enneadState.data.factor_type_meta.length)
    ? enneadState.data.factor_type_meta
    : (enneadState.data.factor_types || []).map((n) => ({ name: n, icon: "" }));
  const elMeta = enneadState.data.factor_elements || [];

  if (fRows) {
    const mkRow = (label, key, opts) => `
      <div class="fc1-frow">
        <span class="fc1-flbl">${escapeHtml(label)}</span>
        <div class="fc1-fpills">
          ${opts.map((o) => `
            <button type="button" class="fc1-pill ${factorFilterState[key] === o.v ? "active" : ""}" onclick="setFactorFilter('${key}','${escapeHtml(o.v).replace(/'/g, "\\'")}')">
              ${o.icon ? `<img src="${escapeHtml(o.icon)}" alt="" />` : ""}
              <span>${escapeHtml(o.lbl)}</span>
            </button>`).join("")}
        </div>
      </div>`;

    const allLbl = isZh ? "全部" : "すべて";
    fRows.innerHTML =
      mkRow(isZh ? "系統" : "系統", "type", [
        { v: "all", lbl: allLbl },
        ...typeMeta.map((t) => ({ v: t.name, lbl: isZh ? trData(t.name) : t.name, icon: t.icon })),
      ]) +
      mkRow(isZh ? "種類" : "種別", "kind", [
        { v: "all", lbl: allLbl },
        { v: "normal", lbl: isZh ? "一般" : "通常" },
        { v: "shining", lbl: isZh ? "閃耀" : "輝く" },
        { v: "negative", lbl: isZh ? "負面" : "マイナス" },
      ]) +
      mkRow(isZh ? "稀有度" : "レアリティ", "rarity", [
        { v: "all", lbl: allLbl },
        { v: "neg", lbl: isZh ? "負面" : "マイナス" },
        { v: "3", lbl: isZh ? "藍" : "青" },
        { v: "4", lbl: isZh ? "紫" : "紫" },
        { v: "5", lbl: isZh ? "金" : "金" },
        { v: "shiny", lbl: isZh ? "閃耀" : "輝く" },
      ]) +
      mkRow(isZh ? "階段" : "段階", "tier", [
        { v: "all", lbl: allLbl },
        { v: "1", lbl: "I" },
        { v: "2", lbl: "II" },
        { v: "3", lbl: "III" },
      ]) +
      mkRow(isZh ? "元素屬性" : "元素属性", "element", [
        { v: "all", lbl: allLbl },
        ...elMeta.map((e) => ({ v: e.name, lbl: isZh ? trData(e.name) : e.name, icon: e.icon })),
      ]);
  }

  // Filter logic
  const list = allFactors.filter((f) => {
    if (factorFilterState.type !== "all" && f.type !== factorFilterState.type) return false;
    if (factorFilterState.kind !== "all" && (f.kind || "normal") !== factorFilterState.kind) return false;
    if (factorFilterState.element !== "all" && f.element !== factorFilterState.element) return false;
    const tiers = f.tiers || [];
    if (factorFilterState.tier !== "all" && !tiers.some((t) => String(t.tier) === factorFilterState.tier)) return false;
    if (factorFilterState.rarity !== "all") {
      if (factorFilterState.rarity === "neg") {
        if ((f.kind || "") !== "negative" && !tiers.some((t) => Number(t.rarity) <= 2)) return false;
      } else if (factorFilterState.rarity === "shiny") {
        if ((f.kind || "") !== "shining") return false;
      } else {
        if (!tiers.some((t) => String(t.rarity) === factorFilterState.rarity)) return false;
      }
    }
    if (q) {
      const tiersTxt = tiers.map((t) => `${t.name} ${trData(t.name)} ${t.effect} ${trData(t.effect)}`).join(" ");
      const hay = `${f.name} ${trData(f.name)} ${f.type} ${f.element || ""} ${tiersTxt}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if ($("factorsCount")) {
    const hasFilter = q || Object.values(factorFilterState).some((v) => v !== "all");
    $("factorsCount").innerHTML = `
      <span class="fc1-reset-wrap">
        ${hasFilter ? `<button type="button" class="fc1-reset-btn" onclick="resetFactorFilters()">↺ ${isZh ? "重置篩選" : "フィルターをリセット"}</button>` : ""}
      </span>
      <span>${isZh ? `${list.length} 件因子` : `${list.length} 件の因子`}</span>`;
  }

  if (!list.length) {
    grid.innerHTML = `<div style="color:var(--muted);padding:20px">${isZh ? "沒有符合條件的奇波因子" : "該当する因子がありません"}</div>`;
    return;
  }

  // Group by category preserving official order
  const typeOrder = typeMeta.map((t) => t.name);
  const typeIconMap = Object.fromEntries(typeMeta.map((t) => [t.name, t.icon || ""]));
  const groups = new Map();
  list.forEach((f) => {
    const key = f.type || "其他";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(f);
  });
  const sortedKeys = Array.from(groups.keys()).sort((a, b) => {
    const ia = typeOrder.indexOf(a);
    const ib = typeOrder.indexOf(b);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });

  const roman = { 1: "I", 2: "II", 3: "III" };
  grid.innerHTML = sortedKeys.map((gName) => {
    const items = groups.get(gName) || [];
    const gIcon = typeIconMap[gName] || "";
    const gLabel = isZh ? trData(gName) : gName;
    const cardsHtml = items.map((f) => {
      const nm = trData(f.name);
      const tiers = f.tiers || [];
      const rangeLbl = tiers.length > 1 ? `${roman[tiers[0].tier] || "I"}–${roman[tiers[tiers.length - 1].tier] || "III"}` : "";
      const isShiny = f.kind === "shining";
      const isNeg = f.kind === "negative";
      const rowsHtml = tiers.map((t) => {
        const rom = t.tier ? (roman[t.tier] || String(t.tier)) : "";
        let badgeCls = "r3";
        let dots = "✦";
        if (isShiny) { badgeCls = "shiny"; dots = "✦"; }
        else if (isNeg || Number(t.rarity) <= 2) { badgeCls = "neg"; dots = "−"; }
        else if (Number(t.rarity) >= 5) { badgeCls = "r5"; dots = "✦✦✦"; }
        else if (Number(t.rarity) === 4) { badgeCls = "r4"; dots = "✦✦"; }
        const tf = factorFilterState.tier;
        const rowCls = tf !== "all" ? (String(t.tier) === tf ? "hl" : "dim") : "";
        return `
          <div class="fc1-tier-row ${rowCls}">
            <span class="fc1-tier-badge ${badgeCls}"><span class="fc1-dots">${dots}</span>${rom ? `<span>${rom}</span>` : ""}</span>
            <span class="fc1-tier-txt">${highlightDexNums(trData(t.effect))}</span>
          </div>`;
      }).join("");
      const cnt = f.counts || {};
      const footParts = [];
      if (cnt.innate > 0) footParts.push(isZh ? `先天 ${cnt.innate} 隻` : `先天 ${cnt.innate}体`);
      if (cnt.shining > 0) footParts.push(isZh ? `閃耀 ${cnt.shining} 隻` : `輝く ${cnt.shining}体`);
      if (f.element) footParts.push(isZh ? trData(f.element) : f.element);
      return `
        <div class="fc1-card ${isShiny ? "is-shiny" : isNeg ? "is-neg" : ""}">
          <div class="fc1-card-head">
            <div class="fc1-card-title">
              <strong>${escapeHtml(nm)}</strong>
              ${rangeLbl ? `<span class="fc1-range">${rangeLbl}</span>` : ""}
            </div>
            <span class="fc1-card-orig">${escapeHtml(f.name)}</span>
          </div>
          <div class="fc1-tier-list">${rowsHtml}</div>
          ${footParts.length ? `<div class="fc1-card-foot">${escapeHtml(footParts.join(" · "))}</div>` : ""}
        </div>`;
    }).join("");

    return `
      <div class="fc1-group">
        <div class="fc1-group-head">
          ${gIcon ? `<img src="${escapeHtml(gIcon)}" alt="" />` : ""}
          <span>${escapeHtml(gLabel)}</span>
          <span class="fc1-group-cnt">${items.length}</span>
        </div>
        <div class="fc1-card-grid">${cardsHtml}</div>
      </div>`;
  }).join("");
}

function renderBlessingsDex() {
  const grid = $("blessingsGrid");
  if (!grid) return;
  const isZh = currentLang === "zh";
  const q = ($("blessingSearch")?.value || "").trim().toLowerCase();
  const rar = $("blessingRarity")?.value || "all";

  const list = enneadState.data.blessings.filter((b) => {
    if (rar !== "all" && String(b.rarity) !== rar) return false;
    if (q) {
      const hay = `${b.name} ${trData(b.name)} ${(b.stats || []).join(" ")} ${b.skill || ""} ${trData(b.skill || "")} ${(b.heroes || []).map((h) => `${h} ${trData(h)}`).join(" ")}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if ($("blessingsCount")) $("blessingsCount").textContent = `${list.length} / ${enneadState.data.blessings.length}`;
  grid.innerHTML = list.length
    ? list
        .map((b) => {
          const nm = trData(b.name);
          const col = b.color || "#94a3b8";
          const statsHtml = (b.stats || [])
            .map((s) => `<span style="font-size:11.5px;font-weight:700;padding:2px 8px;border-radius:999px;background:rgba(56,189,248,.16);color:#7dd3fc">${escapeHtml(trData(s))}</span>`)
            .join("");
          const heroesTxt = (b.heroes || []).slice(0, 6).map((h) => trData(h)).join("、") + ((b.heroes || []).length > 6 ? "…" : "");
          return `
            <div class="bl-card" style="border-top:3px solid ${escapeHtml(col)}">
              <div style="display:flex;align-items:center;gap:12px">
                ${b.icon ? `<div class="bl-icon-box" style="border-color:${escapeHtml(col)}66"><img src="${escapeHtml(b.icon)}" loading="lazy" alt="" /></div>` : ""}
                <div style="min-width:0;flex:1">
                  <div class="fc-name" style="font-size:14.5px">${escapeHtml(nm)}</div>
                  <div style="font-size:11px;font-weight:700;color:${escapeHtml(col)};margin-top:2px">${escapeHtml(trData(b.rarityName || ""))}${isZh && nm !== b.name ? ` · <span style="color:var(--muted);font-weight:400">${escapeHtml(b.name)}</span>` : ""}</div>
                </div>
              </div>
              ${statsHtml ? `<div style="display:flex;gap:5px;flex-wrap:wrap">${statsHtml}</div>` : ""}
              ${b.skill ? `<div class="fc-tier-eff" style="font-size:12px">${highlightDexNums(trData(b.skill))}</div>` : ""}
              ${heroesTxt ? `<div style="font-size:11px;color:var(--muted);margin-top:auto;padding-top:6px;border-top:1px solid rgba(148,163,184,0.12)">✦ ${isZh ? "適用角色" : "対応キャラ"}: ${escapeHtml(heroesTxt)}</div>` : ""}
            </div>`;
        })
        .join("")
    : `<div style="color:var(--muted);padding:20px">${isZh ? "沒有符合條件的星祝" : "該当する星祝がありません"}</div>`;
}

function renderFoodDex() {
  const grid = $("foodGrid");
  if (!grid) return;
  const isZh = currentLang === "zh";
  const q = ($("foodSearch")?.value || "").trim().toLowerCase();
  const ft = $("foodType")?.value || "all";

  const list = enneadState.data.food.filter((f) => {
    if (ft !== "all" && f.type !== ft) return false;
    if (q) {
      const hay = `${f.name} ${trData(f.name)} ${f.effect || ""} ${trData(f.effect || "")}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if ($("foodCount")) $("foodCount").textContent = `${list.length} / ${enneadState.data.food.length}`;
  grid.innerHTML = list.length
    ? list
        .map((f) => {
          const nm = trData(f.name);
      return `
            <div class="fd-card" style="border-top:3px solid rgba(245,158,11,0.65);cursor:pointer" onclick="openFoodWikiModal('${escapeHtml(f.name).replace(/'/g, "\\'")}')" role="button" tabindex="0">
              <div style="display:flex;gap:12px;align-items:flex-start">
                ${f.icon ? `<div class="fd-icon-box"><img src="${escapeHtml(f.icon)}" loading="lazy" alt="" /></div>` : ""}
                <div style="min-width:0;flex:1">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
                    <div class="fc-name" style="font-size:14.5px">${escapeHtml(nm)}</div>
                    ${f.type ? `<span class="fc-tag" style="background:rgba(245,158,11,.18);color:#fcd34d">${escapeHtml(trData(f.type))}</span>` : ""}
                  </div>
                  ${isZh && nm !== f.name ? `<div class="fc-sub">${escapeHtml(f.name)}</div>` : ""}
                  <div class="fc-tier-eff" style="font-size:12px;margin-top:6px">${highlightDexNums(trData(f.effect || ""))}</div>
                </div>
              </div>
            </div>`;
        })
        .join("")
    : `<div style="color:var(--muted);padding:20px">${isZh ? "沒有符合條件的料理" : "該当する料理がありません"}</div>`;
}

const _FOOD_QUAL_ZH = {
  "普通の": "普通",
  "上質な": "上等",
  "極上の": "極品",
  "逸品の": "逸品",
  "至高の": "至高",
};
const _FOOD_HDR_ZH = {
  "品質": "品質",
  "チームバフ": "全隊增益效果",
  "持続時間": "持續時間",
  "キボの満腹度": "奇波飽食度",
};

window.openFoodWikiModal = async (foodNameJa) => {
  const f = (enneadState.data.food || []).find((x) => x.name === foodNameJa);
  if (!f) return;
  const root = $("modalRoot");
  if (!root) return;
  const isZh = currentLang === "zh";
  const nm = trData(f.name);
  const closeModal = () => { root.innerHTML = ""; };

  root.innerHTML = `
    <div class="ap-modal-backdrop" id="fwmBackdrop">
      <div class="ap-modal kwm-modal gwm-modal" role="dialog" aria-modal="true">
        <div class="kwm-header">
          <div class="kwm-head-left">
            <h2 class="kwm-title">${escapeHtml(nm)}</h2>
            ${isZh && nm !== f.name ? `<span class="kwm-ja">${escapeHtml(f.name)}</span>` : ""}
            <span class="kwm-en" id="fwmNameEn"></span>
            ${f.type ? `<span class="fc-tag" style="background:rgba(245,158,11,.18);color:#fcd34d">${escapeHtml(trData(f.type))}</span>` : ""}
          </div>
          <div class="kwm-head-right">
            <a id="fwmExtLink" class="anm-ext-btn" href="https://promilia.ennead.cc/ja/food" target="_blank" rel="noopener noreferrer">🌐 ${isZh ? "原站頁面" : "元ページ"}</a>
            <button type="button" class="ap-modal-close" id="fwmCloseBtn" aria-label="Close">✕</button>
          </div>
        </div>

        <div class="kwm-body">
          <div class="gwm-hero">
            <div class="gwm-icon-box">
              <img id="fwmIconImg" src="${escapeHtml(f.icon || "")}" alt="${escapeHtml(nm)}" />
            </div>
            <div class="gwm-hero-info">
              <div class="kwm-lore-txt" id="fwmSummary">${highlightDexNums(trData(f.effect || ""))}</div>
              <div id="fwmSellBadge" style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap"></div>
              <div id="fwmExtraEff" style="margin-top:10px;font-size:12.5px;color:var(--muted);line-height:1.65">
                ${isZh ? "⏳ 正在載入各品質數值表、烹飪設施、解鎖條件與食譜…" : "⏳ 品質ごとの効果・調理施設・レシピを読み込み中…"}
              </div>
            </div>
          </div>

          <div class="kwm-section">
            <div class="kwm-sec-title">🍽️ ${isZh ? "各品質效果對照（普通 → 至高）" : "品質ごとの効果"}</div>
            <div id="fwmQualTable" class="anm-table-wrap"><div class="kwm-loading-hint">${isZh ? "載入中…" : "読み込み中…"}</div></div>
          </div>

          <div class="kwm-section">
            <div class="kwm-sec-title">🔥 ${isZh ? "取得方式與料理食譜" : "入手方法・料理レシピ"}</div>
            <div id="fwmObtain" class="gwm-blocks"><div class="kwm-loading-hint">${isZh ? "載入中…" : "読み込み中…"}</div></div>
          </div>
        </div>
      </div>
    </div>`;

  $("fwmCloseBtn")?.addEventListener("click", closeModal);
  $("fwmBackdrop")?.addEventListener("click", (e) => {
    if (e.target && e.target.id === "fwmBackdrop") closeModal();
  });

  if (!_wikiDetailMemCache.food) _wikiDetailMemCache.food = {};
  let det = _wikiDetailMemCache.food[f.name];
  if (!det) {
    try {
      const qs = new URLSearchParams({ name: f.name || "" });
      det = await api(`/api/wiki/food-detail?${qs.toString()}`);
      if (det && !det.error) _wikiDetailMemCache.food[f.name] = det;
    } catch (_) {
      det = { error: true };
    }
  }
  if (!$("fwmBackdrop")) return;

  if (det && !det.error) {
    if (det.url && $("fwmExtLink")) $("fwmExtLink").setAttribute("href", det.url);
    if (det.name_en && $("fwmNameEn")) $("fwmNameEn").textContent = det.name_en;
    if (det.icon && $("fwmIconImg")) $("fwmIconImg").src = det.icon;
    if (det.sell_value && $("fwmSellBadge")) {
      $("fwmSellBadge").innerHTML = `<span class="anm-pill" style="border-color:rgba(251,191,36,0.45);color:#fbbf24">🪙 ${isZh ? "農園交換價值" : "農園交換の価値"}：${escapeHtml(isZh ? det.sell_value.replace("輝くコイン", "閃耀金幣") : det.sell_value)}</span>`;
    }
    if ($("fwmExtraEff")) {
      const eb = (isZh && det.effect_blocks_zh && det.effect_blocks_zh.length) ? det.effect_blocks_zh : (det.effect_blocks || []);
      $("fwmExtraEff").innerHTML = eb.length
        ? eb.map((t) => `<div>${escapeHtml(isZh ? trData(t) : t)}</div>`).join("")
        : "";
    }

    const qtEl = $("fwmQualTable");
    if (qtEl) {
      const qt = det.quality_table || {};
      if (qt.rows && qt.rows.length) {
        const hdrs = qt.headers || [];
        qtEl.innerHTML = `
          <table class="anm-table">
            <thead><tr>${hdrs.map((h) => `<th>${escapeHtml(isZh ? (_FOOD_HDR_ZH[h] || trData(h)) : h)}</th>`).join("")}</tr></thead>
            <tbody>
              ${qt.rows.map((r) => `<tr>${r.map((c, ci) => `<td class="${ci === 0 ? "anm-gold" : ci >= 2 ? "anm-mono" : ""}">${escapeHtml(ci === 0 && isZh ? (_FOOD_QUAL_ZH[c] || trData(c)) : (isZh ? trData(c) : c))}</td>`).join("")}</tr>`).join("")}
            </tbody>
          </table>`;
      } else {
        qtEl.innerHTML = `<div class="kwm-loading-hint">${isZh ? "暫無品質對照表" : "品質テーブルなし"}</div>`;
      }
    }

    const obEl = $("fwmObtain");
    if (obEl) {
      const blocks = det.obtain_blocks || [];
      obEl.innerHTML = blocks.length
        ? blocks.map((b) => `
            <div class="gwm-obtain-card">
              <div class="gwm-obtain-title">${escapeHtml(isZh ? (b.title_zh || trData(b.title)) : b.title)}</div>
              <div class="gwm-obtain-txt">${escapeHtml(isZh ? (b.text_zh || trData(b.text)) : b.text)}</div>
            </div>`).join("")
        : `<div class="kwm-loading-hint">${isZh ? "暫無取得與食譜資料" : "入手方法データなし"}</div>`;
    }
  } else {
    if ($("fwmExtraEff")) $("fwmExtraEff").textContent = "";
    if ($("fwmQualTable")) $("fwmQualTable").innerHTML = `<div class="kwm-loading-hint">—</div>`;
    if ($("fwmObtain")) $("fwmObtain").innerHTML = `<div class="kwm-loading-hint">—</div>`;
  }
};

["animaSearch", "animaStar", "animaRole"].forEach((id) => {
  if ($(id)) $(id).addEventListener(id.includes("Search") ? "input" : "change", renderAnimaDex);
});
["factorSearch", "factorType"].forEach((id) => {
  if ($(id)) $(id).addEventListener(id.includes("Search") ? "input" : "change", renderFactorsDex);
});
["blessingSearch", "blessingRarity"].forEach((id) => {
  if ($(id)) $(id).addEventListener(id.includes("Search") ? "input" : "change", renderBlessingsDex);
});
["foodSearch", "foodType"].forEach((id) => {
  if ($(id)) $(id).addEventListener(id.includes("Search") ? "input" : "change", renderFoodDex);
});

/* =====================================================================
 * 1:1 Market Price Surge Planner (azupuro.com/market/)
 * ===================================================================== */
var mkState = {
  data: { tags: [], sets: [], quality: [], items: [] },
  itemMap: new Map(),
  activeTags: [],
  customOpen: false,
  rate: 35,
  quality: 5, // default 至高 (matches azupuro.com screenshot!)
  onlyUp: false,
  sort: "gain", // gain | perTime | ratio
  showAll: false,
  selectedId: null,
  lastDateKey: "",
  justResetNotice: false,
};

const MK_STORAGE_KEY = "ap_market_today_v1";

function mkTodayKey(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function mkSaveTodayState() {
  try {
    localStorage.setItem(
      MK_STORAGE_KEY,
      JSON.stringify({
        date: mkTodayKey(),
        activeTags: mkState.activeTags,
        rate: mkState.rate,
        quality: mkState.quality,
        onlyUp: mkState.onlyUp,
        sort: mkState.sort,
      })
    );
  } catch (_) {}
}

function mkLoadTodayState() {
  const today = mkTodayKey();
  mkState.lastDateKey = today;
  try {
    const raw = localStorage.getItem(MK_STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (!saved || typeof saved !== "object") return;
    if (typeof saved.quality === "number" && saved.quality >= 1 && saved.quality <= 5) {
      mkState.quality = saved.quality;
    }
    if (["gain", "perTime", "ratio"].includes(saved.sort)) {
      mkState.sort = saved.sort;
    }
    if (typeof saved.onlyUp === "boolean") {
      mkState.onlyUp = saved.onlyUp;
      if ($("mkOnlyUp")) $("mkOnlyUp").checked = mkState.onlyUp;
    }
    if (saved.date === today) {
      if (Array.isArray(saved.activeTags)) mkState.activeTags = saved.activeTags;
      if (typeof saved.rate === "number" && saved.rate >= 0 && saved.rate <= 300) {
        mkState.rate = saved.rate;
        if ($("mkSurgeRate")) $("mkSurgeRate").value = String(mkState.rate);
      }
    } else if (Array.isArray(saved.activeTags) && saved.activeTags.length > 0) {
      // Crossed 00:00 since last visit -> auto-clear yesterday's surge selection
      mkState.activeTags = [];
      mkState.justResetNotice = true;
      mkSaveTodayState();
    }
  } catch (_) {}
}

function mkUpdateResetClock() {
  const now = new Date();
  const today = mkTodayKey(now);
  const isZh = currentLang === "zh";

  if (mkState.lastDateKey && mkState.lastDateKey !== today) {
    mkState.lastDateKey = today;
    mkState.activeTags = [];
    mkState.customOpen = false;
    mkState.justResetNotice = true;
    mkSaveTodayState();
    renderMarketPlanner();
  } else if (!mkState.lastDateKey) {
    mkState.lastDateKey = today;
  }

  const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
  const diffSec = Math.max(0, Math.floor((nextMidnight.getTime() - now.getTime()) / 1000));
  const hh = String(Math.floor(diffSec / 3600)).padStart(2, "0");
  const mm = String(Math.floor((diffSec % 3600) / 60)).padStart(2, "0");
  const ss = String(diffSec % 60).padStart(2, "0");

  if ($("mkResetBadge")) {
    $("mkResetBadge").textContent = isZh ? "🕒 每日 00:00 更新" : "🕒 毎日 0:00 更新";
  }
  if ($("mkResetCountdown")) {
    $("mkResetCountdown").textContent = isZh
      ? `距離下次更新 ${hh}:${mm}:${ss}`
      : `次の更新まで ${hh}:${mm}:${ss}`;
  }
  const noticeEl = $("mkResetNotice");
  if (noticeEl) {
    if (mkState.justResetNotice) {
      noticeEl.style.display = "block";
      noticeEl.textContent = isZh
        ? "✦ 交易所已於 00:00 每日更新，已自動清除昨日漲價組合，請重新點選今日「行商手記」出現的組合。"
        : "✦ 取引所が 0:00 に更新されました。昨日の選択をリセットしたので、今日の「行商手記」の組み合わせを選び直してください。";
    } else {
      noticeEl.style.display = "none";
    }
  }
}

let _mkClockTimer = null;
function mkStartResetClock() {
  mkUpdateResetClock();
  if (!_mkClockTimer) {
    _mkClockTimer = setInterval(mkUpdateResetClock, 1000);
  }
}

const _origApplyLangEnnead = applyLang;
applyLang = function (lang) {
  _origApplyLangEnnead(lang);
  populateEnneadFilters();
  renderAllEnneadViews();
  renderMarketPlanner();
  if (typeof updatePityCalc === "function") updatePityCalc();
  if (typeof updateSimHeaderUI === "function") updateSimHeaderUI();
  if (typeof renderMapCategoryBar === "function") renderMapCategoryBar();
  if (typeof renderEggsExplorer === "function") renderEggsExplorer();
  if (typeof renderEggRoutesPage === "function") renderEggRoutesPage();
  if (typeof renderHuntPage === "function") renderHuntPage();
};

function mkItemIconUrl(id) {
  const it = mkState.itemMap.get(id);
  return it && it.i ? `https://azupuro.com/hideout/items/${id}.webp` : "";
}

function mkTranslateItemName(it) {
  if (!it) return "";
  const isZh = currentLang === "zh";
  const qList = mkState.data.quality || [];
  const qObj = it.q ? qList[it.q - 1] : null;
  const pre = qObj ? qObj.pre || "" : "";
  const baseJa = pre && it.n.startsWith(pre) ? it.n.slice(pre.length) : it.n;
  if (!isZh) {
    return { pre, base: baseJa, full: it.n };
  }
  const qZh = qObj ? trData(qObj.n) : "";
  const baseZh = trData(baseJa);
  return {
    pre: qZh ? `${qZh}·` : "",
    base: baseZh,
    full: qZh ? `${qZh}·${baseZh}` : baseZh,
  };
}

function mkUpTags(it) {
  return (it.t || []).filter((t) => mkState.activeTags.includes(t));
}

function mkSurgePrice(it) {
  if (!it) return 0;
  return mkUpTags(it).length
    ? Math.ceil(Math.round(it.p * (100 + mkState.rate) * 100) / 10000)
    : it.p;
}

function mkFmtNum(n, digits = 0) {
  return Number(n).toLocaleString("ja-JP", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function mkArraysEq(a, b) {
  return a.length === b.length && a.every((x) => b.includes(x));
}

async function loadMarketData() {
  mkLoadTodayState();
  mkStartResetClock();
  try {
    const d = await api("/api/wiki/market");
    if (d && Array.isArray(d.items) && d.items.length) {
      mkState.data = d;
      mkState.itemMap = new Map(d.items.map((it) => [it.id, it]));
      renderMarketPlanner();
    }
  } catch (_) {}
}

function renderMarketPlanner() {
  if (!mkState || !mkState.data) return;
  const tbody = $("mkTbody");
  if (!tbody) return;
  const isZh = currentLang === "zh";
  const { tags, sets, quality, items } = mkState.data;
  if (!items || !items.length) {
    tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;color:var(--muted);padding:24px">${isZh ? "尚未載入交易所資料，請點擊上方「🔄 同步資料」" : "取引所データがありません。「同期」を押してください"}</td></tr>`;
    return;
  }

  // Localized static labels
  if ($("mkSubtitle")) $("mkSubtitle").textContent = isZh ? "選擇今日漲價的分類，自動依淨利／單位時間收益／倍率排序最賺錢的製作與料理品項（同步 azupuro.com · 每日 00:00 更新）。" : "今日値上がりしている分類を選ぶと、作って得する品がもうけの大きい順に並びます（毎日 0:00 更新）。";
  if ($("mkPresetHeading")) $("mkPresetHeading").textContent = isZh ? "今日漲價組合（點選行商手記出現的組合，當日自動記憶、00:00 自動重置）" : "今日の値上がり（行商手記に出ている組み合わせを選択 · 0:00 自動リセット）";
  mkUpdateResetClock();
  if ($("mkClearTags")) $("mkClearTags").textContent = isZh ? "重置選擇" : "リセット";
  if ($("mkRateLabel")) $("mkRateLabel").textContent = isZh ? "漲價幅度" : "値上がり率";
  if ($("mkQualLabel")) $("mkQualLabel").textContent = isZh ? "料理品質" : "料理の品質";
  if ($("mkOnlyUpLabel")) $("mkOnlyUpLabel").textContent = isZh ? "只顯示有漲價的商品" : "値上がりした品だけ見る";
  if ($("mkRankTitle")) $("mkRankTitle").textContent = isZh ? "製作販售最賺錢排行" : "作って売ると得な品";
  if ($("mkThRank")) $("mkThRank").textContent = isZh ? "順位" : "順位";
  if ($("mkThItem")) $("mkThItem").textContent = isZh ? "商品" : "品";
  if ($("mkThMats")) $("mkThMats").textContent = isZh ? "材料" : "材料";
  if ($("mkThCost")) $("mkThCost").textContent = isZh ? "直接賣材料" : "材料のまま売る";
  if ($("mkThSell")) $("mkThSell").textContent = isZh ? "製作後販售" : "作って売る";
  if ($("mkThGain")) $("mkThGain").textContent = isZh ? "淨利潤" : "もうけ";
  if ($("mkThTime")) $("mkThTime").textContent = isZh ? "製作時間" : "製作時間";

  // Sort buttons labels
  const sortLabels = isZh
    ? { gain: "淨利潤", perTime: "單位時間", ratio: "倍率" }
    : { gain: "もうけ", perTime: "時間あたり", ratio: "倍率" };
  document.querySelectorAll("#mkSortBar .mk-seg-btn").forEach((b) => {
    const k = b.dataset.sort;
    b.textContent = sortLabels[k] || k;
    b.classList.toggle("active", mkState.sort === k);
  });
  if ($("mkThMetric")) {
    $("mkThMetric").textContent = mkState.sort === "perTime" ? (isZh ? "每秒收益" : "時間あたり") : (isZh ? "倍率" : "倍率");
  }

  // 1. Render 7 preset buttons + custom tag toggle
  const isCustomActive = mkState.activeTags.length > 0 && !sets.some((s) => mkArraysEq(s, mkState.activeTags));
  const presetsGrid = $("mkPresetsGrid");
  if (presetsGrid) {
    presetsGrid.innerHTML =
      sets
        .map((s, idx) => {
          const active = mkArraysEq(s, mkState.activeTags);
          const iconsHtml = s
            .map((ti) => {
              const tg = tags[ti];
              const url = tg ? mkItemIconUrl(tg.i) : "";
              return url ? `<img src="${url}" loading="lazy" alt="" />` : "";
            })
            .join("");
          const label = s.map((ti) => (tags[ti] ? trData(tags[ti].n) : "")).join("・");
          return `
            <button type="button" class="mk-preset-btn ${active ? "active" : ""}" onclick="mkTogglePreset(${idx})">
              <div class="mk-preset-icons">${iconsHtml}</div>
              <div class="mk-preset-label">${escapeHtml(label)}</div>
            </button>`;
        })
        .join("") +
      `<button type="button" class="mk-preset-btn ${isCustomActive || mkState.customOpen ? "active" : ""}" onclick="mkToggleCustomTags()">
        <div style="font-size:13px;font-weight:700;color:#fff">${isZh ? "自選漲價分類 ▾" : "分類を自分で選ぶ ▾"}</div>
        <div class="mk-preset-label">${
          isCustomActive
            ? escapeHtml(mkState.activeTags.map((ti) => trData(tags[ti]?.n || "")).join("・"))
            : isZh
            ? `從 ${tags.length} 種分類中自由勾選`
            : `${tags.length}種から押したものだけ上げる`
        }</div>
      </button>`;
  }

  // 2. Render 15 custom tag chips
  const customWrap = $("mkCustomTagsWrap");
  if (customWrap) {
    customWrap.style.display = mkState.customOpen ? "flex" : "none";
    if (mkState.customOpen) {
      customWrap.innerHTML = tags
        .map((tg, ti) => {
          const on = mkState.activeTags.includes(ti);
          const url = mkItemIconUrl(tg.i);
          return `
            <button type="button" class="mk-tag-chip ${on ? "active" : ""}" onclick="mkToggleTag(${ti})">
              ${url ? `<img src="${url}" loading="lazy" alt="" />` : ""}
              <span>${escapeHtml(trData(tg.n))}</span>
            </button>`;
        })
        .join("");
    }
  }

  // 3. Render 5 quality buttons
  const qBar = $("mkQualityBar");
  if (qBar) {
    qBar.innerHTML = quality
      .map(
        (q) =>
          `<button type="button" class="mk-seg-btn ${mkState.quality === q.q ? "active" : ""}" onclick="mkSetQuality(${q.q})">${escapeHtml(trData(q.n))}</button>`
      )
      .join("");
  }

  // 4. Compute all craftable rows matching quality
  const allRows = [];
  for (const it of items) {
    if (!it.m || !it.m.length) continue;
    if (it.q && it.q !== mkState.quality) continue;
    const sell = mkSurgePrice(it);
    let cost = 0;
    for (const [mid, qty] of it.m) {
      const mat = mkState.itemMap.get(mid);
      cost += qty * mkSurgePrice(mat);
    }
    const gain = sell - cost;
    const time = it.s || 0;
    const perTime = time > 0 ? gain / time : 0;
    const ratio = cost > 0 ? sell / cost : 0;
    const up = mkUpTags(it);
    allRows.push({ i: it, sell, cost, gain, time, perTime, ratio, up });
  }

  const upCount = allRows.filter((r) => r.up.length > 0).length;
  let rows = mkState.onlyUp ? allRows.filter((r) => r.up.length > 0) : allRows;

  rows.sort((a, b) => {
    if (mkState.sort === "perTime") return b.perTime - a.perTime || b.gain - a.gain;
    if (mkState.sort === "ratio") return b.ratio - a.ratio || b.gain - a.gain;
    return b.gain - a.gain || b.ratio - a.ratio;
  });

  if ($("mkRankMeta")) {
    $("mkRankMeta").textContent = mkState.activeTags.length
      ? isZh
        ? `共 ${allRows.length} 項商品中有 ${upCount} 項漲價（金額單位：閃耀金幣）。`
        : `${allRows.length}品のうち${upCount}品が値上がり。金額は輝くコインの枚数です。`
      : isZh
      ? "尚未選擇漲價分類前，依平常價格排序；點選任一商品可展開材料成本明細（金額單位：閃耀金幣）。"
      : "分類を選ぶまでは、いつもの値段で並べています。金額は輝くコインの枚数です。";
  }

  const visible = mkState.showAll ? rows : rows.slice(0, 15);
  tbody.innerHTML = visible.length
    ? visible
        .map((r, idx) => {
          const nm = mkTranslateItemName(r.i);
          const url = mkItemIconUrl(r.i.id);
          const upLabel = r.up.length
            ? `<span class="mk-up-badge">↑ ${escapeHtml(r.up.map((ti) => trData(tags[ti]?.n || "")).join(isZh ? "・" : "と"))}</span>`
            : `<span style="font-size:11px;color:var(--muted)">${isZh ? "平常價格" : "いつもの値段"}</span>`;
          const matsHtml = r.i.m
            .map(([mid, qty]) => {
              const mat = mkState.itemMap.get(mid);
              const mUrl = mkItemIconUrl(mid);
              const mUp = mat && mkUpTags(mat).length > 0;
              const mTitle = mat ? mkTranslateItemName(mat).full : String(mid);
              return `<span class="mk-mat-pill ${mUp ? "is-up" : ""}" title="${escapeHtml(mTitle)}">${mUrl ? `<img src="${mUrl}" loading="lazy" alt="" />` : ""}×${qty}</span>`;
            })
            .join("");
          const metricStr =
            mkState.sort === "perTime"
              ? `${mkFmtNum(r.perTime, 1)}/s`
              : `${mkFmtNum(r.ratio, 1)}${isZh ? "倍" : "倍"}`;
          return `
            <tr class="${idx === 0 ? "mk-top-row" : ""} ${mkState.selectedId === r.i.id ? "mk-selected" : ""}" onclick="mkSelectItem(${r.i.id})">
              <td style="text-align:center;font-weight:800;font-size:15px;color:${idx === 0 ? "var(--gold)" : "#94a3b8"}">${idx + 1}</td>
              <td>
                <div class="mk-item-cell">
                  ${url ? `<img class="mk-item-pic" src="${url}" loading="lazy" alt="" />` : ""}
                  <div>
                    <div style="font-weight:700;color:#fff;font-size:13.5px"><span style="color:#fbbf24;font-weight:600">${escapeHtml(nm.pre)}</span>${escapeHtml(nm.base)}</div>
                    ${upLabel}
                  </div>
                </div>
              </td>
              <td><div class="mk-mat-list">${matsHtml}</div></td>
              <td style="text-align:right;color:var(--muted);font-variant-numeric:tabular-nums">${mkFmtNum(r.cost)}</td>
              <td style="text-align:right;color:#e2e8f0;font-variant-numeric:tabular-nums">${mkFmtNum(r.sell)}</td>
              <td style="text-align:right;font-weight:800;font-size:15px;font-variant-numeric:tabular-nums;color:${r.gain < 0 ? "#fb7185" : idx === 0 ? "var(--gold)" : "#f8fafc"}">${mkFmtNum(r.gain)}</td>
              <td style="text-align:right;color:var(--muted);font-variant-numeric:tabular-nums">${r.time || "-"}</td>
              <td style="text-align:right;color:#cbd5e1;font-variant-numeric:tabular-nums">${metricStr}</td>
            </tr>`;
        })
        .join("")
    : `<tr><td colspan="8" style="text-align:center;color:var(--muted);padding:24px">${isZh ? "沒有漲價商品，請先選擇上方的「今日漲價組合」" : "値上がりした品がありません。「今日の値上がり」を選ぶと並びます。"}</td></tr>`;

  const moreBtn = $("mkToggleMore");
  if (moreBtn) {
    if (rows.length > 15) {
      moreBtn.style.display = "inline-flex";
      moreBtn.textContent = mkState.showAll
        ? isZh ? "收合只顯示前 15 名" : "上の15品だけにする"
        : isZh ? `展開全部其餘 ${rows.length - 15} 項商品 ▾` : `残りの${rows.length - 15}品も見る ▾`;
    } else {
      moreBtn.style.display = "none";
    }
  }

  // 5. Render Material Breakdown Detail Panel if an item is selected
  const detailEl = $("mkDetailPanel");
  if (detailEl) {
    const sel = rows.find((r) => r.i.id === mkState.selectedId);
    if (!sel) {
      detailEl.style.display = "none";
    } else {
      detailEl.style.display = "flex";
      const nm = mkTranslateItemName(sel.i).full;
      // Direct materials table
      const matRowsHtml = sel.i.m
        .map(([mid, qty]) => {
          const mat = mkState.itemMap.get(mid);
          const mUrl = mkItemIconUrl(mid);
          const unit = mkSurgePrice(mat);
          const isUp = mat && unit > mat.p;
          return `
            <tr>
              <td>
                <div style="display:flex;align-items:center;gap:8px">
                  ${mUrl ? `<img src="${mUrl}" style="width:32px;height:24px;object-fit:contain" />` : ""}
                  <span>${escapeHtml(mkTranslateItemName(mat).full)}</span>
                </div>
              </td>
              <td style="text-align:right">${qty}</td>
              <td style="text-align:right;color:${isUp ? "#fbbf24" : "#cbd5e1"}">${isUp ? "↑ " : ""}${mkFmtNum(unit)}</td>
              <td style="text-align:right;font-weight:700">${mkFmtNum(unit * qty)}</td>
            </tr>`;
        })
        .join("");

      // Recursive raw base materials (if any ingredient is itself crafted)
      let rawHtml = "";
      if (sel.i.m.some(([mid]) => mkState.itemMap.get(mid)?.m)) {
        const rawMap = new Map();
        const expand = (id, mult) => {
          const node = mkState.itemMap.get(id);
          if (node && node.m && node.m.length) {
            for (const [cid, cqty] of node.m) expand(cid, mult * cqty);
          } else {
            rawMap.set(id, (rawMap.get(id) || 0) + mult);
          }
        };
        expand(sel.i.id, 1);
        rawHtml = `
          <div style="margin-top:6px;padding-top:10px;border-top:1px dashed rgba(148,163,184,0.2)">
            <div style="font-size:12px;font-weight:700;color:#94a3b8;margin-bottom:6px">${isZh ? "拆解至最底層原始採集材料" : "最下層の採取素材に分解"}</div>
            <div class="mk-mat-list">
              ${[...rawMap.entries()]
                .map(([rid, rqty]) => {
                  const rm = mkState.itemMap.get(rid);
                  const rUrl = mkItemIconUrl(rid);
                  return `<span class="mk-mat-pill">${rUrl ? `<img src="${rUrl}" alt="" />` : ""}${escapeHtml(mkTranslateItemName(rm).full)} ×<strong>${rqty}</strong></span>`;
                })
                .join("")}
            </div>
          </div>`;
      }

      detailEl.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px">
          <div style="font-size:15px;font-weight:700;color:#fff">📦 ${escapeHtml(nm)} — ${isZh ? "材料成本拆解" : "の中身・材料内訳"}</div>
          <button type="button" class="btn btn-sm" onclick="mkSelectItem(null)">✕ ${isZh ? "關閉" : "閉じる"}</button>
        </div>
        <div style="display:flex;gap:16px;flex-wrap:wrap;font-size:13px;padding:10px 12px;border-radius:8px;background:rgba(2,6,23,0.45)">
          <span>${isZh ? "製作販售" : "作って売る"}: <strong style="color:#fff">${mkFmtNum(sel.sell)}</strong></span>
          <span style="color:var(--muted)">−</span>
          <span>${isZh ? "直接賣材料" : "材料のまま"}: <strong style="color:#cbd5e1">${mkFmtNum(sel.cost)}</strong></span>
          <span style="color:var(--muted)">＝</span>
          <span>${isZh ? "淨利潤" : "もうけ"}: <strong style="color:${sel.gain >= 0 ? "var(--gold)" : "#fb7185"}">${mkFmtNum(sel.gain)}</strong></span>
          <span style="margin-left:auto;color:var(--muted)">${isZh ? "倍率" : "倍率"} <strong style="color:#38bdf8">${mkFmtNum(sel.ratio, 1)}倍</strong> · ${mkFmtNum(sel.perTime, 1)}/s</span>
        </div>
        <table class="mk-table">
          <thead><tr><th>${isZh ? "材料" : "材料"}</th><th style="text-align:right">${isZh ? "數量" : "個数"}</th><th style="text-align:right">${isZh ? "單價" : "1個の売値"}</th><th style="text-align:right">${isZh ? "小計" : "合計"}</th></tr></thead>
          <tbody>${matRowsHtml}</tbody>
        </table>
        ${rawHtml}`;
    }
  }
}

window.mkTogglePreset = (idx) => {
  const s = (mkState.data.sets || [])[idx] || [];
  mkState.activeTags = mkArraysEq(mkState.activeTags, s) ? [] : [...s];
  mkState.customOpen = false;
  mkState.justResetNotice = false;
  mkSaveTodayState();
  renderMarketPlanner();
};
window.mkToggleCustomTags = () => {
  mkState.customOpen = !mkState.customOpen;
  renderMarketPlanner();
};
window.mkToggleTag = (ti) => {
  if (mkState.activeTags.includes(ti)) {
    mkState.activeTags = mkState.activeTags.filter((x) => x !== ti);
  } else {
    mkState.activeTags = [...mkState.activeTags, ti];
  }
  mkState.justResetNotice = false;
  mkSaveTodayState();
  renderMarketPlanner();
};
window.mkSetQuality = (q) => {
  mkState.quality = q;
  mkSaveTodayState();
  renderMarketPlanner();
};
window.mkSelectItem = (id) => {
  mkState.selectedId = mkState.selectedId === id ? null : id;
  renderMarketPlanner();
};

if ($("mkClearTags")) {
  $("mkClearTags").addEventListener("click", () => {
    mkState.activeTags = [];
    mkState.customOpen = false;
    mkState.justResetNotice = false;
    mkSaveTodayState();
    renderMarketPlanner();
  });
}
if ($("mkSurgeRate")) {
  $("mkSurgeRate").addEventListener("input", () => {
    mkState.rate = Math.max(0, Math.min(300, parseInt($("mkSurgeRate").value || "0", 10) || 0));
    mkSaveTodayState();
    renderMarketPlanner();
  });
}
if ($("mkOnlyUp")) {
  $("mkOnlyUp").addEventListener("change", () => {
    mkState.onlyUp = $("mkOnlyUp").checked;
    mkSaveTodayState();
    renderMarketPlanner();
  });
}
if ($("mkToggleMore")) {
  $("mkToggleMore").addEventListener("click", () => {
    mkState.showAll = !mkState.showAll;
    renderMarketPlanner();
  });
}
document.querySelectorAll("#mkSortBar .mk-seg-btn").forEach((b) => {
  b.addEventListener("click", () => {
    mkState.sort = b.dataset.sort;
    mkSaveTodayState();
    renderMarketPlanner();
  });
});

Object.assign(I18N.zh, { theme_dark: "🌙 深色", theme_light: "☀️ 亮色" });
Object.assign(I18N.ja, { theme_dark: "🌙 ダーク", theme_light: "☀️ ライト" });

function applyTheme(theme) {
  const t = theme === "light" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", t);
  try {
    localStorage.setItem("ap_theme", t);
  } catch (_) {}
  if ($("btnThemeDark")) $("btnThemeDark").classList.toggle("active", t === "dark");
  if ($("btnThemeLight")) $("btnThemeLight").classList.toggle("active", t === "light");
}

if ($("btnThemeDark")) $("btnThemeDark").addEventListener("click", () => applyTheme("dark"));
if ($("btnThemeLight")) $("btnThemeLight").addEventListener("click", () => applyTheme("light"));

const savedTheme = (() => {
  try {
    return localStorage.getItem("ap_theme") || "dark";
  } catch (_) {
    return "dark";
  }
})();
applyTheme(savedTheme);
/* =====================================================================
 * 1:1 Kibo Eggs & Hatching (azupuro.com/eggs/)
 *   + Egg Routes (azupuro.com/eggs/route/)
 *   + Hunt / Shiny Routes (azupuro.com/hunt/ + local area points)
 * ===================================================================== */
Object.assign(I18N.zh, { nav_egg: "🥚 奇波蛋與孵化" });
Object.assign(I18N.ja, { nav_egg: "🥚 タマゴと孵化" });

var egState = {
  data: { eggs: [], kiboList: [], defaultEgg: "e008", defaultKibo: "500037" },
  kiboMap: new Map(),
  mode: "egg", // "egg" | "kibo"
  cat: "normal", // normal | special | bless | ever | one
  selectedEggId: "e008",
  selectedAreaIdx: 0,
  selectedKiboId: "500037",
  query: "",
};

function egClassify(egg) {
  if (egg.group === "ever") return "ever";
  if (egg.group === "one") return "one";
  if (egg.name && egg.name.startsWith("普通のキボのタマゴ")) return "normal";
  if (egg.el) return "special";
  return "bless";
}

function egAbsImg(path) {
  if (!path) return "";
  if (path.startsWith("http")) return path;
  return `https://azupuro.com${path.startsWith("/") ? "" : "/"}${path}`;
}

async function loadEggsData() {
  try {
    const d = await api("/api/wiki/eggs");
    if (d && Array.isArray(d.eggs) && d.eggs.length) {
      egState.data = d;
      egState.kiboMap = new Map((d.kiboList || []).map((k) => [String(k.id), k]));
      egState.selectedEggId = d.defaultEgg || d.eggs[0].id;
      egState.selectedKiboId = d.defaultKibo || (d.kiboList[0]?.id || "500037");
      renderEggsExplorer();
      renderHuntPage();
    }
  } catch (_) {}
}

window.egSetMode = (m) => {
  egState.mode = m === "kibo" ? "kibo" : "egg";
  renderEggsExplorer();
};
window.egSetCat = (c) => {
  egState.cat = c;
  const list = egState.data.eggs.filter((e) => egClassify(e) === c);
  if (list.length && !list.some((e) => e.id === egState.selectedEggId)) {
    egState.selectedEggId = list[0].id;
    egState.selectedAreaIdx = 0;
  }
  renderEggsExplorer();
};
window.egSelectEgg = (id) => {
  const egg = egState.data.eggs.find((e) => e.id === id);
  if (egg) {
    egState.cat = egClassify(egg);
    egState.selectedEggId = id;
    egState.selectedAreaIdx = 0;
    egState.mode = "egg";
  }
  renderEggsExplorer();
};
window.egSelectArea = (idx) => {
  egState.selectedAreaIdx = idx;
  renderEggsExplorer();
};
window.egSelectKibo = (kid) => {
  egState.selectedKiboId = String(kid);
  egState.mode = "kibo";
  renderEggsExplorer();
};

if ($("egSearchInput")) {
  $("egSearchInput").addEventListener("input", () => {
    egState.query = ($("egSearchInput").value || "").trim().toLowerCase();
    renderEggsExplorer();
  });
}

function renderEggsExplorer() {
  if (!egState || !egState.data) return;
  const isZh = currentLang === "zh";
  const eggs = egState.data.eggs || [];
  const kiboList = egState.data.kiboList || [];

  if ($("egPageTitle")) $("egPageTitle").textContent = isZh ? "🥚 奇波蛋與孵化圖鑑" : "🥚 キボの卵（タマゴ）と孵化";
  if ($("egPageSub"))
    $("egPageSub").textContent = isZh
      ? "點擊任一奇波蛋即可查看孵出的奇波、精確機率、地區差異與入手方式；也可切換「從奇波找蛋」反查目標奇波該去哪裡撿蛋（同步 azupuro.com）。"
      : "タマゴの絵を押すと、生まれるキボと確率、入手方法が出ます。ほしいキボから卵を探すこともできます。";
  if ($("egModeEgg")) {
    $("egModeEgg").textContent = isZh ? "🥚 從蛋找奇波" : "🥚 タマゴから探す";
    $("egModeEgg").classList.toggle("active", egState.mode === "egg");
  }
  if ($("egModeKibo")) {
    $("egModeKibo").textContent = isZh ? "🐾 從奇波找蛋" : "🐾 キボから探す";
    $("egModeKibo").classList.toggle("active", egState.mode === "kibo");
  }
  if ($("egModeRoute")) $("egModeRoute").textContent = isZh ? "📍 取得路線" : "📍 取得ルート";
  if ($("egSearchInput")) $("egSearchInput").placeholder = isZh ? "搜尋蛋名或奇波名稱…" : "卵名・キボ名で検索";

  if ($("egByEggWrap")) $("egByEggWrap").style.display = egState.mode === "egg" ? "flex" : "none";
  if ($("egByKiboWrap")) $("egByKiboWrap").style.display = egState.mode === "kibo" ? "flex" : "none";

  if (!eggs.length) {
    if ($("egDetailCard")) {
      $("egDetailCard").innerHTML = `<div style="color:var(--muted);font-size:13px">${isZh ? "尚未載入奇波蛋資料，請點擊左下角「🔄 同步資料」" : "タマゴデータがありません。「同期」を押してください"}</div>`;
    }
    return;
  }

  const q = egState.query;

  // Mode A: Browse by Egg
  if (egState.mode === "egg") {
    const cats = [
      { key: "normal", zh: "普通", ja: "普通", subZh: "各屬性・9種", subJa: "属性ごと・9種", icon: "/hideout/eggs/huo02.webp" },
      { key: "special", zh: "灼華・寶藍", ja: "灼華・宝藍", subZh: "各屬性・6種", subJa: "属性ごと・6種", icon: "/hideout/eggs/shui03.webp" },
      { key: "bless", zh: "恩惠・豐穰", ja: "恩恵・豊穣", subZh: "等級別・8種", subJa: "等級ごと・8種", icon: "/hideout/eggs/11.webp" },
      { key: "ever", zh: "恆光", ja: "恒光", subZh: "固定 1 隻・11種", subJa: "決まった1体・11種", icon: "/hideout/eggs/bing03.webp" },
      { key: "one", zh: "單體指定", ja: "1体だけ", subZh: "固定 1 隻・39種", subJa: "決まった1体・39種", icon: "/hideout/eggs/mu02.webp" },
    ];
    if ($("egCatSidebar")) {
      $("egCatSidebar").innerHTML = cats
        .map((c) => {
          const cnt = eggs.filter((e) => egClassify(e) === c.key).length;
          return `
            <button type="button" class="eg-cat-btn ${egState.cat === c.key && !q ? "active" : ""}" onclick="egSetCat('${c.key}')">
              <img src="${egAbsImg(c.icon)}" alt="" loading="lazy" />
              <div>
                <div class="eg-cat-name">${isZh ? c.zh : c.ja}</div>
                <div class="eg-cat-sub">${isZh ? c.subZh.replace(/\d+種/, cnt + "種") : c.subJa.replace(/\d+種/, cnt + "種")}</div>
              </div>
            </button>`;
        })
        .join("");
    }

    const filteredEggs = q
      ? eggs.filter((e) => {
          const nmZh = trData(e.name).toLowerCase();
          if (e.name.toLowerCase().includes(q) || nmZh.includes(q)) return true;
          return (e.areas || []).some((ar) =>
            (ar.rows || []).some((rw) =>
              (rw.ids || []).some((kid) => {
                const kb = egState.kiboMap.get(String(kid));
                return kb && (kb.name.toLowerCase().includes(q) || trData(kb.name).toLowerCase().includes(q));
              })
            )
          );
        })
      : eggs.filter((e) => egClassify(e) === egState.cat);

    if ($("egEggGrid")) {
      $("egEggGrid").innerHTML = filteredEggs
        .map((e) => {
          const dispName = isZh ? trData(e.name) : e.name;
          const shortTitle =
            egState.cat === "normal" && !q && e.el
              ? elJaLabel(e.el)
              : dispName.replace(/^普通のキボのタマゴ・/, "").replace(/^普通奇波蛋・/, "");
          return `
            <button type="button" class="eg-card ${e.id === egState.selectedEggId ? "active" : ""}" onclick="egSelectEgg('${e.id}')">
              <img src="${egAbsImg(e.img)}" alt="" loading="lazy" />
              <div style="min-width:0">
                <div style="font-size:13.5px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(shortTitle)}</div>
                <div style="font-size:11px;color:var(--muted);margin-top:2px">${e.size || 0}${isZh ? " 隻" : "体"}</div>
              </div>
            </button>`;
        })
        .join("");
    }

    // Selected Egg Detail Card
    const cur = eggs.find((e) => e.id === egState.selectedEggId) || filteredEggs[0] || eggs[0];
    if (cur && $("egDetailCard")) {
      const areas = cur.areas || [];
      const aIdx = Math.min(egState.selectedAreaIdx, Math.max(0, areas.length - 1));
      const curArea = areas[aIdx] || { label: "", rows: [], rest: 0 };
      const hatchList = [];
      for (const rw of curArea.rows || []) {
        for (const kid of rw.ids || []) {
          const kb = egState.kiboMap.get(String(kid));
          hatchList.push({
            id: String(kid),
            name: kb ? (isZh ? trData(kb.name) : kb.name) : `#${kid}`,
            els: kb ? kb.elements || [] : [],
            rate: rw.rate,
          });
        }
      }
      const waysHtml = (cur.ways || [])
        .map(
          (w) => `
          <div style="font-size:12.5px;line-height:1.55;margin-top:4px">
            <strong style="color:#38bdf8">✓ ${escapeHtml(isZh ? trData(w.t || "") : w.t || "")}</strong>
            <div style="color:var(--muted);margin-top:2px">${escapeHtml(isZh ? trData(w.d || "") : w.d || "")}
              ${w.href === "/eggs/route/" ? `<button type="button" class="btn btn-sm" style="margin-left:8px;padding:2px 8px;font-size:11px" onclick="switchView('eggroute')">${isZh ? "查看取得路線 →" : "取得ルートを見る →"}</button>` : ""}
            </div>
          </div>`
        )
        .join("");

      const areaTabsHtml =
        areas.length > 1
          ? `<div class="gc-pool-tabs">${areas
              .map((ar, idx) => {
                const cnt = (ar.rows || []).reduce((acc, r) => acc + (r.ids || []).length, 0);
                return `<button type="button" class="gc-tab-btn ${idx === aIdx ? "active" : ""}" onclick="egSelectArea(${idx})">${escapeHtml(isZh ? trData(ar.label || "") : ar.label || "")} ${cnt}${isZh ? "隻" : "体"}</button>`;
              })
              .join("")}</div>`
          : "";

      $("egDetailCard").innerHTML = `
        <div class="eg-detail-hero">
          <div class="eg-hero-icon-box"><img src="${egAbsImg(cur.img)}" alt="" /></div>
          <div style="flex:1;min-width:240px">
            <div style="font-size:18px;font-weight:800;color:#fff">${escapeHtml(isZh ? trData(cur.name) : cur.name)}</div>
            <div style="font-size:12.5px;color:var(--muted);margin-top:4px">
              ${isZh ? `可孵出奇波共 ${cur.size || hatchList.length} 隻。` : `生まれるキボは全${cur.size || hatchList.length}体です。`}
              ${cur.note ? escapeHtml(isZh ? trData(cur.note) : cur.note) : ""}
            </div>
            ${waysHtml ? `<div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--border)"><div style="font-size:12px;font-weight:700;color:var(--gold)">${isZh ? "入手方法" : "入手方法"}</div>${waysHtml}</div>` : ""}
          </div>
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding-top:10px;border-top:1px solid var(--border)">
          <div style="font-size:14px;font-weight:700">
            ${isZh ? "可孵出的奇波" : "生まれるキボ"}
            <span style="font-size:12px;color:var(--muted);font-weight:500;margin-left:6px">${hatchList.length}${isZh ? " 隻・依機率由高到低（點頭像可反查所有蛋）" : "体・確率の高い順"}</span>
          </div>
          ${areaTabsHtml}
        </div>
        <div class="eg-hatch-grid">
          ${hatchList
            .map(
              (h) => `
            <div class="eg-hatch-card" onclick="egSelectKibo('${h.id}')">
              <img src="/api/asset/kibo/${h.id}.webp" alt="" loading="lazy" />
              <div class="eg-hatch-rate">${Number(h.rate).toFixed(2)}%</div>
              <div class="eg-hatch-name">${escapeHtml(h.name)}</div>
            </div>`
            )
            .join("")}
        </div>
        ${curArea.rest ? `<div style="font-size:11.5px;color:var(--muted)">${isZh ? `另外還有圖鑑未收錄奇波合計佔 ${curArea.rest}%。` : `ほかに、図鑑未掲載のキボが合わせて${curArea.rest}%で生まれます。`}</div>` : ""}`;
    }
  } else {
    // Mode B: Reverse Lookup by Kibo
    const filteredKibos = q
      ? kiboList.filter((k) => k.name.toLowerCase().includes(q) || trData(k.name).toLowerCase().includes(q))
      : kiboList;

    if ($("egKiboGrid")) {
      $("egKiboGrid").innerHTML = filteredKibos
        .map(
          (k) => `
          <button type="button" class="eg-kibo-chip ${String(k.id) === String(egState.selectedKiboId) ? "active" : ""}" onclick="egSelectKibo('${k.id}')">
            <img src="/api/asset/kibo/${k.id}.webp" alt="" loading="lazy" />
            <span>${escapeHtml(isZh ? trData(k.name) : k.name)}</span>
          </button>`
        )
        .join("");
    }

    const kb = egState.kiboMap.get(String(egState.selectedKiboId)) || filteredKibos[0];
    if (kb && $("egKiboDetail")) {
      const matches = [];
      for (const e of eggs) {
        for (const ar of e.areas || []) {
          for (const rw of ar.rows || []) {
            if ((rw.ids || []).includes(String(kb.id))) {
              matches.push({ egg: e, areaLabel: ar.label || "", rate: rw.rate });
            }
          }
        }
      }
      matches.sort((a, b) => b.rate - a.rate);
      $("egKiboDetail").innerHTML = `
        <div style="display:flex;align-items:center;gap:14px">
          <img src="/api/asset/kibo/${kb.id}.webp" style="width:64px;height:64px;border-radius:12px;object-fit:cover;border:1.5px solid var(--border-bright)" />
          <div>
            <div style="font-size:17px;font-weight:800;color:#fff">${escapeHtml(isZh ? trData(kb.name) : kb.name)}</div>
            <div style="font-size:12.5px;color:var(--muted);margin-top:3px">
              ${isZh ? `可從以下 ${matches.length} 種奇波蛋／地區組合孵出（點蛋卡片可查看完整內容）` : `以下の${matches.length}件のタマゴ・地域から生まれます`}
            </div>
          </div>
        </div>
        <div class="eg-grid" style="max-height:none">
          ${matches
            .map(
              (m) => `
            <button type="button" class="eg-card" onclick="egSelectEgg('${m.egg.id}')">
              <img src="${egAbsImg(m.egg.img)}" alt="" loading="lazy" />
              <div style="min-width:0;flex:1">
                <div style="font-size:13px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(isZh ? trData(m.egg.name) : m.egg.name)}</div>
                <div style="font-size:11.5px;color:var(--muted);margin-top:2px">
                  ${m.areaLabel ? `${escapeHtml(isZh ? trData(m.areaLabel) : m.areaLabel)} · ` : ""}
                  <strong style="color:#38bdf8">${Number(m.rate).toFixed(2)}%</strong>
                </div>
              </div>
            </button>`
            )
            .join("")}
        </div>`;
    }
  }
}

/* ===== 1:1 Egg Routes (azupuro.com/eggs/route/) ===== */
var erState = {
  data: { routes: [], links: [], others: [] },
  routeIdx: 0,
  diffIdx: 6, // World Difficulty 7 (0-indexed)
};

async function loadEggRoutesData() {
  try {
    const d = await api("/api/wiki/egg-routes");
    if (d && Array.isArray(d.routes) && d.routes.length) {
      erState.data = d;
      renderEggRoutesPage();
    }
  } catch (_) {}
}

window.erSelectRoute = (idx) => {
  erState.routeIdx = idx;
  renderEggRoutesPage();
};
window.erSelectDiff = (idx) => {
  erState.diffIdx = idx;
  renderEggRoutesPage();
};

function renderEggRoutesPage() {
  if (!erState || !erState.data) return;
  const routes = erState.data.routes || [];
  const isZh = currentLang === "zh";
  if ($("erPageTitle")) $("erPageTitle").textContent = isZh ? "📍 奇波蛋取得路線（新芽山谷・弗利斯）" : "📍 タマゴの取得ルート（芽吹の谷・フリス）";
  if ($("erPageSub"))
    $("erPageSub").textContent = isZh
      ? "同步 azupuro.com 最短一圈巡迴順序與附近傳送點分組（地上奇波蛋重生約 70 小時，等待期間可順手刷野生奇波）。"
      : "芽吹の谷とフリスで落ちているタマゴを1周で回りきる最短ルートとワープ地点別ガイドです（再出現約70時間）。";
  if ($("erGroupsTitle")) $("erGroupsTitle").textContent = isZh ? "🚩 依附近傳送點分組的巡迴順序" : "🚩 近くのワープ地点ごとの巡回順";
  if ($("erOddsTitle")) $("erOddsTitle").textContent = isZh ? "🎲 世界難度別・掉落奇波蛋機率" : "🎲 ワールド難易度別・出現タマゴ割合";

  if (!routes.length) return;
  const rt = routes[erState.routeIdx] || routes[0];
  const slug = rt.area === 101000 ? "felis" : "sprout_valley";

  if ($("erAreaTabs")) {
    $("erAreaTabs").innerHTML = routes
      .map(
        (r, i) =>
          `<button type="button" class="gc-tab-btn ${i === erState.routeIdx ? "active" : ""}" onclick="erSelectRoute(${i})">${escapeHtml(isZh ? trData(r.label) : r.label)} (${(r.stops || []).length})</button>`
      )
      .join("");
  }

  if ($("erMapSummary")) {
    $("erMapSummary").innerHTML = isZh
      ? `<span>起點傳送點：<strong>${escapeHtml(trData(rt.start || ""))}</strong></span><span>總刷新點 <strong>${(rt.stops || []).length}</strong> 處（同時出現 ${rt.filled || 20} 顆）</span>`
      : `<span>スタート：<strong>${escapeHtml(rt.start || "")}</strong></span><span>全 <strong>${(rt.stops || []).length}</strong> か所（同時出現 ${rt.filled || 20} 個）</span>`;
  }

  const mapImg = $("erMapImg");
  if (mapImg) {
    const targetSrc = `/api/map/image?name=${slug}`;
    if (!mapImg.dataset.loadedSlug || mapImg.dataset.loadedSlug !== slug) {
      mapImg.dataset.loadedSlug = slug;
      mapImg.src = targetSrc;
    }
  }

  const svg = $("erMapSvg");
  const stops = rt.stops || [];
  const checkedSet = erGetCheckedSet(rt.area);
  if ($("erProgressText")) {
    const doneCnt = stops.filter((_, i) => checkedSet.has(i)).length;
    const pct = stops.length ? Math.round((doneCnt / stops.length) * 100) : 0;
    $("erProgressText").textContent = isZh
      ? `巡迴進度：${doneCnt} / ${stops.length}（${pct}% · 點擊地圖站點即可打勾標記）`
      : `巡回進捗：${doneCnt} / ${stops.length}（${pct}% · ピンをクリックでチェック）`;
    if ($("erProgressFill")) $("erProgressFill").style.width = `${pct}%`;
  }

  if (svg) {
    const warps = rt.warps || [];
    const hiRange = erState.highlightGroup || null;
    const polyPts = stops.map((s) => `${s.x},${s.y}`).join(" ");
    const warpDots = warps
      .map(
        (w) => `
        <g>
          <circle cx="${w.x}" cy="${w.y}" r="26" fill="rgba(56,189,248,0.22)" />
          <circle cx="${w.x}" cy="${w.y}" r="16" fill="#38bdf8" stroke="#0f172a" stroke-width="5" opacity="0.96"><title>${escapeHtml(isZh ? trData(w.n || "") : w.n || "")}</title></circle>
        </g>`
      )
      .join("");
    const stopDots = stops
      .map((s, i) => {
        const done = checkedSet.has(i);
        const inHi = hiRange && i >= hiRange.a && i <= hiRange.b;
        const fill = done ? "#10b981" : i === 0 ? "#22c55e" : "#f59e0b";
        return `
        <g class="er-stop-node" onclick="erToggleStop(${rt.area}, ${i})">
          ${inHi ? `<circle cx="${s.x}" cy="${s.y}" r="32" fill="none" stroke="#38bdf8" stroke-width="6" opacity="0.9" />` : ""}
          <circle cx="${s.x}" cy="${s.y}" r="${inHi ? 22 : 19}" fill="${fill}" stroke="#0f172a" stroke-width="4.5" opacity="${done ? "0.72" : "1"}" />
          <text x="${s.x}" y="${s.y + 6}" text-anchor="middle" font-size="16" font-weight="800" fill="${done ? "#fff" : "#0f172a"}">${done ? "✓" : i + 1}</text>
        </g>`;
      })
      .join("");
    svg.innerHTML = `
      <polyline points="${polyPts}" fill="none" stroke="rgba(251,191,36,0.28)" stroke-width="14" stroke-linecap="round" stroke-linejoin="round" />
      <polyline class="er-flow-line" points="${polyPts}" fill="none" stroke="#fbbf24" stroke-width="6" stroke-dasharray="14 8" stroke-linecap="round" opacity="0.95" />
      ${warpDots}
      ${stopDots}`;
  }

  if ($("erGroupsList")) {
    $("erGroupsList").innerHTML = (rt.groups || [])
      .map((g, gi) => {
        const isAct = erState.highlightGroup && erState.highlightGroup.gi === gi;
        const cnt = (g.b || 0) - (g.a || 0) + 1;
        let doneInGrp = 0;
        for (let k = g.a || 0; k <= (g.b || 0); k++) if (checkedSet.has(k)) doneInGrp++;
        return `
        <div class="er-group-row ${isAct ? "active" : ""}" onclick="erToggleGroupHighlight(${gi}, ${g.a || 0}, ${g.b || 0})">
          <span style="font-weight:700">💠 ${escapeHtml(isZh ? trData(g.n || "") : g.n || "")}</span>
          <span style="color:${doneInGrp === cnt ? "#34d399" : "var(--gold)"};font-weight:700">#${(g.a || 0) + 1}～#${(g.b || 0) + 1} (${doneInGrp}/${cnt})</span>
        </div>`;
      })
      .join("");
  }

  const oddsArr = rt.odds || [];
  const dIdx = Math.min(erState.diffIdx, Math.max(0, oddsArr.length - 1));
  if ($("erDiffTabs")) {
    $("erDiffTabs").innerHTML = oddsArr
      .map(
        (_, i) =>
          `<button type="button" class="gc-tab-btn ${i === dIdx ? "active" : ""}" style="padding:4px 9px;font-size:11.5px" onclick="erSelectDiff(${i})">${isZh ? `難度${i + 1}` : `Lv.${i + 1}`}</button>`
      )
      .join("");
  }
  if ($("erOddsList") && oddsArr[dIdx]) {
    $("erOddsList").innerHTML = oddsArr[dIdx]
      .map(
        (o) => `
        <div class="er-odd-item">
          <img src="${egAbsImg("/hideout/eggs/" + o.i + ".webp")}" alt="" loading="lazy" />
          <div style="min-width:0;flex:1">
            <div style="font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(isZh ? trData(o.n || "") : o.n || "")}</div>
            <div style="color:#38bdf8;font-weight:800;font-size:11.5px">${o.r}%</div>
          </div>
        </div>`
      )
      .join("");
  }
}

/* ===== 1:1 azupuro.com/hunt/ 3-Column Best Kibo Route Planner ===== */
const HT_ELEMENTS = [
  { key: "all", zh: "全部", ja: "すべて", col: "#818cf8" },
  { key: "火", zh: "火", ja: "火", col: "#fb7185" },
  { key: "水", zh: "水", ja: "水", col: "#38bdf8" },
  { key: "風", zh: "風", ja: "風", col: "#34d399" },
  { key: "地", zh: "地", ja: "地", col: "#f59e0b" },
  { key: "木", zh: "木", ja: "木", col: "#4ade80" },
  { key: "氷", zh: "冰", ja: "氷", col: "#67e8f9" },
  { key: "雷", zh: "雷", ja: "雷", col: "#c084fc" },
  { key: "光", zh: "光", ja: "光", col: "#fde047" },
  { key: "暗", zh: "暗", ja: "暗", col: "#a78bfa" },
];

const HT_MULTI_COLORS = ["#fbbf24", "#c084fc", "#38bdf8", "#34d399", "#fb7185", "#f97316"];

var htState = {
  area: "sprout_valley",
  selectedNames: [],
  tab: "all", // all | fav
  elFilter: "all",
  query: "",
  areaCache: {},
};

function htGetFavs() {
  try {
    const raw = localStorage.getItem("ap_ht_favs_v1");
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr : []);
  } catch (_) {
    return new Set();
  }
}

function htSaveFavs(setObj) {
  try {
    localStorage.setItem("ap_ht_favs_v1", JSON.stringify([...setObj]));
  } catch (_) {}
}

window.htSetArea = async (slug) => {
  htState.area = slug === "felis" ? "felis" : "sprout_valley";
  document.querySelectorAll("#htAreaTabs .ht-area-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.harea === htState.area);
  });
  routeZoomReset("ht");
  await ensureHuntAreaLoaded(htState.area);
  renderHuntPage();
};

window.htSetTab = (tab) => {
  htState.tab = tab === "fav" ? "fav" : "all";
  renderHuntPage();
};

window.htSetElement = (el) => {
  htState.elFilter = el || "all";
  renderHuntPage();
};

window.htToggleKibo = async (nameJa) => {
  const idx = htState.selectedNames.indexOf(nameJa);
  if (idx >= 0) htState.selectedNames.splice(idx, 1);
  else htState.selectedNames.push(nameJa);
  await ensureHuntAreaLoaded(htState.area);
  renderHuntPage();
};

window.htClearSelected = () => {
  htState.selectedNames = [];
  renderHuntPage();
};

window.htToggleFav = (ev, nameJa) => {
  if (ev) ev.stopPropagation();
  const favs = htGetFavs();
  if (favs.has(nameJa)) favs.delete(nameJa);
  else favs.add(nameJa);
  htSaveFavs(favs);
  renderHuntPage();
};

if ($("htSearch")) {
  $("htSearch").addEventListener("input", () => {
    htState.query = ($("htSearch").value || "").trim().toLowerCase();
    renderHuntPage();
  });
}

async function ensureHuntAreaLoaded(slug) {
  if (htState.areaCache[slug]) return htState.areaCache[slug];
  try {
    const pts = await api(`/api/map/points?name=${encodeURIComponent(slug)}`);
    if (pts && Array.isArray(pts.points)) {
      htState.areaCache[slug] = pts;
      return pts;
    }
  } catch (_) {}
  return null;
}

function htNearestNeighborOrder(pts) {
  if (pts.length <= 2) return pts;
  const used = new Array(pts.length).fill(false);
  const out = [pts[0]];
  used[0] = true;
  for (let step = 1; step < pts.length; step++) {
    const last = out[out.length - 1];
    let best = -1, bestD = Infinity;
    for (let i = 0; i < pts.length; i++) {
      if (used[i]) continue;
      const dx = pts[i].x - last.x, dy = pts[i].y - last.y;
      const d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = i; }
    }
    if (best !== -1) { used[best] = true; out.push(pts[best]); }
  }
  return out;
}

async function renderHuntPage() {
  if (!$("htKiboPicker")) return;
  const isZh = currentLang === "zh";
  const areaLabel = htState.area === "felis" ? (isZh ? "弗利斯" : "フリス") : (isZh ? "新芽山谷" : "芽吹の谷");

  if ($("htPageTitle")) $("htPageTitle").textContent = isZh ? "奇波嚴選路線" : "キボ厳選ルート";
  if ($("htPageSub"))
    $("htPageSub").textContent = isZh
      ? "重複捕捉同一隻奇波刷取異色與優秀詞條的最短巡迴路徑（擊敗後約 10 分鐘重生）。"
      : "同じキボを何体も捕まえて、良い1体を選ぶための道順です。出る場所を最短で全部まわれます。";
  if ($("htLeftAreaTitle")) $("htLeftAreaTitle").textContent = areaLabel;
  if ($("htLeftDesc"))
    $("htLeftDesc").textContent = isZh
      ? "選擇想嚴選的奇波，就會在此顯示全部刷新點的最短巡迴順序。可同時複選多隻奇波一起規劃路線。"
      : "厳選したいキボを選ぶと、出る場所を全部まわる順番がここに出ます。何体でも選べます。";
  if ($("htBossHeading"))
    $("htBossHeading").textContent = isZh ? `${areaLabel}的野外頭目` : `${areaLabel}のフィールドボス`;
  if ($("htTabAllLbl")) $("htTabAllLbl").textContent = isZh ? "嚴選奇波" : "厳選するキボ";
  if ($("htTabFavLbl")) $("htTabFavLbl").textContent = isZh ? "我的最愛" : "お気に入り";
  if ($("htAreaLbl0")) $("htAreaLbl0").textContent = isZh ? "新芽山谷" : "芽吹の谷";
  if ($("htAreaLbl1")) $("htAreaLbl1").textContent = isZh ? "弗利斯" : "フリス";
  if ($("htEmptyOverlay"))
    $("htEmptyOverlay").textContent = isZh
      ? "從右側清單或搜尋框選擇想嚴選的奇波，就會顯示最短巡迴路線"
      : "右の一覧か名前で、厳選するキボを選ぶと、道順が出ます";

  const [areaData, otherData] = await Promise.all([
    ensureHuntAreaLoaded(htState.area),
    ensureHuntAreaLoaded(htState.area === "felis" ? "sprout_valley" : "felis"),
  ]);

  const countWildSpecies = (ad) => {
    const s = new Set();
    for (const p of ad?.points || []) {
      if ((p.c === "kibo_normal" || p.c === "kibo_adult" || p.c === "kibo") && p.n) s.add(p.n.trim());
    }
    return s.size;
  };
  const spCnt = countWildSpecies(htState.area === "sprout_valley" ? areaData : otherData);
  const flCnt = countWildSpecies(htState.area === "felis" ? areaData : otherData);
  if ($("htAreaCnt0")) $("htAreaCnt0").textContent = isZh ? `${spCnt}隻` : `${spCnt}体`;
  if ($("htAreaCnt1")) $("htAreaCnt1").textContent = isZh ? `${flCnt}隻` : `${flCnt}体`;

  const allPts = areaData?.points || [];
  const kiboPts = allPts.filter((p) => p.c === "kibo_normal" || p.c === "kibo_adult" || p.c === "kibo");
  const bossPts = allPts.filter((p) => p.c === "kibo_adult");
  const warpPts = allPts.filter((p) => p.c === "landmark");

  const byName = new Map();
  const idByName = new Map();
  for (const p of kiboPts) {
    const nm = (p.n || "").trim();
    if (!nm) continue;
    if (!byName.has(nm)) byName.set(nm, []);
    byName.get(nm).push(p);
    if (p.k && !idByName.has(nm)) idByName.set(nm, String(p.k));
  }

  const kiboMetaByName = new Map();
  const kiboMetaById = new Map();
  for (const k of fullSyncState.kibos || []) {
    if (k.nameJa) kiboMetaByName.set(k.nameJa, k);
    if (k.gameId) kiboMetaById.set(String(k.gameId), k);
  }

  const getKiboMeta = (nm) => {
    const gid = idByName.get(nm);
    return (gid && kiboMetaById.get(gid)) || kiboMetaByName.get(nm) || null;
  };
  const findKiboId = (nm) => {
    if (idByName.has(nm)) return idByName.get(nm);
    const meta = kiboMetaByName.get(nm);
    if (meta) return meta.gameId;
    const k2 = (egState.data.kiboList || []).find((k) => k.name === nm);
    return k2 ? k2.id : "";
  };

  // Keep only selected names that exist in this area for active route count
  const activeSel = htState.selectedNames.filter((nm) => byName.has(nm));
  const favs = htGetFavs();
  if ($("htSelCountBadge")) $("htSelCountBadge").textContent = String(activeSel.length);
  if ($("htFavCountBadge")) $("htFavCountBadge").textContent = String(favs.size);
  if ($("htTabAll")) $("htTabAll").classList.toggle("active", htState.tab === "all");
  if ($("htTabFav")) $("htTabFav").classList.toggle("active", htState.tab === "fav");

  // Element filter bar
  if ($("htElBar")) {
    $("htElBar").innerHTML = HT_ELEMENTS.map(
      (e) =>
        `<button type="button" class="ht-el-btn ${htState.elFilter === e.key ? "active" : ""}" onclick="htSetElement('${e.key}')">${e.key !== "all" ? `<i style="background:${e.col}"></i>` : ""}${isZh ? e.zh : e.ja}</button>`
    ).join("");
  }

  // Sort species by Dex No (matches azupuro.com/hunt/!)
  const wildNames = [...byName.entries()].sort((a, b) => {
    const na = parseInt(getKiboMeta(a[0])?.no || "9999", 10);
    const nb = parseInt(getKiboMeta(b[0])?.no || "9999", 10);
    if (na !== nb) return na - nb;
    return b[1].length - a[1].length;
  });

  const q = htState.query;
  const filtered = wildNames.filter(([nm]) => {
    if (htState.tab === "fav" && !favs.has(nm)) return false;
    const meta = getKiboMeta(nm);
    if (htState.elFilter !== "all") {
      const els = meta?.elementsJa || [];
      if (!els.includes(htState.elFilter)) return false;
    }
    if (q) {
      const hay = `${nm} ${trData(nm)} ${meta?.no || ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  // Right column 3-column square kibo grid
  $("htKiboPicker").innerHTML = filtered.length
    ? filtered
        .map(([nm, arr]) => {
          const gid = findKiboId(nm);
          const disp = isZh ? trData(nm) : nm;
          const isSel = activeSel.includes(nm);
          const isFav = favs.has(nm);
          const escNm = nm.replace(/'/g, "\\'");
          return `
            <div class="ht-kibo-tile ${isSel ? "active" : ""}" onclick="htToggleKibo('${escNm}')">
              <span class="ht-tile-cnt">${arr.length}</span>
              <button type="button" class="ht-tile-fav ${isFav ? "on" : ""}" onclick="htToggleFav(event, '${escNm}')" title="${isZh ? "收藏" : "お気に入り"}">★</button>
              ${gid ? `<img src="/api/asset/kibo/${gid}.webp" alt="" loading="lazy" />` : `<div style="width:50px;height:50px;display:flex;align-items:center;justify-content:center;font-size:22px">🐾</div>`}
              <div class="ht-tile-name" title="${escapeHtml(disp)}">${escapeHtml(disp)}</div>
            </div>`;
        })
        .join("")
    : `<div style="grid-column:1/-1;color:var(--muted);font-size:12px;padding:16px;text-align:center">${isZh ? "沒有符合條件的奇波" : "該当するキボがありません"}</div>`;

  // Left column: Field Bosses list (1:1 azupuro.com/hunt/)
  const bossSeen = new Set();
  const uniqueBosses = [];
  for (const b of bossPts) {
    const nm = (b.n || "").trim();
    if (!nm || bossSeen.has(nm)) continue;
    bossSeen.add(nm);
    uniqueBosses.push(b);
  }
  if ($("htBossList")) {
    $("htBossList").innerHTML = uniqueBosses
      .map((b) => {
        const nm = (b.n || "").trim();
        const gid = b.k ? String(b.k) : findKiboId(nm);
        const disp = isZh ? trData(nm) : nm;
        const isSel = activeSel.includes(nm);
        return `
          <button type="button" class="ht-boss-row ${isSel ? "active" : ""}" onclick="htToggleKibo('${nm.replace(/'/g, "\\'")}')">
            ${gid ? `<img src="/api/asset/kibo/${gid}.webp" alt="" loading="lazy" />` : `<span>👑</span>`}
            <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(disp)}</span>
          </button>`;
      })
      .join("");
  }

  // Left column: Selected pills + combined shortest route steps
  const combinedPts = [];
  activeSel.forEach((nm, idx) => {
    const col = HT_MULTI_COLORS[idx % HT_MULTI_COLORS.length];
    for (const p of byName.get(nm) || []) {
      combinedPts.push({ ...p, _nm: nm, _col: col });
    }
  });
  const ordered = htNearestNeighborOrder(combinedPts);

  if ($("htSelectedBar")) {
    if (activeSel.length) {
      $("htSelectedBar").style.display = "flex";
      $("htSelectedBar").innerHTML =
        activeSel
          .map((nm, idx) => {
            const col = HT_MULTI_COLORS[idx % HT_MULTI_COLORS.length];
            const disp = isZh ? trData(nm) : nm;
            return `<span class="ht-sel-pill" style="--sel-c:${col}" onclick="htToggleKibo('${nm.replace(/'/g, "\\'")}')">${escapeHtml(disp)} (${(byName.get(nm) || []).length}) ✕</span>`;
          })
          .join("") +
        `<button type="button" class="btn btn-sm" style="padding:2px 7px;font-size:10.5px;margin-left:auto" onclick="htClearSelected()">${isZh ? "清除" : "解除"}</button>`;
    } else {
      $("htSelectedBar").style.display = "none";
      $("htSelectedBar").innerHTML = "";
    }
  }

  if ($("htRouteSteps")) {
    $("htRouteSteps").innerHTML = ordered.length
      ? ordered
          .map((p, i) => {
            const disp = isZh ? trData(p._nm) : p._nm;
            const note = p.w ? (isZh ? trData(p.w) : p.w) : "";
            return `
              <div class="ht-step-row">
                <span class="ht-step-num" style="background:${i === 0 ? "#22c55e" : p._col}">${i + 1}</span>
                <div style="min-width:0;flex:1">
                  <div style="font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(disp)}</div>
                  ${note ? `<div style="font-size:10.5px;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(note)}</div>` : ""}
                </div>
              </div>`;
          })
          .join("")
      : "";
  }

  // Center map image + Warp points + Multi-kibo glowing route SVG
  const mapImg = $("htMapImg");
  if (mapImg && mapImg.dataset.loadedSlug !== htState.area) {
    mapImg.dataset.loadedSlug = htState.area;
    mapImg.src = `/api/map/image?name=${htState.area}`;
  }
  if ($("htEmptyOverlay")) {
    $("htEmptyOverlay").style.display = ordered.length ? "none" : "block";
  }

  const svg = $("htMapSvg");
  if (svg) {
    const size = areaData?.size || 2048;
    const scale = 2048 / size;
    const warpDots = warpPts
      .map(
        (w) => `
        <g>
          <circle cx="${w.x * scale}" cy="${w.y * scale}" r="28" fill="rgba(56,189,248,0.2)" />
          <circle cx="${w.x * scale}" cy="${w.y * scale}" r="14" fill="#38bdf8" stroke="#0b1020" stroke-width="4" opacity="0.92"><title>${escapeHtml(isZh ? trData(w.n || "") : w.n || "")}</title></circle>
        </g>`
      )
      .join("");
    const polyPts = ordered.map((p) => `${p.x * scale},${p.y * scale}`).join(" ");
    const stopDots = ordered
      .map(
        (p, i) => `
        <g>
          <circle cx="${p.x * scale}" cy="${p.y * scale}" r="21" fill="${i === 0 ? "#22c55e" : p._col}" stroke="#0b1020" stroke-width="5" />
          <text x="${p.x * scale}" y="${p.y * scale + 6}" text-anchor="middle" font-size="16" font-weight="800" fill="#0b1020">${i + 1}</text>
          <title>#${i + 1} ${escapeHtml(isZh ? trData(p._nm) : p._nm)}</title>
        </g>`
      )
      .join("");
    svg.innerHTML =
      warpDots +
      (ordered.length
        ? `<polyline points="${polyPts}" fill="none" stroke="rgba(251,191,36,0.28)" stroke-width="14" stroke-linecap="round" stroke-linejoin="round" /><polyline class="er-flow-line" points="${polyPts}" fill="none" stroke="#fbbf24" stroke-width="6" stroke-dasharray="14 8" stroke-linecap="round" opacity="0.95" />${stopDots}`
        : "");
  }

  if ($("htMapSummary")) {
    $("htMapSummary").innerHTML = ordered.length
      ? `<span>💠 ${isZh ? `可傳送點 ${warpPts.length} 處` : `ワープできる場所 ${warpPts.length}か所`}</span><span>✨ ${isZh ? `已選 ${activeSel.length} 種奇波 · 共 <strong>${ordered.length}</strong> 個巡迴刷新點` : `${activeSel.length}種選択中 · 全 <strong>${ordered.length}</strong> か所`}</span>`
      : `<span>💠 ${isZh ? `可傳送點 ${warpPts.length} 處` : `ワープできる場所 ${warpPts.length}か所`}</span><span>${isZh ? `本區野生奇波共 ${wildNames.length} 種（點擊右側圖示可複選規劃路線）` : `この地域の野生キボ全 ${wildNames.length}種`}</span>`;
  }
}

/* ===== Route Pan/Zoom + Egg Checklist + Tactical Map HUD ===== */
function erGetCheckedSet(areaId) {
  try {
    const raw = localStorage.getItem(`ap_er_done_${areaId}`);
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr : []);
  } catch (_) {
    return new Set();
  }
}

window.erToggleStop = (areaId, idx) => {
  const s = erGetCheckedSet(areaId);
  if (s.has(idx)) s.delete(idx);
  else s.add(idx);
  try {
    localStorage.setItem(`ap_er_done_${areaId}`, JSON.stringify([...s]));
  } catch (_) {}
  renderEggRoutesPage();
};

window.erResetChecked = () => {
  const routes = erState?.data?.routes || [];
  const rt = routes[erState?.routeIdx || 0];
  if (!rt) return;
  try {
    localStorage.removeItem(`ap_er_done_${rt.area}`);
  } catch (_) {}
  erState.highlightGroup = null;
  renderEggRoutesPage();
};

window.erToggleGroupHighlight = (gi, a, b) => {
  if (erState.highlightGroup && erState.highlightGroup.gi === gi) {
    erState.highlightGroup = null;
  } else {
    erState.highlightGroup = { gi, a, b };
  }
  renderEggRoutesPage();
};

const routePZ = {
  er: { scale: 1, x: 0, y: 0, drag: false, sx: 0, sy: 0, stageId: "erMapStage", canvasId: "erMapCanvas", zoomId: "erZoomLbl" },
  ht: { scale: 1, x: 0, y: 0, drag: false, sx: 0, sy: 0, stageId: "htMapStage", canvasId: "htMapCanvas", zoomId: "htZoomLbl" },
};

function applyRoutePZ(key) {
  const st = routePZ[key];
  const stage = $(st.stageId);
  if (stage) stage.style.transform = `translate(${st.x}px, ${st.y}px) scale(${st.scale})`;
  if ($(st.zoomId)) $(st.zoomId).textContent = `${Math.round(st.scale * 100)}%`;
}

window.routeZoomStep = (key, factor) => {
  const st = routePZ[key];
  const canvas = $(st.canvasId);
  if (!st || !canvas) return;
  const rect = canvas.getBoundingClientRect();
  const cx = rect.width / 2;
  const cy = rect.height / 2;
  const ns = Math.max(1, Math.min(4.5, st.scale * factor));
  const r = ns / st.scale;
  st.x = cx - (cx - st.x) * r;
  st.y = cy - (cy - st.y) * r;
  st.scale = ns;
  if (ns === 1) { st.x = 0; st.y = 0; }
  applyRoutePZ(key);
};

window.routeZoomReset = (key) => {
  const st = routePZ[key];
  if (!st) return;
  st.scale = 1;
  st.x = 0;
  st.y = 0;
  applyRoutePZ(key);
};

function bindRoutePZ(key) {
  const st = routePZ[key];
  const canvas = $(st.canvasId);
  if (!canvas) return;
  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.18 : 0.85;
    const ns = Math.max(1, Math.min(4.5, st.scale * factor));
    const r = ns / st.scale;
    st.x = mx - (mx - st.x) * r;
    st.y = my - (my - st.y) * r;
    st.scale = ns;
    if (ns === 1) { st.x = 0; st.y = 0; }
    applyRoutePZ(key);
  }, { passive: false });
  canvas.addEventListener("mousedown", (e) => {
    if (e.target.closest("button") || e.target.closest(".er-stop-node")) return;
    st.drag = true;
    st.sx = e.clientX - st.x;
    st.sy = e.clientY - st.y;
  });
  window.addEventListener("mousemove", (e) => {
    if (!st.drag) return;
    st.x = e.clientX - st.sx;
    st.y = e.clientY - st.sy;
    applyRoutePZ(key);
  });
  window.addEventListener("mouseup", () => {
    st.drag = false;
  });
}

bindRoutePZ("er");
bindRoutePZ("ht");

// Tactical Map Area Pills + HUD Zoom Buttons
const MAP_AREA_NAMES = {
  sprout_valley: { zh: "新芽山谷", ja: "芽吹の谷" },
  felis: { zh: "弗利斯", ja: "フリス" },
  charle_village: { zh: "夏露露村", ja: "シャルル村" },
};

function updateMapHudLabel() {
  const slug = $("mapSelect")?.value || "sprout_valley";
  const nm = MAP_AREA_NAMES[slug]?.[currentLang] || slug;
  const pinCnt = (mapView.pins || []).length;
  if ($("mapHudText")) {
    $("mapHudText").textContent = currentLang === "zh"
      ? `${nm} · 自訂標記 ${pinCnt} 個 · 雙擊放置標記`
      : `${nm} · カスタムピン ${pinCnt} 個 · ダブルクリックで配置`;
  }
  document.querySelectorAll("#mapAreaPills .bmap-area-card, #mapAreaPills .map-area-pill").forEach((b) => {
    b.classList.toggle("active", b.dataset.map === slug);
  });
}

document.querySelectorAll("#mapAreaPills .bmap-area-card, #mapAreaPills .map-area-pill").forEach((b) => {
  b.addEventListener("click", () => {
    if ($("mapSelect")) $("mapSelect").value = b.dataset.map;
    if ($("mapPinCard")) $("mapPinCard").style.display = "none";
    updateMapHudLabel();
    loadSelectedMap();
  });
});

if ($("btnMapZoomIn")) {
  $("btnMapZoomIn").addEventListener("click", () => {
    const vp = $("mapViewport");
    if (!vp) return;
    const cx = vp.clientWidth / 2;
    const cy = vp.clientHeight / 2;
    const ns = Math.min(3, mapView.scale * 1.25);
    const r = ns / mapView.scale;
    mapView.x = cx - (cx - mapView.x) * r;
    mapView.y = cy - (cy - mapView.y) * r;
    mapView.scale = ns;
    applyMapTransform();
  });
}
if ($("btnMapZoomOut")) {
  $("btnMapZoomOut").addEventListener("click", () => {
    const vp = $("mapViewport");
    if (!vp) return;
    const cx = vp.clientWidth / 2;
    const cy = vp.clientHeight / 2;
    const ns = Math.max(0.15, mapView.scale * 0.8);
    const r = ns / mapView.scale;
    mapView.x = cx - (cx - mapView.x) * r;
    mapView.y = cy - (cy - mapView.y) * r;
    mapView.scale = ns;
    applyMapTransform();
  });
}
if ($("mapSelect")) {
  $("mapSelect").addEventListener("change", updateMapHudLabel);
}
updateMapHudLabel();

/* ===== GitHub Releases App Self-Updater ===== */
var appUpdateState = {
  config: { current_version: "0.2.4", github_repo: "NebulaHina/APL", auto_check: true },
  lastCheck: null,
  promptedOnStartup: false,
};

async function initAppUpdateBanner() {
  try {
    const cfg = await api("/api/app/update/config");
    if (cfg && cfg.current_version) {
      appUpdateState.config = cfg;
      if ($("sidebarVerText")) $("sidebarVerText").textContent = `v${cfg.current_version}`;
      if ($("sidebarVerAct")) $("sidebarVerAct").textContent = currentLang === "zh" ? "🚀 檢查更新" : "🚀 更新確認";
      if (cfg.github_repo && cfg.auto_check !== false) {
        setTimeout(() => checkGitHubAppUpdate(false), 1200);
      }
    }
  } catch (_) {}
}

window.checkGitHubAppUpdate = async (manual = false) => {
  const btn = $("btnGhCheckNow");
  if (manual && btn) {
    btn.disabled = true;
    btn.textContent = currentLang === "zh" ? "🔍 檢查中…" : "🔍 確認中…";
  }
  try {
    const res = await api("/api/app/update/check");
    appUpdateState.lastCheck = res;
    if (res && res.has_update) {
      if ($("sidebarVerBadge")) {
        $("sidebarVerBadge").style.display = "inline-block";
        $("sidebarVerBadge").textContent = `v${res.latest_version}`;
      }
      toast(
        currentLang === "zh"
          ? `🚀 發現新版本 v${res.latest_version}！點擊左下角版本列即可更新✦`
          : `🚀 新バージョン v${res.latest_version} が見つかりました✦`
      );
      if (!manual && !appUpdateState.promptedOnStartup && !$("appUpdateModalBg")) {
        appUpdateState.promptedOnStartup = true;
        openAppUpdateModal();
      }
    } else if ($("sidebarVerBadge")) {
      $("sidebarVerBadge").style.display = "none";
    }
    if ($("appUpdateModalBg")) {
      renderAppUpdateModalBody();
    } else if (manual) {
      if (res && !res.configured) {
        toast(currentLang === "zh" ? "請先填入你的 GitHub Repo（owner/repo）" : "先に GitHub Repo を設定してください");
      } else if (res && res.ok && !res.has_update) {
        toast(currentLang === "zh" ? `✅ 目前 v${res.current_version} 已是最新版本✦` : `✅ v${res.current_version} は最新です✦`);
      } else if (res && res.error) {
        toast(res.error);
      }
    }
  } catch (e) {
    if (manual) toast((currentLang === "zh" ? "檢查更新失敗：" : "更新確認失敗：") + e.message);
  } finally {
    if (manual && btn) {
      btn.disabled = false;
      btn.textContent = currentLang === "zh" ? "🔍 立即檢查更新" : "🔍 今すぐ更新確認";
    }
  }
};

window.saveGitHubRepoConfig = async () => {
  const repo = ($("ghRepoInput")?.value || "").trim();
  const autoCheck = !!$("ghAutoCheck")?.checked;
  try {
    const cfg = await api("/api/app/update/config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ github_repo: repo, auto_check: autoCheck }),
    });
    appUpdateState.config = cfg;
    toast(
      currentLang === "zh"
        ? cfg.github_repo
          ? `已儲存 GitHub 來源：${cfg.github_repo} ✦`
          : "已清除 GitHub Repo 設定（待上傳後再填入）"
        : cfg.github_repo
        ? `GitHub Repo を保存しました：${cfg.github_repo}`
        : "GitHub Repo 設定をクリアしました"
    );
    if (cfg.github_repo) {
      await checkGitHubAppUpdate(true);
    } else {
      appUpdateState.lastCheck = null;
      if ($("sidebarVerBadge")) $("sidebarVerBadge").style.display = "none";
      renderAppUpdateModalBody();
    }
  } catch (e) {
    toast(e.message);
  }
};

window.applyGitHubHotUpdate = async (exeUrl) => {
  const btn = $("btnGhHotApply");
  if (btn) {
    btn.disabled = true;
    btn.textContent = currentLang === "zh" ? "⏳ 正在下載新版並準備重啟…" : "⏳ ダウンロード＆再起動準備中…";
  }
  try {
    await api("/api/app/update/apply", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ exe_url: exeUrl }),
    });
    toast(currentLang === "zh" ? "✨ 下載完成！程式將於 2 秒後自動覆蓋並重啟新版✦" : "✨ ダウンロード完了！2秒後に自動再起動します✦");
  } catch (e) {
    toast((currentLang === "zh" ? "熱更新失敗：" : "更新失敗：") + e.message);
    if (btn) {
      btn.disabled = false;
      btn.textContent = currentLang === "zh" ? "⚡ 一鍵下載並熱更新重啟" : "⚡ ワンクリック更新＆再起動";
    }
  }
};

function renderAppUpdateModalBody() {
  const box = $("appUpdateModalBody");
  if (!box) return;
  const isZh = currentLang === "zh";
  const cfg = appUpdateState.config || { current_version: "0.2.0", github_repo: "", auto_check: true };
  const ck = appUpdateState.lastCheck;

  let statusHtml = "";
  if (!cfg.github_repo) {
    statusHtml = `
      <div style="padding:11px 13px;border-radius:10px;background:rgba(99,102,241,0.12);border:1px solid rgba(129,140,248,0.3);font-size:12.5px;line-height:1.6">
        ${
          isZh
            ? "📦 <strong>尚未綁定 GitHub 倉庫</strong>：目前還處於開發調整階段，未來你將專案上傳至 GitHub 並發布 <code>Release</code>（例如標籤 <code>v0.3.0</code>，附上 <code>AzurPromilia Lab.exe</code>）後，在上方填入 <code>你的帳號/專案名稱</code> 即可啟用自動檢查與一鍵熱更新✦"
            : "📦 <strong>GitHub リポジトリ未設定</strong>：GitHub に公開して Release を作成した後、上に <code>owner/repo</code> を入力すると自動更新が有効になります✦"
        }
      </div>`;
  } else if (ck && ck.has_update) {
    statusHtml = `
      <div style="padding:12px 14px;border-radius:11px;background:rgba(245,158,11,0.12);border:1px solid rgba(251,191,36,0.42);display:flex;flex-direction:column;gap:10px">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
          <strong style="color:#fde68a;font-size:14px">🎉 ${isZh ? `發現新版本 v${escapeHtml(ck.latest_version)}` : `新バージョン v${escapeHtml(ck.latest_version)}`}</strong>
          <span style="font-size:11.5px;color:var(--muted)">${escapeHtml((ck.published_at || "").slice(0, 10))}</span>
        </div>
        ${ck.notes ? `<pre class="upd-notes-box">${escapeHtml(ck.notes)}</pre>` : ""}
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          ${
            ck.exe_url
              ? `<button type="button" id="btnGhHotApply" class="btn btn-gold btn-sm" onclick="applyGitHubHotUpdate('${escapeHtml(ck.exe_url).replace(/'/g, "\\'")}')">⚡ ${isZh ? "一鍵下載並熱更新重啟" : "ワンクリック更新＆再起動"}</button>`
              : ""
          }
          <a class="btn btn-primary btn-sm" href="${escapeHtml(ck.html_url || `https://github.com/${cfg.github_repo}/releases`)}" target="_blank" rel="noopener noreferrer">🌐 ${isZh ? "前往 GitHub Release 頁面" : "GitHub Release を開く"}</a>
        </div>
      </div>`;
  } else if (ck && ck.ok) {
    statusHtml = `
      <div style="padding:10px 13px;border-radius:10px;background:rgba(16,185,129,0.12);border:1px solid rgba(52,211,153,0.35);font-size:12.5px;color:#6ee7b7">
        ✅ ${isZh ? `目前已是最新版本（v${escapeHtml(cfg.current_version)}，遠端最新：v${escapeHtml(ck.latest_version || cfg.current_version)}）✦` : `最新バージョンです（v${escapeHtml(cfg.current_version)}）✦`}
      </div>`;
  } else if (ck && ck.error) {
    statusHtml = `
      <div style="padding:10px 13px;border-radius:10px;background:rgba(244,63,94,0.12);border:1px solid rgba(251,113,133,0.35);font-size:12.5px;color:#fda4af">
        ⚠️ ${escapeHtml(ck.error)}
      </div>`;
  }

  box.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;padding:10px 12px;border-radius:10px;background:rgba(15,23,42,0.7);border:1px solid var(--border)">
      <div style="font-size:12.5px">
        ${isZh ? "目前本機版本" : "現在のバージョン"}：<strong style="color:#38bdf8;font-size:14px">v${escapeHtml(cfg.current_version)}</strong>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button type="button" id="btnGhCheckNow" class="btn btn-primary btn-sm" onclick="checkGitHubAppUpdate(true)" ${!cfg.github_repo ? "disabled" : ""}>
          ${isZh ? "🔍 立即檢查更新" : "🔍 今すぐ更新確認"}
        </button>
        ${
          cfg.github_repo
            ? `<a class="btn btn-sm" href="https://github.com/${escapeHtml(cfg.github_repo)}/releases" target="_blank" rel="noopener noreferrer">🌐 Releases</a>`
            : ""
        }
      </div>
    </div>

    <div style="display:flex;flex-direction:column;gap:8px;padding:12px;border-radius:10px;background:rgba(15,23,42,0.55);border:1px solid var(--border)">
      <div style="font-size:13px;font-weight:700">🐙 ${isZh ? "GitHub 倉庫設定（上傳 GitHub 後填入即可啟用）" : "GitHub リポジトリ設定"}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <input id="ghRepoInput" class="input" style="flex:1;min-width:200px" value="${escapeHtml(cfg.github_repo || "")}" placeholder="${isZh ? "例：owner/AzurPromilia-Lab（或直接貼網址）" : "例：owner/repo"}" />
        <button type="button" class="btn btn-sm btn-primary" onclick="saveGitHubRepoConfig()">${isZh ? "💾 儲存設定" : "💾 保存"}</button>
      </div>
      <label class="auto-sync-toggle" style="font-size:12px">
        <input type="checkbox" id="ghAutoCheck" ${cfg.auto_check ? "checked" : ""} onchange="saveGitHubRepoConfig()" />
        <span>${isZh ? "啟動時自動檢查 GitHub Releases 是否有新版本" : "起動時に GitHub Releases の新バージョンを自動確認"}</span>
      </label>
    </div>

    ${statusHtml}`;
}

window.openAppUpdateModal = async () => {
  const root = $("modalRoot");
  if (!root) return;
  const isZh = currentLang === "zh";
  try {
    appUpdateState.config = await api("/api/app/update/config");
  } catch (_) {}
  root.innerHTML = `
    <div class="ap-modal-backdrop" id="appUpdateModalBg">
      <div class="ap-modal-box" style="max-width:560px">
        <div class="ap-modal-top-bar"></div>
        <div class="ap-modal-head">
          <div class="ap-modal-title">🚀 ${isZh ? "軟體版本更新中心（GitHub Releases）" : "アプリ更新センター (GitHub Releases)"}</div>
          <button type="button" class="ap-modal-close" onclick="closeAppUpdateModal()">✕</button>
        </div>
        <div class="ap-modal-body" id="appUpdateModalBody" style="max-height:74vh;overflow-y:auto;gap:14px"></div>
        <div class="ap-modal-foot">
          <button type="button" class="btn btn-sm" onclick="closeAppUpdateModal()">${isZh ? "關閉" : "閉じる"}</button>
        </div>
      </div>
    </div>`;
  $("appUpdateModalBg").addEventListener("click", (e) => {
    if (e.target === $("appUpdateModalBg")) closeAppUpdateModal();
  });
  renderAppUpdateModalBody();
};

window.closeAppUpdateModal = () => {
  const root = $("modalRoot");
  if (root) root.innerHTML = "";
};

if ($("btnAppUpdate")) $("btnAppUpdate").addEventListener("click", openAppUpdateModal);
initAppUpdateBanner();

// Open all external target="_blank" links in the user's default system browser
document.addEventListener("click", (e) => {
  const a = e.target.closest('a[target="_blank"][href^="http"]');
  if (!a) return;
  e.preventDefault();
  const url = a.getAttribute("href");
  if (!url) return;
  api("/api/open-url", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url }),
  }).catch(() => {
    window.open(url, "_blank", "noopener,noreferrer");
  });
});

/* =====================================================================
 * Complete Bilingual i18n Coverage (JA & ZH) for Guide, Map, Hunt, Egg, Calc, KF
 * ===================================================================== */
Object.assign(I18N.zh, {
  btn_check_update: "🚀 檢查更新",
  er_reset_btn: "重置進度",
  er_leg_start: "起點",
  er_leg_todo: "待採",
  er_leg_done: "已採",
  er_leg_warp: "傳送點",
  ht_zoom_all: "全體",
  kftier_desc: "統計星冠盃大師段位以上 21 名玩家的實戰採用人數分級（越多人採用段位越高）。點擊奇波頭貼可查看特性與最常搭配的隊友✦",
  kfrules_body: "• <strong>解鎖條件</strong>：擊敗野外對決 NPC 將「新芽山谷」區域等級提升至 Lv2，完成「星冠盃大會」任務後開放。<br />• <strong>勝負判定</strong>：雙方依 Cost 預算派出奇波對戰，率先將對手的對決點數歸零即獲勝。<br />• <strong>定位與 Cost 基準</strong>：前排承傷（4–5 Cost）／主力爆發（5–6 Cost）／支援輔助（3–5 Cost）／高速破架勢（4–5 Cost）。",
  kfskills_desc: "依元素由高到低排列奇波對決的特殊技能威力。雙屬性奇波會同時出現在兩個元素排行中，點擊任一奇波可檢視完整 3 招技能與特性✦",
  gd_sec1_title: "1. 觀測（抽卡）紀錄備份流程",
  gd_sec1_desc: "遊戲僅保留近 6 個月的觀測紀錄且走加密長連線，請使用左側 <code>📷 OCR 採集</code>：支援「自動翻頁（到底或補完即停）」與「🖐️ 手動翻頁常時監視」，並可依 UID 分開存檔、匯出標準 <code>UIGF v4.0 JSON</code> 與 <code>PNG 戰績長圖</code>。",
  gd_sec2_title: "2. 全自動同步與版本更新偵測",
  gd_sec2_desc: "本軟體內建背景更新偵測引擎，啟動時與每小時會自動比對遠端攻略網站指紋，偵測到遊戲改版或網頁更新即自動同步並熱重載；亦可隨時點擊左下角 <code>🔄 同步資料</code> 手動更新或自訂繁中譯名覆寫。",
  gd_sec3_title: "3. 隱私與安全宣告",
  gd_sec3_desc: "本工具以純 Rust 原生編譯，完全本地運行、不注入遊戲、不讀取遊戲記憶體、不攔截遊戲封包、不上傳任何個人 UID 或抽卡紀錄。",
  gd_src_heading: "🌐 資料來源與參考網站（Credits & Data Sources）",
  gd_src_note: "點擊卡片可直接於瀏覽器開啟原網站",
  gd_badge_main: "主資料庫",
  gd_badge_ext: "圖鑑擴充",
  gd_badge_zh: "中文詞彙",
  gd_badge_ver: "機率驗證",
  gd_badge_std: "格式標準",
  gd_name_azu: "azupuro.com（日服攻略資料庫）",
  gd_name_bwiki: "Bwiki — 藍色星原：旅謠維基",
  gd_name_oss: "開源社群工具參考（UIGF v4.0 / AP-Url）",
  gd_src_azu: "奇波圖鑑（208 隻）、奇波對決 Tier 榜／編隊建構器／技能威力表／星冠盃 NPC 對手（90 位）、裝備圖鑑與傷害最佳化（87 件）、奇波蛋與孵化機率（73 種）、採蛋與刷閃路線、探索大圖、觀測機率計算機與交易所漲價資料庫。",
  gd_src_enn: "靈子圖鑑（80 件）、奇波因子／詞條圖鑑（122 族）、星祝（星之祝福）圖鑑（76 件）、料理食譜與 Buff 圖鑑（77 道）。",
  gd_src_bwiki: "透過 MediaWiki API 依 <code>gameId</code> 精準對照中文角色名、奇波名、裝備名稱與專有名詞詞彙表，作為繁體中文介面翻譯基準。",
  gd_src_ale: "自動同步日／繁中／英三語詞彙庫（角色、裝備、套裝與素材），並提供正式版軟保底驗證、傷害計算式與韓國官方 12/17 鍛造／適性／捕獲機率資料。",
  gd_src_oss: "參考開源抽卡工具與 UIGF v4.0 標準結構，提供跨平台相容的觀測紀錄 JSON 匯入／匯出備份格式。",
  gd_disclaimer: "※ 免責與版權聲明：本工具為非官方玩家輔助程式，上述網站資料僅供個人離線查閱與輔助計算使用。遊戲內角色、奇波、道具圖像與名稱等智慧財產權均歸原開發商及各資料站原作者所有。",
});

Object.assign(I18N.ja, {
  btn_check_update: "🚀 更新確認",
  er_reset_btn: "進捗リセット",
  er_leg_start: "開始",
  er_leg_todo: "未回収",
  er_leg_done: "回収済",
  er_leg_warp: "ワープ",
  ht_zoom_all: "全体",
  kftier_desc: "星冠杯マスターランク以上のプレイヤー21名の実戦採用数に基づくティア評価です。キボアイコンをクリックすると特性や相性の良い味方を確認できます✦",
  kfrules_body: "• <strong>解放条件</strong>：フィールド対戦NPCを倒して「芽吹の谷」エリアレベルをLv2に上げ、「星冠杯大会」任務を完了すると解放されます。<br />• <strong>勝敗判定</strong>：コスト上限内でキボを編成して対戦し、相手の対戦ポイントを先に0にした方が勝利です。<br />• <strong>役割とコスト目安</strong>：タンク（4–5 Cost）／アタッカー（5–6 Cost）／サポート（3–5 Cost）／ブレイカー（4–5 Cost）。",
  kfskills_desc: "キボファイトの特殊スキル威力を属性別に高い順で一覧表示します。複合属性キボは両方の属性に表示され、クリックで全3スキルと特性を確認できます✦",
  gd_sec1_title: "1. 観測（ガチャ）履歴バックアップ手順",
  gd_sec1_desc: "ゲーム内の観測履歴は直近6か月のみ保存され暗号化通信を使用します。左メニューの <code>📷 OCR 自動取得</code> を使えば「自動ページ送り（末尾・補完で自動停止）」と「🖐️ 手動めくり常時監視」に対応し、UID別に保存して <code>UIGF v4.0 JSON</code> や <code>PNG 戦績長図</code> として書き出せます。",
  gd_sec2_title: "2. 自動同期・バージョン更新検知",
  gd_sec2_desc: "起動時および1時間ごとに攻略サイトの更新ハッシュを自動チェックし、アップデートを検知するとバックグラウンドで同期＆ホットリロードします。左下の <code>🔄 データ同期</code> からいつでも手動更新も可能です。",
  gd_sec3_title: "3. プライバシーと安全性",
  gd_sec3_desc: "本ツールは純 Rust ネイティブでビルドされており、完全ローカル動作・ゲームへのインジェクションなし・メモリ読み取りなし・通信傍受なし・UIDや履歴の外部送信は一切行いません。",
  gd_src_heading: "🌐 データ出典・参考サイト（Credits & Data Sources）",
  gd_src_note: "カードをクリックすると既定のブラウザで元サイトを開きます",
  gd_badge_main: "メインDB",
  gd_badge_ext: "図鑑拡張",
  gd_badge_zh: "中国語用語",
  gd_badge_ver: "確率検証",
  gd_badge_std: "互換規格",
  gd_name_azu: "アズプロ.com（azupuro.com）",
  gd_name_bwiki: "Bwiki — アズールプロミリア Wiki（中国語）",
  gd_name_oss: "OSS 参考ツール（UIGF v4.0 / AP-Url）",
  gd_src_azu: "キボ図鑑（208体）、キボファイト ティア表／編成ビルダー／技の威力表／星冠杯NPC対戦相手（90名）、装備図鑑・ダメージ最適化（87種）、タマゴと孵化確率（73種）、タマゴ・厳選ルート、探索マップ、ガチャ天井計算機、取引所の値上がりデータベース。",
  gd_src_enn: "アニマ図鑑（80種）、キボ因子図鑑（122系統）、星祝図鑑（76種）、料理レシピ＆バフ図鑑（77種）。",
  gd_src_bwiki: "MediaWiki API 経由で <code>gameId</code> ごとに中国語キャラクター名・キボ名・装備名・専門用語を対応付け、繁体字UI翻訳の基準辞書として使用しています。",
  gd_src_ale: "日／繁体字／英の多言語用語データ（キャラ・装備・セット・素材）を自動同期し、正式版ソフト天井検証・ダメージ計算式・韓国公式12/17鍛造／適性／捕獲確率データを提供。",
  gd_src_oss: "オープンソースのガチャ履歴ツールおよび UIGF v4.0 標準フォーマットを参考に、クロスプラットフォーム互換の JSON インポート／エクスポートに対応しています。",
  gd_disclaimer: "※ 免責事項・著作権表示：本ツールは非公式のファンメイド補助アプリです。掲載データは個人のオフライン閲覧・計算補助を目的としており、ゲーム内のキャラクター・キボ・アイテム画像および名称等の知的財産権はすべて原開発元および各データベース運営者に帰属します。",
});

const _origApplyLangFinal = applyLang;
applyLang = function (lang) {
  _origApplyLangFinal(lang);
  const isZh = currentLang === "zh";
  // Map static labels
  const setTxt = (id, zh, ja) => { const el = $(id); if (el) el.textContent = isZh ? zh : ja; };
  const setPh = (id, zh, ja) => { const el = $(id); if (el) el.placeholder = isZh ? zh : ja; };
  setTxt("bmAreaName0", "新芽山谷", "芽吹の谷");
  setTxt("bmAreaName1", "弗利斯", "フリス");
  setTxt("bmAreaName2", "夏露露村", "シャルル村");
  setTxt("bmAreaCnt0", "4,571 地點", "4,571 地点");
  setTxt("bmAreaCnt1", "3,604 地點", "3,604 地点");
  setTxt("bmAreaCnt2", "87 地點", "87 地点");
  setPh("mapPointSearch", "🔍 依名稱搜尋（例：寶箱、星脈、奇波）…", "🔍 名前で探す（例：宝箱、星脈、キボ）…");
  setTxt("btnMapOnlyExplore", "只看探索", "探索だけ");
  setTxt("btnMapHideAll", "全部隱藏", "すべて隠す");
  setTxt("bmTabItems", "項目", "項目");
  const favTab = $("bmTabFavs");
  if (favTab) {
    const cnt = $("bmFavNum")?.textContent || "0";
    favTab.innerHTML = `${isZh ? "我的收藏" : "マイリスト"} <span id="bmFavNum">${cnt}</span>`;
  }
  setTxt("bmFooterLbl", "地圖顯示中的地點", "地図に出している地点");

  // Hunt static labels
  setTxt("htPageTitle", "奇波嚴選路線", "キボ厳選ルート");
  setTxt("htPageSub", "重複捕捉同一隻奇波刷取異色與優秀詞條的最短巡迴路徑（擊敗後約 10 分鐘重生）。", "同じキボを何体も捕まえて良い個体・色違いを選ぶための最短周回ルート（約10分で再出現）。");
  setTxt("htTabAllLbl", "嚴選奇波", "厳選するキボ");
  setTxt("htTabFavLbl", "我的最愛", "お気に入り");
  setPh("htSearch", "🔍 依奇波名稱或圖鑑編號搜尋…", "🔍 キボの名前や図鑑番号で探す…");
  setTxt("htAreaLbl0", "新芽山谷", "芽吹の谷");
  setTxt("htAreaLbl1", "弗利斯", "フリス");
  setTxt("htLeftDesc", "選擇想嚴選的奇波，就會在此顯示全部刷新點的最短巡迴順序。可同時複選多隻奇波一起規劃路線。", "厳選したいキボを選ぶと、出現場所を全部まわる最短ルートがここに表示されます。何体でも複数選択できます。");
  setTxt("htEmptyOverlay", "從右側清單或搜尋框選擇想嚴選的奇波，就會顯示最短巡迴路線", "右の一覧や検索から厳選するキボを選ぶと、最短ルートが表示されます");

  // All search input placeholders across every view
  setPh("filterSearch", "搜尋角色／靈子名稱…", "キャラ・アニマ名で検索…");
  setPh("dexSearch", "搜尋角色名稱…", "キャラ名で検索…");
  setPh("egSearchInput", "搜尋蛋名或奇波名稱…", "タマゴ名やキボ名で検索…");
  setPh("kdSearch", "搜尋奇波名稱 / 技能 / 特性…", "キボ名・技・特性で検索…");
  setPh("kiboSearch", "搜尋奇波名 / 技能…", "キボ名・技で検索…");
  setPh("gearDexSearch", "搜尋裝備名 / 套裝…", "装備名・セット名で検索…");
  setPh("dmgSearch", "搜尋奇波 / 技能名…", "キボ・技名で検索…");
  setPh("oppSearch", "搜尋 NPC / 區域 / 奇波…", "NPC・エリア・キボ名で検索…");
  setPh("animaSearch", "搜尋靈子／對應角色…", "アニマ名・登場キャラで検索…");
  setPh("factorSearch", "搜尋因子名稱或效果…", "因子名・効果で検索…");
  setPh("blessingSearch", "搜尋星祝／屬性／角色…", "星祝名・効果・キャラで検索…");
  setPh("foodSearch", "搜尋料理名稱或 Buff 效果…", "料理名・バフ効果で検索…");

  // Localize static <select> dropdown options cleanly in both ZH and JA
  const setSelectOpts = (id, map) => {
    const sel = $(id);
    if (!sel) return;
    Array.from(sel.options).forEach((opt) => {
      const pair = map[opt.value];
      if (pair) opt.textContent = isZh ? pair[0] : pair[1];
    });
  };
  const roleMap = {
    all: ["全部職業", "すべてのロール"],
    "猛攻": ["猛攻", "猛攻"],
    "支援": ["支援", "支援"],
    "爆発": ["爆發", "爆発"],
    "破壊": ["破壞", "破壊"],
    "増幅": ["增幅", "増幅"],
  };
  setSelectOpts("dexRole", roleMap);
  setSelectOpts("animaRole", roleMap);
  setSelectOpts("animaStar", {
    all: ["全部星級", "すべてのレア度"],
    "5": ["★5", "★5"],
    "4": ["★4", "★4"],
    "3": ["★3", "★3"],
  });
  setSelectOpts("kiboRoleFilter", {
    all: ["全定位", "すべての役割"],
    "近接": ["近戰", "近接"],
    "遠隔": ["遠程", "遠隔"],
    "生存": ["生存", "生存"],
    "回復": ["治療", "回復"],
    "支援": ["支援", "支援"],
  });
  setSelectOpts("gearSlotFilter", {
    all: ["全部位", "すべての部位"],
    "0": ["武器", "武器"],
    "1": ["頭部", "頭"],
    "2": ["身體", "胴"],
    "3": ["腳部", "脚"],
    "4": ["戒指", "指輪"],
  });
  setSelectOpts("blessingRarity", {
    all: ["全部品質", "すべてのレア度"],
    "4": ["金色 (★5)", "金 (★5)"],
    "3": ["紫色 (★4)", "紫 (★4)"],
    "2": ["藍色 (★3)", "青 (★3)"],
    "1": ["綠色 (★2)", "緑 (★2)"],
    "0": ["白色 (★1)", "白 (★1)"],
  });

  // Localize tooltips (data-i18n-title)
  const titleDict = isZh
    ? { tt_theme: "深色 / 亮色主題", tt_lang: "繁體中文 / 日本語", tt_update: "GitHub Releases 版本檢查與更新", tt_map_dl: "下載或更新離線地圖", tt_zoom_in: "放大", tt_zoom_out: "縮小", tt_zoom_reset: "重設視角" }
    : { tt_theme: "ダーク / ライトテーマ", tt_lang: "繁体字中国語 / 日本語", tt_update: "GitHub Releases バージョン確認・更新", tt_map_dl: "オフラインマップをダウンロード・更新", tt_zoom_in: "拡大", tt_zoom_out: "縮小", tt_zoom_reset: "視点リセット" };
  document.querySelectorAll("[data-i18n-title]").forEach((el) => {
    const k = el.getAttribute("data-i18n-title");
    if (titleDict[k]) el.setAttribute("title", titleDict[k]);
  });

  // Update Settings page title & static labels even before Settings is opened
  if ($("view-settings")?.classList.contains("active") && $("pageTitleText")) {
    $("pageTitleText").textContent = isZh ? "設定・離線資料包" : "設定・オフラインパック";
  }
  setTxt("stPageTitle", "⚙️ 資料來源與離線語言包設定", "⚙️ データソース・オフラインパック設定");
  setTxt("stPageSub", "自由選擇「本地離線秒開」或「線上即時讀取」，並可分別下載或管理日文基礎資料包、繁體中文翻譯包與高清地圖包。", "ローカルオフライン即時表示／オンライン取得を切り替え、日本語・繁体字・高解像度マップパックを個別に管理できます。");
  setTxt("stModeHeading", "📡 資料讀取模式", "📡 データ読み込みモード");
  setTxt("stModeLocalTitle", "💾 本地離線模式（推薦）", "💾 ローカルオフライン（推奨）");
  setTxt("stModeLocalTag", "15ms 秒開", "即時表示");
  setTxt("stModeLocalDesc", "完全讀取本機已下載的離線資料包，點擊角色／奇波／裝備／料理皆毫秒開啟、不依賴網路。", "ダウンロード済みのローカルパックから直接読み込み、高速・オフラインで閲覧できます。");
  setTxt("stModeOnlineTitle", "🌐 線上即時模式", "🌐 オンライン即時取得");
  setTxt("stModeOnlineTag", "免佔空間", "省容量");
  setTxt("stModeOnlineDesc", "優先讀本地快取，若遇到尚未下載的新項目則自動即時從網路抓取並補存。", "未キャッシュの項目を開いた際、自動でオンラインから最新データを取得します。");
  setTxt("stPacksHeading", "📦 本地離線資料包管理（可分開下載日語／繁中）", "📦 オフラインデータパック管理（日本語／繁体字を個別管理）");

  // Update ExpCalc / FieldExp / TalentPlan static headers even before data loads
  setTxt("ecPageTitle", "⚡ 經驗值計算機（角色／靈子／奇波）", "⚡ 経験値計算機（キャラ／アニマ／キボ）");
  setTxt("ecPageSub", "精準試算角色、靈子、奇波升級所需的經驗結晶／果實、尤尼與突破費用（同步 promilia.ennead.cc）。", "キャラ・アニマ・キボのレベルアップに必要な経験値素材・ユニ・突破コストを計算します。");
  setTxt("ecTabChar", "角色", "キャラ");
  setTxt("ecTabAnima", "靈子", "アニマ");
  setTxt("ecTabKibo", "奇波", "キボ");
  setTxt("ecRarLbl", "靈子稀有度", "アニマレア度");
  setTxt("ecStartLbl", "目前等級", "現在Lv");
  setTxt("ecEndLbl", "目標等級", "目標Lv");
  setTxt("ecPresetsLbl", "快速目標", "クイック設定");
  setTxt("fePageTitle", "🍎 討伐經驗值與升級曲線", "🍎 討伐経験値・レベル曲線");
  setTxt("fePageSub", "查詢野外敵人／頭目討伐可獲得的角色與奇波經驗、尤尼、好感度與元素微粒，以及 Lv.1–100 升級經驗表。", "フィールド敵・ボス討伐時の経験値・ユニ・好感度・元素粒子と Lv.1–100 必要経験値表を確認できます。");
  setTxt("feTabEnemies", "野外討伐收益", "フィールド討伐報酬");
  setTxt("feTabCurve", "Lv.1–100 經驗表", "Lv.1–100 必要経験値");
  setTxt("tpPageTitle", "💎 奇波潛在能力 SSS 養成規劃器", "💎 キボ潜在能力 SSS 育成プランナー");
  setTxt("tpPageSub", "設定奇波目前 6 項能力評級（F～SSS）與目標評級，即時計算訓練升級機率、預期補給消耗與潛在能力果實需求。", "現在の6能力ランク（F〜SSS）と目標ランクから、訓練成功率・期待コスト・潜在能力の実必要数を計算します。");
  setTxt("tpBtnAllD", "全部設為 D", "すべて D");
  setTxt("tpBtnAllSSS", "目標全 SSS", "目標すべて SSS");

  // Map select options (match actual option values in index.html)
  setSelectOpts("mapSelect", {
    sprout_valley: ["新芽山谷 (100000)", "芽吹の谷 (100000)"],
    felis: ["弗利斯 (101000)", "フリス (101000)"],
    charle_village: ["夏露露村 (200000)", "シャルル村 (200000)"],
  });

  // Update Hunt map summary placeholder when no kibo is selected yet
  const htSum = $("htMapSummary");
  if (htSum && (typeof htSelectedIds === "undefined" || htSelectedIds.size === 0)) {
    htSum.innerHTML = `<span>💠 ${isZh ? "可傳送點：—" : "ワープ候補：—"}</span>`;
  }

  // Re-render dynamic views safely so JA/ZH updates instantly across EVERY page without any ReferenceError
  const safeRun = (fn) => {
    try {
      fn();
    } catch (_) {}
  };
  safeRun(() => { if (typeof renderMapCategoryBar === "function") renderMapCategoryBar(); });
  safeRun(() => { if (typeof renderHuntPage === "function") renderHuntPage(); });
  safeRun(() => { if (typeof renderEggRoutesPage === "function") renderEggRoutesPage(); });
  safeRun(() => { if (typeof updatePityCalc === "function") updatePityCalc(); });
  safeRun(() => { if (typeof updateForgeCalc === "function") updateForgeCalc(); });
  safeRun(() => { if (typeof renderMarketPlanner === "function") renderMarketPlanner(); });
  safeRun(() => { if (typeof renderEggsExplorer === "function") renderEggsExplorer(); });
  safeRun(() => {
    if (typeof populateEnneadFilters === "function") populateEnneadFilters();
    if (typeof renderAllEnneadViews === "function") renderAllEnneadViews();
  });
  safeRun(() => { if (typeof renderAllEnneadTools === "function") renderAllEnneadTools(); });
  safeRun(() => { if (typeof renderSettingsView === "function" && typeof appSettingsState !== "undefined" && appSettingsState.loaded) renderSettingsView(); });
  safeRun(() => { if (typeof renderOcrPageStats === "function" && lastOcrProgress) renderOcrPageStats(lastOcrProgress); });
  safeRun(() => { if (typeof updateMarketResetCountdown === "function") updateMarketResetCountdown(); });
};

Object.assign(I18N.zh, { nav_settings: "⚙️ 設定・離線資料包", btn_settings: "⚙️ 設定" });
Object.assign(I18N.ja, { nav_settings: "⚙️ 設定・オフラインパック", btn_settings: "⚙️ 設定" });

if ($("btnOpenSettings")) {
  $("btnOpenSettings").addEventListener("click", () => {
    document.querySelectorAll(".nav-btn").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
    $("view-settings")?.classList.add("active");
    if ($("pageTitleText")) {
      $("pageTitleText").textContent = currentLang === "zh" ? "設定・離線資料包" : "設定・オフラインパック";
    }
    if (typeof updateTopbarActionsVisibility === "function") updateTopbarActionsVisibility("settings");
    loadAppSettings();
  });
}

const appSettingsState = {
  loaded: false,
  data_mode: "local",
  packs: { ja: {}, zh: {}, maps: {} },
  pollTimer: null,
};

async function loadAppSettings() {
  try {
    const s = await api("/api/settings");
    if (s && s.data_mode) {
      appSettingsState.loaded = true;
      appSettingsState.data_mode = s.data_mode;
      appSettingsState.packs = s.packs || appSettingsState.packs;
      renderSettingsView();
    }
  } catch (_) {}
}

window.setAppDataMode = async (mode) => {
  const isZh = currentLang === "zh";
  try {
    await api("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ data_mode: mode }),
    });
    appSettingsState.data_mode = mode;
    renderSettingsView();
    toast(
      mode === "local"
        ? (isZh ? "已切換為「本地離線模式」✦" : "「ローカルオフラインモード」に切り替えました✦")
        : (isZh ? "已切換為「線上即時模式」✦" : "「オンラインモード」に切り替えました✦")
    );
  } catch (_) {}
};

window.downloadOfflinePack = async (pack) => {
  const isZh = currentLang === "zh";
  if (pack === "maps") {
    document.querySelector('.nav-btn[data-view="map"]')?.click();
    $("btnMapDownload")?.click();
    return;
  }
  try {
    await api("/api/packs/download", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pack }),
    });
    toast(isZh ? "開始背景下載／套用資料包…" : "パックのダウンロードを開始しました…");
    startPackStatusPoll();
  } catch (_) {}
};

window.deleteOfflinePack = async (pack) => {
  const isZh = currentLang === "zh";
  try {
    await api("/api/packs/delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pack }),
    });
    // Clear in-memory detail cache
    if (_wikiDetailMemCache) {
      _wikiDetailMemCache.kibo = {};
      _wikiDetailMemCache.gear = {};
      _wikiDetailMemCache.food = {};
      _wikiDetailMemCache.char = {};
    }
    await loadAppSettings();
    toast(isZh ? "已清除該本地資料包✦" : "ローカルパックを削除しました✦");
  } catch (_) {}
};

function startPackStatusPoll() {
  if (appSettingsState.pollTimer) clearInterval(appSettingsState.pollTimer);
  const box = $("stPackProgress");
  if (box) box.style.display = "";
  appSettingsState.pollTimer = setInterval(async () => {
    try {
      const st = await api("/api/packs/status");
      if ($("stPackMsg")) $("stPackMsg").textContent = st.message || "";
      if ($("stPackPct")) $("stPackPct").textContent = `${st.progress || 0}%`;
      if ($("stPackFill")) $("stPackFill").style.width = `${st.progress || 0}%`;
      if (!st.running) {
        clearInterval(appSettingsState.pollTimer);
        appSettingsState.pollTimer = null;
        await loadAppSettings();
        if (st.message) toast(st.message);
      }
    } catch (_) {}
  }, 1200);
}

function renderSettingsView() {
  const listEl = $("stPacksList");
  if (!listEl) return;
  const isZh = currentLang === "zh";
  const setTxt = (id, zh, ja) => { const el = $(id); if (el) el.textContent = isZh ? zh : ja; };
  setTxt("stPageTitle", "⚙️ 資料來源與離線語言包設定", "⚙️ データソース・オフラインパック設定");
  setTxt("stPageSub", "自由選擇「本地離線秒開」或「線上即時讀取」，並可分別下載或管理日文基礎資料包、繁體中文翻譯包與高清地圖包。", "「ローカルオフライン」または「オンライン」を自由に切り替え、日本語パック・繁体字翻訳パック・高解像度マップを個別に管理できます。");
  setTxt("stModeHeading", "📡 資料讀取模式", "📡 データ読み込みモード");
  setTxt("stModeLocalTitle", "💾 本地離線模式（推薦）", "💾 ローカルオフライン（推奨）");
  setTxt("stModeLocalTag", "15ms 秒開", "即時表示");
  setTxt("stModeLocalDesc", "完全讀取本機已下載的離線資料包，點擊角色／奇波／裝備／料理皆毫秒開啟、不依賴網路。", "ダウンロード済みのローカルパックから直接読み込み、高速・オフラインで閲覧できます。");
  setTxt("stModeOnlineTitle", "🌐 線上即時模式", "🌐 オンライン即時取得");
  setTxt("stModeOnlineTag", "免佔空間", "省容量");
  setTxt("stModeOnlineDesc", "優先讀本地快取，若遇到尚未下載的新項目則自動即時從網路抓取並補存。", "未キャッシュの項目を開いた際、自動でオンラインから最新データを取得します。");
  setTxt("stPacksHeading", "📦 本地離線資料包管理（可分開下載日語／繁中）", "📦 オフラインデータパック管理（日本語／繁体字を個別管理）");

  document.querySelectorAll("#stModeGrid .st-mode-card").forEach((c) => {
    c.classList.toggle("active", c.dataset.dmode === appSettingsState.data_mode);
  });

  const p = appSettingsState.packs || {};
  const ja = p.ja || {};
  const zh = p.zh || {};
  const mp = p.maps || {};

  const mkPackCard = (id, flag, title, desc, installed, meta, canDel) => `
    <div class="st-pack-card">
      <div class="st-pack-left">
        <div class="st-pack-title">
          <span>${flag}</span>
          <strong>${escapeHtml(title)}</strong>
          <span class="st-status-pill ${installed ? "ok" : "miss"}">${installed ? (isZh ? "已下載" : "導入済") : (isZh ? "未下載" : "未導入")}</span>
        </div>
        <div class="st-pack-desc">${escapeHtml(desc)}</div>
        <div class="st-pack-meta">${escapeHtml(meta)}</div>
      </div>
      <div class="st-pack-actions">
        <button type="button" class="btn btn-sm btn-primary" onclick="downloadOfflinePack('${id}')">
          ⬇️ ${installed ? (isZh ? "更新／重套" : "更新") : (isZh ? "下載安裝" : "ダウンロード")}
        </button>
        ${canDel && installed ? `<button type="button" class="btn btn-sm btn-danger" onclick="deleteOfflinePack('${id}')">🗑️ ${isZh ? "清除" : "削除"}</button>` : ""}
      </div>
    </div>`;

  listEl.innerHTML =
    mkPackCard(
      "ja",
      "🇯🇵",
      isZh ? "日文基礎離線資料包" : "日本語ベースオフラインパック",
      isZh ? "包含全部 23 位角色、208 隻奇波、147 件裝備、77 道料理的完整詳情與數值曲線。" : "全23キャラ・208キボ・147装備・77料理のステータス・スキル詳細データ。",
      Boolean(ja.installed),
      isZh ? `本機檔案：${ja.files || 0} 份 · 約 ${ja.size_mb || 0} MB` : `ローカル：${ja.files || 0} ファイル · 約 ${ja.size_mb || 0} MB`,
      true
    ) +
    mkPackCard(
      "zh",
      "🇹🇼",
      isZh ? "繁體中文翻譯包（Bwiki 詞彙＋模板）" : "繁体字中国語翻訳パック（Bwiki準拠）",
      isZh ? "包含 Bwiki 正式專有名詞詞典與 2,267 條模板譯文，一鍵寫入所有離線詳情頁。" : "Bwiki準拠の用語辞書と2,267件の翻訳テンプレートをローカル詳細に適用します。",
      Boolean(zh.installed),
      isZh ? `翻譯包體積：約 ${zh.size_mb || 0} MB` : `パック容量：約 ${zh.size_mb || 0} MB`,
      true
    ) +
    mkPackCard(
      "maps",
      "🗺️",
      isZh ? "高解析探索大圖包（離線地圖）" : "高解像度探索マップパック",
      isZh ? "新芽山谷、弗利斯、夏露露村高解析地圖底圖與全 8,262 筆採集／寶箱座標。" : "芽吹の谷・フリス・シャルル村の高解像度マップ画像と全座標データ。",
      Boolean(mp.installed),
      isZh ? `地圖檔案：${mp.files || 0} 份 · 約 ${mp.size_mb || 0} MB` : `マップ：${mp.files || 0} ファイル · 約 ${mp.size_mb || 0} MB`,
      false
    );
}

loadAppSettings();

/* =====================================================================
 * Ennead Calculators: EXP Calculator, Field EXP, SSS Talent Planner
 * ===================================================================== */
Object.assign(I18N.zh, {
  nav_expcalc: "⚡ 經驗值計算機",
  nav_fieldexp: "🍎 討伐經驗值",
  nav_talentplan: "💎 潛在能力規劃器",
});
Object.assign(I18N.ja, {
  nav_expcalc: "⚡ 経験値計算機",
  nav_fieldexp: "🍎 討伐経験値",
  nav_talentplan: "💎 潜在能力プランナー",
});

const enneadToolsState = {
  data: null,
  ecMode: "character",
  ecAnimaRar: "4",
  feTab: "enemies",
  tpRare: 4,
  tpCurrent: [3, 3, 3, 3, 3, 3], // 1=F .. 9=SSS (3=D)
  tpTarget: [9, 9, 9, 9, 9, 9],
};

async function loadEnneadTools() {
  try {
    const d = await api("/api/wiki/ennead-tools");
    if (d && typeof d === "object" && d.exp_calc) {
      enneadToolsState.data = d;
      renderAllEnneadTools();
    }
  } catch (_) {}
}

function renderAllEnneadTools() {
  renderExpCalc();
  renderFieldExp();
  renderTalentPlanner();
}

window.ecSetRange = (s, e) => {
  if ($("ecStartLv")) $("ecStartLv").value = String(s);
  if ($("ecEndLv")) $("ecEndLv").value = String(e);
  renderExpCalc();
};

function renderExpCalc() {
  const ec = enneadToolsState.data?.exp_calc;
  if (!ec || !$("ecResultBox")) return;
  const isZh = currentLang === "zh";
  const setTxt = (id, zh, ja) => { const el = $(id); if (el) el.textContent = isZh ? zh : ja; };
  setTxt("ecPageTitle", "⚡ 經驗值計算機（角色／靈子／奇波）", "⚡ 経験値計算機（キャラ・アニマ・キボ）");
  setTxt("ecPageSub", "精準試算角色、靈子、奇波升級所需的經驗結晶／果實、尤尼與突破費用（同步 promilia.ennead.cc）。", "キャラ・アニマ・キボのレベル上げに必要な結晶・果実・ユニ・突破費用を算出します。");
  setTxt("ecTabChar", "角色", "キャラ");
  setTxt("ecTabAnima", "靈子", "アニマ");
  setTxt("ecTabKibo", "奇波", "キボ");
  setTxt("ecRarLbl", "靈子稀有度", "アニマレア度");
  setTxt("ecStartLbl", "目前等級", "現在レベル");
  setTxt("ecEndLbl", "目標等級", "目標レベル");
  setTxt("ecPresetsLbl", "快速目標", "クイック設定");

  const mode = enneadToolsState.ecMode;
  const cfg = ec[mode];
  if (!cfg) return;
  if ($("ecAnimaRarWrap")) $("ecAnimaRarWrap").style.display = mode === "anima" ? "" : "none";

  const curve = mode === "anima" ? (cfg.curves?.[enneadToolsState.ecAnimaRar] || cfg.curves?.["4"]) : cfg.curve;
  const totals = curve?.totals || [];
  const maxLv = totals.length || 100;

  let sLv = Math.max(1, Math.min(maxLv - 1, Number($("ecStartLv")?.value) || 1));
  let eLv = Math.max(sLv + 1, Math.min(maxLv, Number($("ecEndLv")?.value) || maxLv));
  const needExp = Math.max(0, (totals[eLv - 1] || 0) - (totals[sLv - 1] || 0));
  const expUni = Math.round(needExp * Number(cfg.uniPerExp || 0));

  // Breakthrough Uni for Anima
  let breakUni = 0;
  let breaksHit = [];
  if (mode === "anima" && cfg.rarityBreaks?.[enneadToolsState.ecAnimaRar]) {
    for (const br of cfg.rarityBreaks[enneadToolsState.ecAnimaRar]) {
      if (br.cap >= sLv && br.cap < eLv) {
        breakUni += Number(br.coin || 0);
        breaksHit.push(br);
      }
    }
  }
  const totalUni = expUni + breakUni;
  const uniIcon = ec.uni?.icon || "";

  // Optimal greedy breakdown by largest EXP item first
  const items = [...(cfg.items || [])].sort((a, b) => Number(b.exp) - Number(a.exp));
  let rem = needExp;
  const greedy = items.map((it) => {
    const cnt = Math.floor(rem / Number(it.exp || 1));
    rem -= cnt * Number(it.exp || 1);
    return { ...it, count: cnt };
  });
  if (rem > 0 && greedy.length) {
    greedy[greedy.length - 1].count += 1;
  }

  $("ecResultBox").innerHTML = `
    <div class="ec-kpi">
      <div class="ec-kpi-lbl">${isZh ? `Lv.${sLv} → Lv.${eLv} 所需經驗值` : `Lv.${sLv} → Lv.${eLv} 必要経験値`}</div>
      <div class="ec-kpi-val" style="color:#38bdf8">${needExp.toLocaleString()} <small>EXP</small></div>
    </div>
    <div class="ec-kpi">
      <div class="ec-kpi-lbl">${isZh ? "升級消耗尤尼" : "レベルアップ費用"}</div>
      <div class="ec-kpi-val" style="color:#fbbf24">${uniIcon ? `<img src="${escapeHtml(uniIcon)}" class="ec-inline-ico" alt="" />` : ""}${expUni.toLocaleString()}</div>
    </div>
    <div class="ec-kpi">
      <div class="ec-kpi-lbl">${isZh ? (breakUni ? "含突破總計尤尼" : "預計總計尤尼") : (breakUni ? "突破込み合計ユニ" : "合計ユニ")}</div>
      <div class="ec-kpi-val" style="color:#c084fc">${uniIcon ? `<img src="${escapeHtml(uniIcon)}" class="ec-inline-ico" alt="" />` : ""}${totalUni.toLocaleString()}</div>
    </div>`;

  $("ecItemsBox").innerHTML = greedy.map((it) => {
    const soloCnt = Math.ceil(needExp / Number(it.exp || 1));
    return `
      <div class="ec-item-card">
        <img src="${escapeHtml(it.icon || "")}" alt="" />
        <div style="min-width:0;flex:1">
          <div class="ec-item-name">${escapeHtml(isZh ? trData(it.name) : it.name)}</div>
          <div class="ec-item-sub">+${Number(it.exp).toLocaleString()} EXP</div>
        </div>
        <div style="text-align:right">
          <div class="ec-item-cnt">×${it.count.toLocaleString()}</div>
          <div class="ec-item-solo">${isZh ? `單用需 ${soloCnt.toLocaleString()}` : `単体 ${soloCnt.toLocaleString()}`}</div>
        </div>
      </div>`;
  }).join("");

  if ($("ecBreakBox")) {
    $("ecBreakBox").innerHTML = breaksHit.length
      ? `<div class="kwm-trait-bar"><strong>${isZh ? "⬆️ 需經過的突破階段" : "⬆️ 必要な突破"}：</strong>${breaksHit.map((b) => `Lv.${b.cap} (${Number(b.coin).toLocaleString()} ${isZh ? "尤尼" : "ユニ"})`).join(" → ")}</div>`
      : "";
  }
}

function renderFieldExp() {
  const fe = enneadToolsState.data?.field_exp;
  if (!fe || !$("feBody")) return;
  const isZh = currentLang === "zh";
  const setTxt = (id, zh, ja) => { const el = $(id); if (el) el.textContent = isZh ? zh : ja; };
  setTxt("fePageTitle", "🍎 討伐經驗值與升級曲線", "🍎 討伐経験値・レベル曲線");
  setTxt("fePageSub", "查詢野外敵人／頭目討伐可獲得的角色與奇波經驗、尤尼、好感度與元素微粒，以及 Lv.1–100 升級經驗表。", "フィールドの敵・ボス討伐で得られる経験値・ユニ・好感度・元素の微粒子と Lv.1–100 必要経験値一覧。");
  setTxt("feTabEnemies", "野外討伐收益", "フィールド討伐報酬");
  setTxt("feTabCurve", "Lv.1–100 經驗表", "Lv.1–100 必要経験値");

  const tableTitlesZh = ["一般野外敵人", "菁英敵人", "野生奇波（一般）", "野外頭目／完全體奇波", "特殊敵人 1", "特殊敵人 2"];
  const tableTitlesJa = ["通常エネミー", "精鋭エネミー", "野生キボ", "フィールドボス", "特殊エネミー 1", "特殊エネミー 2"];
  const hdrZh = {
    "敵レベル": "敵人等級",
    "キャラ・キボ経験値": "角色／奇波經驗",
    "ユニ": "尤尼",
    "好感度": "好感度",
    "元素の微粒子": "元素微粒",
    "果実のキボ経験値": "果實奇波經驗",
    "ドロップ": "掉落物",
  };

  if (enneadToolsState.feTab === "enemies") {
    $("feBody").innerHTML = (fe.tables || []).slice(0, 4).map((t, idx) => `
      <div class="anm-table-wrap">
        <div style="font-size:14px;font-weight:800;margin-bottom:8px;color:var(--gold)">✦ ${escapeHtml(isZh ? (tableTitlesZh[idx] || `表格 ${idx + 1}`) : (tableTitlesJa[idx] || `テーブル ${idx + 1}`))}</div>
        <div style="overflow-x:auto">
          <table class="anm-table">
            <thead><tr>${t.headers.map((h) => `<th>${escapeHtml(isZh ? (hdrZh[h] || trData(h)) : h)}</th>`).join("")}</tr></thead>
            <tbody>
              ${t.rows.map((r) => `<tr>${r.map((c, ci) => `<td class="${ci <= 4 ? "anm-mono" : ""}">${escapeHtml(isZh ? trData(c) : c)}</td>`).join("")}</tr>`).join("")}
            </tbody>
          </table>
        </div>
      </div>`).join("");
  } else {
    const kRows = fe.kibo || [];
    $("feBody").innerHTML = `
      <div class="anm-table-wrap">
        <div style="overflow-x:auto;max-height:560px">
          <table class="anm-table">
            <thead>
              <tr>
                <th>${isZh ? "等級" : "レベル"}</th>
                <th>${isZh ? "升下一級所需 EXP" : "次レベル必要 EXP"}</th>
                <th>${isZh ? "累計總 EXP" : "累計 EXP"}</th>
                <th>${isZh ? "所需玩家等級" : "必要プレイヤーLv"}</th>
              </tr>
            </thead>
            <tbody>
              ${kRows.map((r) => `
                <tr>
                  <td class="anm-mono anm-gold">Lv.${r.level}</td>
                  <td class="anm-mono">${Number(r.exp || 0).toLocaleString()}</td>
                  <td class="anm-mono">${Number(r.total || 0).toLocaleString()}</td>
                  <td class="anm-mono">Lv.${r.playerLevel || 1}</td>
                </tr>`).join("")}
            </tbody>
          </table>
        </div>
      </div>`;
  }
}

window.tpSetAllCurrent = (g) => {
  enneadToolsState.tpCurrent = [g, g, g, g, g, g];
  renderTalentPlanner();
};
window.tpSetAllTarget = (g) => {
  enneadToolsState.tpTarget = [g, g, g, g, g, g];
  renderTalentPlanner();
};
window.tpUpdateStat = (idx, which, val) => {
  const n = Math.max(1, Math.min(9, Number(val) || 1));
  if (which === "cur") {
    enneadToolsState.tpCurrent[idx] = n;
    if (enneadToolsState.tpTarget[idx] < n) enneadToolsState.tpTarget[idx] = n;
  } else {
    enneadToolsState.tpTarget[idx] = Math.max(enneadToolsState.tpCurrent[idx], n);
  }
  renderTalentPlanner();
};

function renderTalentPlanner() {
  const tp = enneadToolsState.data?.talent_planner;
  if (!tp || !$("tpStatsRows")) return;
  const isZh = currentLang === "zh";
  const setTxt = (id, zh, ja) => { const el = $(id); if (el) el.textContent = isZh ? zh : ja; };
  setTxt("tpPageTitle", "💎 奇波潛在能力 SSS 養成規劃器", "💎 キボ潜在能力プランナー（SSS 育成計画）");
  setTxt("tpPageSub", "設定奇波目前 6 項能力評級（F～SSS）與目標評級，即時計算訓練升級機率、預期補給消耗與潛在能力果實需求。", "6つの能力の現在ランク（F〜SSS）と目標ランクを設定し、訓練確率・期待補給数・潜在能力の果実の必要数を計算します。");
  setTxt("tpBtnAllD", "全部設為 D", "すべて D");
  setTxt("tpBtnAllSSS", "目標全 SSS", "目標すべて SSS");

  const stats = tp.data?.stats || [];
  const grades = tp.grades || [];
  const trainTbl = tp.data?.train || [];
  const costTbl = tp.data?.cost || [];
  const rare = Number($("tpRareSelect")?.value || enneadToolsState.tpRare || 4);
  const supIcon = tp.supplies?.icon || "";

  let totalFruits = 0;
  let totalExpectedSup = 0;

  const rowsHtml = stats.map((st, idx) => {
    const cur = enneadToolsState.tpCurrent[idx] || 3;
    const tgt = Math.max(cur, enneadToolsState.tpTarget[idx] || 9);
    const diff = Math.max(0, tgt - cur);
    totalFruits += diff;

    // Expected chosen training supplies from cur -> tgt using exact train weights & cost
    let expSup = 0;
    let curUpProb = 0;
    for (let g = cur; g < tgt; g++) {
      const trRow = trainTbl.find((x) => Number(x.petrare) === rare && Number(x.grade) === g);
      const cRow = costTbl.find((x) => Number(x.grade) === g);
      const weights = trRow?.weights || [];
      const sumW = weights.reduce((a, b) => a + Number(b || 0), 0);
      const upW = weights.slice(g).reduce((a, b) => a + Number(b || 0), 0);
      const pUp = sumW > 0 ? upW / sumW : 0;
      if (g === cur) curUpProb = pUp;
      if (pUp > 0 && cRow) {
        expSup += Number(cRow.chosen || 0) / pUp;
      } else {
        expSup = Infinity;
      }
    }
    if (isFinite(expSup)) totalExpectedSup += Math.round(expSup);

    const curG = grades[cur - 1] || { grade: "D", icon: "" };
    const tgtG = grades[tgt - 1] || { grade: "SSS", icon: "" };
    const stLbl = isZh ? (_KIBO_STAT_ZH[st.name] || trData(st.name)) : st.name;

    const optsHtml = (selected) => grades.map((g, gi) => `<option value="${gi + 1}" ${gi + 1 === selected ? "selected" : ""}>${g.grade}</option>`).join("");

    return `
      <div class="tp-row">
        <div class="tp-stat-id">
          ${st.icon ? `<img src="${escapeHtml(st.icon)}" alt="" />` : ""}
          <strong>${escapeHtml(stLbl)}</strong>
        </div>
        <div class="tp-grade-pick">
          ${curG.icon ? `<img src="${escapeHtml(curG.icon)}" alt="" />` : ""}
          <select class="select tp-sel" onchange="tpUpdateStat(${idx},'cur',this.value)">${optsHtml(cur)}</select>
          <span style="color:var(--muted)">→</span>
          ${tgtG.icon ? `<img src="${escapeHtml(tgtG.icon)}" alt="" />` : ""}
          <select class="select tp-sel" onchange="tpUpdateStat(${idx},'tgt',this.value)">${optsHtml(tgt)}</select>
        </div>
        <div class="tp-metrics">
          <div class="tp-metric">
            <span>${isZh ? "果實直上" : "果実で直接"}</span>
            <strong style="color:#f472b6">${diff} ${isZh ? "顆" : "個"}</strong>
          </div>
          <div class="tp-metric">
            <span>${isZh ? "目前單次訓練升階率" : "現在1回昇格率"}</span>
            <strong style="color:#38bdf8">${diff === 0 ? "MAX" : `${(curUpProb * 100).toFixed(1)}%`}</strong>
          </div>
          <div class="tp-metric">
            <span>${isZh ? "指定訓練預期補給" : "指定訓練期待補給"}</span>
            <strong style="color:#fbbf24">${diff === 0 ? "0" : (isFinite(expSup) ? Math.round(expSup).toLocaleString() : (isZh ? "建議改吃果實" : "果実推奨"))}</strong>
          </div>
        </div>
      </div>`;
  }).join("");

  $("tpSummaryBar").innerHTML = `
    <div class="ec-kpi">
      <div class="ec-kpi-lbl">${isZh ? "全部改吃潛在能力果實總計" : "潜在能力の果実 必要合計"}</div>
      <div class="ec-kpi-val" style="color:#f472b6">${totalFruits} <small>${isZh ? "顆果實" : "個"}</small></div>
    </div>
    <div class="ec-kpi">
      <div class="ec-kpi-lbl">${isZh ? "可訓練階段預期補給消耗" : "訓練可能区間の期待補給"}</div>
      <div class="ec-kpi-val" style="color:#fbbf24">${supIcon ? `<img src="${escapeHtml(supIcon)}" class="ec-inline-ico" alt="" />` : ""}${totalExpectedSup.toLocaleString()}</div>
    </div>
    <div class="ec-kpi">
      <div class="ec-kpi-lbl">${isZh ? "養成建議" : "おすすめ方針"}</div>
      <div class="ec-kpi-val" style="font-size:13.5px;color:#4ade80">${isZh ? "F→A 先用訓練補給洗高，S→SSS 改吃果實最省✦" : "F→Aは訓練補給で上げ、S→SSSは果実仕上げが最効率✦"}</div>
    </div>`;

  $("tpStatsRows").innerHTML = rowsHtml;
}

// Wire calculator controls
document.querySelectorAll("#ecModeTabs .gc-tab-btn").forEach((b) => {
  b.addEventListener("click", () => {
    enneadToolsState.ecMode = b.dataset.ecmode || "character";
    document.querySelectorAll("#ecModeTabs .gc-tab-btn").forEach((x) => x.classList.toggle("active", x === b));
    renderExpCalc();
  });
});
document.querySelectorAll("#ecAnimaRarTabs .gc-tab-btn").forEach((b) => {
  b.addEventListener("click", () => {
    enneadToolsState.ecAnimaRar = b.dataset.ecrar || "4";
    document.querySelectorAll("#ecAnimaRarTabs .gc-tab-btn").forEach((x) => x.classList.toggle("active", x === b));
    renderExpCalc();
  });
});
["ecStartLv", "ecEndLv"].forEach((id) => {
  if ($(id)) $(id).addEventListener("input", renderExpCalc);
});
document.querySelectorAll("#feTabBar .gc-tab-btn").forEach((b) => {
  b.addEventListener("click", () => {
    enneadToolsState.feTab = b.dataset.fetab || "enemies";
    document.querySelectorAll("#feTabBar .gc-tab-btn").forEach((x) => x.classList.toggle("active", x === b));
    renderFieldExp();
  });
});
if ($("tpRareSelect")) $("tpRareSelect").addEventListener("change", (e) => {
  enneadToolsState.tpRare = Number(e.target.value) || 4;
  renderTalentPlanner();
});

loadEnneadTools();

const _CHAR_SKILL_CAT_ZH = {
  "通常攻撃": "普通攻擊",
  "星響スキル": "星鳴技",
  "星極スキル": "星決技",
  "星閃スキル": "星攜技",
  "パッシブ": "被動技能",
};

window.openCharWikiModal = async (charId) => {
  const { characters } = getGameData();
  const c = (characters || []).find((x) => x.id === charId);
  if (!c) return;
  const root = $("modalRoot");
  if (!root) return;
  const isZh = currentLang === "zh";
  const em = elMap();
  const mainE = em[c.main_el] || { color: "#818cf8" };
  const nm = charDisplayName(c);
  let chibiTimer = null;
  const closeModal = () => {
    if (chibiTimer) { clearInterval(chibiTimer); chibiTimer = null; }
    root.innerHTML = "";
  };

  root.innerHTML = `
    <div class="ap-modal-backdrop" id="cwmBackdrop">
      <div class="ap-modal kwm-modal cwm-modal" role="dialog" aria-modal="true">
        <div class="cwm-hero">
          <img id="cwmBgImg" class="cwm-hero-bg" src="${escapeHtml(c.avatar || `/static/avatars/${c.id}.png`)}" alt="" />
          <div class="anm-hero-scrim"></div>

          <div class="anm-hero-top">
            <div class="anm-badges">
              <span class="rank-pill rank-${c.rarity}">★${c.rarity}</span>
              <span class="el-badge" style="color:${mainE.color};border-color:${mainE.color}66">${elDisplayName(mainE)}</span>
              ${c.sub_el ? `<span class="el-badge" style="color:${em[c.sub_el].color};border-color:${em[c.sub_el].color}66">${elDisplayName(em[c.sub_el])}</span>` : ""}
              <span class="role-badge">${escapeHtml(isZh ? trData(c.role) : c.role)}</span>
            </div>
            <div class="anm-top-actions">
              <button type="button" class="btn btn-sm" onclick="addCharToTeam('${c.id}')">${isZh ? "＋ 加入編隊" : "＋ 編成へ"}</button>
              <button type="button" class="btn btn-sm btn-primary" onclick="$('modalRoot').innerHTML=''; openGearForChar('${c.id}')">${isZh ? "🛡️ 算傷" : "🛡️ 計算"}</button>
              <a id="cwmExtLink" class="anm-ext-btn" href="https://promilia.ennead.cc/ja/characters" target="_blank" rel="noopener noreferrer">🌐 ${isZh ? "原站頁面" : "元ページ"}</a>
              <button type="button" class="ap-modal-close" id="cwmCloseBtn" aria-label="Close">✕</button>
            </div>
          </div>

          <div class="cwm-hero-grid">
            <div class="cwm-hero-left">
              <div class="cwm-id-row">
                <div class="cwm-chibi-box" id="cwmChibiBox">
                  <img src="/static/avatars/${c.id}.png" alt="${escapeHtml(nm)}" />
                </div>
                <div>
                  <h2 class="anm-title">${escapeHtml(nm)}</h2>
                  <div class="anm-sub-row">
                    ${isZh && nm !== c.name ? `<span>${escapeHtml(c.name)}</span>` : ""}
                    <span class="anm-en" id="cwmNameEn">${escapeHtml(c.reading || "")}</span>
                  </div>
                </div>
              </div>

              <div id="cwmProfileRow" class="cwm-prof-row"></div>

              <div class="cwm-stats-panel" id="cwmStatsPanel">
                <div class="kwm-panel-head" style="margin-bottom:6px">
                  <span class="kwm-panel-title" style="color:#f8fafc">📊 ${isZh ? "角色基礎數值" : "ステータス"}</span>
                  <span class="kwm-lv-badge" id="cwmLvBadge">Lv 100</span>
                </div>
                <div id="cwmStatsBody" class="kwm-loading-hint">${isZh ? "⏳ 正在載入角色立繪、Lv.1–100 數值與全部技能…" : "⏳ 立ち絵・ステータス・スキルを読み込み中…"}</div>
              </div>
            </div>

            <div class="cwm-hero-right">
              <img id="cwmSplashImg" class="cwm-splash" src="/static/avatars/${c.id}.png" alt="${escapeHtml(nm)}" />
            </div>
          </div>
        </div>

        <div class="kwm-body">
          <div class="kwm-section">
            <div class="kwm-sec-title">⚔️ ${isZh ? "角色技能（滑動切換 Lv.1–12）" : "スキル（Lv.1–12 切替）"}</div>
            <div class="kwm-skills-grid" id="cwmSkillsGrid">
              <div class="kwm-loading-hint">${isZh ? "載入技能資料中…" : "スキルを読み込み中…"}</div>
            </div>
          </div>
        </div>
      </div>
    </div>`;

  $("cwmCloseBtn")?.addEventListener("click", closeModal);
  $("cwmBackdrop")?.addEventListener("click", (e) => {
    if (e.target && e.target.id === "cwmBackdrop") closeModal();
  });

  if (!_wikiDetailMemCache.char) _wikiDetailMemCache.char = {};
  let det = _wikiDetailMemCache.char[c.name];
  if (!det) {
    try {
      const qs = new URLSearchParams({ name: c.name || "" });
      det = await api(`/api/wiki/char-detail?${qs.toString()}`);
      if (det && !det.error) _wikiDetailMemCache.char[c.name] = det;
    } catch (_) {
      det = { error: true };
    }
  }
  if (!$("cwmBackdrop")) return;

  if (det && !det.error) {
    if (det.url && $("cwmExtLink")) $("cwmExtLink").setAttribute("href", det.url);
    if (det.name_en && $("cwmNameEn")) $("cwmNameEn").textContent = det.name_en;
    if (det.strip && $("cwmBgImg")) $("cwmBgImg").src = det.strip;
    if (det.portrait && $("cwmSplashImg")) $("cwmSplashImg").src = det.portrait;

    // Animated pixel chibi
    if (det.chibi_idle && det.chibi_idle.length && $("cwmChibiBox")) {
      $("cwmChibiBox").innerHTML = `<img id="cwmChibiImg" class="cwm-chibi-pixel" src="${escapeHtml(det.chibi_idle[0])}" alt="" />`;
      let fi = 0;
      chibiTimer = setInterval(() => {
        const img = $("cwmChibiImg");
        if (!img) { clearInterval(chibiTimer); chibiTimer = null; return; }
        fi = (fi + 1) % det.chibi_idle.length;
        img.src = det.chibi_idle[fi];
      }, 220);
    }

    // Profile tags (Weapon, Faction, etc.)
    if ($("cwmProfileRow") && det.profile && det.profile.length) {
      $("cwmProfileRow").innerHTML = det.profile.map((p) => `
        <span class="anm-pill">${escapeHtml(isZh ? trData(p.k) : p.k)}：<strong>${escapeHtml(isZh ? (p.v_zh || trData(p.v)) : p.v)}</strong></span>`).join("");
    }

    // Lv.1-100 Stat Slider
    const st = det.stats;
    const stBody = $("cwmStatsBody");
    if (st && st.levels && st.levels.length && stBody) {
      const maxLv = st.levels.length;
      let curLv = maxLv;
      stBody.innerHTML = `
        <input type="range" class="anm-slider" id="cwmLvSlider" min="1" max="${maxLv}" value="${curLv}" />
        <div class="kwm-stat-grid" id="cwmStatGrid" style="margin-top:10px"></div>`;
      function renderCharStats() {
        if ($("cwmLvBadge")) $("cwmLvBadge").textContent = `Lv ${curLv}`;
        const row = st.levels[Math.max(0, Math.min(maxLv - 1, curLv - 1))] || [];
        const cells = (st.columns || []).map((col, ci) => {
          const lbl = isZh ? (_KIBO_STAT_ZH[col.label] || trData(col.label)) : col.label;
          return `<div class="anm-stat-item"><div class="anm-stat-lbl">${escapeHtml(lbl)}</div><div class="anm-stat-val">${Number(row[ci] || 0).toLocaleString()}</div></div>`;
        });
        (st.fixed || []).forEach((fx) => {
          const lbl = isZh ? (_KIBO_STAT_ZH[fx.label] || trData(fx.label)) : fx.label;
          cells.push(`<div class="anm-stat-item"><div class="anm-stat-lbl">${escapeHtml(lbl)}</div><div class="anm-stat-val">${escapeHtml(fx.text || "")}</div></div>`);
        });
        if ($("cwmStatGrid")) $("cwmStatGrid").innerHTML = cells.join("");
      }
      $("cwmLvSlider")?.addEventListener("input", (e) => { curLv = Number(e.target.value) || 1; renderCharStats(); });
      renderCharStats();
    }

    // Interactive Skills Lv.1-12
    const sGrid = $("cwmSkillsGrid");
    const skills = det.skills || [];
    if (sGrid) {
      sGrid.innerHTML = skills.length
        ? skills.map((sk, si) => {
            const maxL = Math.max(1, (sk.levels || []).length);
            const catLbl = isZh ? (_CHAR_SKILL_CAT_ZH[sk.category] || trData(sk.category)) : sk.category;
            return `
              <div class="kwm-skill-card">
                <div class="kwm-skill-top">
                  ${sk.icon ? `<img class="kwm-skill-icon" src="${escapeHtml(sk.icon)}" alt="" />` : `<div class="kwm-skill-icon kwm-skill-ph">✦</div>`}
                  <div style="min-width:0;flex:1">
                    <div class="kwm-skill-cat">${escapeHtml(catLbl)}</div>
                    <div class="kwm-skill-name">${escapeHtml(isZh ? (sk.name_zh || trData(sk.name)) : sk.name)}</div>
                  </div>
                  <span class="kwm-sk-lv" id="cwmSkLv_${si}">Lv 1</span>
                </div>
                ${maxL > 1 ? `<input type="range" class="anm-slider cwm-sk-slider" data-si="${si}" min="1" max="${maxL}" value="1" />` : ""}
                <div class="kwm-skill-desc" id="cwmSkDesc_${si}"></div>
              </div>`;
          }).join("")
        : `<div class="kwm-loading-hint">${isZh ? "暫無技能資料" : "スキルデータなし"}</div>`;

      function renderCharSkill(si, lv) {
        const sk = skills[si];
        const el = $(`cwmSkDesc_${si}`);
        const lvEl = $(`cwmSkLv_${si}`);
        if (lvEl) lvEl.textContent = `Lv ${lv}`;
        if (!el || !sk) return;
        const paras = (sk.levels && sk.levels[lv - 1]) || (sk.levels && sk.levels[0]) || [];
        el.innerHTML = paras.map((segs) => `<p>${segs.map((seg) => {
          const txt = isZh ? (seg.t_zh || trData(seg.t)) : seg.t;
          if (seg.c) return `<span style="color:${escapeHtml(seg.c)};font-weight:700">${escapeHtml(txt)}</span>`;
          return seg.b ? `<strong>${escapeHtml(txt)}</strong>` : escapeHtml(txt);
        }).join("")}</p>`).join("");
      }
      skills.forEach((_, si) => renderCharSkill(si, 1));
      sGrid.querySelectorAll(".cwm-sk-slider").forEach((sl) => {
        sl.addEventListener("input", (e) => renderCharSkill(Number(sl.dataset.si), Number(e.target.value) || 1));
      });
    }
  } else {
    if ($("cwmStatsBody")) $("cwmStatsBody").innerHTML = `<div class="kwm-loading-hint">${isZh ? "Ennead 尚未收錄此角色詳細資料。" : "詳細データがありません。"}</div>`;
    if ($("cwmSkillsGrid")) $("cwmSkillsGrid").innerHTML = `<div class="kwm-loading-hint">—</div>`;
  }
};

loadEnneadData();
loadMarketData();
loadEggsData();
loadEggRoutesData();
applyLang(currentLang);
