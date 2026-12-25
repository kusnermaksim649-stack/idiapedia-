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

let articles = {};
let trash = {};
let currentId = "main";
let editingId = null;

// Элементы DOM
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
const deleteWordWrap = document.getElementById("delete-word-wrap");
const editDeleteWordInput = document.getElementById("edit-delete-word");
const editInfoboxInput = document.getElementById("edit-infobox");
const editContentInput = document.getElementById("edit-content");
const cancelEditBtn = document.getElementById("cancel-edit-btn");

const recentListEl = document.getElementById("recent-list");
const trashListEl = document.getElementById("trash-list");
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
  viewTrash.classList.toggle("hidden", mode !== "trash");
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
          const date = art.updatedAt
            ? new Date(art.updatedAt).toLocaleString("ru-RU")
            : "неизвестно";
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

  if (!entries.length) {
    trashListEl.innerHTML = "<li>Корзина пуста.</li>";
    return;
  }

  trashListEl.innerHTML = entries
    .map(([id, art]) => {
      const date = art.deletedAt
        ? new Date(art.deletedAt).toLocaleString("ru-RU")
        : "неизвестно";
      return `
        <li class="trash-item">
          <div class="trash-item-info">
            <strong>${escapeHtml(art.title || id)}</strong>
            <span>ID: ${escapeHtml(id)} · Удалено: ${date}</span>
          </div>
          <div class="trash-item-actions">
            <button class="secondary-btn" data-restore="${escapeHtml(id)}">Восстановить</button>
            <button class="danger-btn" data-purge="${escapeHtml(id)}">Удалить навсегда</button>
          </div>
        </li>`;
    })
    .join("");
}

function renderArticle(id) {
  currentId = id;
  const art = articles[id];

  if (!art) {
    categoryEl.textContent = "";
    titleEl.textContent =
      id === "main" ? "Добро пожаловать в Идиапедию" : `Статья «${id}» не найдена`;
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
  deleteBtn.classList.toggle("hidden", id === "main");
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
  if (hash === "trash") {
    renderTrash();
    showView("trash");
    return;
  }
  renderArticle(hash);
}

// События
menuToggle.addEventListener("click", () => sidebar.classList.toggle("open"));
editBtn.addEventListener("click", () => openEditor(currentId));
newArticleBtn.addEventListener("click", () => openEditor(null));
cancelEditBtn.addEventListener("click", () => handleRoute());

// Перенос статьи в корзину с проверкой кодового слова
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
  } else if (!confirm(`Перенести статью «${art.title || currentId}» в корзину?`)) {
    return;
  }

  try {
    await set(ref(db, `trash/${currentId}`), {
      ...art,
      deletedAt: Date.now()
    });
    await remove(ref(db, `articles/${currentId}`));
    showToast("Статья перенесена в корзину");
    location.hash = "#main";
  } catch (err) {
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
