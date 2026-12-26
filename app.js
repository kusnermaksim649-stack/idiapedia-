import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";
import {
  getDatabase,
  ref,
  onValue,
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
const articlesRef = ref(db, "articles");
const trashRef = ref(db, "trash");
const mediaRef = ref(db, "media");
const globalUpdateRef = ref(db, "globalUpdate");

let articles = {};
let trash = {};
let media = {};
let globalUpdate = null;
let articlesLoaded = false;
let dbError = null;
let currentId = "main";
let editingId = null;
let pendingHeroKey = null;
let pendingMediaTarget = "article";

const SETTINGS_KEY = "idiapedia_settings_v1";
const settings = loadSettings();

function loadSettings() {
  try {
    return Object.assign(
      { theme: "light", compact: false, hideLegacyInfobox: false },
      JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}")
    );
  } catch {
    return { theme: "light", compact: false, hideLegacyInfobox: false };
  }
}

function applySettings() {
  document.body.setAttribute("data-theme", settings.theme);
  document.body.classList.toggle("compact", Boolean(settings.compact));
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

// DOM
const sidebar = document.getElementById("sidebar");
const menuToggle = document.getElementById("menu-toggle");
const articleListEl = document.getElementById("article-list");
const articleCountEl = document.getElementById("article-count");
const trashCountEl = document.getElementById("trash-count");
const searchInput = document.getElementById("search-input");
const searchResults = document.getElementById("search-results");

const viewArticle = document.getElementById("view-article");
const viewEditor = document.getElementById("view-editor");
const viewRecent = document.getElementById("view-recent");
const viewTrash = document.getElementById("view-trash");
const viewSettings = document.getElementById("view-settings");

const heroBanner = document.getElementById("hero-banner");
const titleEl = document.getElementById("article-title");
const categoryEl = document.getElementById("article-category");
const metaEl = document.getElementById("article-meta");
const infoboxEl = document.getElementById("infobox");
const contentEl = document.getElementById("article-content");

const globalUpdateBox = document.getElementById("global-update-box");
const globalUpdateText = document.getElementById("global-update-text");
const globalUpdateDate = document.getElementById("global-update-date");
const editGlobalBtn = document.getElementById("edit-global-btn");

const editBtn = document.getElementById("edit-btn");
const deleteBtn = document.getElementById("delete-btn");
const newArticleBtn = document.getElementById("new-article-btn");

const editorForm = document.getElementById("editor-form");
const editorHeading = document.getElementById("editor-heading");
const editIdInput = document.getElementById("edit-id");
const editTitleInput = document.getElementById("edit-title");
const editCategoryInput = document.getElementById("edit-category");
const deleteWordWrap = document.getElementById("delete-word-wrap");
const editDeleteWordInput = document.getElementById("edit-delete-word");
const editInfoboxInput = document.getElementById("edit-infobox");
const editContentInput = document.getElementById("edit-content");
const cancelEditBtn = document.getElementById("cancel-edit-btn");

const heroFileInput = document.getElementById("hero-file-input");
const pickHeroBtn = document.getElementById("pick-hero-btn");
const clearHeroBtn = document.getElementById("clear-hero-btn");
const heroStatus = document.getElementById("hero-status");

const mediaFileInput = document.getElementById("media-file-input");
const insertPhotoBtn = document.getElementById("insert-photo-btn");
const insertQuotePhotoBtn = document.getElementById("insert-quote-photo-btn");

const recentListEl = document.getElementById("recent-list");
const trashListEl = document.getElementById("trash-list");

const themeSelect = document.getElementById("theme-select");
const compactToggle = document.getElementById("compact-toggle");
const hideLegacyInfoboxToggle = document.getElementById("hide-legacy-infobox-toggle");
const exportJsonBtn = document.getElementById("export-json-btn");

const toastEl = document.getElementById("toast");

function showToast(text) {
  toastEl.textContent = text;
  toastEl.classList.remove("hidden");
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => toastEl.classList.add("hidden"), 2500);
}

function escapeHtml(str) {
  return String(str || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function escapeAttr(str) {
  return escapeHtml(str).replaceAll("'", "&#39;");
}

function slugify(str) {
  return str
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9а-яё_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function encodeImageFile(file, maxWidth = 1100, quality = 0.78) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.onerror = reject;
      img.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

async function saveMediaToFirebase(file) {
  const dataUrl = await encodeImageFile(file);
  const key = "img_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7);
  await set(ref(db, `media/${key}`), { dataUrl, createdAt: Date.now() });
  return key;
}

function formatInline(raw) {
  let s = escapeHtml(raw);

  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, label, url) => {
    return `<a class="tg-link" href="${escapeAttr(url)}" target="_blank" rel="noopener noreferrer">${label} ↗</a>`;
  });

  s = s.replace(/\[\[([^\]]+)\]\]/g, (_, label) => {
    const clean = label.trim();
    const found = Object.entries(articles).find(
      ([id, art]) =>
        id.toLowerCase() === clean.toLowerCase() ||
        (art.title || "").toLowerCase() === clean.toLowerCase()
    );
    if (found) return `<a href="#${encodeURIComponent(found[0])}">${clean}</a>`;
    return `<a href="#${encodeURIComponent(slugify(clean))}" class="missing-link">${clean}</a>`;
  });

  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/__([^_]+)__/g, "<u>$1</u>");
  s = s.replace(/~~([^~]+)~~/g, "<del>$1</del>");
  s = s.replace(/`([^`]+)`/g, "<code>$1</code>");
  s = s.replace(/(^|[\s(])\*([^*]+)\*(?=[\s).,!?:;]|$)/g, "$1<em>$2</em>");

  return s;
}

function formatContent(raw) {
  const lines = String(raw || "").split("\n");
  const blocks = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (/^\s*>\s?/.test(line)) {
      const quoteLines = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^\s*>\s?/, ""));
        i++;
      }
      const quotePhotos = [];
      const textOnly = quoteLines
        .filter((ql) => {
          const m = ql.match(/^\[quote-img:([a-zA-Z0-9_-]+)\]$/);
          if (m) {
            quotePhotos.push(m[1]);
            return false;
          }
          return true;
        })
        .map(formatInline)
        .join("<br>");

      const photosHtml = quotePhotos
        .map((k) => {
          const src = media[k]?.dataUrl;
          return src
            ? `<div class="wiki-quote-photo-frame"><img src="${escapeAttr(src)}" alt="Фото в цитате" loading="lazy" /></div>`
            : `<div class="wiki-quote-photo-frame"><small>Фото (${escapeHtml(k)}) недоступно</small></div>`;
        })
        .join("");

      blocks.push(
        `<blockquote class="wiki-quote">${textOnly ? `<p class="wiki-quote-text">${textOnly}</p>` : ""}${photosHtml}</blockquote>`
      );
      continue;
    }

    const imgMatch = line.trim().match(/^\[img:([a-zA-Z0-9_-]+)\]$/);
    if (imgMatch) {
      const src = media[imgMatch[1]]?.dataUrl;
      blocks.push(
        src
          ? `<img class="article-photo" src="${escapeAttr(src)}" alt="Фото статьи" loading="lazy" />`
          : `<p><small>Фото (${escapeHtml(imgMatch[1])}) недоступно</small></p>`
      );
      i++;
      continue;
    }

    if (line.trim() === "") {
      i++;
      continue;
    }

    if (line.startsWith("## ")) {
      blocks.push(`<h2>${formatInline(line.slice(3))}</h2>`);
      i++;
      continue;
    }

    const paraLines = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !/^\s*>\s?/.test(lines[i]) &&
      !lines[i].startsWith("## ") &&
      !/^\[img:[a-zA-Z0-9_-]+\]$/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i]);
      i++;
    }
    blocks.push(`<p>${paraLines.map(formatInline).join("<br>")}</p>`);
  }

  return blocks.join("");
}

function showView(mode) {
  viewArticle.classList.toggle("hidden", mode !== "article");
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
