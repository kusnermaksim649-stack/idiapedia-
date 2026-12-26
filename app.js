import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";
import {
  getDatabase,
  ref,
  get,
  set,
  update,
  remove
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-database.js";

const firebaseConfig = {
  apiKey: "AIzaSyBLrqYIjL1PZ7SH0tfWYadNZEOVfGaMB10",
  authDomain: "idiapedia.firebaseapp.com",
  databaseURL: "https://idiapedia-default-rtdb.firebaseio.com",
  projectId: "idiapedia",
  storageBucket: "idiapedia.firebasestorage.app",
  messagingSenderId: "229912661080",
  appId: "1:229912661080:web:0e31c0c495550d4b5a4e2d",
  measurementId: "G-3WYLCG330J"
};

const app = initializeApp(firebaseConfig);
const db = getDatabase(app);

let articles = {};
let trash = {};
let mediaCache = {};
let globalUpdate = null;
let currentId = "main";
let editingId = null;
let pendingHeroKey = null;
let mediaTarget = "article";

const SETTINGS_KEY = "idiapedia_settings_v1";
const settings = { theme: "light", compact: false, hideLegacyInfobox: false, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}") };

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const slug = (s) => s.toLowerCase().trim().replace(/[^a-z0-9а-яё_-]+/g, "-").replace(/^-+|-+$/g, "");

function toast(msg) {
  const el = $("toast");
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(toast.t);
  toast.t = setTimeout(() => el.classList.add("hidden"), 2500);
}

function applySettings() {
  document.body.dataset.theme = settings.theme;
  document.body.classList.toggle("compact", !!settings.compact);
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

// Грузим 1 фото по ключу (не тянем всю папку media)
async function getPhoto(key) {
  if (!key) return "";
  if (mediaCache[key]) return mediaCache[key];
  try {
    const snap = await get(ref(db, `media/${key}`));
    const url = snap.val()?.dataUrl || "";
    mediaCache[key] = url;
    return url;
  } catch {
    return "";
  }
}

// Сжатие фото в base64
function fileToBase64(file, maxW = 900, q = 0.72) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => {
      const img = new Image();
      img.onload = () => {
        const k = img.width > maxW ? maxW / img.width : 1;
        const c = document.createElement("canvas");
        c.width = Math.round(img.width * k);
        c.height = Math.round(img.height * k);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        res(c.toDataURL("image/jpeg", q));
      };
      img.onerror = rej;
      img.src = r.result;
    };
    r.onerror = rej;
    r.readAsDataURL(file);
  });
}

async function uploadPhoto(file) {
  const dataUrl = await fileToBase64(file);
  const key = "img_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);
  await set(ref(db, `media/${key}`), { dataUrl, createdAt: Date.now() });
  mediaCache[key] = dataUrl;
  return key;
}

function inlineFormat(raw) {
  let s = esc(raw)
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, t, u) => `<a class="tg-link" href="${esc(u)}" target="_blank" rel="noopener">${t} ↗</a>`)
    .replace(/\[\[([^\]]+)\]\]/g, (_, t) => {
      const clean = t.trim();
      const found = Object.entries(articles).find(([id, a]) => id.toLowerCase() === clean.toLowerCase() || (a.title || "").toLowerCase() === clean.toLowerCase());
      return found ? `<a href="#${encodeURIComponent(found[0])}">${clean}</a>` : `<a href="#${encodeURIComponent(slug(clean))}" class="missing-link">${clean}</a>`;
    })
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/__([^_]+)__/g, "<u>$1</u>")
    .replace(/~~([^~]+)~~/g, "<del>$1</del>")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/(^|[\s(])\*([^*]+)\*(?=[\s).,!?:;]|$)/g, "$1<em>$2</em>");
  return s;
}

async function renderContent(raw) {
  const lines = String(raw || "").split("\n");
  const keys = [...String(raw || "").matchAll(/\[(?:quote-)?img:([a-zA-Z0-9_-]+)\]/g)].map((m) => m[1]);
  await Promise.all([...new Set(keys)].map(getPhoto));

  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (/^\s*>\s?/.test(line)) {
      const qLines = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) qLines.push(lines[i++].replace(/^\s*>\s?/, ""));
      const imgs = qLines.map((l) => l.match(/^\[quote-img:([a-zA-Z0-9_-]+)\]$/)?.[1]).filter(Boolean);
      const txt = qLines.filter((l) => !/^\[quote-img:([a-zA-Z0-9_-]+)\]$/.test(l)).map(inlineFormat).join("<br>");
      const imgsHtml = imgs.map((k) => mediaCache[k] ? `<div class="wiki-quote-photo-frame"><img src="${esc(mediaCache[k])}" alt=""></div>` : "").join("");
      out.push(`<blockquote class="wiki-quote">${txt ? `<p class="wiki-quote-text">${txt}</p>` : ""}${imgsHtml}</blockquote>`);
      continue;
    }
    const im = line.trim().match(/^\[img:([a-zA-Z0-9_-]+)\]$/);
    if (im) {
      const u = mediaCache[im[1]];
      out.push(u ? `<img class="article-photo" src="${esc(u)}" alt="">` : `<small>Фото не найдено</small>`);
      i++; continue;
    }
    if (!line.trim()) { i++; continue; }
    if (line.startsWith("## ")) { out.push(`<h2>${inlineFormat(line.slice(3))}</h2>`); i++; continue; }
    const p = [];
    while (i < lines.length && lines[i].trim() && !/^\s*>\s?/.test(lines[i]) && !lines[i].startsWith("## ") && !/^\[img:[a-zA-Z0-9_-]+\]$/.test(lines[i].trim())) p.push(lines[i++]);
    out.push(`<p>${p.map(inlineFormat).join("<br>")}</p>`);
  }
  return out.join("");
}

function setView(name) {
  for (const [id, v] of [["article", "view-article"], ["editor", "view-editor"], ["recent", "view-recent"], ["trash", "view-trash"], ["settings", "view-settings"]]) {
    $(v).classList.toggle("hidden", id !== name);
  }
  $("sidebar").classList.remove("open");
}

function renderSidebar() {
  const list = Object.entries(articles).sort((a, b) => (a[1].title || a[0]).localeCompare(b[1].title || b[0], "ru"));
  $("article-count").textContent = list.length;
  $("article-list").innerHTML = list.map(([id, a]) => `<li><a href="#${encodeURIComponent(id)}">${esc(a.title || id)}</a></li>`).join("");
}

function renderGlobal(isMain) {
  const box = $("global-update-box");
  box.classList.toggle("hidden", !isMain);
  if (!isMain) return;
  $("global-update-text").textContent = globalUpdate?.text || "Пока обновлений нет.";
  $("global-update-date").textContent = globalUpdate?.updatedAt ? "Обновлено: " + new Date(globalUpdate.updatedAt).toLocaleString("ru-RU") : "";
}

async function renderArticle(id) {
  currentId = id;
  const isMain = id === "main";
  const art = articles[id];
  renderGlobal(isMain);

  const hero = $("hero-banner");
  const heroUrl = art?.heroMediaKey ? await getPhoto(art.heroMediaKey) : "";
  if (heroUrl) { hero.classList.add("has-bg"); hero.style.backgroundImage = `url("${heroUrl}")`; }
  else { hero.classList.remove("has-bg"); hero.style.backgroundImage = ""; }

  if (!art) {
    $("article-category").textContent = "";
    $("article-title").textContent = isMain ? "Идиапедия" : `Статья «${id}» не найдена`;
    $("article-meta").textContent = "";
    $("infobox").classList.add("hidden");
    $("article-content").innerHTML = `<p>Нажми <strong>«Редактировать»</strong> или <strong>«+ Статья»</strong>.</p>`;
    $("delete-btn").classList.add("hidden");
    setView("article");
    return;
  }

  $("article-category").textContent = art.category || "";
  $("article-title").textContent = art.title || id;
  $("article-meta").textContent = art.updatedAt ? "Изменено: " + new Date(art.updatedAt).toLocaleString("ru-RU") : "";

  const rows = (art.infobox || "").split("\n").map((l) => l.trim()).filter((l) => l.includes(":"));
  if (!settings.hideLegacyInfobox && rows.length) {
    $("infobox").innerHTML = `<div class="infobox-title">Данные</div><table>${rows.map((l) => {
      const i = l.indexOf(":");
      return `<tr><th>${esc(l.slice(0, i).trim())}</th><td>${esc(l.slice(i + 1).trim())}</td></tr>`;
    }).join("")}</table>`;
    $("infobox").classList.remove("hidden");
  } else $("infobox").classList.add("hidden");

  $("article-content").innerHTML = await renderContent(art.content || "");
  $("delete-btn").classList.toggle("hidden", isMain);
  setView("article");
}

function renderRecent() {
  const list = Object.entries(articles).sort((a, b) => (b[1].updatedAt || 0) - (a[1].updatedAt || 0));
  $("recent-list").innerHTML = list.length ? list.map(([id, a]) => `<li><a href="#${encodeURIComponent(id)}">${esc(a.title || id)}</a><span>${a.updatedAt ? new Date(a.updatedAt).toLocaleString("ru-RU") : ""}</span></li>`).join("") : "<li>Пусто</li>";
}

function renderTrash() {
  const list = Object.entries(trash).sort((a, b) => (b[1].deletedAt || 0) - (a[1].deletedAt || 0));
  $("trash-count").textContent = list.length;
  $("trash-list").innerHTML = list.length ? list.map(([id, a]) => `
    <li class="trash-item">
      <div class="trash-item-info"><strong>${esc(a.title || id)}</strong><span>ID: ${esc(id)}</span></div>
      <div class="trash-item-actions">
        <button class="secondary-btn" data-restore="${esc(id)}">Восстановить</button>
        <button class="danger-btn" data-purge="${esc(id)}">Удалить навсегда</button>
      </div>
    </li>`).join("") : "<li>Корзина пуста</li>";
}

function openEditor(id = null) {
  editingId = id;
  const art = id ? articles[id] : null;
  const isNew = !art;
  $("editor-heading").textContent = isNew ? "Новая статья" : `Редактирование: ${art.title}`;
  $("edit-id").value = id || "";
  $("edit-id").disabled = !isNew;
  $("delete-word-wrap").classList.toggle("hidden", !isNew);
  $("edit-delete-word").required = isNew;
  $("edit-delete-word").value = "";
  pendingHeroKey = art?.heroMediaKey || null;
  $("hero-status").textContent = pendingHeroKey ? "Фон задан" : "Фон не задан";
  $("edit-title").value = art?.title || "";
  $("edit-category").value = art?.category || "";
  $("edit-infobox").value = art?.infobox || "";
  $("edit-content").value = art?.content || "";
  setView("editor");
}

function wrap(before, after = "") {
  const ta = $("edit-content");
  const s = ta.selectionStart ?? ta.value.length;
  const e = ta.selectionEnd ?? ta.value.length;
  ta.value = ta.value.slice(0, s) + before + (ta.value.slice(s, e) || "текст") + after + ta.value.slice(e);
  ta.focus();
}

async function route() {
  const h = decodeURIComponent(location.hash.replace(/^#/, "")) || "main";
  if (h === "recent") { renderRecent(); setView("recent"); return; }
  if (h === "trash") { renderTrash(); setView("trash"); return; }
  if (h === "settings") {
    $("theme-select").value = settings.theme;
    $("compact-toggle").checked = !!settings.compact;
    $("hide-legacy-infobox-toggle").checked = !!settings.hideLegacyInfobox;
    setView("settings"); return;
  }
  await renderArticle(h);
}

async function loadAll() {
  try {
    const [a, t, g] = await Promise.all([
      get(ref(db, "articles")),
      get(ref(db, "trash")),
      get(ref(db, "globalUpdate"))
    ]);
    articles = a.val() || {};
    trash = t.val() || {};
    globalUpdate = g.val() || null;
    renderSidebar();
    renderTrash();
    await route();
  } catch (e) {
    console.error(e);
    $("article-title").textContent = "Ошибка базы";
    $("article-content").innerHTML = `<p>Проверь Rules в Firebase. <button id="retry-btn" class="secondary-btn">Повторить</button></p>`;
    $("retry-btn")?.addEventListener("click", loadAll);
    setView("article");
  }
}

$("menu-toggle").onclick = () => $("sidebar").classList.toggle("open");
$("edit-btn").onclick = () => openEditor(currentId);
$("new-article-btn").onclick = () => openEditor(null);
$("cancel-edit-btn").onclick = route;
$("pick-hero-btn").onclick = () => $("hero-file-input").click();
$("clear-hero-btn").onclick = () => { pendingHeroKey = null; $("hero-status").textContent = "Фон не задан"; };
$("insert-photo-btn").onclick = () => { mediaTarget = "article"; $("media-file-input").click(); };
$("insert-quote-photo-btn").onclick = () => { mediaTarget = "quote"; $("media-file-input").click(); };

$("hero-file-input").onchange = async (e) => {
  const f = e.target.files?.[0]; if (!f) return;
  pendingHeroKey = await uploadPhoto(f);
  $("hero-status").textContent = "Фон готов";
  toast("Фон загружен"); e.target.value = "";
};

$("media-file-input").onchange = async (e) => {
  const f = e.target.files?.[0]; if (!f) return;
  const k = await uploadPhoto(f);
  wrap(mediaTarget === "quote" ? `\n> [quote-img:${k}]\n` : `\n[img:${k}]\n`);
  toast("Фото вставлено"); e.target.value = "";
};

document.querySelectorAll(".editor-toolbar button[data-fmt]").forEach((b) => {
  b.onclick = () => {
    const f = b.dataset.fmt;
    if (f === "bold") wrap("**", "**");
    if (f === "italic") wrap("*", "*");
    if (f === "underline") wrap("__", "__");
    if (f === "strike") wrap("~~", "~~");
    if (f === "code") wrap("`", "`");
    if (f === "wikilink") wrap("[[", "]]");
    if (f === "quote") wrap("> ");
    if (f === "tglink") { const u = prompt("Ссылка:", "https://"); if (u) wrap("[", `](${u.trim()})`); }
  };
});

$("edit-global-btn").onclick = async () => {
  const t = prompt("Глобальное обновление:", globalUpdate?.text || "");
  if (t === null) return;
  await set(ref(db, "globalUpdate"), { text: t.trim(), updatedAt: Date.now() });
  globalUpdate = { text: t.trim(), updatedAt: Date.now() };
  renderGlobal(true); toast("Сохранено");
};

$("delete-btn").onclick = async () => {
  const art = articles[currentId]; if (!art || currentId === "main") return;
  if (art.deleteWord && prompt("Кодовое слово для удаления:")?.trim() !== art.deleteWord) return toast("Неверное слово");
  await set(ref(db, `trash/${currentId}`), { ...art, deletedAt: Date.now() });
  await remove(ref(db, `articles/${currentId}`));
  delete articles[currentId];
  location.hash = "#main"; await loadAll(); toast("В корзине");
};

$("trash-list").onclick = async (e) => {
  const r = e.target.dataset.restore, p = e.target.dataset.purge;
  if (r && trash[r]) {
    const { deletedAt, ...d } = trash[r];
    await set(ref(db, `articles/${r}`), { ...d, updatedAt: Date.now() });
    await remove(ref(db, `trash/${r}`));
    await loadAll(); toast("Восстановлено");
  }
  if (p && trash[p]) {
    if (trash[p].deleteWord && prompt("Кодовое слово:")?.trim() !== trash[p].deleteWord) return toast("Неверное слово");
    await remove(ref(db, `trash/${p}`));
    await loadAll(); toast("Удалено навсегда");
  }
};

$("editor-form").onsubmit = async (e) => {
  e.preventDefault();
  const isNew = !editingId || !articles[editingId];
  const id = editingId || slug($("edit-id").value);
  if (!id) return toast("Укажите ID");
  if (isNew && articles[id]) return toast("ID уже занят");
  const data = {
    title: $("edit-title").value.trim(),
    category: $("edit-category").value.trim(),
    infobox: $("edit-infobox").value,
    content: $("edit-content").value,
    heroMediaKey: pendingHeroKey || "",
    updatedAt: Date.now()
  };
  if (isNew) {
    const w = $("edit-delete-word").value.trim();
    if (!w) return toast("Нужно кодовое слово");
    await set(ref(db, `articles/${id}`), { ...data, deleteWord: w });
  } else await update(ref(db, `articles/${id}`), data);
  location.hash = `#${encodeURIComponent(id)}`;
  await loadAll(); toast("Сохранено");
};

$("theme-select").onchange = (e) => { settings.theme = e.target.value; applySettings(); };
$("compact-toggle").onchange = (e) => { settings.compact = e.target.checked; applySettings(); };
$("hide-legacy-infobox-toggle").onchange = (e) => { settings.hideLegacyInfobox = e.target.checked; applySettings(); route(); };
$("export-json-btn").onclick = () => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ articles, trash, globalUpdate }, null, 2)], { type: "application/json" }));
  a.download = "idiapedia-backup.json"; a.click();
};

$("search-input").oninput = () => {
  const q = $("search-input").value.trim().toLowerCase();
  const box = $("search-results");
  if (!q) return box.classList.add("hidden");
  const m = Object.entries(articles).filter(([id, a]) => `${id} ${a.title || ""} ${a.content || ""}`.toLowerCase().includes(q));
  box.innerHTML = m.length ? m.slice(0, 8).map(([id, a]) => `<a class="search-item" href="#${encodeURIComponent(id)}">${esc(a.title || id)}</a>`).join("") : `<div class="search-item"><small>Ничего не найдено</small></div>`;
  box.classList.remove("hidden");
};
$("search-results").onclick = () => { $("search-results").classList.add("hidden"); $("search-input").value = ""; };
window.addEventListener("hashchange", route);

applySettings();
setView("article");
$("article-title").textContent = "Загрузка...";
Promise.race([loadAll(), new Promise((r) => setTimeout(r, 5000))]).then(() => {
  if ($("article-title").textContent === "Загрузка...") {
    $("article-title").textContent = "Идиапедия";
    $("article-content").innerHTML = `<p>База отвечает медленно. <button id="force-load" class="secondary-btn">Обновить</button></p>`;
    $("force-load")?.addEventListener("click", loadAll);
  }
});
sList.toggle("hidden", mode !== "settings");
  sidebar.classList.remove("open");
}

function renderSidebar() {
  const entries = Object.entries(articles).sort((a, b) =>
    (a[1].title || a[0]).localeCompare(b[1].title || b[0], "ru")
  );
  articleCountEl.textContent = entries.length;
  articleListEl.innerHTML = entries
    .map(
      ([id, art]) =>
        `<li><a href="#${encodeURIComponent(id)}">${escapeHtml(art.title || id)}</a></li>`
    )
    .join("");
}

function renderRecent() {
  const entries = Object.entries(articles).sort(
    (a, b) => (b[1].updatedAt || 0) - (a[1].updatedAt || 0)
  );
  recentListEl.innerHTML = entries.length
    ? entries
        .map(([id, art]) => {
          const date = art.updatedAt ? new Date(art.updatedAt).toLocaleString("ru-RU") : "неизвестно";
          return `<li><a href="#${encodeURIComponent(id)}">${escapeHtml(art.title || id)}</a><span>${date}</span></li>`;
        })
        .join("")
    : "<li>Пока нет ни одной статьи.</li>";
}

function renderTrash() {
  const entries = Object.entries(trash).sort(
    (a, b) => (b[1].deletedAt || 0) - (a[1].deletedAt || 0)
  );
  trashCountEl.textContent = entries.length;

  trashListEl.innerHTML = entries.length
    ? entries
        .map(([id, art]) => {
          const date = art.deletedAt ? new Date(art.deletedAt).toLocaleString("ru-RU") : "неизвестно";
          return `
            <li class="trash-item">
              <div class="trash-item-info">
                <strong>${escapeHtml(art.title || id)}</strong>
                <span>ID: ${escapeHtml(id)} · Удалено: ${date}</span>
              </div>
              <div class="trash-item-actions">
                <button class="secondary-btn" data-restore="${escapeAttr(id)}">Восстановить</button>
                <button class="danger-btn" data-purge="${escapeAttr(id)}">Удалить навсегда</button>
              </div>
            </li>`;
        })
        .join("")
    : "<li>Корзина пуста.</li>";
}

function renderGlobalUpdate(isMain) {
  if (!isMain) {
    globalUpdateBox.classList.add("hidden");
    return;
  }
  globalUpdateBox.classList.remove("hidden");
  globalUpdateText.textContent = globalUpdate?.text || "Пока обновлений нет. Нажми «Изменить», чтобы добавить.";
  globalUpdateDate.textContent = globalUpdate?.updatedAt
    ? `Обновлено: ${new Date(globalUpdate.updatedAt).toLocaleString("ru-RU")}`
    : "";
}

function renderArticle(id) {
  currentId = id;
  const art = articles[id];
  const isMain = id === "main";
  renderGlobalUpdate(isMain);

  const heroSrc = art?.heroMediaKey ? media[art.heroMediaKey]?.dataUrl : "";
  if (heroSrc && /^data:image\/(jpeg|png|webp|gif);base64,/i.test(heroSrc)) {
    heroBanner.classList.add("has-bg");
    heroBanner.style.backgroundImage = `url("${heroSrc}")`;
  } else {
    heroBanner.classList.remove("has-bg");
    heroBanner.style.backgroundImage = "";
  }

  if (dbError && !articlesLoaded) {
    categoryEl.textContent = "Ошибка Firebase";
    titleEl.textContent = "Не удалось загрузить базу";
    metaEl.textContent = "";
    infoboxEl.classList.add("hidden");
    contentEl.innerHTML = `<p>Проверь правила Realtime Database (Rules) в консоли Firebase. Код ошибки: <code>${escapeHtml(dbError.code || dbError.message || "unknown")}</code></p>`;
    deleteBtn.classList.add("hidden");
    showView("article");
    return;
  }

  if (!art) {
    categoryEl.textContent = "";
    titleEl.textContent = isMain ? "Добро пожаловать в Идиапедию" : `Статья «${id}» не найдена`;
    metaEl.textContent = articlesLoaded ? "" : "Подключаемся к базе...";
    infoboxEl.classList.add("hidden");
    contentEl.innerHTML = isMain
      ? `<p>Интерфейс готов. Нажми <strong>«Редактировать»</strong> или <strong>«+ Статья»</strong>, чтобы создать первую страницу.</p>`
      : `<p>Статья не создана. Нажми <strong>«Редактировать»</strong>, чтобы добавить её.</p>`;
    deleteBtn.classList.add("hidden");
    showView("article");
    return;
  }

  categoryEl.textContent = art.category || "";
  titleEl.textContent = art.title || id;
  metaEl.textContent = art.updatedAt
    ? `Последнее изменение: ${new Date(art.updatedAt).toLocaleString("ru-RU")}`
    : "";

  const infoboxLines = (art.infobox || "")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.includes(":"));
  if (!settings.hideLegacyInfobox && infoboxLines.length) {
    const rows = infoboxLines
      .map((line) => {
        const idx = line.indexOf(":");
        return `<tr><th>${escapeHtml(line.slice(0, idx).trim())}</th><td>${escapeHtml(line.slice(idx + 1).trim())}</td></tr>`;
      })
      .join("");
    infoboxEl.innerHTML = `<div class="infobox-title">Данные</div><table>${rows}</table>`;
    infoboxEl.classList.remove("hidden");
  } else {
    infoboxEl.classList.add("hidden");
  }

  contentEl.innerHTML = formatContent(art.content || "");
  deleteBtn.classList.toggle("hidden", isMain);
  showView("article");
}

function openEditor(id = null) {
  editingId = id;
  const art = id ? articles[id] : null;
  const isNew = !art;

  editorHeading.textContent = art ? `Редактирование: ${art.title}` : "Новая статья";
  editIdInput.value = id || "";
  editIdInput.disabled = !isNew;

  deleteWordWrap.classList.toggle("hidden", !isNew);
  editDeleteWordInput.required = isNew;
  editDeleteWordInput.value = "";

  pendingHeroKey = art?.heroMediaKey || null;
  heroStatus.textContent = pendingHeroKey ? `Фон задан (${pendingHeroKey})` : "Фон не задан";

  editTitleInput.value = art?.title || "";
  editCategoryInput.value = art?.category || "";
  editInfoboxInput.value = art?.infobox || "";
  editContentInput.value = art?.content || "";
  showView("editor");
}

function wrapSelection(before, after = "") {
  const ta = editContentInput;
  const start = ta.selectionStart ?? ta.value.length;
  const end = ta.selectionEnd ?? ta.value.length;
  const selected = ta.value.slice(start, end) || "текст";
  ta.value = ta.value.slice(0, start) + before + selected + after + ta.value.slice(end);
  ta.focus();
}

function handleRoute() {
  const hash = decodeURIComponent(location.hash.replace(/^#/, "")) || "main";
  if (hash === "recent") { renderRecent(); showView("recent"); return; }
  if (hash === "trash") { renderTrash(); showView("trash"); return; }
  if (hash === "settings") {
    themeSelect.value = settings.theme;
    compactToggle.checked = Boolean(settings.compact);
    hideLegacyInfoboxToggle.checked = Boolean(settings.hideLegacyInfobox);
    showView("settings");
    return;
  }
  renderArticle(hash);
}

menuToggle.addEventListener("click", () => sidebar.classList.toggle("open"));
editBtn.addEventListener("click", () => openEditor(currentId));
newArticleBtn.addEventListener("click", () => openEditor(null));
cancelEditBtn.addEventListener("click", () => handleRoute());

editGlobalBtn.addEventListener("click", async () => {
  const nextText = prompt("Текст глобального обновления на главной:", globalUpdate?.text || "");
  if (nextText === null) return;
  try {
    await set(globalUpdateRef, { text: nextText.trim(), updatedAt: Date.now() });
    showToast("Глобальное обновление сохранено");
  } catch {
    showToast("Ошибка сохранения");
  }
});

pickHeroBtn.addEventListener("click", () => heroFileInput.click());
clearHeroBtn.addEventListener("click", () => {
  pendingHeroKey = null;
  heroStatus.textContent = "Фон не задан";
});
heroFileInput.addEventListener("change", async () => {
  const file = heroFileInput.files?.[0];
  if (!file) return;
  try {
    showToast("Кодируем фон...");
    pendingHeroKey = await saveMediaToFirebase(file);
    heroStatus.textContent = `Фон готов (${pendingHeroKey})`;
    showToast("Фон загружен");
  } catch {
    showToast("Не удалось обработать фото");
  } finally {
    heroFileInput.value = "";
  }
});

document.querySelectorAll(".editor-toolbar button[data-fmt]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const fmt = btn.getAttribute("data-fmt");
    if (fmt === "bold") wrapSelection("**", "**");
    if (fmt === "italic") wrapSelection("*", "*");
    if (fmt === "underline") wrapSelection("__", "__");
    if (fmt === "strike") wrapSelection("~~", "~~");
    if (fmt === "code") wrapSelection("`", "`");
    if (fmt === "wikilink") wrapSelection("[[", "]]");
    if (fmt === "tglink") {
      const url = prompt("Вставь ссылку (https://...):", "https://");
      if (!url) return;
      wrapSelection("[", `](${url.trim()})`);
    }
    if (fmt === "quote") wrapSelection("> ");
  });
});

insertPhotoBtn.addEventListener("click", () => {
  pendingMediaTarget = "article";
  mediaFileInput.click();
});
insertQuotePhotoBtn.addEventListener("click", () => {
  pendingMediaTarget = "quote";
  mediaFileInput.click();
});

mediaFileInput.addEventListener("change", async () => {
  const file = mediaFileInput.files?.[0];
  if (!file) return;
  try {
    showToast("Кодируем фото в базу...");
    const key = await saveMediaToFirebase(file);
    const marker = pendingMediaTarget === "quote" ? `\n> [quote-img:${key}]\n` : `\n[img:${key}]\n`;
    wrapSelection(marker, "");
    showToast("Фото вставлено");
  } catch {
    showToast("Ошибка кодирования фото");
  } finally {
    mediaFileInput.value = "";
  }
});

deleteBtn.addEventListener("click", async () => {
  const art = articles[currentId];
  if (!art || currentId === "main") return;

  if (art.deleteWord) {
    const entered = prompt("Введите кодовое слово, заданное при создании статьи:");
    if (entered === null) return;
    if (entered.trim() !== art.deleteWord) {
      showToast("Неверное кодовое слово!");
      return;
    }
  } else if (!confirm("Перенести статью в корзину?")) return;

  try {
    await set(ref(db, `trash/${currentId}`), { ...art, deletedAt: Date.now() });
    await remove(ref(db, `articles/${currentId}`));
    showToast("Статья в корзине");
    location.hash = "#main";
  } catch {
    showToast("Ошибка удаления");
  }
});

trashListEl.addEventListener("click", async (e) => {
  const restoreId = e.talassList.toggle("hidden", mode !== "article");
  viewEditor.classList.toggle("hidden", mode !== "editor");
  viewRecent.classList.toggle("hidden", mode !== "recent");
  viewTrash.classList.toggle("hidden", mode !== "trash");
  viewSettings.classList.toggle("hidden", mode !== "settings");
  sidebar.classList.remove("open");
}

function renderSidebar() {
  const entries = Object.entries(articles).sort((a, b) =>
    (a[1].title || a[0]).localeCompare(b[1].title || b[0], "ru")
  );
  articleCountEl.textContent = entries.length;
  articleListEl.innerHTML = entries
    .map(
      ([id, art]) =>
        `<li><a href="#${encodeURIComponent(id)}">${escapeHtml(art.title || id)}</a></li>`
    )
    .join("");
}

function renderRecent() {
  const entries = Object.entries(articles).sort(
    (a, b) => (b[1].updatedAt || 0) - (a[1].updatedAt || 0)
  );
  recentListEl.innerHTML = entries.length
    ? entries
        .map(([id, art]) => {
          const date = art.updatedAt ? new Date(art.updatedAt).toLocaleString("ru-RU") : "неизвестно";
          return `<li><a href="#${encodeURIComponent(id)}">${escapeHtml(art.title || id)}</a><span>${date}</span></li>`;
        })
        .join("")
    : "<li>Пока нет ни одной статьи.</li>";
}

function renderTrash() {
  const entries = Object.entries(trash).sort(
    (a, b) => (b[1].deletedAt || 0) - (a[1].deletedAt || 0)
  );
  trashCountEl.textContent = entries.length;

  trashListEl.innerHTML = entries.length
    ? entries
        .map(([id, art]) => {
          const date = art.deletedAt ? new Date(art.deletedAt).toLocaleString("ru-RU") : "неизвестно";
          return `
            <li class="trash-item">
              <div class="trash-item-info">
                <strong>${escapeHtml(art.title || id)}</strong>
                <span>ID: ${escapeHtml(id)} · Удалено: ${date}</span>
              </div>
              <div class="trash-item-actions">
                <button class="secondary-btn" data-restore="${escapeAttr(id)}">Восстановить</button>
                <button class="danger-btn" data-purge="${escapeAttr(id)}">Удалить навсегда</button>
              </div>
            </li>`;
        })
        .join("")
    : "<li>Корзина пуста.</li>";
}

function renderGlobalUpdate(isMain) {
  if (!isMain) {
    globalUpdateBox.classList.add("hidden");
    return;
  }
  globalUpdateBox.classList.remove("hidden");
  globalUpdateText.textContent = globalUpdate?.text || "Пока обновлений нет. Нажми «Изменить», чтобы добавить.";
  globalUpdateDate.textContent = globalUpdate?.updatedAt
    ? `Обновлено: ${new Date(globalUpdate.updatedAt).toLocaleString("ru-RU")}`
    : "";
}

function renderArticle(id) {
  currentId = id;
  const art = articles[id];
  const isMain = id === "main";
  renderGlobalUpdate(isMain);

  const heroSrc = art?.heroMediaKey ? media[art.heroMediaKey]?.dataUrl : "";
  if (heroSrc) {
    heroBanner.classList.add("has-bg");
    heroBanner.style.backgroundImage = `url("${heroSrc}")`;
  } else {
    heroBanner.classList.remove("has-bg");
    heroBanner.style.backgroundImage = "";
  }

  if (!art) {
    categoryEl.textContent = "";
    titleEl.textContent = isMain ? "Добро пожаловать в Идиапедию" : `Статья «${id}» не найдена`;
    metaEl.textContent = "";
    infoboxEl.classList.add("hidden");
    contentEl.innerHTML = isMain
      ? `<p>База подключена. Нажми <strong>«Редактировать»</strong> или <strong>«+ Статья»</strong>.</p>`
      : `<p>Статья не создана. Нажми <strong>«Редактировать»</strong>, чтобы добавить её.</p>`;
    deleteBtn.classList.add("hidden");
    showView("article");
    return;
  }

  categoryEl.textContent = art.category || "";
  titleEl.textContent = art.title || id;
  metaEl.textContent = art.updatedAt
    ? `Последнее изменение: ${new Date(art.updatedAt).toLocaleString("ru-RU")}`
    : "";

  // Сохраняем поддержку старого инфобокса без удаления данных
  const infoboxLines = (art.infobox || "")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.includes(":"));
  if (!settings.hideLegacyInfobox && infoboxLines.length) {
    const rows = infoboxLines
      .map((line) => {
        const idx = line.indexOf(":");
        return `<tr><th>${escapeHtml(line.slice(0, idx).trim())}</th><td>${escapeHtml(line.slice(idx + 1).trim())}</td></tr>`;
      })
      .join("");
    infoboxEl.innerHTML = `<div class="infobox-title">Данные</div><table>${rows}</table>`;
    infoboxEl.classList.remove("hidden");
  } else {
    infoboxEl.classList.add("hidden");
  }

  contentEl.innerHTML = formatContent(art.content || "");
  deleteBtn.classList.toggle("hidden", isMain);
  showView("article");
}

function openEditor(id = null) {
  editingId = id;
  const art = id ? articles[id] : null;
  const isNew = !art;

  editorHeading.textContent = art ? `Редактирование: ${art.title}` : "Новая статья";
  editIdInput.value = id || "";
  editIdInput.disabled = !isNew;

  deleteWordWrap.classList.toggle("hidden", !isNew);
  editDeleteWordInput.required = isNew;
  editDeleteWordInput.value = "";

  pendingHeroKey = art?.heroMediaKey || null;
  heroStatus.textContent = pendingHeroKey ? `Фон задан (${pendingHeroKey})` : "Фон не задан";

  editTitleInput.value = art?.title || "";
  editCategoryInput.value = art?.category || "";
  editInfoboxInput.value = art?.infobox || "";
  editContentInput.value = art?.content || "";
  showView("editor");
}

function wrapSelection(before, after = "") {
  const ta = editContentInput;
  const start = ta.selectionStart ?? ta.value.length;
  const end = ta.selectionEnd ?? ta.value.length;
  const selected = ta.value.slice(start, end) || "текст";
  ta.value = ta.value.slice(0, start) + before + selected + after + ta.value.slice(end);
  ta.focus();
}

function handleRoute() {
  const hash = decodeURIComponent(location.hash.replace(/^#/, "")) || "main";
  if (hash === "recent") { renderRecent(); showView("recent"); return; }
  if (hash === "trash") { renderTrash(); showView("trash"); return; }
  if (hash === "settings") {
    themeSelect.value = settings.theme;
    compactToggle.checked = Boolean(settings.compact);
    hideLegacyInfoboxToggle.checked = Boolean(settings.hideLegacyInfobox);
    showView("settings");
    return;
  }
  renderArticle(hash);
}

// События интерфейса
menuToggle.addEventListener("click", () => sidebar.classList.toggle("open"));
editBtn.addEventListener("click", () => openEditor(currentId));
newArticleBtn.addEventListener("click", () => openEditor(null));
cancelEditBtn.addEventListener("click", () => handleRoute());

editGlobalBtn.addEventListener("click", async () => {
  const nextText = prompt("Текст глобального обновления на главной:", globalUpdate?.text || "");
  if (nextText === null) return;
  try {
    await set(globalUpdateRef, { text: nextText.trim(), updatedAt: Date.now() });
    showToast("Глобальное обновление сохранено");
  } catch {
    showToast("Ошибка сохранения");
  }
});

// Фон заголовка
pickHeroBtn.addEventListener("click", () => heroFileInput.click());
clearHeroBtn.addEventListener("click", () => {
  pendingHeroKey = null;
  heroStatus.textContent = "Фон не задан";
});
heroFileInput.addEventListener("change", async () => {
  const file = heroFileInput.files?.[0];
  if (!file) return;
  try {
    showToast("Кодируем фон...");
    pendingHeroKey = await saveMediaToFirebase(file);
    heroStatus.textContent = `Фон готов (${pendingHeroKey})`;
    showToast("Фон загружен");
  } catch {
    showToast("Не удалось обработать фото");
  } finally {
    heroFileInput.value = "";
  }
});

// Форматирование и фото в текст / цитату
document.querySelectorAll(".editor-toolbar button[data-fmt]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const fmt = btn.getAttribute("data-fmt");
    if (fmt === "bold") wrapSelection("**", "**");
    if (fmt === "italic") wrapSelection("*", "*");
    if (fmt === "underline") wrapSelection("__", "__");
    if (fmt === "strike") wrapSelection("~~", "~~");
    if (fmt === "code") wrapSelection("`", "`");
    if (fmt === "wikilink") wrapSelection("[[", "]]");
    if (fmt === "tglink") {
      const url = prompt("Вставь ссылку (https://...):", "https://");
      if (!url) return;
      wrapSelection("[", `](${url.trim()})`);
    }
    if (fmt === "quote") wrapSelection("> ");
  });
});

insertPhotoBtn.addEventListener("click", () => {
  pendingMediaTarget = "article";
  mediaFileInput.click();
});
insertQuotePhotoBtn.addEventListener("click", () => {
  pendingMediaTarget = "quote";
  mediaFileInput.click();
});

mediaFileInput.addEventListener("change", async () => {
  const file = mediaFileInput.files?.[0];
  if (!file) return;
  try {
    showToast("Кодируем фото в базу...");
    const key = await saveMediaToFirebase(file);
    const marker = pendingMediaTarget === "quote" ? `\n> [quote-img:${key}]\n` : `\n[img:${key}]\n`;
    wrapSelection(marker, "");
    showToast("Фото вставлено");
  } catch {
    showToast("Ошибка кодирования фото");
  } finally {
    mediaFileInput.value = "";
  }
});

// Удаление в корзину по кодовому слову
deleteBtn.addEventListener("click", async () => {
  const art = articles[currentId];
  if (!art || currentId === "main") return;

  if (art.deleteWord) {
    const entered = prompt("Введите кодовое слово, заданное при создании статьи:");
    if (entered === null) return;
    if (entered.trim() !== art.deleteWord) {
      showToast("Неверное кодовое слово!");
      return;
    }
  } else if (!confirm("Перенести статью в корзину?")) return;

  try {
    await set(ref(db, `trash/${currentId}`), { ...art, deletedAt: Date.now() });
    await remove(ref(db, `articles/${currentId}`));
    showToast("Статья в корзине");
    location.hash = "#main";
  } catch {
    showToast("Ошибка удаления");
  }
});

trashListEl.addEventListener("click", async (e) => {
  const restoreId = e.target.getAttribute("data-restore");
  const purgeId = e.target.getAttribute("data-purge");

  if (restoreId && trash[restoreId]) {
    const { deletedAt, ...articleData } = trash[r catch (err) {
    showToast("Ошибка удаления: проверь правила Firebase");
    console.error(err);
  }
});

// Действия в корзине: восстановление и окончательное удаление
trashListEl.addEventListener("click", async (e) => {
  const restoreId = e.target.getAttribute("data-restore");
  const purgeId = e.target.getAttribute("data-purge");

  if (restoreId && trash[restoreId]) {
    const { deletedAt, ...articleData } = trash[restoreId];
    try {
      await set(ref(db, `articles/${restoreId}`), {
        ...articleData,
        updatedAt: Date.now()
      });
      await remove(ref(db, `trash/${restoreId}`));
      showToast("Статья восстановлена!");
    } catch (err) {
      showToast("Ошибка восстановления");
      console.error(err);
    }
  }

  if (purgeId && trash[purgeId]) {
    const art = trash[purgeId];
    if (art.deleteWord) {
      const entered = prompt("Для окончательного удаления введите кодовое слово статьи:");
      if (entered === null) return;
      if (entered.trim() !== art.deleteWord) {
        showToast("Неверное кодовое слово!");
        return;
      }
    } else if (!confirm("Удалить статью навсегда? Это действие необратимо.")) {
      return;
    }

    try {
      await remove(ref(db, `trash/${purgeId}`));
      showToast("Статья удалена навсегда");
    } catch (err) {
      showToast("Ошибка удаления");
      console.error(err);
    }
  }
});

editorForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const isNew = !editingId || !articles[editingId];
  const rawId = editingId || slugify(editIdInput.value);

  if (!rawId) {
    showToast("Укажите корректный ID статьи");
    return;
  }

  if (isNew && articles[rawId]) {
    showToast("Статья с таким ID уже существует");
    return;
  }

  const baseData = {
    title: editTitleInput.value.trim(),
    category: editCategoryInput.value.trim(),
    infobox: editInfoboxInput.value.trim(),
    content: editContentInput.value,
    updatedAt: Date.now()
  };

  try {
    if (isNew) {
      const word = editDeleteWordInput.value.trim();
      if (!word) {
        showToast("Придумайте кодовое слово для удаления");
        return;
      }
      await set(ref(db, `articles/${rawId}`), {
        ...baseData,
        deleteWord: word
      });
    } else {
      await update(ref(db, `articles/${rawId}`), baseData);
    }

    showToast("Сохранено в Firebase!");
    location.hash = `#${encodeURIComponent(rawId)}`;
    handleRoute();
  } catch (err) {
    showToast("Ошибка сохранения: проверь правила Firebase");
    console.error(err);
  }
});

searchInput.addEventListener("input", () => {
  const q = searchInput.value.trim().toLowerCase();
  if (!q) {
    searchResults.classList.add("hidden");
    return;
  }
  const matches = Object.entries(articles).filter(([id, art]) => {
    const text = `${id} ${art.title || ""} ${art.category || ""} ${art.content || ""}`.toLowerCase();
    return text.includes(q);
  });
  searchResults.innerHTML = matches.length
    ? matches
        .slice(0, 8)
        .map(
          ([id, art]) =>
            `<a class="search-item" href="#${encodeURIComponent(id)}">${escapeHtml(art.title || id)}<small>${escapeHtml(art.category || "Статья")}</small></a>`
        )
        .join("")
    : `<div class="search-item"><small>Ничего не найдено</small></div>`;
  searchResults.classList.remove("hidden");
});

searchResults.addEventListener("click", () => {
  searchResults.classList.add("hidden");
  searchInput.value = "";
});

window.addEventListener("hashchange", handleRoute);

// Подписка на статьи
onValue(
  articlesRef,
  (snapshot) => {
    articles = snapshot.val() || {};
    renderSidebar();
    if (viewEditor.classList.contains("hidden") && viewTrash.classList.contains("hidden")) {
      handleRoute();
    }
  },
  (err) => {
    console.error(err);
    titleEl.textContent = "Ошибка подключения к Firebase";
    contentEl.innerHTML = "<p>Проверь правила доступа (Rules) в Realtime Database.</p>";
  }
);

// Подписка на корзину
onValue(trashRef, (snapshot) => {
  trash = snapshot.val() || {};
  renderTrash();
});
