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

const lang = navigator.language || "en-US";
const guessRegion = () => (lang.split("-")[1] || "US").toUpperCase();
const region = () => store.get("region") || guessRegion();
const tmdbKey = () => (TMDB_KEY || store.get("key") || "").trim();

// ── TMDB client ─────────────────────────────────────────────────────────
const isV3 = (k) => /^[0-9a-f]{32}$/i.test(k);
const cache = new Map();

async function tmdb(path, params = {}, key = tmdbKey()) {
  const url = new URL(API + path);
  url.searchParams.set("language", lang);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const headers = {};
  if (isV3(key)) url.searchParams.set("api_key", key);
  else headers.Authorization = `Bearer ${key}`;

  const id = url.toString() + "|" + key;
  if (cache.has(id)) return cache.get(id);
  const req = fetch(url, { headers }).then(async (res) => {
    if (res.status === 401) throw Object.assign(new Error("bad key"), { code: 401 });
    if (!res.ok) throw new Error(`TMDB ${res.status}`);
    return res.json();
  });
  cache.set(id, req);
  req.catch(() => cache.delete(id));
  return req;
}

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
  const [movies, shows, topM, topT] = await Promise.all([
    tmdb("/trending/movie/week"),
    tmdb("/trending/tv/week"),
    tmdb("/movie/top_rated"),
    tmdb("/tv/top_rated"),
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
      ${coverflow("Trending series", tag(shows, "tv"))}
      ${row("Top rated movies", tag(topM, "movie"))}
      ${row("Top rated series", tag(topT, "tv"))}
      ${tmdbNote()}
    </div>`;
  heroItems.set(`movie:${hero?.id}`, hero);
  startFlows();
}

const heroItems = new Map();

async function detailView(type, idStr) {
  const id = fresh();
  view.innerHTML = skeleton();
  const d = await tmdb(`/${type}/${idStr}`, { append_to_response: "videos,credits,recommendations,watch/providers" });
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
              </div>
              <p class="overview" id="overview">${d.overview || "No description yet."}</p>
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
          <div class="row cast">${d.credits.cast.slice(0, 16).map((p) => html`
            <div class="person">
              <div class="face">${p.profile_path ? html`<img src="${img(p.profile_path, "w185")}" alt="" loading="lazy" />` : mascot()}</div>
              <b>${p.name}</b><span>${p.character}</span>
            </div>`)}</div>
        </section>`}

      ${row("You might also love", (d.recommendations?.results || []).map((r) => ({ ...r, media_type: r.media_type || type })))}
      ${tmdbNote()}
    </div>`;

  if (type === "tv" && seasons.length) loadSeason(d, seasons[seasons.length - 1].season_number);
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
const regionNames = (() => { try { return new Intl.DisplayNames([lang], { type: "region" }); } catch { return null; } })();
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
        const res = data.results.filter((r) => r.media_type === "movie" || r.media_type === "tv").slice(0, 12);
        sel = -1;
        out.innerHTML = res.length
          ? html`${res.map((r) => html`
              <a class="result" role="option" href="#/${r.media_type}/${r.id}" data-close-after>
                ${r.poster_path ? html`<img src="${img(r.poster_path, "w92")}" alt="" />` : html`<span class="ph"></span>`}
                <div><b>${titleOf(r)}</b><span>${yearOf(r)}${rating(r) ? ` · ★ ${rating(r)}` : ""}</span></div>
                <span class="badge">${r.media_type === "tv" ? "Series" : "Movie"}</span>
              </a>`)}`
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
    else if (e.key === "Enter") { const t = list[Math.max(sel, 0)]; if (t) { location.hash = t.getAttribute("href"); closeModal(); } }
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
  const path = location.hash.replace(/^#/, "") || "/";
  const m = path.match(/^\/(movie|tv)\/(\d+)$/);
  const nav = m ? "" : path.split("/")[1] || "home";
  document.querySelectorAll("[data-nav]").forEach((a) => {
    const on = a.dataset.nav === nav;
    a.classList.toggle("active", on);
    if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  });
  window.scrollTo({ top: 0 });
  try {
    if (m) await detailView(m[1], m[2]);
    else if (path === "/library") libraryView();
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
  if (d.jump) { e.preventDefault(); return document.getElementById(d.jump)?.scrollIntoView({ behavior: "smooth" }); }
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
