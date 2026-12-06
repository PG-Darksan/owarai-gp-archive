/* ==========================================================================
   笑冠大鑑 (OWARAI GP ARCHIVE) — Main Interactive Application
   - 年別カード / 一覧テーブル切替・大会/年代/キーワード/動画ありフィルタ
   - クリック再生式 YouTube 公式ネタ動画埋込 (youtube-nocookie.com)
   - 公式ネタ動画シアター（ジャンル絞込・プレイリスト切替）
   - 大会詳細モーダル（決勝進出者一覧・動画再生・前後回ナビ）
   - 歴代王者チャレンジクイズ（全10問・同大会の別王者から選択肢を生成）
   - ライト / ダークテーマ切替 ＆ 来客数カウンター起動
   ========================================================================== */

(function () {
  "use strict";

  const DATA = window.OWARAI_DATA;
  if (!DATA) return;

  const { CONTESTS, EDITIONS, EXTRA_THEATER_VIDEOS, RECORDS } = DATA;
  const CONTEST_ORDER = ["r1", "m1", "koc", "thew", "thesecond", "doubleimpact"];
  const THEME_STORAGE_KEY = "owarai_gp_archive_theme_v1";

  const state = {
    contest: "all",
    era: "all",
    search: "",
    videoOnly: false,
    viewMode: "year",
    theaterFilter: "all",
    activeTheaterIndex: 0,
    theaterAutoplay: false,
    modalEditionId: null,
    filteredIds: []
  };

  /* ------------------------------------------------------------------------
     Utilities
     ------------------------------------------------------------------------ */
  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function normalizeText(str) {
    return String(str == null ? "" : str)
      .toLowerCase()
      .normalize("NFKC");
  }

  function getContest(id) {
    return CONTESTS[id] || {
      id,
      shortName: id.toUpperCase(),
      name: id,
      accent: "#b8292f",
      accentSoft: "rgba(184, 41, 47, 0.1)"
    };
  }

  function getYouTubeWatchUrl(videoId) {
    return `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
  }

  function getYouTubeEmbedUrl(videoId, autoplay) {
    const params = autoplay ? "?autoplay=1&rel=0" : "?rel=0";
    return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}${params}`;
  }

  function getYouTubeThumb(videoId, quality) {
    return `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/${quality || "hqdefault"}.jpg`;
  }

  function getYouTubeSearchUrl(query) {
    return `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
  }

  function renderContestBadge(contestId) {
    const c = getContest(contestId);
    return `<span class="contest-tag" style="color:${escapeHtml(c.accent)};background:${escapeHtml(c.accentSoft)};">${escapeHtml(c.shortName)}</span>`;
  }

  function renderPlaySvg() {
    return `<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.14v14l11-7-11-7z"/></svg>`;
  }

  function buildLiteYouTubeHtml(video, sizeClass) {
    const pillClass = video.isWinningRoutine ? "yt-tag-pill is-winning" : "yt-tag-pill";
    const pillText = video.isWinningRoutine ? `決勝・優勝ネタ / ${video.kind}` : `公式${video.kind}`;
    return `
      <div class="yt-lite ${sizeClass || ""}"
           role="button"
           tabindex="0"
           data-yt-id="${escapeHtml(video.id)}"
           data-yt-title="${escapeHtml(video.title)}"
           aria-label="${escapeHtml(video.title)} をYouTubeで再生">
        <img src="${getYouTubeThumb(video.id, "hqdefault")}"
             alt="${escapeHtml(video.title)}"
             loading="lazy"
             decoding="async"
             width="480"
             height="360">
        <span class="${pillClass}">${escapeHtml(pillText)}</span>
        <span class="yt-play-btn" aria-hidden="true">${renderPlaySvg()}</span>
      </div>
    `;
  }

  function activateLiteYouTube(el) {
    if (!el || el.dataset.ytLoaded === "1") return;
    const videoId = el.dataset.ytId;
    const title = el.dataset.ytTitle || "YouTube 動画プレイヤー";
    if (!videoId) return;
    el.dataset.ytLoaded = "1";
    el.removeAttribute("role");
    el.removeAttribute("tabindex");
    el.innerHTML = `<iframe
      src="${getYouTubeEmbedUrl(videoId, true)}"
      title="${escapeHtml(title)}"
      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
      referrerpolicy="strict-origin-when-cross-origin"
      allowfullscreen></iframe>`;
  }

  /* ------------------------------------------------------------------------
     Theater Catalog Construction (Deduplicated Verified Official Videos)
     ------------------------------------------------------------------------ */
  const THEATER_CATALOG = (function buildTheaterCatalog() {
    const items = [];
    const seen = new Set();

    // Prioritize winning/final routines first, then recent editions
    const editionVideos = EDITIONS.filter((ed) => ed.video && ed.video.id).map((ed) => ({
      id: ed.video.id,
      title: ed.video.title,
      channel: ed.video.channel,
      performer: ed.winner,
      contest: ed.contest,
      year: ed.year,
      editionId: ed.id,
      kind: ed.video.kind,
      isWinningRoutine: Boolean(ed.video.isWinningRoutine)
    }));

    const extras = EXTRA_THEATER_VIDEOS.map((ex) => {
      const matchingEd = EDITIONS.find(
        (ed) => ed.contest === ex.contest && ed.year === ex.year && !ed.upcoming
      );
      return {
        id: ex.id,
        title: ex.title,
        channel: ex.channel,
        performer: ex.performer,
        contest: ex.contest,
        year: ex.year,
        editionId: matchingEd ? matchingEd.id : null,
        kind: ex.kind,
        isWinningRoutine: Boolean(ex.isWinningRoutine)
      };
    });

    const combined = [...editionVideos, ...extras].sort((a, b) => {
      if (a.isWinningRoutine !== b.isWinningRoutine) return a.isWinningRoutine ? -1 : 1;
      return b.year - a.year;
    });

    for (const item of combined) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      items.push(item);
    }
    return items;
  })();

  /* ------------------------------------------------------------------------
     Hero Stats & Latest Kings Board
     ------------------------------------------------------------------------ */
  function renderHeroSummary() {
    const completedEditions = EDITIONS.filter((ed) => !ed.upcoming);
    const statEditionsEl = document.getElementById("stat-editions");
    const statContestsEl = document.getElementById("stat-contests");
    const statVideosEl = document.getElementById("stat-videos");

    if (statEditionsEl) {
      statEditionsEl.innerHTML = `${completedEditions.length}<small>大会</small>`;
    }
    if (statContestsEl) {
      statContestsEl.innerHTML = `${CONTEST_ORDER.length}<small>賞レース</small>`;
    }
    if (statVideosEl) {
      statVideosEl.innerHTML = `${THEATER_CATALOG.length}<small>本</small>`;
    }

    const latestListEl = document.getElementById("hero-latest-list");
    if (!latestListEl) return;

    const latestOrder = ["r1", "koc", "thesecond", "doubleimpact", "m1", "thew"];
    const latestItems = latestOrder
      .map((contestId) => EDITIONS.find((ed) => ed.contest === contestId && !ed.upcoming))
      .filter(Boolean);

    latestListEl.innerHTML = latestItems
      .map((ed) => {
        const c = getContest(ed.contest);
        return `
          <button type="button" class="board-latest-item" data-open-modal="${escapeHtml(ed.id)}">
            <span class="board-latest-contest">${escapeHtml(c.shortName)} ${ed.year}</span>
            <span class="board-latest-winner">${escapeHtml(ed.winner)}</span>
          </button>
        `;
      })
      .join("");
  }

  /* ------------------------------------------------------------------------
     Contest Overview Strip
     ------------------------------------------------------------------------ */
  function renderContestOverview() {
    const grid = document.getElementById("contest-overview-grid");
    if (!grid) return;

    grid.innerHTML = CONTEST_ORDER.map((id) => {
      const c = CONTESTS[id];
      const count = EDITIONS.filter((ed) => ed.contest === id && !ed.upcoming).length;
      const isActive = state.contest === id;
      const spanText = id === "thew" ? `${c.startedYear}–2025（${count}回）` : `${c.startedYear}–2026（${count}回）`;
      return `
        <button type="button"
                class="contest-pill-card${isActive ? " is-active" : ""}"
                data-contest-card="${escapeHtml(id)}"
                aria-pressed="${isActive ? "true" : "false"}">
          <div class="contest-pill-top">
            ${renderContestBadge(id)}
            <span class="contest-meta-years">${escapeHtml(spanText)}</span>
          </div>
          <div class="contest-pill-name">${escapeHtml(c.name)}</div>
          <p class="contest-pill-desc">${escapeHtml(c.subtitle)} ／ 賞金${escapeHtml(c.prize)}</p>
        </button>
      `;
    }).join("");
  }

  /* ------------------------------------------------------------------------
     Filter Chips & Archive Filtering
     ------------------------------------------------------------------------ */
  function renderContestChips() {
    const wrap = document.getElementById("contest-chips");
    if (!wrap) return;

    const chips = [
      { id: "all", label: "すべて" },
      ...CONTEST_ORDER.map((id) => ({ id, label: CONTESTS[id].shortName }))
    ];

    wrap.innerHTML = chips
      .map((chip) => {
        const active = state.contest === chip.id;
        return `<button type="button" class="filter-chip${active ? " is-active" : ""}" data-filter-contest="${escapeHtml(chip.id)}" aria-pressed="${active ? "true" : "false"}">${escapeHtml(chip.label)}</button>`;
      })
      .join("");
  }

  function syncEraChips() {
    document.querySelectorAll("[data-filter-era]").forEach((btn) => {
      const active = btn.dataset.filterEra === state.era;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    });
  }

  function syncViewButtons() {
    document.querySelectorAll("[data-view-mode]").forEach((btn) => {
      const active = btn.dataset.viewMode === state.viewMode;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    });
  }

  function getFilteredEditions() {
    const q = normalizeText(state.search.trim());

    return EDITIONS.filter((ed) => {
      if (state.contest !== "all" && ed.contest !== state.contest) return false;

      if (state.era === "2020s" && ed.year < 2020) return false;
      if (state.era === "2010s" && (ed.year < 2010 || ed.year > 2019)) return false;
      if (state.era === "2000s" && ed.year > 2009) return false;

      if (state.videoOnly && !ed.video) return false;

      if (q) {
        const c = getContest(ed.contest);
        const haystack = normalizeText(
          [
            ed.year,
            c.name,
            c.shortName,
            ed.winner,
            ed.agency,
            ed.runnerUp,
            ed.third,
            ed.highlight,
            ed.scoreNote,
            (ed.finalists || []).join(" "),
            ed.video ? `${ed.video.title} ${ed.video.channel}` : ""
          ].join(" ")
        );
        if (!haystack.includes(q)) return false;
      }

      return true;
    });
  }

  function renderEditionCard(ed) {
    const c = getContest(ed.contest);
    const editionLabel = ed.upcoming
      ? `第${ed.edition}回・決勝予定`
      : `第${ed.edition}回（${ed.date}）`;

    const videoBlock = ed.video
      ? `
        <div class="gp-video-box">
          ${buildLiteYouTubeHtml(ed.video)}
          <div class="yt-caption">
            <span class="yt-title">${escapeHtml(ed.video.title)}</span>
            <span class="yt-channel">公式チャンネル: ${escapeHtml(ed.video.channel)}</span>
          </div>
          <div class="gp-card-actions">
            <a class="yt-direct-link" href="${getYouTubeWatchUrl(ed.video.id)}" target="_blank" rel="noopener noreferrer">YouTubeで開く ↗</a>
            <button type="button" class="btn btn-ghost btn-sm" data-open-modal="${escapeHtml(ed.id)}">詳細・決勝進出者</button>
          </div>
        </div>
      `
      : `
        <div class="gp-video-box">
          <div class="gp-no-video">
            <span class="gp-no-video-note">${
              ed.upcoming
                ? "決勝開催後に優勝者・公式ネタ動画を追加予定"
                : "YouTube公式チャンネルでの代表ネタ動画が未確認のため検索リンクを表示"
            }</span>
            <div class="gp-card-actions">
              <a class="yt-direct-link" href="${getYouTubeSearchUrl(ed.searchQuery || `${ed.winner} ${c.shortName} ネタ`)}" target="_blank" rel="noopener noreferrer">YouTubeでネタを検索 ↗</a>
              <button type="button" class="btn btn-ghost btn-sm" data-open-modal="${escapeHtml(ed.id)}">詳細・決勝進出者</button>
            </div>
          </div>
        </div>
      `;

    return `
      <article class="gp-card${ed.upcoming ? " is-upcoming" : ""}" data-edition-id="${escapeHtml(ed.id)}">
        <div class="gp-card-body">
          <div class="gp-card-meta">
            ${renderContestBadge(ed.contest)}
            <span class="gp-edition-label">${escapeHtml(editionLabel)}</span>
          </div>

          <div>
            <span class="gp-winner-badge">${ed.upcoming ? "決勝進出9組決定" : "🏆 優勝"}</span>
            <h3 class="gp-winner-name">${escapeHtml(ed.winner)}</h3>
            <div class="gp-agency">${escapeHtml(ed.agency)}</div>
          </div>

          <div class="gp-podium">
            <div class="gp-podium-row">
              <span class="gp-rank-label">準優勝</span>
              <span class="gp-rank-val">${escapeHtml(ed.runnerUp)}</span>
            </div>
            <div class="gp-podium-row">
              <span class="gp-rank-label">第3位</span>
              <span class="gp-rank-val">${escapeHtml(ed.third)}</span>
            </div>
          </div>

          <div class="gp-score-note">${escapeHtml(ed.scoreNote)}</div>
          <p class="gp-highlight">${escapeHtml(ed.highlight)}</p>
        </div>
        ${videoBlock}
      </article>
    `;
  }

  function renderArchive() {
    const output = document.getElementById("archive-output");
    const summaryEl = document.getElementById("results-summary");
    const resetBtn = document.getElementById("reset-filters-btn");
    if (!output) return;

    const filtered = getFilteredEditions();
    state.filteredIds = filtered.map((ed) => ed.id);

    const hasActiveFilter =
      state.contest !== "all" ||
      state.era !== "all" ||
      state.search.trim() !== "" ||
      state.videoOnly;

    if (resetBtn) resetBtn.hidden = !hasActiveFilter;

    const videoCount = filtered.filter((ed) => Boolean(ed.video)).length;
    if (summaryEl) {
      summaryEl.textContent = `${filtered.length}件を表示中（うち公式YouTube埋込あり ${videoCount}件）`;
    }

    if (filtered.length === 0) {
      output.innerHTML = `
        <div class="empty-state">
          <p>条件に一致する大会データが見つかりませんでした。</p>
          <button type="button" class="btn btn-secondary btn-sm" id="empty-reset-btn">絞り込み条件をリセット</button>
        </div>
      `;
      const emptyBtn = document.getElementById("empty-reset-btn");
      if (emptyBtn) emptyBtn.addEventListener("click", resetFilters);
      return;
    }

    if (state.viewMode === "table") {
      const rows = filtered
        .map((ed) => {
          const c = getContest(ed.contest);
          const videoCell = ed.video
            ? `<button type="button" class="btn btn-secondary btn-sm" data-open-modal="${escapeHtml(ed.id)}">▶ 再生</button>`
            : `<a class="yt-direct-link" href="${getYouTubeSearchUrl(ed.searchQuery || `${ed.winner} ${c.shortName} ネタ`)}" target="_blank" rel="noopener noreferrer">検索 ↗</a>`;

          return `
            <tr>
              <td class="tabular"><strong>${ed.year}</strong></td>
              <td>${renderContestBadge(ed.contest)} <span class="gp-edition-label">第${ed.edition}回</span></td>
              <td>
                <div class="table-winner">${escapeHtml(ed.winner)}</div>
                <div class="gp-agency">${escapeHtml(ed.agency)}</div>
              </td>
              <td>${escapeHtml(ed.runnerUp)}</td>
              <td>${escapeHtml(ed.third)}</td>
              <td>${videoCell}</td>
              <td><button type="button" class="btn btn-ghost btn-sm" data-open-modal="${escapeHtml(ed.id)}">詳細</button></td>
            </tr>
          `;
        })
        .join("");

      output.innerHTML = `
        <div class="table-wrap">
          <table class="gp-table">
            <thead>
              <tr>
                <th>開催年</th>
                <th>大会</th>
                <th>優勝（所属）</th>
                <th>準優勝</th>
                <th>第3位</th>
                <th>公式動画</th>
                <th>詳細</th>
              </tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      `;
      return;
    }

    // Group descending by year
    const byYear = new Map();
    for (const ed of filtered) {
      if (!byYear.has(ed.year)) byYear.set(ed.year, []);
      byYear.get(ed.year).push(ed);
    }

    const years = Array.from(byYear.keys()).sort((a, b) => b - a);
    output.innerHTML = `
      <div class="year-timeline">
        ${years
          .map((year) => {
            const list = byYear.get(year);
            return `
              <section class="year-group" aria-label="${year}年の大会結果">
                <div class="year-group-header">
                  <h3 class="year-heading"><span class="year-num">${year}</span>年</h3>
                  <span class="year-count">${list.length}大会収録</span>
                </div>
                <div class="cards-grid">
                  ${list.map(renderEditionCard).join("")}
                </div>
              </section>
            `;
          })
          .join("")}
      </div>
    `;
  }

  function resetFilters() {
    state.contest = "all";
    state.era = "all";
    state.search = "";
    state.videoOnly = false;

    const searchInput = document.getElementById("archive-search");
    const videoOnlyCheckbox = document.getElementById("video-only-toggle");
    if (searchInput) searchInput.value = "";
    if (videoOnlyCheckbox) videoOnlyCheckbox.checked = false;

    renderContestOverview();
    renderContestChips();
    syncEraChips();
    renderArchive();
  }

  /* ------------------------------------------------------------------------
     Section 2: Official YouTube Comedy Theater
     ------------------------------------------------------------------------ */
  function getFilteredTheaterItems() {
    switch (state.theaterFilter) {
      case "winning":
        return THEATER_CATALOG.filter((v) => v.isWinningRoutine);
      case "漫才":
      case "コント":
      case "ピンネタ":
        return THEATER_CATALOG.filter((v) => v.kind === state.theaterFilter);
      default:
        return THEATER_CATALOG;
    }
  }

  function renderTheater() {
    const items = getFilteredTheaterItems();
    const listEl = document.getElementById("theater-list");
    const countEl = document.getElementById("theater-count");
    if (!listEl) return;

    if (countEl) countEl.textContent = `${items.length}本`;

    if (items.length === 0) {
      listEl.innerHTML = `<div class="empty-state">該当動画がありません。</div>`;
      return;
    }

    if (state.activeTheaterIndex >= items.length) {
      state.activeTheaterIndex = 0;
    }

    const active = items[state.activeTheaterIndex];
    const playerWrap = document.getElementById("theater-player-wrap");
    const badgeEl = document.getElementById("theater-badge");
    const kindEl = document.getElementById("theater-kind");
    const titleEl = document.getElementById("theater-title");
    const metaEl = document.getElementById("theater-meta");
    const ytLinkEl = document.getElementById("theater-yt-link");
    const detailBtn = document.getElementById("theater-detail-btn");

    if (playerWrap) {
      if (state.theaterAutoplay) {
        playerWrap.innerHTML = `<iframe
          src="${getYouTubeEmbedUrl(active.id, true)}"
          title="${escapeHtml(active.title)}"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          referrerpolicy="strict-origin-when-cross-origin"
          allowfullscreen></iframe>`;
      } else {
        playerWrap.innerHTML = buildLiteYouTubeHtml(active, "yt-lite-stage");
      }
    }

    const c = getContest(active.contest);
    if (badgeEl) {
      badgeEl.textContent = `${c.shortName} ${active.year} 王者`;
      badgeEl.style.color = c.accent;
      badgeEl.style.background = c.accentSoft;
    }
    if (kindEl) {
      kindEl.textContent = active.isWinningRoutine
        ? `決勝・優勝ネタ ／ ${active.kind}`
        : `公式${active.kind}`;
    }
    if (titleEl) titleEl.textContent = active.title;
    if (metaEl) {
      metaEl.textContent = `出演: ${active.performer} ／ 公式チャンネル: ${active.channel}`;
    }
    if (ytLinkEl) {
      ytLinkEl.href = getYouTubeWatchUrl(active.id);
    }
    if (detailBtn) {
      if (active.editionId) {
        detailBtn.hidden = false;
        detailBtn.dataset.openModal = active.editionId;
      } else {
        detailBtn.hidden = true;
      }
    }

    listEl.innerHTML = items
      .map((item, idx) => {
        const ic = getContest(item.contest);
        const isCurrent = idx === state.activeTheaterIndex;
        return `
          <button type="button"
                  class="theater-item${isCurrent ? " is-active" : ""}"
                  data-theater-idx="${idx}"
                  aria-current="${isCurrent ? "true" : "false"}">
            <img class="theater-thumb"
                 src="${getYouTubeThumb(item.id, "mqdefault")}"
                 alt="${escapeHtml(item.performer)}"
                 loading="lazy"
                 decoding="async"
                 width="96"
                 height="54">
            <div>
              <div class="theater-item-title">${escapeHtml(item.title)}</div>
              <div class="theater-item-sub">${escapeHtml(item.performer)}・${escapeHtml(ic.shortName)} ${item.year}${item.isWinningRoutine ? " ★優勝ネタ" : ""}</div>
            </div>
          </button>
        `;
      })
      .join("");

    document.querySelectorAll("[data-theater-filter]").forEach((btn) => {
      const isActive = btn.dataset.theaterFilter === state.theaterFilter;
      btn.classList.toggle("is-active", isActive);
      btn.setAttribute("aria-pressed", isActive ? "true" : "false");
    });
  }

  /* ------------------------------------------------------------------------
     Section 3: Records
     ------------------------------------------------------------------------ */
  function renderRecords() {
    const grid = document.getElementById("records-grid");
    if (!grid) return;

    grid.innerHTML = RECORDS.map(
      (rec) => `
        <article class="record-card">
          <span class="record-tag">${escapeHtml(rec.tag)}</span>
          <div class="record-value">${escapeHtml(rec.value)}</div>
          <div class="record-holder">${escapeHtml(rec.holder)}</div>
          <p class="record-desc">${escapeHtml(rec.desc)}</p>
        </article>
      `
    ).join("");
  }

  /* ------------------------------------------------------------------------
     Section 4: 10-Question Champion Quiz
     ------------------------------------------------------------------------ */
  const quizState = {
    questions: [],
    current: 0,
    score: 0,
    answered: false
  };

  function shuffleArray(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function generateQuizQuestions() {
    const completed = EDITIONS.filter((ed) => !ed.upcoming);
    const byContest = {};
    for (const id of CONTEST_ORDER) {
      byContest[id] = shuffleArray(completed.filter((ed) => ed.contest === id));
    }

    // Balance across all 6 contests so R-1/M-1/KOC/THE W/THE SECOND/ダブルインパクト all appear
    const picked = [];
    const usedIds = new Set();
    const quota = { r1: 3, m1: 3, koc: 2, thew: 1, thesecond: 1 };

    for (const [cid, count] of Object.entries(quota)) {
      const pool = byContest[cid] || [];
      for (let i = 0; i < Math.min(count, pool.length); i++) {
        picked.push(pool[i]);
        usedIds.add(pool[i].id);
      }
    }

    // Occasionally swap 1 slot for Double Impact so all 6 contests show up
    const diPool = byContest.doubleimpact || [];
    if (diPool.length > 0 && picked.length >= 10) {
      picked[picked.length - 1] = diPool[0];
    }

    const finalTen = shuffleArray(picked).slice(0, 10);

    return finalTen.map((ed) => {
      const sameContestWinners = Array.from(
        new Set(
          completed
            .filter((other) => other.contest === ed.contest && other.winner !== ed.winner)
            .map((other) => other.winner)
        )
      );
      const allWinners = Array.from(
        new Set(completed.filter((other) => other.winner !== ed.winner).map((other) => other.winner))
      );

      const distractors = shuffleArray(sameContestWinners).slice(0, 3);
      for (const fallback of shuffleArray(allWinners)) {
        if (distractors.length >= 3) break;
        if (!distractors.includes(fallback)) distractors.push(fallback);
      }

      return {
        edition: ed,
        options: shuffleArray([ed.winner, ...distractors])
      };
    });
  }

  function startQuiz() {
    quizState.questions = generateQuizQuestions();
    quizState.current = 0;
    quizState.score = 0;
    quizState.answered = false;
    renderQuiz();
  }

  function getQuizRank(score) {
    if (score >= 9) return { title: "笑冠マスター（殿堂入り）", comment: "主要賞レースの歴史を隅々まで把握する圧倒的なお笑い博士です。" };
    if (score >= 7) return { title: "賞レース評論家", comment: "M-1・R-1・KOCから最新大会まで高い解像度で押さえています。" };
    if (score >= 4) return { title: "寄席ファン", comment: "名勝負の記憶がしっかり残っています。アーカイブで他年代もチェック！" };
    return { title: "お笑い見習い", comment: "年別アーカイブと公式ネタ動画シアターを巡って王者たちを味わってみましょう。" };
  }

  function renderQuiz() {
    const box = document.getElementById("quiz-container");
    if (!box) return;

    if (quizState.current >= quizState.questions.length) {
      const rank = getQuizRank(quizState.score);
      box.innerHTML = `
        <div class="quiz-result">
          <div class="quiz-progress">
            <span>RESULT</span>
            <span>スコア: ${quizState.score} / ${quizState.questions.length}</span>
          </div>
          <div class="quiz-rank">${escapeHtml(rank.title)}</div>
          <p class="section-desc" style="margin:0 auto 20px;">${escapeHtml(rank.comment)}</p>
          <button type="button" class="btn btn-primary" id="quiz-restart-btn">もう一度挑戦する（新問題）</button>
        </div>
      `;
      const restartBtn = document.getElementById("quiz-restart-btn");
      if (restartBtn) restartBtn.addEventListener("click", startQuiz);
      return;
    }

    const q = quizState.questions[quizState.current];
    const ed = q.edition;
    const c = getContest(ed.contest);

    box.innerHTML = `
      <div class="quiz-progress">
        <span>QUESTION ${quizState.current + 1} / ${quizState.questions.length}</span>
        <span>正解数: ${quizState.score}</span>
      </div>
      <div style="margin-bottom:10px;">${renderContestBadge(ed.contest)} <span class="gp-edition-label">${ed.year}年・第${ed.edition}回</span></div>
      <h3 class="quiz-question">${ed.year}年の『${escapeHtml(c.name)}』（第${ed.edition}回）で優勝した芸人は？</h3>
      <div class="quiz-options">
        ${q.options
          .map(
            (opt, idx) =>
              `<button type="button" class="quiz-opt-btn" data-quiz-opt="${idx}">${escapeHtml(opt)}</button>`
          )
          .join("")}
      </div>
      <div id="quiz-feedback-area"></div>
    `;

    box.querySelectorAll("[data-quiz-opt]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (quizState.answered) return;
        quizState.answered = true;
        const chosen = q.options[Number(btn.dataset.quizOpt)];
        const isCorrect = chosen === ed.winner;
        if (isCorrect) quizState.score += 1;

        box.querySelectorAll("[data-quiz-opt]").forEach((b) => {
          const val = q.options[Number(b.dataset.quizOpt)];
          b.disabled = true;
          if (val === ed.winner) b.classList.add("is-correct");
          else if (b === btn && !isCorrect) b.classList.add("is-wrong");
        });

        const feedbackArea = document.getElementById("quiz-feedback-area");
        if (feedbackArea) {
          const isLast = quizState.current === quizState.questions.length - 1;
          feedbackArea.innerHTML = `
            <div class="quiz-feedback">
              <strong>${isCorrect ? "正解！" : `残念！ 正解は「${escapeHtml(ed.winner)}」`}</strong>
              <div style="margin-top:4px;">準優勝: ${escapeHtml(ed.runnerUp)} ／ ${escapeHtml(ed.scoreNote)}</div>
              <div style="margin-top:4px;">${escapeHtml(ed.highlight)}</div>
            </div>
            <div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:10px;">
              <button type="button" class="btn btn-ghost btn-sm" data-open-modal="${escapeHtml(ed.id)}">この大会の詳細・ネタ動画を見る</button>
              <button type="button" class="btn btn-primary btn-sm" id="quiz-next-btn">${isLast ? "結果を見る" : "次の問題へ →"}</button>
            </div>
          `;
          const nextBtn = document.getElementById("quiz-next-btn");
          if (nextBtn) {
            nextBtn.addEventListener("click", () => {
              quizState.current += 1;
              quizState.answered = false;
              renderQuiz();
            });
          }
        }
      });
    });
  }

  /* ------------------------------------------------------------------------
     Detail Modal
     ------------------------------------------------------------------------ */
  let lastFocusedEl = null;

  function openDetailModal(editionId) {
    const ed = EDITIONS.find((item) => item.id === editionId);
    const backdrop = document.getElementById("detail-modal");
    const headerMeta = document.getElementById("modal-meta");
    const titleEl = document.getElementById("modal-title");
    const bodyEl = document.getElementById("modal-body");
    if (!ed || !backdrop || !bodyEl) return;

    if (backdrop.hidden) {
      lastFocusedEl = document.activeElement;
    }

    state.modalEditionId = editionId;
    const c = getContest(ed.contest);

    if (headerMeta) {
      headerMeta.innerHTML = `${renderContestBadge(ed.contest)} <span class="gp-edition-label">${ed.year}年・第${ed.edition}回（${escapeHtml(ed.date)}）</span>`;
    }
    if (titleEl) {
      titleEl.textContent = ed.upcoming ? `${c.name} ${ed.year}（開催予定）` : `${ed.winner} — ${c.shortName} ${ed.year} 王者`;
    }

    const navList = state.filteredIds.includes(editionId)
      ? state.filteredIds
      : EDITIONS.map((item) => item.id);
    const currentIdx = navList.indexOf(editionId);
    const prevId = currentIdx > 0 ? navList[currentIdx - 1] : null;
    const nextId = currentIdx >= 0 && currentIdx < navList.length - 1 ? navList[currentIdx + 1] : null;

    const videoHtml = ed.video
      ? `
        <div>
          <div class="gp-edition-label" style="margin-bottom:8px;">公式YouTubeネタ動画（クリックで埋込再生）</div>
          ${buildLiteYouTubeHtml(ed.video)}
          <div class="gp-card-actions">
            <div>
              <div class="yt-title">${escapeHtml(ed.video.title)}</div>
              <div class="yt-channel">公式チャンネル: ${escapeHtml(ed.video.channel)}</div>
            </div>
            <a class="yt-direct-link" href="${getYouTubeWatchUrl(ed.video.id)}" target="_blank" rel="noopener noreferrer">YouTubeで開く ↗</a>
          </div>
        </div>
      `
      : `
        <div class="gp-podium">
          <div style="font-size:0.84rem;color:var(--ink-secondary);margin-bottom:6px;">公式チャンネル単体ネタ動画の直接埋込がない大会です。YouTube検索から関連動画を探せます。</div>
          <a class="yt-direct-link" href="${getYouTubeSearchUrl(ed.searchQuery || `${ed.winner} ${c.shortName} ネタ`)}" target="_blank" rel="noopener noreferrer">YouTubeで「${escapeHtml(ed.searchQuery || `${ed.winner} ネタ`)}」を検索 ↗</a>
        </div>
      `;

    const finalistsHtml =
      ed.finalists && ed.finalists.length > 0
        ? `
          <div>
            <div class="gp-edition-label" style="margin-bottom:8px;">決勝進出者一覧（${ed.finalists.length}組）</div>
            <div class="finalist-chips">
              ${ed.finalists
                .map((name, idx) => {
                  const isWin = !ed.upcoming && (idx === 0 || name === ed.winner);
                  return `<span class="finalist-chip${isWin ? " is-winner" : ""}">${isWin ? "🏆 " : ""}${escapeHtml(name)}</span>`;
                })
                .join("")}
            </div>
          </div>
        `
        : "";

    bodyEl.innerHTML = `
      <div>
        <div class="gp-winner-badge">${ed.upcoming ? "決勝進出9組発表済" : `🏆 ${c.name} 第${ed.edition}代王者`}</div>
        <div class="gp-winner-name" style="font-size:1.55rem;">${escapeHtml(ed.winner)}</div>
        <div class="gp-agency">${escapeHtml(ed.agency)} ／ 放送: ${escapeHtml(c.broadcaster)} ／ 優勝賞金: ${escapeHtml(c.prize)}</div>
      </div>

      <div class="gp-podium">
        <div class="gp-podium-row"><span class="gp-rank-label">準優勝</span><span class="gp-rank-val">${escapeHtml(ed.runnerUp)}</span></div>
        <div class="gp-podium-row"><span class="gp-rank-label">第3位</span><span class="gp-rank-val">${escapeHtml(ed.third)}</span></div>
        <div class="gp-podium-row"><span class="gp-rank-label">記録</span><span class="gp-score-note">${escapeHtml(ed.scoreNote)}</span></div>
      </div>

      <p class="gp-highlight" style="font-size:0.9rem;">${escapeHtml(ed.highlight)}</p>

      ${videoHtml}
      ${finalistsHtml}

      <div class="modal-nav-row">
        <button type="button" class="btn btn-secondary btn-sm" ${prevId ? `data-open-modal="${escapeHtml(prevId)}"` : "disabled"}>← 新しい大会へ</button>
        <button type="button" class="btn btn-secondary btn-sm" ${nextId ? `data-open-modal="${escapeHtml(nextId)}"` : "disabled"}>古い大会へ →</button>
      </div>
    `;

    backdrop.hidden = false;
    document.body.style.overflow = "hidden";
    const closeBtn = document.getElementById("modal-close-btn");
    if (closeBtn) closeBtn.focus();
  }

  function closeDetailModal() {
    const backdrop = document.getElementById("detail-modal");
    const bodyEl = document.getElementById("modal-body");
    if (!backdrop || backdrop.hidden) return;
    backdrop.hidden = true;
    document.body.style.overflow = "";
    state.modalEditionId = null;
    if (bodyEl) bodyEl.innerHTML = "";
    if (lastFocusedEl && typeof lastFocusedEl.focus === "function") {
      lastFocusedEl.focus();
    }
  }

  /* ------------------------------------------------------------------------
     Theme & Mobile Drawer
     ------------------------------------------------------------------------ */
  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    const btn = document.getElementById("theme-toggle-btn");
    if (btn) {
      const isDark = theme === "dark";
      btn.setAttribute("aria-label", isDark ? "ライトテーマに切り替え" : "ダークテーマに切り替え");
      btn.setAttribute("title", isDark ? "ライトモード" : "ダークモード");
      btn.innerHTML = isDark
        ? `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/></svg>`
        : `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`;
    }
  }

  function initTheme() {
    let saved = null;
    try {
      saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    } catch (_) {}
    const prefersDark =
      window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    applyTheme(saved || (prefersDark ? "dark" : "light"));

    const btn = document.getElementById("theme-toggle-btn");
    if (btn) {
      btn.addEventListener("click", () => {
        const cur = document.documentElement.getAttribute("data-theme") || "light";
        const next = cur === "dark" ? "light" : "dark";
        applyTheme(next);
        try {
          window.localStorage.setItem(THEME_STORAGE_KEY, next);
        } catch (_) {}
      });
    }
  }

  function initMobileMenu() {
    const btn = document.getElementById("mobile-menu-btn");
    const drawer = document.getElementById("mobile-drawer");
    if (!btn || !drawer) return;

    function setOpen(open) {
      drawer.classList.toggle("is-open", open);
      btn.setAttribute("aria-expanded", open ? "true" : "false");
    }

    btn.addEventListener("click", () => {
      setOpen(!drawer.classList.contains("is-open"));
    });

    drawer.querySelectorAll("a").forEach((link) => {
      link.addEventListener("click", () => setOpen(false));
    });
  }

  /* ------------------------------------------------------------------------
     Global Delegated Event Listeners
     ------------------------------------------------------------------------ */
  function bindEvents() {
    document.addEventListener("click", (e) => {
      // Lite YouTube click-to-play
      const ytEl = e.target.closest(".yt-lite");
      if (ytEl) {
        activateLiteYouTube(ytEl);
        return;
      }

      // Open detail modal
      const modalTrigger = e.target.closest("[data-open-modal]");
      if (modalTrigger) {
        openDetailModal(modalTrigger.dataset.openModal);
        return;
      }

      // Contest overview card click
      const contestCard = e.target.closest("[data-contest-card]");
      if (contestCard) {
        const chosen = contestCard.dataset.contestCard;
        state.contest = state.contest === chosen ? "all" : chosen;
        renderContestOverview();
        renderContestChips();
        renderArchive();
        return;
      }

      // Contest filter chip
      const contestChip = e.target.closest("[data-filter-contest]");
      if (contestChip) {
        state.contest = contestChip.dataset.filterContest;
        renderContestOverview();
        renderContestChips();
        renderArchive();
        return;
      }

      // Era filter chip
      const eraChip = e.target.closest("[data-filter-era]");
      if (eraChip) {
        state.era = eraChip.dataset.filterEra;
        syncEraChips();
        renderArchive();
        return;
      }

      // View mode switch
      const viewBtn = e.target.closest("[data-view-mode]");
      if (viewBtn) {
        state.viewMode = viewBtn.dataset.viewMode;
        syncViewButtons();
        renderArchive();
        return;
      }

      // Theater genre filter
      const theaterFilterBtn = e.target.closest("[data-theater-filter]");
      if (theaterFilterBtn) {
        state.theaterFilter = theaterFilterBtn.dataset.theaterFilter;
        state.activeTheaterIndex = 0;
        state.theaterAutoplay = false;
        renderTheater();
        return;
      }

      // Theater playlist item
      const theaterItem = e.target.closest("[data-theater-idx]");
      if (theaterItem) {
        state.activeTheaterIndex = Number(theaterItem.dataset.theaterIdx);
        state.theaterAutoplay = true;
        renderTheater();
        return;
      }
    });

    // Keyboard activation for .yt-lite
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        closeDetailModal();
        return;
      }
      if ((e.key === "Enter" || e.key === " ") && e.target.classList && e.target.classList.contains("yt-lite")) {
        e.preventDefault();
        activateLiteYouTube(e.target);
      }
    });

    // Search input
    const searchInput = document.getElementById("archive-search");
    if (searchInput) {
      searchInput.addEventListener("input", () => {
        state.search = searchInput.value;
        renderArchive();
      });
    }

    // Video-only toggle
    const videoOnlyCheckbox = document.getElementById("video-only-toggle");
    if (videoOnlyCheckbox) {
      videoOnlyCheckbox.addEventListener("change", () => {
        state.videoOnly = videoOnlyCheckbox.checked;
        renderArchive();
      });
    }

    // Reset filters button
    const resetBtn = document.getElementById("reset-filters-btn");
    if (resetBtn) {
      resetBtn.addEventListener("click", resetFilters);
    }

    // Modal close button & backdrop click
    const modalBackdrop = document.getElementById("detail-modal");
    const modalCloseBtn = document.getElementById("modal-close-btn");
    if (modalCloseBtn) modalCloseBtn.addEventListener("click", closeDetailModal);
    if (modalBackdrop) {
      modalBackdrop.addEventListener("click", (e) => {
        if (e.target === modalBackdrop) closeDetailModal();
      });
    }
  }

  /* ------------------------------------------------------------------------
     Bootstrap
     ------------------------------------------------------------------------ */
  document.addEventListener("DOMContentLoaded", () => {
    initTheme();
    initMobileMenu();
    bindEvents();

    renderHeroSummary();
    renderContestOverview();
    renderContestChips();
    syncEraChips();
    syncViewButtons();
    renderArchive();
    renderTheater();
    renderRecords();
    startQuiz();

    if (typeof window.initOwaraiVisitorCounter === "function") {
      window.initOwaraiVisitorCounter();
    }
  });
})();
