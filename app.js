// Chans TV web app: browse movies & series, watch trailers, find where to watch legally.
// No build step: plain ES modules, hash routing, data from TMDB, saved lists in localStorage.
import { TMDB_KEY } from "./config.js";

const API = "https://api.themoviedb.org/3";
const IMG = "https://image.tmdb.org/t/p";
const view = document.getElementById("view");
const modalRoot = document.getElementById("modal-root");

// ── Safe HTML templating ────────────────────────────────────────────────
// Every interpolated value is escaped unless it is itself an html`` result.
const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ESC[c]);
class Raw {
  constructor(s) { this.s = s; }
  toString() { return this.s; }
}
const part = (v) =>
  v instanceof Raw ? v.s : Array.isArray(v) ? v.map(part).join("") : v === false || v == null ? "" : esc(v);
const html = (strings, ...vals) =>
  new Raw(strings.reduce((out, s, i) => out + s + (i < vals.length ? part(vals[i]) : ""), ""));
const icon = (id) => html`<svg aria-hidden="true"><use href="#${id}"/></svg>`;
const mascot = (cls = "") => html`<svg class="${cls}" viewBox="0 0 200 200" aria-hidden="true"><use href="#mascot"/></svg>`;

// ── Storage ─────────────────────────────────────────────────────────────
const store = {
  get(k, d = null) {
    try { const v = localStorage.getItem("chans_" + k); return v == null ? d : JSON.parse(v); } catch { return d; }
  },
  set(k, v) {
    try { localStorage.setItem("chans_" + k, JSON.stringify(v)); } catch {}
  },
};

const lang = () => store.get("lang") || navigator.language || "en-US";
const guessRegion = () => ((navigator.language || "en-US").split("-")[1] || "US").toUpperCase();
const region = () => store.get("region") || guessRegion();
const tmdbKey = () => (TMDB_KEY || store.get("key") || "").trim();

// ── TMDB client ─────────────────────────────────────────────────────────
const isV3 = (k) => /^[0-9a-f]{32}$/i.test(k);
const cache = new Map();

async function tmdb(path, params = {}, key = tmdbKey()) {
  const url = new URL(API + path);
  url.searchParams.set("language", lang());
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const headers = {};
  if (isV3(key)) url.searchParams.set("api_key", key);
  else headers.Authorization = `Bearer ${key}`;

  const id = url.toString() + "|" + key;
  if (cache.has(id)) return cache.get(id);
  const get = async (tries = 0) => {
    const res = await fetch(url, { headers });
    // TMDB rate limit: wait and retry a couple of times
    if (res.status === 429 && tries < 2) {
      await new Promise((r) => setTimeout(r, (+res.headers.get("Retry-After") || 1) * 1000));
      return get(tries + 1);
    }
    if (res.status === 401) throw Object.assign(new Error("bad key"), { code: 401 });
    if (!res.ok) throw Object.assign(new Error(`TMDB ${res.status}`), { code: res.status });
    return res.json();
  };
  const req = get();
  cache.set(id, req);
  req.catch(() => cache.delete(id));
  return req;
}

const genreCache = {};
const genres = (type) =>
  (genreCache[type + lang()] ||= tmdb(`/genre/${type}/list`).then((g) => g.genres || []));
const safe = (p) => p.catch(() => ({ results: [] }));
const fmtDate = (d) => {
  try { return new Date(d).toLocaleDateString(lang(), { year: "numeric", month: "short", day: "numeric" }); } catch { return d; }
};

const img = (path, size = "w342") => (path ? `${IMG}/${size}${path}` : "");
const titleOf = (it) => it.title || it.name || "Untitled";
const yearOf = (it) => (it.release_date || it.first_air_date || "").slice(0, 4);
const typeOf = (it) => it.media_type || (it.first_air_date !== undefined || it.name ? "tv" : "movie");
const rating = (it) => (it.vote_average ? it.vote_average.toFixed(1) : "");

// ── Lists (watchlist + watched) ─────────────────────────────────────────
const lists = {
  watch: store.get("watchlist", {}),
  seen: store.get("seen", {}),
};
const keyOf = (type, id) => `${type}_${id}`;
const slim = (it, type) => ({
  id: it.id, media_type: type, title: titleOf(it), poster_path: it.poster_path,
  release_date: it.release_date || it.first_air_date || "", vote_average: it.vote_average || 0,
});

function toggleWatchlist(it, type) {
  const k = keyOf(type, it.id);
  if (lists.watch[k]) { delete lists.watch[k]; toast("Removed from My List"); }
  else { lists.watch[k] = { ...slim(it, type), added: Date.now() }; toast("Added to My List ♡"); }
  store.set("watchlist", lists.watch);
  return !!lists.watch[k];
}

function toggleSeen(k, item) {
  if (lists.seen[k]) delete lists.seen[k];
  else lists.seen[k] = { ...(item || {}), at: Date.now() };
  store.set("seen", lists.seen);
  return !!lists.seen[k];
}

// ── Small UI helpers ────────────────────────────────────────────────────
let toastTimer;
function toast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 2200);
}

function card(it) {
  const type = typeOf(it);
  const seen = lists.seen[keyOf(type, it.id)];
  const poster = img(it.poster_path);
  return html`
    <a class="card" href="#/${type}/${it.id}" data-tilt>
      <div class="poster">
        ${poster ? html`<img src="${poster}" alt="" loading="lazy" />` : html`<div class="no-poster"><div>${mascot()}<br />${titleOf(it)}</div></div>`}
        <span class="badge">${type === "tv" ? "Series" : "Movie"}</span>
        ${rating(it) && html`<span class="rating">★ ${rating(it)}</span>`}
        ${seen ? html`<span class="seen" title="Watched">${icon("i-check")}</span>` : html`<span class="heart-pop" aria-hidden="true">♥</span>`}
      </div>
      <div class="card-info">
        <div class="card-title">${titleOf(it)}</div>
        <div class="card-sub">${yearOf(it) || "—"}</div>
      </div>
    </a>`;
}

function row(title, items, extra = "") {
  const list = (items || []).filter((i) => i.media_type !== "person");
  if (!list.length) return "";
  return html`
    <section class="section">
      <h2 class="section-title">${title}${extra}</h2>
      <div class="row-wrap">
        <button class="icon-btn row-nav prev" type="button" data-scroll="-1" aria-label="Scroll left">${icon("i-left")}</button>
        <div class="row">${list.map(card)}</div>
        <button class="icon-btn row-nav next" type="button" data-scroll="1" aria-label="Scroll right">${icon("i-right")}</button>
      </div>
    </section>`;
}

function personCard(p) {
  return html`
    <a class="person" href="#/person/${p.id}">
      <div class="face">${p.profile_path ? html`<img src="${img(p.profile_path, "w185")}" alt="" loading="lazy" />` : mascot()}</div>
      <b>${p.name}</b><span>${p.character || p.job || p.known_for_department || ""}</span>
    </a>`;
}

// "Load more" button that also loads automatically when scrolled near
function pager(btn, load) {
  btn.addEventListener("click", load);
  new IntersectionObserver((entries) => {
    if (entries[0].isIntersecting && !btn.disabled && !btn.hidden) load();
  }, { rootMargin: "500px" }).observe(btn);
  load();
}

const readMore = (id, text, limit = 320) =>
  String(text || "").length > limit
    ? html`<button class="link-btn" type="button" data-expand="${id}">Read more</button>`
    : "";

const skeleton = () => html`
  <div class="skel skel-hero"></div>
  <section class="section"><div class="row">${Array.from({ length: 8 }, () => html`<div class="skel skel-card"></div>`)}</div></section>`;

function errorView(err) {
  if (err?.code === 401) {
    store.set("key", null);
    return setupView("That key didn't work, please check it and try again.");
  }
  view.innerHTML = html`
    <div class="empty">${mascot()}<h2>Oops, something went wrong</h2>
      <p>Chans TV couldn't reach the movie database. Check your internet connection and try again.</p>
      <button class="btn btn-primary" type="button" data-action="reload">Try again</button></div>`;
}

// ── Coverflow carousel ──────────────────────────────────────────────────
function coverflow(title, items) {
  const list = (items || []).slice(0, 12);
  if (!list.length) return "";
  return html`
    <section class="section">
      <h2 class="section-title">${title}</h2>
      <div class="flow" data-flow data-index="0" tabindex="0" role="region" aria-roledescription="carousel" aria-label="${title}">
        ${list.map((it, i) => html`
          <a class="flow-item" href="#/${typeOf(it)}/${it.id}" data-i="${i}" tabindex="-1">
            <div class="poster" data-tilt>${img(it.poster_path) ? html`<img src="${img(it.poster_path)}" alt="" loading="lazy" />` : html`<div class="no-poster">${titleOf(it)}</div>`}</div>
            <div class="flow-caption"><b>${titleOf(it)}</b><span>${yearOf(it)} · ★ ${rating(it) || "–"}</span></div>
          </a>`)}
        <button class="icon-btn flow-prev" type="button" data-flow-step="-1" aria-label="Previous">${icon("i-left")}</button>
        <button class="icon-btn flow-next" type="button" data-flow-step="1" aria-label="Next">${icon("i-right")}</button>
      </div>
      <div class="dots">${list.map((_, i) => html`<button type="button" data-flow-dot="${i}" aria-label="Show item ${i + 1}"></button>`)}</div>
    </section>`;
}

function layoutFlow(flow) {
  const index = +flow.dataset.index;
  const items = flow.querySelectorAll(".flow-item");
  const narrow = flow.clientWidth < 700;
  const gap = narrow ? 120 : 210;
  const n = items.length;
  items.forEach((el) => {
    // shortest circular distance, so the carousel wraps around
    let off = (+el.dataset.i - index + n) % n;
    if (off > n / 2) off -= n;
    const abs = Math.abs(off);
    const hidden = abs > 2;
    el.classList.toggle("center", off === 0);
    el.tabIndex = off === 0 ? 0 : -1;
    el.style.zIndex = 20 - abs;
    el.style.opacity = hidden ? 0 : 1 - abs * 0.22;
    el.style.pointerEvents = hidden ? "none" : "";
    el.style.transform = `translateX(${off * gap}px) translateZ(${-abs * 110}px) rotateY(${-Math.sign(off) * Math.min(abs, 2) * 22}deg) scale(${1 - abs * 0.1})`;
  });
  const dots = flow.nextElementSibling?.querySelectorAll("[data-flow-dot]") || [];
  dots.forEach((d, i) => d.setAttribute("aria-current", i === index ? "true" : "false"));
}

function stepFlow(flow, delta, to) {
  const n = flow.querySelectorAll(".flow-item").length;
  flow.dataset.index = to ?? (+flow.dataset.index + delta + n) % n;
  layoutFlow(flow);
}

let flowTimer;
function startFlows() {
  document.querySelectorAll("[data-flow]").forEach(layoutFlow);
  clearInterval(flowTimer);
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  flowTimer = setInterval(() => {
    document.querySelectorAll("[data-flow]").forEach((f) => {
      if (!f.matches(":hover, :focus-within") && !document.hidden) stepFlow(f, 1);
    });
  }, 6000);
}

// ── Views ───────────────────────────────────────────────────────────────
let renderId = 0;
const fresh = () => ++renderId;
const stale = (id) => id !== renderId;

function setupView(message = "") {
  document.body.classList.add("no-rail");
  view.innerHTML = html`
    <div class="setup page-enter">
      <div class="panel">
        ${mascot("mascot")}
        <h1>Hi, I'm Chanie! ♡</h1>
        <p>To show movies and series I need a free key from TMDB.
          Make an account at <a class="small-note" href="https://www.themoviedb.org/settings/api" target="_blank" rel="noopener"><b>themoviedb.org → Settings → API</b></a>
          and paste the <b>API Key</b> or <b>Read Access Token</b> here.</p>
        <form id="setup-form">
          <label class="sr-only" for="key-input">TMDB key</label>
          <input class="input" id="key-input" autocomplete="off" spellcheck="false" placeholder="Paste your TMDB key…" required />
          ${message && html`<div class="error" role="alert">${message}</div>`}
          <button class="btn btn-primary" type="submit">Let's go ✨</button>
        </form>
        <p class="small-note">Your key is saved only in this browser.</p>
      </div>
    </div>`;
  const form = document.getElementById("setup-form");
  const input = document.getElementById("key-input");
  input.focus();
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const key = input.value.trim();
    const btn = form.querySelector("button");
    btn.disabled = true;
    btn.textContent = "Checking…";
    try {
      await tmdb("/configuration", {}, key);
      store.set("key", key);
      document.body.classList.remove("no-rail");
      toast("Yay! You're all set ♡");
      route();
    } catch (err) {
      setupView(err.code === 401 ? "That key didn't work, please check it and try again." : "Couldn't reach TMDB. Check your connection and try again.");
    }
  });
}

async function homeView() {
  const id = fresh();
  view.innerHTML = skeleton();
  const [movies, shows, topM, topT, nowM, soonM, popT, airT] = await Promise.all([
    tmdb("/trending/movie/week"),
    safe(tmdb("/trending/tv/week")),
    safe(tmdb("/movie/top_rated")),
    safe(tmdb("/tv/top_rated")),
    safe(tmdb("/movie/now_playing", { region: region() })),
    safe(tmdb("/movie/upcoming", { region: region() })),
    safe(tmdb("/tv/popular")),
    safe(tmdb("/tv/airing_today")),
  ]);
  if (stale(id)) return;
  const tag = (arr, t) => arr.results.map((r) => ({ ...r, media_type: t }));
  const hero = movies.results.find((m) => m.backdrop_path) || movies.results[0];
  const myList = Object.values(lists.watch).sort((a, b) => b.added - a.added);

  view.innerHTML = html`
    <div class="page-enter">
      ${hero && html`
        <header class="hero" data-parallax>
          <div class="hero-bg" style="background-image:url('${img(hero.backdrop_path, "original")}')"></div>
          <div class="hero-content">
            <div class="kicker">Trending this week</div>
            <h1 class="big-title">${titleOf(hero)}</h1>
            <div class="meta"><span class="star">★ ${rating(hero)}</span><span>${yearOf(hero)}</span><span class="chip">Movie</span></div>
            <p class="overview">${hero.overview}</p>
            <div class="actions">
              <a class="btn btn-primary" href="#/movie/${hero.id}">${icon("i-play")} Details & trailer</a>
              <button class="btn btn-soft ${lists.watch[keyOf("movie", hero.id)] ? "on" : ""}" type="button" data-watch="movie:${hero.id}">♡ My List</button>
            </div>
          </div>
        </header>`}
      ${row("My List", myList, html`<a class="more" href="#/library">See all</a>`)}
      ${coverflow("Trending movies", tag(movies, "movie"))}
      ${row("In cinemas now", tag(nowM, "movie"), html`<a class="more" href="#/browse?type=movie&sort=new">More</a>`)}
      ${coverflow("Trending series", tag(shows, "tv"))}
      ${row("Coming soon", tag(soonM, "movie"))}
      ${row("Popular series", tag(popT, "tv"), html`<a class="more" href="#/browse?type=tv">More</a>`)}
      ${row("New episodes today", tag(airT, "tv"))}
      ${row("Top rated movies", tag(topM, "movie"), html`<a class="more" href="#/browse?type=movie&sort=top">More</a>`)}
      ${row("Top rated series", tag(topT, "tv"), html`<a class="more" href="#/browse?type=tv&sort=top">More</a>`)}
      ${tmdbNote()}
    </div>`;
  heroItems.set(`movie:${hero?.id}`, hero);
  startFlows();
}

const heroItems = new Map();

async function detailView(type, idStr) {
  const id = fresh();
  view.innerHTML = skeleton();
  const d = await tmdb(`/${type}/${idStr}`, { append_to_response: "videos,credits,recommendations,similar,reviews,watch/providers" });
  if (stale(id)) return;
  heroItems.set(`${type}:${d.id}`, d);

  const trailer = (d.videos?.results || []).find((v) => v.site === "YouTube" && v.type === "Trailer")
    || (d.videos?.results || []).find((v) => v.site === "YouTube");
  const runtime = type === "movie"
    ? d.runtime ? `${Math.floor(d.runtime / 60)}h ${d.runtime % 60}m` : ""
    : d.number_of_seasons ? `${d.number_of_seasons} season${d.number_of_seasons > 1 ? "s" : ""}` : "";
  const inList = !!lists.watch[keyOf(type, d.id)];
  const seenKey = keyOf(type, d.id);
  const seasons = (d.seasons || []).filter((s) => s.season_number > 0 && s.episode_count > 0);
  const makers = type === "movie"
    ? (d.credits?.crew || []).filter((c) => c.job === "Director")
    : d.created_by || [];
  const videos = (d.videos?.results || []).filter((v) => v.site === "YouTube" && v.key !== trailer?.key).slice(0, 12);
  const reviews = (d.reviews?.results || []).slice(0, 3);
  const recs = (d.recommendations?.results || []).length ? d.recommendations.results : d.similar?.results || [];
  document.title = `${titleOf(d)} · Chans TV`;

  view.innerHTML = html`
    <div class="page-enter">
      <header class="hero detail-hero" data-parallax>
        <div class="hero-bg" style="background-image:url('${img(d.backdrop_path, "original")}')"></div>
        <div class="hero-content" style="max-width:1100px">
          <div class="detail-grid">
            <div class="detail-poster" data-tilt>${img(d.poster_path) ? html`<img src="${img(d.poster_path, "w500")}" alt="${titleOf(d)} poster" />` : mascot()}</div>
            <div>
              <div class="kicker">${type === "tv" ? "Series" : "Movie"}</div>
              <h1 class="big-title">${titleOf(d)}</h1>
              <div class="genres">${(d.genres || []).map((g) => html`<span class="chip">${g.name}</span>`)}</div>
              <div class="meta">
                ${rating(d) && html`<span class="star">★ ${rating(d)}</span>`}
                <span>${yearOf(d)}</span>${runtime && html`<span>${runtime}</span>`}
                ${d.status && html`<span class="chip">${d.status}</span>`}
              </div>
              ${makers.length > 0 && html`<div class="meta">${type === "movie" ? "Directed by" : "Created by"}
                ${makers.slice(0, 3).map((m, i) => html`${i ? ", " : ""}<a class="link" href="#/person/${m.id}">${m.name}</a>`)}</div>`}
              ${d.tagline && html`<p class="tagline">“${d.tagline}”</p>`}
              <p class="overview" id="overview">${d.overview || "No description yet."}</p>
              ${readMore("overview", d.overview)}
              <div class="actions">
                ${trailer && html`<button class="btn btn-primary" type="button" data-trailer="${trailer.key}">${icon("i-play")} Trailer</button>`}
                <button class="btn btn-soft ${inList ? "on" : ""}" type="button" data-watch="${type}:${d.id}">${inList ? "♥ In My List" : "♡ My List"}</button>
                ${type === "movie" && html`<button class="btn btn-soft ${lists.seen[seenKey] ? "on" : ""}" type="button" data-seen="${seenKey}">${lists.seen[seenKey] ? "✓ Watched" : "Mark watched"}</button>`}
                <a class="btn btn-soft" href="#/where" data-jump="where">Where to watch</a>
              </div>
            </div>
          </div>
        </div>
      </header>

      <section class="section" id="where">${whereToWatch(d)}</section>

      ${type === "tv" && seasons.length > 0 && html`
        <section class="section">
          <h2 class="section-title">Episodes</h2>
          <div class="seasons" role="group" aria-label="Seasons">
            ${seasons.map((s, i) => html`<button class="pill" type="button" data-season="${s.season_number}" aria-pressed="${i === seasons.length - 1}">${s.name || `Season ${s.season_number}`}</button>`)}
          </div>
          <div class="episodes" id="episodes"></div>
        </section>`}

      ${(d.credits?.cast || []).length > 0 && html`
        <section class="section">
          <h2 class="section-title">Cast</h2>
          <div class="row cast">${d.credits.cast.slice(0, 20).map(personCard)}</div>
        </section>`}

      <div id="collection"></div>

      ${videos.length > 0 && html`
        <section class="section">
          <h2 class="section-title">Videos</h2>
          <div class="row videos">${videos.map((v) => html`
            <button class="video-card" type="button" data-trailer="${v.key}">
              <span class="video-thumb"><img src="https://i.ytimg.com/vi/${encodeURIComponent(v.key)}/hqdefault.jpg" alt="" loading="lazy" /><span class="play">${icon("i-play")}</span></span>
              <b>${v.name}</b><span>${v.type}</span>
            </button>`)}</div>
        </section>`}

      ${reviews.length > 0 && html`
        <section class="section">
          <h2 class="section-title">Reviews</h2>
          <div class="reviews">${reviews.map((r, i) => html`
            <article class="panel review">
              <div class="review-head"><b>${r.author}</b>${r.author_details?.rating && html`<span class="star">★ ${r.author_details.rating}/10</span>`}<span class="card-sub">${fmtDate(r.created_at)}</span></div>
              <p class="review-text" id="review-${i}">${r.content}</p>
              ${readMore(`review-${i}`, r.content, 400)}
            </article>`)}</div>
        </section>`}

      ${row("You might also love", recs.map((r) => ({ ...r, media_type: r.media_type || type })))}
      ${tmdbNote()}
    </div>`;

  if (type === "tv" && seasons.length) loadSeason(d, seasons[seasons.length - 1].season_number);
  if (d.belongs_to_collection) loadCollection(d.belongs_to_collection.id, id);
}

async function loadCollection(colId, id) {
  try {
    const c = await tmdb(`/collection/${colId}`);
    const box = document.getElementById("collection");
    if (stale(id) || !box) return;
    const parts = (c.parts || [])
      .map((p) => ({ ...p, media_type: "movie" }))
      .sort((a, b) => (a.release_date || "9").localeCompare(b.release_date || "9"));
    box.innerHTML = row(`Part of ${c.name}`, parts);
  } catch {}
}

// ── Browse (TMDB discover) ──────────────────────────────────────────────
const SORTS = { popular: "Most popular", top: "Top rated", new: "Newest", votes: "Most voted" };

async function browseView(q) {
  const id = fresh();
  const type = q.get("type") === "tv" ? "tv" : "movie";
  const sort = SORTS[q.get("sort")] ? q.get("sort") : "popular";
  const genre = q.get("genre") || "";
  const year = /^\d{4}$/.test(q.get("year") || "") ? q.get("year") : "";
  view.innerHTML = skeleton();
  const list = await genres(type);
  if (stale(id)) return;

  const link = (patch) => {
    const p = new URLSearchParams({ type, sort, genre, year, ...patch });
    for (const [k, v] of [...p]) if (!v) p.delete(k);
    return `#/browse?${p}`;
  };
  const thisYear = new Date().getFullYear();
  const years = Array.from({ length: thisYear + 2 - 1950 }, (_, i) => thisYear + 1 - i);

  view.innerHTML = html`
    <div class="page-enter">
      <div class="page-head"><h1>Browse</h1><p>Explore all of TMDB by type, genre and year.</p></div>
      <section class="section filters">
        <div class="seg" role="group" aria-label="Type">
          <a href="${link({ type: "movie", genre: "" })}" aria-pressed="${type === "movie"}">🎬 Movies</a>
          <a href="${link({ type: "tv", genre: "" })}" aria-pressed="${type === "tv"}">📺 Series</a>
        </div>
        <label><span class="sr-only">Sort by</span>
          <select class="select" data-browse="sort">${Object.entries(SORTS).map(([k, v]) => html`<option value="${k}" ${k === sort ? new Raw("selected") : ""}>${v}</option>`)}</select></label>
        <label><span class="sr-only">Year</span>
          <select class="select" data-browse="year"><option value="">Any year</option>${years.map((y) => html`<option value="${y}" ${String(y) === year ? new Raw("selected") : ""}>${y}</option>`)}</select></label>
      </section>
      <section class="section genre-chips" aria-label="Genres">
        <a class="pill" href="${link({ genre: "" })}" aria-pressed="${!genre}">All</a>
        ${list.map((g) => html`<a class="pill" href="${link({ genre: String(g.id) })}" aria-pressed="${String(g.id) === genre}">${g.name}</a>`)}
      </section>
      <section class="section">
        <div class="grid" id="browse-grid"></div>
        <div class="load-more"><button class="btn btn-soft" type="button" id="more-btn">Load more ✨</button></div>
      </section>
      ${tmdbNote()}
    </div>`;

  const dateKey = type === "movie" ? "primary_release_date" : "first_air_date";
  const params = {
    include_adult: "false",
    sort_by: { popular: "popularity.desc", top: "vote_average.desc", new: `${dateKey}.desc`, votes: "vote_count.desc" }[sort],
    "vote_count.gte": { popular: "0", top: "300", new: "5", votes: "0" }[sort],
  };
  if (sort === "new") params[`${dateKey}.lte`] = new Date().toISOString().slice(0, 10);
  if (genre) params.with_genres = genre;
  if (year) params[type === "movie" ? "primary_release_year" : "first_air_date_year"] = year;

  const grid = document.getElementById("browse-grid");
  const more = document.getElementById("more-btn");
  let page = 0, total = 1;
  pager(more, async () => {
    if (page >= total || more.disabled) return;
    more.disabled = true;
    more.textContent = "Loading…";
    try {
      const r = await tmdb(`/discover/${type}`, { ...params, page: String(page + 1) });
      if (stale(id)) return;
      page = r.page;
      total = Math.min(r.total_pages, 500);
      grid.insertAdjacentHTML("beforeend", html`${r.results.map((x) => card({ ...x, media_type: type }))}`.s);
      if (page === 1 && !r.results.length) grid.outerHTML = html`<div class="empty">${mascot()}<h2>Nothing here yet</h2><p>Try another genre or year ♡</p></div>`.s;
    } catch {
      toast("Couldn't load more, try again");
    }
    more.disabled = false;
    more.textContent = "Load more ✨";
    more.hidden = page >= total;
  });
}

// ── People ──────────────────────────────────────────────────────────────
async function personView(idStr) {
  const id = fresh();
  view.innerHTML = skeleton();
  const p = await tmdb(`/person/${idStr}`, { append_to_response: "combined_credits" });
  if (stale(id)) return;
  document.title = `${p.name} · Chans TV`;
  const all = [...(p.combined_credits?.cast || []), ...(p.combined_credits?.crew || [])]
    .filter((c) => c.media_type === "movie" || c.media_type === "tv");
  const uniq = [...new Map(all.map((c) => [c.media_type + c.id, c])).values()];
  const known = [...uniq].sort((a, b) => (b.vote_count || 0) - (a.vote_count || 0)).slice(0, 20);
  const dated = uniq
    .filter((c) => c.release_date || c.first_air_date)
    .sort((a, b) => (b.release_date || b.first_air_date).localeCompare(a.release_date || a.first_air_date));

  view.innerHTML = html`
    <div class="page-enter">
      <section class="section person-hero">
        <div class="detail-poster">${p.profile_path ? html`<img src="${img(p.profile_path, "h632")}" alt="${p.name}" />` : mascot()}</div>
        <div>
          <div class="kicker">${p.known_for_department || "Person"}</div>
          <h1 class="big-title">${p.name}</h1>
          <div class="meta">
            ${p.birthday && html`<span>🎂 ${fmtDate(p.birthday)}</span>`}
            ${p.deathday && html`<span>🕊️ ${fmtDate(p.deathday)}</span>`}
            ${p.place_of_birth && html`<span>📍 ${p.place_of_birth}</span>`}
            <span class="chip">${uniq.length} titles</span>
          </div>
          <p class="overview" id="bio">${p.biography || "No biography on TMDB yet."}</p>
          ${readMore("bio", p.biography)}
        </div>
      </section>
      ${row("Known for", known)}
      ${dated.length > 0 && html`
        <section class="section">
          <h2 class="section-title">All credits</h2>
          <div class="grid">${dated.slice(0, 80).map(card)}</div>
        </section>`}
      ${tmdbNote()}
    </div>`;
}

// ── Full search page ────────────────────────────────────────────────────
async function searchView(q) {
  const id = fresh();
  const query = (q.get("q") || "").trim();
  view.innerHTML = html`
    <div class="page-enter">
      <div class="page-head">
        <h1>Search</h1>
        <form class="search-page" id="search-page-form" role="search">
          <label class="sr-only" for="sp-input">Search movies, series and people</label>
          <input class="input" id="sp-input" name="q" value="${query}" placeholder="Search movies, series & people…" autocomplete="off" />
          <button class="btn btn-primary" type="submit">${icon("i-search")} Search</button>
        </form>
      </div>
      <div id="sp-people"></div>
      <section class="section">
        <div class="grid" id="sp-grid"></div>
        <div class="load-more"><button class="btn btn-soft" type="button" id="more-btn">Load more ✨</button></div>
      </section>
    </div>`;
  document.getElementById("search-page-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const v = document.getElementById("sp-input").value.trim();
    if (v) location.hash = `#/search?q=${encodeURIComponent(v)}`;
  });
  const more = document.getElementById("more-btn");
  if (!query) { more.hidden = true; document.getElementById("sp-input").focus(); return; }

  const grid = document.getElementById("sp-grid");
  let page = 0, total = 1, found = 0;
  pager(more, async () => {
    if (page >= total || more.disabled) return;
    more.disabled = true;
    try {
      const r = await tmdb("/search/multi", { query, include_adult: "false", page: String(page + 1) });
      if (stale(id)) return;
      page = r.page;
      total = Math.min(r.total_pages, 500);
      const people = r.results.filter((x) => x.media_type === "person");
      const titles = r.results.filter((x) => x.media_type === "movie" || x.media_type === "tv");
      found += titles.length + people.length;
      if (page === 1 && people.length) {
        document.getElementById("sp-people").innerHTML = html`
          <section class="section"><h2 class="section-title">People</h2><div class="row cast">${people.map(personCard)}</div></section>`.s;
      }
      grid.insertAdjacentHTML("beforeend", html`${titles.map(card)}`.s);
      if (page >= total && !found) grid.outerHTML = html`<div class="empty">${mascot()}<h2>No results for “${query}”</h2><p>Check the spelling or try a shorter title 🥺</p></div>`.s;
    } catch {
      toast("Search isn't working right now");
    }
    more.disabled = false;
    more.hidden = page >= total;
  });
}

function whereToWatch(d) {
  const all = d["watch/providers"]?.results || {};
  const r = region();
  const here = all[r];
  const regions = Object.keys(all).sort();
  if (!regions.includes(r)) regions.unshift(r);
  const groups = [
    ["Stream", here?.flatrate],
    ["Free", [...(here?.free || []), ...(here?.ads || [])]],
    ["Rent", here?.rent],
    ["Buy", here?.buy],
  ].filter(([, list]) => list && list.length);

  return html`
    <div class="panel">
      <div class="where-head">
        <h3>📺 Where to watch</h3>
        <label>
          <span class="sr-only">Country</span>
          <select class="select" data-region>${regions.map((c) => html`<option value="${c}" ${c === r ? new Raw("selected") : ""}>${regionName(c)}</option>`)}</select>
        </label>
      </div>
      ${groups.length
        ? groups.map(([label, list]) => html`
            <div class="where-group"><h4>${label}</h4>
              <div class="providers">${dedupe(list).map((p) => html`
                <a class="provider" href="${here.link}" target="_blank" rel="noopener">
                  <img src="${img(p.logo_path, "w92")}" alt="" loading="lazy" />${p.provider_name}
                </a>`)}</div>
            </div>`)
        : html`<p class="card-sub">Not available to stream legally in ${regionName(r)} right now. Try another country or check back later ♡</p>`}
      <p class="small-note">Availability data from <a href="https://www.justwatch.com" target="_blank" rel="noopener">JustWatch</a> via TMDB. Links open the title's TMDB watch page.</p>
    </div>`;
}

const dedupe = (list) => [...new Map(list.map((p) => [p.provider_id, p])).values()];
const regionNames = (() => { try { return new Intl.DisplayNames([navigator.language || "en"], { type: "region" }); } catch { return null; } })();
const regionName = (c) => { try { return regionNames?.of(c) || c; } catch { return c; } };

async function loadSeason(show, num) {
  const box = document.getElementById("episodes");
  if (!box) return;
  const id = renderId;
  box.innerHTML = html`${Array.from({ length: 4 }, () => html`<div class="skel" style="height:96px"></div>`)}`;
  document.querySelectorAll("[data-season]").forEach((b) => b.setAttribute("aria-pressed", String(+b.dataset.season === num)));
  try {
    const s = await tmdb(`/tv/${show.id}/season/${num}`);
    if (stale(id)) return;
    box.innerHTML = html`${(s.episodes || []).map((ep) => {
      const k = `tv_${show.id}_s${num}e${ep.episode_number}`;
      const seen = !!lists.seen[k];
      return html`
        <div class="episode ${seen ? "is-seen" : ""}">
          <div class="ep-thumb">${ep.still_path ? html`<img src="${img(ep.still_path, "w300")}" alt="" loading="lazy" />` : ""}</div>
          <div class="ep-body">
            <div class="ep-num">S${num} · E${ep.episode_number}${ep.runtime ? ` · ${ep.runtime}m` : ""}</div>
            <div class="ep-name">${ep.name}</div>
            <div class="ep-desc">${ep.overview}</div>
          </div>
          <button class="ep-toggle" type="button" data-ep="${k}" aria-pressed="${seen}" aria-label="Mark episode ${ep.episode_number} watched">${icon("i-check")}</button>
        </div>`;
    })}`;
  } catch {
    box.innerHTML = html`<p class="card-sub">Couldn't load this season. Try again in a moment.</p>`;
  }
}

function libraryView() {
  fresh();
  const watch = Object.values(lists.watch).sort((a, b) => b.added - a.added);
  const seen = Object.values(lists.seen).filter((s) => s.id).sort((a, b) => b.at - a.at);
  view.innerHTML = html`
    <div class="page-enter">
      <div class="page-head"><h1>My List ♡</h1><p>Everything you saved and watched, kept in this browser.</p></div>
      ${watch.length
        ? html`<section class="section"><h2 class="section-title">Saved</h2><div class="grid">${watch.map(card)}</div></section>`
        : html`<div class="empty">${mascot()}<h2>Your list is empty</h2><p>Tap "♡ My List" on any movie or series to keep it here.</p><a class="btn btn-primary" href="#/">Find something cute</a></div>`}
      ${seen.length > 0 && html`<section class="section"><h2 class="section-title">Watched</h2><div class="grid">${seen.map(card)}</div></section>`}
    </div>`;
}

// ── Calendar: next episodes and releases for everything in My List ──────
async function calendarView() {
  const id = fresh();
  view.innerHTML = skeleton().s;
  const today = new Date().toISOString().slice(0, 10);
  const saved = Object.values(lists.watch);
  const shows = await Promise.all(saved.filter((s) => s.media_type === "tv").map((s) => safe(tmdb(`/tv/${s.id}`, { language: lang() }))));
  if (stale(id)) return;
  const events = [];
  for (const sh of shows) {
    const ep = sh.next_episode_to_air;
    if (ep?.air_date) events.push({ date: ep.air_date, it: { ...sh, media_type: "tv" }, what: `S${ep.season_number} · E${ep.episode_number}${ep.name ? ` · ${ep.name}` : ""}` });
  }
  for (const mv of saved.filter((s) => s.media_type === "movie" && s.release_date >= today))
    events.push({ date: mv.release_date, it: mv, what: "Movie release" });
  events.sort((a, b) => a.date.localeCompare(b.date));
  const days = Map.groupBy ? Map.groupBy(events, (e) => e.date) : events.reduce((m, e) => m.set(e.date, [...(m.get(e.date) || []), e]), new Map());
  view.innerHTML = html`
    <div class="page-enter">
      <div class="page-head"><h1>Calendar 📅</h1><p>What's coming next for the series and movies in My List.</p></div>
      ${events.length
        ? [...days].map(([date, list]) => html`
          <section class="section cal-day"><h2 class="section-title">${date === today ? "Today" : fmtDate(date)}</h2>
            <div class="cal-list">${list.map((e) => html`
              <a class="cal-item" href="#/${e.it.media_type}/${e.it.id}">
                ${e.it.poster_path ? html`<img src="${img(e.it.poster_path, "w92")}" alt="" loading="lazy" />` : mascot()}
                <span><b>${titleOf(e.it)}</b><small>${e.what}</small></span>
              </a>`)}</div></section>`)
        : html`<div class="empty">${mascot()}<h2>Nothing scheduled yet</h2><p>Add series that are still airing, or movies that aren't out yet, to My List and their dates show up here.</p><a class="btn btn-primary" href="#/browse">Browse titles</a></div>`}
    </div>`;
}

const LANGS = [
  ["en-US", "English"], ["he-IL", "עברית"], ["ar-SA", "العربية"], ["es-ES", "Español"], ["fr-FR", "Français"],
  ["de-DE", "Deutsch"], ["it-IT", "Italiano"], ["pt-BR", "Português"], ["ru-RU", "Русский"], ["tr-TR", "Türkçe"],
  ["nl-NL", "Nederlands"], ["pl-PL", "Polski"], ["hi-IN", "हिन्दी"], ["ja-JP", "日本語"], ["ko-KR", "한국어"], ["zh-CN", "中文"],
];

function settingsView() {
  fresh();
  const theme = document.documentElement.dataset.theme;
  view.innerHTML = html`
    <div class="page-enter">
      <div class="page-head"><h1>Settings</h1><p>Make Chans TV just right for you.</p></div>
      <section class="section">
        <div class="settings">
          <div class="panel setting">
            <div><h3>Theme</h3><p>Pastel pink by day, cozy pink by night.</p></div>
            <div class="seg" role="group" aria-label="Theme">
              <button type="button" data-theme-set="kawaii" aria-pressed="${theme === "kawaii"}">🌸 Kawaii</button>
              <button type="button" data-theme-set="midnight" aria-pressed="${theme === "midnight"}">🌙 Midnight</button>
            </div>
          </div>
          <div class="panel setting">
            <div><h3>Hover trailers</h3><p>Play a muted trailer when you rest the mouse on a poster.</p></div>
            <div class="seg" role="group" aria-label="Hover trailers">
              <button type="button" data-hover-set="on" aria-pressed="${store.get("hoverTrailers") !== false}">On</button>
              <button type="button" data-hover-set="off" aria-pressed="${store.get("hoverTrailers") === false}">Off</button>
            </div>
          </div>
          <div class="panel setting">
            <div><h3>Language</h3><p>Titles and descriptions from TMDB, when translated.</p></div>
            <select class="select" data-lang aria-label="Language">${LANGS.map(([code, name]) => html`<option value="${code}" ${code === lang() ? new Raw("selected") : ""}>${name}</option>`)}</select>
          </div>
          <div class="panel setting">
            <div><h3>Country</h3><p>Used for "Where to watch". Currently ${regionName(region())}.</p></div>
            <select class="select" data-region id="region-select"><option>${regionName(region())}</option></select>
          </div>
          ${!TMDB_KEY && html`
            <div class="panel setting">
              <div><h3>TMDB key</h3><p>Saved only in this browser.</p></div>
              <button class="btn btn-soft" type="button" data-action="change-key">Change key</button>
            </div>`}
          <div class="panel setting">
            <div><h3>Clear my data</h3><p>Removes My List and watched marks from this browser.</p></div>
            <button class="btn btn-soft" type="button" data-action="clear">Clear</button>
          </div>
        </div>
      </section>
      ${tmdbNote()}
    </div>`;
  fillRegions();
}

async function fillRegions() {
  const sel = document.getElementById("region-select");
  try {
    const data = await tmdb("/watch/providers/regions");
    const r = region();
    const list = data.results.map((x) => x.iso_3166_1).sort((a, b) => regionName(a).localeCompare(regionName(b)));
    sel.innerHTML = html`${list.map((c) => html`<option value="${c}" ${c === r ? new Raw("selected") : ""}>${regionName(c)}</option>`)}`;
  } catch {}
}

const tmdbNote = () => html`
  <p class="footer-note">Chans TV uses the <a href="https://www.themoviedb.org" target="_blank" rel="noopener">TMDB</a> API but is not endorsed or certified by TMDB.
  Trailers play from YouTube. <a href="about.html">About Chans TV</a></p>`;

// ── Search modal ────────────────────────────────────────────────────────
function openSearch() {
  if (document.getElementById("search-input")) return;
  const last = document.activeElement;
  modalRoot.innerHTML = html`
    <div class="overlay" data-close>
      <div class="sheet" role="dialog" aria-modal="true" aria-label="Search">
        <div class="search-bar">${icon("i-search")}
          <label class="sr-only" for="search-input">Search movies and series</label>
          <input id="search-input" type="search" autocomplete="off" placeholder="Search movies & series…" role="combobox" aria-expanded="true" aria-controls="search-results" />
          <button class="icon-btn" type="button" data-close aria-label="Close search">${icon("i-x")}</button>
        </div>
        <div class="results" id="search-results" role="listbox"><p class="hint">Type a title ✨ · Esc to close</p></div>
      </div>
    </div>`;
  const input = document.getElementById("search-input");
  const out = document.getElementById("search-results");
  input.focus();
  let timer, q = "", sel = -1;
  const items = () => [...out.querySelectorAll(".result")];
  const mark = () => items().forEach((el, i) => el.setAttribute("aria-selected", String(i === sel)));

  input.addEventListener("input", () => {
    clearTimeout(timer);
    q = input.value.trim();
    if (!q) { out.innerHTML = html`<p class="hint">Type a title ✨ · Esc to close</p>`; return; }
    timer = setTimeout(async () => {
      const mine = q;
      try {
        const data = await tmdb("/search/multi", { query: mine, include_adult: "false" });
        if (mine !== q) return;
        const res = data.results.filter((r) => r.media_type !== "person" || r.profile_path).slice(0, 12);
        sel = -1;
        out.innerHTML = res.length
          ? html`${res.map((r) => html`
              <a class="result" role="option" href="#/${r.media_type}/${r.id}" data-close-after>
                ${r.poster_path || r.profile_path ? html`<img src="${img(r.poster_path || r.profile_path, "w92")}" alt="" />` : html`<span class="ph"></span>`}
                <div><b>${titleOf(r)}</b><span>${r.media_type === "person" ? r.known_for_department || "" : html`${yearOf(r)}${rating(r) ? ` · ★ ${rating(r)}` : ""}`}</span></div>
                <span class="badge">${{ tv: "Series", movie: "Movie", person: "Person" }[r.media_type]}</span>
              </a>`)}
              <a class="result see-all" href="#/search?q=${encodeURIComponent(mine)}" data-close-after>See all results for “${mine}” →</a>`
          : html`<p class="hint">No results for "${mine}" 🥺</p>`;
      } catch {
        out.innerHTML = html`<p class="hint">Search isn't working right now. Try again soon.</p>`;
      }
    }, 280);
  });

  input.addEventListener("keydown", (e) => {
    const list = items();
    if (e.key === "ArrowDown" && list.length) { sel = (sel + 1) % list.length; mark(); e.preventDefault(); }
    else if (e.key === "ArrowUp" && list.length) { sel = (sel - 1 + list.length) % list.length; mark(); e.preventDefault(); }
    else if (e.key === "Enter") {
      const t = sel >= 0 ? list[sel] : null;
      if (t) location.hash = t.getAttribute("href");
      else if (input.value.trim()) location.hash = `#/search?q=${encodeURIComponent(input.value.trim())}`;
      closeModal();
    }
  });
  modalRoot.dataset.return = "";
  modalRoot._return = last;
}

function openTrailer(key) {
  modalRoot._return = document.activeElement;
  modalRoot.innerHTML = html`
    <div class="overlay center" data-close role="dialog" aria-modal="true" aria-label="Trailer">
      <button class="icon-btn modal-close" type="button" data-close aria-label="Close trailer">${icon("i-x")}</button>
      <div class="video"><iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(key)}?autoplay=1&rel=0" title="Trailer" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe></div>
    </div>`;
  modalRoot.querySelector(".modal-close").focus();
}

function closeModal() {
  if (!modalRoot.innerHTML) return;
  modalRoot.innerHTML = "";
  modalRoot._return?.focus?.();
}

// ── Router ──────────────────────────────────────────────────────────────
async function route() {
  closeModal();
  if (!tmdbKey()) return setupView();
  document.body.classList.remove("no-rail");
  document.title = "Chans TV";
  const [path = "/", qs = ""] = (location.hash.replace(/^#/, "") || "/").split("?");
  const q = new URLSearchParams(qs);
  const m = path.match(/^\/(movie|tv)\/(\d+)$/);
  const person = path.match(/^\/person\/(\d+)$/);
  const nav = m || person ? "" : path.split("/")[1] || "home";
  document.querySelectorAll("[data-nav]").forEach((a) => {
    const on = a.dataset.nav === nav;
    a.classList.toggle("active", on);
    if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  });
  window.scrollTo({ top: 0 });
  try {
    if (m) await detailView(m[1], m[2]);
    else if (person) await personView(person[1]);
    else if (path === "/browse") await browseView(q);
    else if (path === "/search") await searchView(q);
    else if (path === "/library") libraryView();
    else if (path === "/calendar") await calendarView();
    else if (path === "/settings") settingsView();
    else await homeView();
  } catch (err) {
    errorView(err);
  }
}

// ── Events (delegated) ──────────────────────────────────────────────────
document.addEventListener("click", (e) => {
  const t = e.target.closest("button, a, .overlay");
  if (!t) return;
  const d = t.dataset;

  if (d.action === "search") return openSearch();
  if (d.action === "reload") return route();
  if (d.action === "change-key") { store.set("key", null); return setupView(); }
  if (d.action === "clear") {
    if (!confirm("Remove My List and watched marks from this browser?")) return;
    lists.watch = {}; lists.seen = {};
    store.set("watchlist", {}); store.set("seen", {});
    return toast("All cleared ✨");
  }
  if ("close" in d && (t === e.target || t.tagName === "BUTTON")) return closeModal();
  if ("closeAfter" in d) return closeModal();
  if (d.trailer) return openTrailer(d.trailer);
  if (d.expand) {
    const el = document.getElementById(d.expand);
    const open = el?.classList.toggle("full");
    t.textContent = open ? "Show less" : "Read more";
    return;
  }
  if (d.jump) { e.preventDefault(); return document.getElementById(d.jump)?.scrollIntoView({ behavior: "smooth" }); }
  if (d.hoverSet) {
    store.set("hoverTrailers", d.hoverSet === "on");
    return document.querySelectorAll("[data-hover-set]").forEach((b) => b.setAttribute("aria-pressed", String(b === t)));
  }
  if (d.themeSet) {
    document.documentElement.dataset.theme = d.themeSet;
    store.set("theme", d.themeSet);
    document.querySelectorAll("[data-theme-set]").forEach((b) => b.setAttribute("aria-pressed", String(b === t)));
    return;
  }
  if (d.watch) {
    const [type, id] = d.watch.split(":");
    const it = heroItems.get(d.watch);
    if (!it) return;
    const on = toggleWatchlist(it, type);
    t.classList.toggle("on", on);
    if (t.textContent.includes("My List")) t.textContent = on ? "♥ In My List" : "♡ My List";
    return;
  }
  if (d.seen) {
    const [type, id] = d.seen.split("_");
    const it = heroItems.get(`${type}:${id}`);
    const on = toggleSeen(d.seen, it && slim(it, type));
    t.classList.toggle("on", on);
    t.textContent = on ? "✓ Watched" : "Mark watched";
    return toast(on ? "Marked as watched ✓" : "Unmarked");
  }
  if (d.ep) {
    const on = toggleSeen(d.ep);
    t.setAttribute("aria-pressed", String(on));
    t.closest(".episode")?.classList.toggle("is-seen", on);
    return;
  }
  if (d.season) {
    const m = location.hash.match(/\/tv\/(\d+)/);
    if (m) loadSeason({ id: m[1] }, +d.season);
    return;
  }
  if (d.scroll) {
    const r = t.parentElement.querySelector(".row");
    return r.scrollBy({ left: +d.scroll * r.clientWidth * 0.8, behavior: "smooth" });
  }
  if (d.flowStep) return stepFlow(t.closest("[data-flow]"), +d.flowStep);
  if (d.flowDot) {
    const flow = t.closest(".section").querySelector("[data-flow]");
    return stepFlow(flow, 0, +d.flowDot);
  }
  // side items of the coverflow: bring to centre instead of navigating
  const flowItem = t.closest(".flow-item");
  if (flowItem && !flowItem.classList.contains("center")) {
    e.preventDefault();
    stepFlow(flowItem.closest("[data-flow]"), 0, +flowItem.dataset.i);
  }
});

document.addEventListener("change", (e) => {
  if (e.target.matches("[data-lang]")) {
    store.set("lang", e.target.value);
    cache.clear();
    for (const k in genreCache) delete genreCache[k];
    return toast("Language updated ✨");
  }
  if (e.target.dataset.browse) {
    const [p, qs] = location.hash.slice(1).split("?");
    const q = new URLSearchParams(qs);
    if (e.target.value) q.set(e.target.dataset.browse, e.target.value);
    else q.delete(e.target.dataset.browse);
    location.hash = `${p}?${q}`;
    return;
  }
  if (e.target.matches("[data-region]")) {
    store.set("region", e.target.value);
    toast(`Country set to ${regionName(e.target.value)}`);
    const m = location.hash.match(/^#\/(movie|tv)\/(\d+)$/);
    if (m) {
      const d = heroItems.get(`${m[1]}:${m[2]}`);
      if (d) document.getElementById("where").innerHTML = whereToWatch(d);
    }
  }
});

document.addEventListener("keydown", (e) => {
  const typing = !!e.target.matches?.("input, textarea, select");
  if (e.key === "Escape") return closeModal();
  if (e.key === "/" && !typing) { e.preventDefault(); openSearch(); }
  const flow = e.target.closest?.("[data-flow]");
  if (flow && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
    stepFlow(flow, e.key === "ArrowLeft" ? -1 : 1);
    flow.querySelector(".flow-item.center")?.focus();
    e.preventDefault();
  }
});

// keep focus inside an open dialog
document.addEventListener("focusin", (e) => {
  const dlg = modalRoot.querySelector("[aria-modal]");
  if (dlg && !modalRoot.contains(e.target)) dlg.querySelector("input, button")?.focus();
});

// ── 3D tilt + parallax (one delegated listener) ─────────────────────────
const still = matchMedia("(prefers-reduced-motion: reduce)");
let tiltEl = null, frame = 0, lastEv = null;
const clearTilt = (el) => ["--rx", "--ry", "--mx", "--my", "--px", "--py"].forEach((v) => el.style.removeProperty(v));
window.addEventListener("pointermove", (e) => {
  if (e.pointerType !== "mouse" || still.matches) return;
  lastEv = e;
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    const el = lastEv.target.closest?.("[data-tilt], [data-parallax]");
    if (tiltEl && tiltEl !== el) clearTilt(tiltEl);
    tiltEl = el;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const x = Math.min(Math.max((lastEv.clientX - r.left) / r.width, 0), 1);
    const y = Math.min(Math.max((lastEv.clientY - r.top) / r.height, 0), 1);
    const max = el.hasAttribute("data-parallax") ? 0 : 12;
    el.style.setProperty("--rx", `${((0.5 - y) * max).toFixed(2)}deg`);
    el.style.setProperty("--ry", `${((x - 0.5) * max).toFixed(2)}deg`);
    el.style.setProperty("--mx", `${(x * 100).toFixed(1)}%`);
    el.style.setProperty("--my", `${(y * 100).toFixed(1)}%`);
    el.style.setProperty("--px", (x - 0.5).toFixed(3));
    el.style.setProperty("--py", (y - 0.5).toFixed(3));
  });
}, { passive: true });

// ── Hover a card and its trailer plays (muted), like a streaming app ─────
const hoverOk = matchMedia("(hover: hover) and (pointer: fine)");
const trailerCache = new Map();
let hoverTimer, hoverCard;
const stopPreview = () => { clearTimeout(hoverTimer); hoverCard?.querySelector(".preview")?.remove(); hoverCard = null; };
document.addEventListener("pointerover", (e) => {
  const c = e.target.closest?.("a.card");
  if (c === hoverCard) return;
  stopPreview();
  if (!c || !hoverOk.matches || still.matches || store.get("hoverTrailers") === false) return;
  const [, type, id] = c.getAttribute("href").match(/^#\/(movie|tv)\/(\d+)$/) || [];
  if (!id) return;
  hoverCard = c;
  hoverTimer = setTimeout(async () => {
    const k = `${type}/${id}`;
    if (!trailerCache.has(k)) {
      const v = await safe(tmdb(`/${k}/videos`));
      const yt = (v.results || []).filter((x) => x.site === "YouTube");
      trailerCache.set(k, (yt.find((x) => x.type === "Trailer") || yt[0])?.key || "");
    }
    const key = trailerCache.get(k);
    if (!key || hoverCard !== c) return;
    c.querySelector(".poster").insertAdjacentHTML("beforeend", html`<div class="preview" aria-hidden="true"><iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(key)}?autoplay=1&mute=1&controls=0&rel=0&playsinline=1&loop=1&playlist=${encodeURIComponent(key)}" tabindex="-1" title="" allow="autoplay; encrypted-media"></iframe></div>`.s);
  }, 800);
});
window.addEventListener("hashchange", stopPreview);

window.addEventListener("resize", () => document.querySelectorAll("[data-flow]").forEach(layoutFlow));

// ── Boot ────────────────────────────────────────────────────────────────
document.documentElement.dataset.theme = store.get("theme") || "kawaii";
document.body.insertAdjacentHTML("beforeend", '<div class="sparkles" aria-hidden="true">✦  ✧    ✦</div>');
window.addEventListener("hashchange", route);
route();

// Self-check for the escaping helper (runs once, cheap).
console.assert(
  html`<b>${"<img onerror=x>"}</b>`.s === "<b>&lt;img onerror=x&gt;</b>",
  "html`` must escape interpolated text",
);
