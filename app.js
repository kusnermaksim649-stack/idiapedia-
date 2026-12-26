const DB_URL = "https://idiapedia-default-rtdb.firebaseio.com";

let articles = {};
let trash = {};
let currentId = "main";
let editingId = null;

const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s || "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
const slug = (s) =>
  s.toLowerCase().trim().replace(/[^a-z0-9а-яё_-]+/g, "-").replace(/^-+|-+$/g, "");

function toast(msg) {
  const el = $("toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(toast.t);
  toast.t = setTimeout(() => el.classList.add("hidden"), 2500);
}

async function dbGet(path) {
  const res = await fetch(`${DB_URL}/${path}.json`, { cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function dbPut(path, data) {
  const res = await fetch(`${DB_URL}/${path}.json`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data)
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function dbPatch(path, data) {
  const res = await fetch(`${DB_URL}/${path}.json`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data)
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function dbDelete(path) {
  const res = await fetch(`${DB_URL}/${path}.json`, { method: "DELETE" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

function formatInline(raw) {
  return esc(raw)
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, t, u) => `<a href="${esc(u)}" target="_blank" rel="noopener">${t}</a>`)
    .replace(/\[\[([^\]]+)\]\]/g, (_, t) => {
      const clean = t.trim();
      const found = Object.entries(articles).find(
        ([id, a]) => id.toLowerCase() === clean.toLowerCase() || (a.title || "").toLowerCase() === clean.toLowerCase()
      );
      return found
        ? `<a href="#${encodeURIComponent(found[0])}">${clean}</a>`
        : `<a href="#${encodeURIComponent(slug(clean))}" class="missing-link">${clean}</a>`;
    })
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/__([^_]+)__/g, "<u>$1</u>")
    .replace(/~~([^~]+)~~/g, "<del>$1</del>")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/(^|[\s(])\*([^*]+)\*(?=[\s).,!?:;]|$)/g, "$1<em>$2</em>");
}

function formatContent(raw) {
  const lines = String(raw || "").split("\n");
  const out = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (/^-{3,}\s*$/.test(line.trim())) { out.push("<hr>"); i++; continue; }
    if (/^\s*>\s?/.test(line)) {
      const q = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) q.push(lines[i++].replace(/^\s*>\s?/, ""));
      out.push(`<blockquote>${q.map(formatInline).join("<br>")}</blockquote>`);
      continue;
    }
    if (!line.trim()) { i++; continue; }
    if (line.startsWith("## ")) { out.push(`<h2>${formatInline(line.slice(3))}</h2>`); i++; continue; }
    const p = [];
    while (i < lines.length && lines[i].trim() && !/^-{3,}\s*$/.test(lines[i].trim()) && !/^\s*>\s?/.test(lines[i]) && !lines[i].startsWith("## ")) {
      p.push(lines[i++]);
    }
    out.push(`<p>${p.map(formatInline).join("<br>")}</p>`);
  }
  return out.join("");
}

function setView(name) {
  for (const v of ["article", "articles", "editor", "recent", "trash"]) {
    $(`view-${v}`).classList.toggle("hidden", v !== name);
  }
  window.scrollTo({ top: 0 });
}

function updateCategoryOptions() {
  const select = $("category-filter");
  const current = select.value;
  const cats = [...new Set(Object.values(articles).map((a) => (a.category || "").trim()).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, "ru"));
  select.innerHTML = `<option value="">Все разделы</option>` + cats.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("");
  select.value = cats.includes(current) ? current : "";
}

function renderArticlesList() {
  updateCategoryOptions();
  const q = $("list-search").value.trim().toLowerCase();
  const cat = $("category-filter").value;

  const all = Object.entries(articles).sort((a, b) => (a[1].title || a[0]).localeCompare(b[1].title || b[0], "ru"));
  $("article-count").textContent = all.length;

  const filtered = all.filter(([id, a]) => {
    const matchCat = !cat || (a.category || "").trim() === cat;
    const matchQ = !q || `${id} ${a.title || ""} ${a.category || ""} ${a.content || ""}`.toLowerCase().includes(q);
    return matchCat && matchQ;
  });

  $("article-list").innerHTML = filtered.length
    ? filtered.map(([id, a]) => `
        <li class="list-item">
          <div>
            <a href="#${encodeURIComponent(id)}">${esc(a.title || id)}</a>
            <small>${esc(a.category || "Без раздела")} · ID: ${esc(id)}</small>
          </div>
          <a href="#${encodeURIComponent(id)}" class="secondary-btn">Открыть</a>
        </li>`).join("")
    : `<li class="list-item"><small>Ничего не найдено.</small></li>`;
}

function renderRecent() {
  const list = Object.entries(articles).sort((a, b) => (b[1].updatedAt || 0) - (a[1].updatedAt || 0));
  $("recent-list").innerHTML = list.length
    ? list.map(([id, a]) => `
        <li class="list-item">
          <div>
            <a href="#${encodeURIComponent(id)}">${esc(a.title || id)}</a>
            <small>${esc(a.category || "Без раздела")}</small>
          </div>
          <small>${a.updatedAt ? new Date(a.updatedAt).toLocaleString("ru-RU") : ""}</small>
        </li>`).join("")
    : `<li class="list-item"><small>Пока нет ни одной статьи.</small></li>`;
}

function renderTrash() {
  const list = Object.entries(trash).sort((a, b) => (b[1].deletedAt || 0) - (a[1].deletedAt || 0));
  $("trash-count").textContent = list.length;
  $("trash-list").innerHTML = list.length
    ? list.map(([id, a]) => `
        <li class="list-item">
          <div>
            <strong>${esc(a.title || id)}</strong>
            <small>ID: ${esc(id)}</small>
          </div>
          <div class="item-actions">
            <button class="secondary-btn" data-restore="${esc(id)}">Восстановить</button>
            <button class="danger-btn" data-purge="${esc(id)}">Удалить навсегда</button>
          </div>
        </li>`).join("")
    : `<li class="list-item"><small>Корзина пуста.</small></li>`;
}

function renderArticle(id) {
  currentId = id;
  const art = articles[id];
  const isMain = id === "main";
  if (!art) {
    $("article-category").textContent = "";
    $("article-title").textContent = isMain ? "Идиапедия" : `Статья «${id}» не найдена`;
    $("article-meta").textContent = "";
    $("article-content").innerHTML = "<p>Нажмите <strong>«Редактировать»</strong> или <strong>«+ Статья»</strong>, чтобы создать страницу.</p>";
    $("delete-btn").classList.add("hidden");
    setView("article");
    return;
  }
  $("article-category").textContent = art.category || "";
  $("article-title").textContent = art.title || id;
  $("article-meta").textContent = art.updatedAt ? "Изменено: " + new Date(art.updatedAt).toLocaleString("ru-RU") : "";
  $("article-content").innerHTML = formatContent(art.content || "");
  $("delete-btn").classList.toggle("hidden", isMain);
  setView("article");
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
  $("edit-title").value = art?.title || "";
  $("edit-category").value = art?.category || "";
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

function route() {
  const h = decodeURIComponent(location.hash.replace(/^#/, "")) || "main";
  if (h === "articles") { renderArticlesList(); setView("articles"); return; }
  if (h === "recent") { renderRecent(); setView("recent"); return; }
  if (h === "trash") { renderTrash(); setView("trash"); return; }
  renderArticle(h);
}

async function syncAll() {
  try {
    const [a, t] = await Promise.all([dbGet("articles"), dbGet("trash").catch(() => ({}))]);
    articles = a || {};
    trash = t || {};
    renderTrash();
    route();
  } catch (err) {
    $("article-title").textContent = "Ошибка загрузки базы";
    $("article-content").innerHTML = `<p>${esc(err.message)} <button id="retry-btn" class="secondary-btn">Повторить</button></p>`;
    $("retry-btn")?.addEventListener("click", syncAll);
    setView("article");
  }
}

$("edit-btn").onclick = () => openEditor(currentId);
$("new-article-btn").onclick = () => openEditor(null);
$("cancel-edit-btn").onclick = route;
$("list-search").oninput = renderArticlesList;
$("category-filter").onchange = renderArticlesList;

document.querySelectorAll(".editor-toolbar button[data-fmt]").forEach((b) => {
  b.onclick = () => {
    const f = b.dataset.fmt;
    if (f === "h2") wrap("\n## ", "\n");
    if (f === "bold") wrap("**", "**");
    if (f === "italic") wrap("*", "*");
    if (f === "underline") wrap("__", "__");
    if (f === "strike") wrap("~~", "~~");
    if (f === "code") wrap("`", "`");
    if (f === "quote") wrap("> ");
    if (f === "hr") wrap("\n---\n", "");
    if (f === "wikilink") wrap("[[", "]]");
    if (f === "tglink") {
      const u = prompt("Ссылка:", "https://");
      if (u) wrap("[", `](${u.trim()})`);
    }
  };
});

$("delete-btn").onclick = async () => {
  const art = articles[currentId];
  if (!art || currentId === "main") return;
  if (art.deleteWord && prompt("Кодовое слово для удаления:")?.trim() !== art.deleteWord) return toast("Неверное слово");
  await dbPut(`trash/${currentId}`, { ...art, deletedAt: Date.now() });
  await dbDelete(`articles/${currentId}`);
  location.hash = "#articles";
  await syncAll();
  toast("Статья перенесена в корзину");
};

$("trash-list").onclick = async (e) => {
  const r = e.target.dataset.restore;
  const p = e.target.dataset.purge;
  if (r && trash[r]) {
    const { deletedAt, ...d } = trash[r];
    await dbPut(`articles/${r}`, { ...d, updatedAt: Date.now() });
    await dbDelete(`trash/${r}`);
    await syncAll();
    toast("Восстановлено");
  }
  if (p && trash[p]) {
    if (trash[p].deleteWord && prompt("Кодовое слово:")?.trim() !== trash[p].deleteWord) return toast("Неверное слово");
    await dbDelete(`trash/${p}`);
    await syncAll();
    toast("Удалено навсегда");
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
    content: $("edit-content").value,
    updatedAt: Date.now()
  };

  if (isNew) {
    const w = $("edit-delete-word").value.trim();
    if (!w) return toast("Нужно кодовое слово");
    await dbPut(`articles/${id}`, { ...data, deleteWord: w });
  } else {
    await dbPatch(`articles/${id}`, data);
  }
  location.hash = `#${encodeURIComponent(id)}`;
  await syncAll();
  toast("Сохранено");
};

window.addEventListener("hashchange", route);
syncAll();
