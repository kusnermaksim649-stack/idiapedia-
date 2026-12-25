import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";
import {
  getDatabase,
  ref,
  onValue,
  set,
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

let articles = {};
let currentId = "main";
let editingId = null;

// Элементы DOM
const sidebar = document.getElementById("sidebar");
const menuToggle = document.getElementById("menu-toggle");
const articleListEl = document.getElementById("article-list");
const articleCountEl = document.getElementById("article-count");
const searchInput = document.getElementById("search-input");
const searchResults = document.getElementById("search-results");

const viewArticle = document.getElementById("view-article");
const viewEditor = document.getElementById("view-editor");
const viewRecent = document.getElementById("view-recent");

const titleEl = document.getElementById("article-title");
const categoryEl = document.getElementById("article-category");
const metaEl = document.getElementById("article-meta");
const infoboxEl = document.getElementById("infobox");
const contentEl = document.getElementById("article-content");

const editBtn = document.getElementById("edit-btn");
const deleteBtn = document.getElementById("delete-btn");
const newArticleBtn = document.getElementById("new-article-btn");

const editorForm = document.getElementById("editor-form");
const editorHeading = document.getElementById("editor-heading");
const editIdInput = document.getElementById("edit-id");
const editTitleInput = document.getElementById("edit-title");
const editCategoryInput = document.getElementById("edit-category");
const editInfoboxInput = document.getElementById("edit-infobox");
const editContentInput = document.getElementById("edit-content");
const cancelEditBtn = document.getElementById("cancel-edit-btn");

const recentListEl = document.getElementById("recent-list");
const toastEl = document.getElementById("toast");

function showToast(text) {
  toastEl.textContent = text;
  toastEl.classList.remove("hidden");
  setTimeout(() => toastEl.classList.add("hidden"), 2500);
}

function escapeHtml(str) {
  return String(str || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function slugify(str) {
  return str
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9а-яё_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function formatContent(raw) {
  const safe = escapeHtml(raw);
  const withWikiLinks = safe.replace(/\[\[([^\]]+)\]\]/g, (_, label) => {
    const clean = label.trim();
    const found = Object.entries(articles).find(
      ([id, art]) =>
        id.toLowerCase() === clean.toLowerCase() ||
        (art.title || "").toLowerCase() === clean.toLowerCase()
    );
    if (found) {
      return `<a href="#${encodeURIComponent(found[0])}">${clean}</a>`;
    }
    return `<a href="#${encodeURIComponent(slugify(clean))}" class="missing-link" title="Статья ещё не создана">${clean}</a>`;
  });

  return withWikiLinks
    .split(/\n{2,}/)
    .map((block) => {
      if (block.startsWith("## ")) {
        return `<h2>${block.slice(3)}</h2>`;
      }
      return `<p>${block.replace(/\n/g, "<br>")}</p>`;
    })
    .join("");
}

function showView(mode) {
  viewArticle.classList.toggle("hidden", mode !== "article");
  viewEditor.classList.toggle("hidden", mode !== "editor");
  viewRecent.classList.toggle("hidden", mode !== "recent");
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
  const entries = Object.entries(articles)
    .sort((a, b) => (b[1].updatedAt || 0) - (a[1].updatedAt || 0));

  recentListEl.innerHTML = entries.length
    ? entries
        .map(([id, art]) => {
          const date = art.updatedAt
            ? new Date(art.updatedAt).toLocaleString("ru-RU")
            : "неизвестно";
          return `<li><a href="#${encodeURIComponent(id)}">${escapeHtml(art.title || id)}</a><span>${date}</span></li>`;
        })
        .join("")
    : "<li>Пока нет ни одной статьи.</li>";
}

function renderArticle(id) {
  currentId = id;
  const art = articles[id];

  if (!art) {
    categoryEl.textContent = "";
    titleEl.textContent = id === "main" ? "Добро пожаловать в Идиапедию" : `Статья «${id}» не найдена`;
    metaEl.textContent = "";
    infoboxEl.classList.add("hidden");
    contentEl.innerHTML =
      id === "main"
        ? `<p>База данных подключена! Нажмите <strong>«Редактировать»</strong> или <strong>«+ Статья»</strong>, чтобы создать первую страницу.</p>`
        : `<p>Этой статьи пока нет. Нажмите <strong>«Редактировать»</strong>, чтобы создать её прямо сейчас.</p>`;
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

  if (infoboxLines.length) {
    const rows = infoboxLines
      .map((line) => {
        const idx = line.indexOf(":");
        const k = escapeHtml(line.slice(0, idx).trim());
        const v = escapeHtml(line.slice(idx + 1).trim());
        return `<tr><th>${k}</th><td>${v}</td></tr>`;
      })
      .join("");
    infoboxEl.innerHTML = `<div class="infobox-title">${escapeHtml(art.title || id)}</div><table>${rows}</table>`;
    infoboxEl.classList.remove("hidden");
  } else {
    infoboxEl.classList.add("hidden");
  }

  contentEl.innerHTML = formatContent(art.content || "");
  deleteBtn.classList.remove("hidden");
  showView("article");
}

function openEditor(id = null) {
  editingId = id;
  const art = id ? articles[id] : null;
  editorHeading.textContent = art ? `Редактирование: ${art.title}` : "Новая статья";
  editIdInput.value = id || "";
  editIdInput.disabled = Boolean(art);
  editTitleInput.value = art?.title || "";
  editCategoryInput.value = art?.category || "";
  editInfoboxInput.value = art?.infobox || "";
  editContentInput.value = art?.content || "";
  showView("editor");
}

function handleRoute() {
  const hash = decodeURIComponent(location.hash.replace(/^#/, "")) || "main";
  if (hash === "recent") {
    renderRecent();
    showView("recent");
    return;
  }
  renderArticle(hash);
}

// События
menuToggle.addEventListener("click", () => sidebar.classList.toggle("open"));
editBtn.addEventListener("click", () => openEditor(currentId));
newArticleBtn.addEventListener("click", () => openEditor(null));
cancelEditBtn.addEventListener("click", () => handleRoute());

deleteBtn.addEventListener("click", async () => {
  if (!confirm(`Удалить статью «${articles[currentId]?.title || currentId}»?`)) return;
  try {
    await remove(ref(db, `articles/${currentId}`));
    showToast("Статья удалена");
    location.hash = "#main";
  } catch (err) {
    showToast("Ошибка удаления: проверь правила Firebase");
    console.error(err);
  }
});

editorForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const rawId = editingId || slugify(editIdInput.value);
  if (!rawId) {
    showToast("Укажите корректный ID статьи");
    return;
  }

  const data = {
    title: editTitleInput.value.trim(),
    category: editCategoryInput.value.trim(),
    infobox: editInfoboxInput.value.trim(),
    content: editContentInput.value,
    updatedAt: Date.now()
  };

  try {
    await set(ref(db, `articles/${rawId}`), data);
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

// Подписка на обновления из Firebase в реальном времени
onValue(
  articlesRef,
  (snapshot) => {
    articles = snapshot.val() || {};
    renderSidebar();
    if (viewEditor.classList.contains("hidden")) {
      handleRoute();
    }
  },
  (err) => {
    console.error(err);
    titleEl.textContent = "Ошибка подключения к Firebase";
    contentEl.innerHTML = "<p>Проверь правила доступа (Rules) в Realtime Database.</p>";
  }
);
