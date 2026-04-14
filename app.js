function esc(str) {
  if (typeof str !== "string") return "";
  const d = document.createElement("div");
  d.textContent = str;
  return d.innerHTML;
}

function isValidUrl(str) {
  try {
    const u = new URL(str);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

function validateWorkspace(ws) {
  if (!ws || typeof ws !== "object") return false;
  if (typeof ws.name !== "string" || ws.name.length > 200) return false;
  if (!Array.isArray(ws.tabs)) return false;
  return true;
}

function validateTag(tag) {
  if (!tag || typeof tag !== 'object') return false;
  if (typeof tag.name !== 'string' || tag.name.length > 50) return false;
  if (typeof tag.color !== 'string' || tag.color.length > 10) return false;
  return true;
}

const COLORS = [
  "#f59e0b",
  "#10b981",
  "#ef4444",
  "#3b82f6",
  "#8b5cf6",
  "#f97316",
  "#14b8a6",
  "#ec4899",
  "#6b7280",
  "#84cc16",
  "#06b6d4",
  "#e11d48",
];

let state = { workspaces: [], tags: [], settings: { theme: "dark" } };
let ui = {
  searchQuery: "",
  activeTag: null,
  sortBy: "updatedAt",
  selectMode: false,
  selectedIds: new Set(),
  expandedId: null,
  editingId: null,
  modalTags: [],
  modalColor: COLORS[0],
  modalTabs: [],
  pendingConfirm: null,
};

// Async Chrome Storage integration
async function saveState() {
  await chrome.storage.local.set({ ws_manager_data: state });
}

async function loadState() {
  const data = await chrome.storage.local.get("ws_manager_data");
  if (data.ws_manager_data) {
    state = data.ws_manager_data;
  }
}

// React instantly when saving from Popup
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.ws_manager_data) {
    state = changes.ws_manager_data.newValue;
    render();
  }
});

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).substr(2, 5);
}
function getDomain(url) {
  try {
    return new URL(url).hostname.replace("www.", "");
  } catch {
    return "";
  }
}
function getFaviconUrl(url) {
  try {
    new URL(url);
    return "chrome://favicon/size/32@1x/" + url;
  } catch {
    return "";
  }
}

function autoTitle(url) {
  const domain = getDomain(url);
  if (!domain) return "Untitled";
  const parts = domain.split(".");
  const name = parts.length > 2 ? parts[parts.length - 2] : parts[0];
  return name.charAt(0).toUpperCase() + name.slice(1);
}

function formatDate(ts) {
  const d = new Date(ts);
  const diff = new Date() - d;
  if (diff < 60000) return "Just now";
  if (diff < 3600000) return Math.floor(diff / 60000) + "m ago";
  if (diff < 86400000) return Math.floor(diff / 3600000) + "h ago";
  if (diff < 604800000) return Math.floor(diff / 86400000) + "d ago";
  return d.toLocaleDateString();
}

function toast(message, type = "info") {
  const container = document.getElementById("toast-container");
  const icons = {
    info: "fa-info-circle text-blue-400",
    success: "fa-check-circle text-green-400",
    warning: "fa-exclamation-circle text-amber-400",
    error: "fa-times-circle text-red-400",
  };
  const el = document.createElement("div");
  el.className = "toast";
  el.innerHTML = `<i class="fas ${icons[type]}"></i><span class="text-txt-0">${esc(message)}</span>`;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3000);
}

function getFilteredWorkspaces() {
  let list = state.workspaces.slice();
  if (ui.activeTag === "pinned") list = list.filter((w) => w.pinned);
  else if (ui.activeTag)
    list = list.filter((w) => w.tags.includes(ui.activeTag));

  if (ui.searchQuery) {
    let q = ui.searchQuery.toLowerCase();
    list = list.filter(
      (w) =>
        w.name.toLowerCase().includes(q) ||
        w.tabs.some(
          (t) =>
            t.title.toLowerCase().includes(q) ||
            t.url.toLowerCase().includes(q),
        ),
    );
  }

  list.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    switch (ui.sortBy) {
      case "updatedAt":
        return b.updatedAt - a.updatedAt;
      case "createdAt":
        return b.createdAt - a.createdAt;
      case "name":
        return a.name.localeCompare(b.name);
      case "nameDesc":
        return b.name.localeCompare(a.name);
      case "tabCount":
        return b.tabs.length - a.tabs.length;
      case "tabCountAsc":
        return a.tabs.length - b.tabs.length;
      default:
        return 0;
    }
  });
  return list;
}

function getTagById(id) {
  return state.tags.find((t) => t.id === id);
}

function render() {
  renderSidebar();
  renderGrid();
  renderActiveFilterBar();
  renderBulkActions();
}

function renderSidebar() {
  document.getElementById("tag-nav-list").innerHTML = state.tags
    .map((tag) => {
      let count = state.workspaces.filter((w) =>
        w.tags.includes(tag.id),
      ).length;
      let active = ui.activeTag === tag.id;
      return `<button data-click="setActiveTag" data-arg="${esc(tag.id)}" class="w-full flex items-center gap-2.5 px-3 py-1.5 rounded-lg text-xs transition-all ${active ? "bg-surface-2 text-txt-0" : "hover:bg-surface-2 text-txt-1"}">
      <span class="w-2 h-2 rounded-full flex-shrink-0" style="background:${esc(tag.color)}"></span>
      <span class="truncate pointer-events-none">${esc(tag.name)}</span>
      <span class="ml-auto text-txt-2 font-mono text-[11px] pointer-events-none">${count}</span>
    </button>`;
    })
    .join("");

  document.getElementById("count-all").textContent = state.workspaces.length;
  document.getElementById("count-pinned").textContent = state.workspaces.filter(
    (w) => w.pinned,
  ).length;
}

function renderGrid() {
  let list = getFilteredWorkspaces();
  if (list.length === 0) {
    document.getElementById("workspace-grid").innerHTML = "";
    document.getElementById("empty-state").classList.remove("hidden");
    return;
  }
  document.getElementById("empty-state").classList.add("hidden");

  let pinnedHtml = "";
  let unpinnedHtml = "";

  // 1. Build the HTML for each card and separate them
  list.forEach((ws, i) => {
    let isSelected = ui.selectedIds.has(ws.id);
    let tagsHtml = ws.tags
      .map((tid) => getTagById(tid))
      .filter((t) => t)
      .map(
        (t) =>
          `<span class="text-[10px] px-2 py-0.5 rounded-full font-medium" style="background:${esc(t.color)}15;color:${esc(t.color)}">${esc(t.name)}</span>`,
      )
      .join("");

    let cardHtml = `
      <div class="ws-card ${ws.pinned ? "pinned " : ""}animate-in" style="animation-delay:${(i % 10) * 40}ms" data-click="handleCardClick" data-arg="${esc(ws.id)}">
        <div class="color-bar pointer-events-none" style="background:${esc(ws.color)}"></div>
        <span class="pin-badge pointer-events-none"><i class="${ws.pinned ? 'fas' : 'far'} fa-thumbtack"></i></span>
        ${ui.selectMode ? `<div class="absolute top-2.5 left-2.5 z-10" data-click="stopPropagation"><div class="checkbox ${isSelected ? "checked" : ""}" data-click="toggleSelect" data-arg="${esc(ws.id)}">${isSelected ? '<i class="fas fa-check text-[9px] text-black pointer-events-none"></i>' : ""}</div></div>` : ""}
        <div class="p-4 ${ui.selectMode ? "pl-10" : ""} pointer-events-none">
          <h3 class="text-sm font-semibold mb-2 truncate pr-6">${esc(ws.name)}</h3>
          <div class="favicon-row mb-3">
            ${ws.tabs
              .slice(0, 7)
              .map(
                (t) =>
                  `<img src="${esc(getFaviconUrl(t.url))}" loading="lazy">`,
              )
              .join("")}
            ${ws.tabs.length > 7 ? `<div class="favicon-overflow">+${ws.tabs.length - 7}</div>` : ""}
          </div>
          ${tagsHtml ? `<div class="flex flex-wrap gap-1 mb-3">${tagsHtml}</div>` : ""}
          <div class="flex items-center justify-between text-[11px] text-txt-2">
            <span><i class="far fa-window-restore mr-1"></i>${ws.tabs.length} tabs</span>
            <span>${formatDate(ws.updatedAt)}</span>
          </div>
        </div>
      </div>
    `;

    if (ws.pinned) pinnedHtml += cardHtml;
    else unpinnedHtml += cardHtml;
  });

  // 2. Combine the sections with full-width headers
  let finalHtml = "";

  if (pinnedHtml) {
    finalHtml += `
      <div class="col-span-full mb-1 mt-2 first:mt-0">
        <h2 class="text-xs font-bold text-txt-1 uppercase tracking-wider flex items-center gap-2">
          <i class="fas fa-thumbtack text-accent"></i> Pinned
        </h2>
      </div>
      ${pinnedHtml}
    `;
  }

  if (unpinnedHtml) {
    // Add a separator line if Pinned workspaces also exist above this
    if (pinnedHtml) {
       finalHtml += `
        <div class="col-span-full mb-1 mt-6 border-t border-edge pt-6">
          <h2 class="text-xs font-bold text-txt-1 uppercase tracking-wider flex items-center gap-2">
            <i class="fas fa-layer-group"></i> Workspaces
          </h2>
        </div>
      `;
    }
    finalHtml += unpinnedHtml;
  }

  document.getElementById("workspace-grid").innerHTML = finalHtml;
}

function renderActiveFilterBar() {
  let bar = document.getElementById("active-filter-bar");
  if (!ui.activeTag && !ui.searchQuery) {
    bar.classList.add("hidden");
    return;
  }
  bar.classList.remove("hidden");
  let label =
    ui.activeTag === "pinned"
      ? "Showing pinned"
      : ui.activeTag
        ? "Filtered by tag: " + getTagById(ui.activeTag)?.name
        : "";
  if (ui.searchQuery)
    label += (label ? " · " : "") + `Search: "${ui.searchQuery}"`;
  document.getElementById("active-filter-text").textContent = label;
}

function renderBulkActions() {
  let bar = document.getElementById("bulk-actions");
  if (ui.selectMode && ui.selectedIds.size > 0) {
    bar.classList.remove("hidden");
    bar.classList.add("flex");
    document.getElementById("bulk-count").textContent =
      ui.selectedIds.size + " selected";
  } else {
    bar.classList.add("hidden");
    bar.classList.remove("flex");
  }
}

function handleCardClick(event, id) {
  if (ui.selectMode) toggleSelect(id);
  else openExpandedModal(id);
}

function toggleSelectMode() {
  ui.selectMode = !ui.selectMode;
  ui.selectedIds.clear();
  document.getElementById("select-mode-btn").innerHTML = ui.selectMode
    ? '<i class="fas fa-check-square text-accent"></i>'
    : '<i class="far fa-check-square"></i>';
  render();
}
function toggleSelect(id) {
  ui.selectedIds.has(id) ? ui.selectedIds.delete(id) : ui.selectedIds.add(id);
  render();
}
function clearSelection() {
  ui.selectedIds.clear();
  render();
}
function bulkDelete() {
  openConfirmModal("Delete selected?", "Cannot be undone.", async () => {
    state.workspaces = state.workspaces.filter(
      (w) => !ui.selectedIds.has(w.id),
    );
    ui.selectedIds.clear();
    await saveState();
    render();
  });
}

function openExpandedModal(id) {
  ui.expandedId = id;
  let ws = state.workspaces.find((w) => w.id === id);
  document.getElementById("exp-color").style.background = ws.color;
  document.getElementById("exp-title").textContent = ws.name;
  document.getElementById("exp-meta").textContent =
    `Created ${formatDate(ws.createdAt)} · Updated ${formatDate(ws.updatedAt)}`;

  document.getElementById("exp-tags").innerHTML = ws.tags
    .map((tid) => getTagById(tid))
    .filter((t) => t)
    .map(
      (t) =>
        `<span class="tag-pill text-[11px]" style="background:${esc(t.color)}15;color:${esc(t.color)}"><span class="w-1.5 h-1.5 rounded-full" style="background:${esc(t.color)}"></span>${esc(t.name)}</span>`,
    )
    .join("");
  document.getElementById("exp-pin-btn").innerHTML = ws.pinned
    ? '<i class="fas fa-thumbtack text-accent pointer-events-none"></i> Unpin'
    : '<i class="far fa-thumbtack pointer-events-none"></i> Pin';
  renderExpandedTabs(ws);
  document.getElementById("expanded-modal").classList.add("open");
}

function renderExpandedTabs(ws) {
  document.getElementById("exp-tab-count").textContent =
    `${ws.tabs.length} tabs`;
  if (ws.tabs.length === 0) {
    document.getElementById("exp-tabs").innerHTML =
      '<p class="text-xs text-txt-2 py-6">No tabs</p>';
    return;
  }
  document.getElementById("exp-tabs").innerHTML = ws.tabs
    .map(
      (t, i) => `
    <div class="tab-item">
      <span class="text-[10px] text-txt-2 font-mono w-5 text-right flex-shrink-0">${i + 1}</span>
      <img src="${esc(getFaviconUrl(t.url))}" loading="lazy">
      <div class="flex-1 min-w-0 pointer-events-none"><div class="text-xs font-medium truncate">${esc(t.title)}</div><div class="text-[10px] text-txt-2 truncate">${esc(t.url)}</div></div>
      <a href="${isValidUrl(t.url) ? esc(t.url) : '#'}" target="_blank" rel="noopener" class="text-txt-2 hover:text-accent p-1 z-10"><i class="fas fa-external-link-alt text-[10px]"></i></a>
      <span class="tab-remove z-10" data-click="removeTabFromExpanded" data-arg="${esc(t.id)}"><i class="fas fa-times text-[10px] pointer-events-none"></i></span>
    </div>`,
    )
    .join("");
}

async function removeTabFromExpanded(tabId) {
  let ws = state.workspaces.find((w) => w.id === ui.expandedId);
  ws.tabs = ws.tabs.filter((t) => t.id !== tabId);
  ws.updatedAt = Date.now();
  await saveState();
  renderExpandedTabs(ws);
  render();
}
function openAddTabToExpanded() {
  if (document.getElementById("exp-add-input")) return;
  let addRow = document.createElement("div");
  addRow.id = "exp-add-input";
  addRow.className = "flex gap-2 p-2 bg-surface-2 rounded-lg mt-2";
  addRow.innerHTML =
    '<input type="url" placeholder="https://..." class="input text-xs flex-1" id="exp-add-url"><input type="text" placeholder="Title" class="input text-xs" style="width:120px" id="exp-add-title"><button data-click="confirmAddTabExpanded" class="btn btn-primary btn-sm"><i class="fas fa-plus pointer-events-none"></i></button><button data-click="removeAddTabInput" class="btn btn-ghost btn-sm"><i class="fas fa-times pointer-events-none"></i></button>';
  let c = document.getElementById("exp-tabs");
  c.parentNode.insertBefore(addRow, c.nextSibling);
  document.getElementById("exp-add-url").focus();
}

async function confirmAddTabExpanded() {
  let url = document.getElementById("exp-add-url").value.trim();
  if (!url) return;
  if (!url.startsWith("http")) url = "https://" + url;
  let ws = state.workspaces.find((w) => w.id === ui.expandedId);
  ws.tabs.push({
    id: uid(),
    url: url,
    title:
      document.getElementById("exp-add-title").value.trim() || autoTitle(url),
  });
  ws.updatedAt = Date.now();
  await saveState();
  renderExpandedTabs(ws);
  render();
  document.getElementById("exp-add-input").remove();
}

async function togglePinFromExpanded() {
  let ws = state.workspaces.find((w) => w.id === ui.expandedId);
  ws.pinned = !ws.pinned;
  await saveState();
  document.getElementById("exp-pin-btn").innerHTML = ws.pinned
    ? '<i class="fas fa-thumbtack text-accent"></i> Unpin'
    : '<i class="far fa-thumbtack"></i> Pin';
  render();
}
function deleteFromExpanded() {
  openConfirmModal("Delete workspace?", "", async () => {
    state.workspaces = state.workspaces.filter((w) => w.id !== ui.expandedId);
    await saveState();
    closeExpandedModal();
    render();
  });
}
function editFromExpanded() {
  let id = ui.expandedId;
  closeExpandedModal();
  setTimeout(() => openWorkspaceModal(id), 150);
}
async function duplicateFromExpanded() {
  let ws = state.workspaces.find((w) => w.id === ui.expandedId);
  let clone = JSON.parse(JSON.stringify(ws));
  clone.id = uid();
  clone.name += " (Copy)";
  clone.tabs.forEach((t) => (t.id = uid()));
  state.workspaces.unshift(clone);
  await saveState();
  closeExpandedModal();
  render();
}
function closeExpandedModal() {
  document.getElementById("expanded-modal").classList.remove("open");
}

// NEW FEATURE: Open entirely in a new Window
async function openWorkspaceWindow() {
  let wsToOpen = state.workspaces.find((w) => w.id === ui.expandedId);
  if (wsToOpen && wsToOpen.tabs.length > 0) {
    // Add this new tracking line
    await chrome.storage.local.set({ lastOpenedWorkspaceId: wsToOpen.id });
    chrome.windows.create({ url: wsToOpen.tabs.map((t) => t.url) });
    toast("Workspace opened", "success");
  } else {
    toast("No tabs in this workspace", "warning");
  }
}

// NEW FEATURE: Save Current Window
function saveCurrentWindow() {
  chrome.tabs.query({ currentWindow: true }, function (tabs) {
    let validTabs = tabs.filter((t) => !t.url.startsWith("chrome://"));
    if (validTabs.length === 0) {
      toast("No valid tabs to save.", "warning");
      return;
    }
    openWorkspaceModal();
    document.getElementById("ws-name").value =
      "Saved Window " +
      new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    ui.modalTabs = validTabs.map((t) => ({
      id: uid(),
      url: t.url,
      title: t.title,
    }));
    renderModalTabs();
  });
}

function rgbToHex(rgb) {
  if (!rgb) return "";
  if (rgb.startsWith("#")) return rgb.toLowerCase();
  let match = rgb.match(/\d+/g);
  if (!match || match.length < 3) return rgb;
  return (
    "#" +
    parseInt(match[0], 10).toString(16).padStart(2, "0") +
    parseInt(match[1], 10).toString(16).padStart(2, "0") +
    parseInt(match[2], 10).toString(16).padStart(2, "0")
  );
}

function openWorkspaceModal(editId) {
  ui.editingId = typeof editId === 'string' ? editId : null;
  document.getElementById('ws-modal-title').textContent = ui.editingId ? 'Edit Workspace' : 'New Workspace';
  document.getElementById('ws-colors').innerHTML = COLORS.map(c => `<div class="color-dot" style="background:${c}" data-click="selectModalColor" data-arg="${c}"></div>`).join('');
  
  if (ui.editingId) {
    let ws = state.workspaces.find(w => w.id === ui.editingId);
    document.getElementById('ws-name').value = ws.name; 
    ui.modalColor = ws.color; 
    ui.modalTags = ws.tags.slice(); 
    ui.modalTabs = ws.tabs.map(t => ({ id: t.id, url: t.url, title: t.title }));
  } else {
    // If opened via Save Current Window, the name might already be populated
    if(!document.getElementById('ws-name').value.startsWith('Saved Window')) {
      document.getElementById('ws-name').value = '';
    }
    ui.modalColor = COLORS[Math.floor(Math.random() * COLORS.length)]; 
    ui.modalTags = []; 
    if(!ui.modalTabs.length) ui.modalTabs = [];
  }
  selectModalColor(ui.modalColor); 
  renderModalTags(); 
  renderModalTabs();
  document.getElementById('workspace-modal').classList.add('open');
}

function selectModalColor(color) { 
  ui.modalColor = color; 
  document.querySelectorAll('#ws-colors .color-dot').forEach(d => d.classList.toggle('selected', rgbToHex(d.style.background) === color.toLowerCase())); 
}

// Renders tags inside the Modal AND updates the dropdown options
function renderModalTags() { 
  document.getElementById('ws-tags').innerHTML = ui.modalTags.map(tid => getTagById(tid)).filter(t=>t).map(t => `<span class="tag-pill text-[11px]" style="background:${esc(t.color)}15;color:${esc(t.color)}"><span class="w-1.5 h-1.5 rounded-full pointer-events-none" style="background:${esc(t.color)}"></span>${esc(t.name)} <i class="fas fa-times ml-1 cursor-pointer" data-click="removeModalTag" data-arg="${esc(t.id)}"></i></span>`).join(''); 
  
  // Populate the Dropdown with tags NOT already added
  let availableTags = state.tags.filter(t => !ui.modalTags.includes(t.id));
  let sel = document.getElementById('ws-tag-select');
  sel.innerHTML = '<option value="">-- Select an existing tag --</option>' + availableTags.map(t => `<option value="${t.id}">${esc(t.name)}</option>`).join('');
}

function removeModalTag(tid) { 
  ui.modalTags = ui.modalTags.filter(t => t !== tid); 
  renderModalTags(); 
}

// Triggered by the Dropdown "Add Tag" button
function addSelectedTagToWorkspace() {
  let select = document.getElementById('ws-tag-select');
  let tagId = select.value;
  if (!tagId) return;
  if (!ui.modalTags.includes(tagId)) { 
    ui.modalTags.push(tagId); 
    renderModalTags(); 
  }
  select.value = '';
}

// Triggered by the "Create Tag" button next to the text input
async function createNewTagForWorkspace() {
  let name = document.getElementById('ws-new-tag').value.trim(); 
  if (!name) return;
  let tag = state.tags.find(t => t.name.toLowerCase() === name.toLowerCase());
  
  // If it doesn't exist, create it in state first
  if (!tag) { 
    tag = { id: uid(), name: name, color: '#f59e0b' }; 
    state.tags.push(tag); 
    await saveState(); 
  }
  
  // Then add it to the workspace modal
  if (!ui.modalTags.includes(tag.id)) { 
    ui.modalTags.push(tag.id); 
    renderModalTags(); 
  }
  document.getElementById('ws-new-tag').value = ''; 
  renderSidebar();
}

function renderModalTabs() { 
  document.getElementById('ws-tabs-list').innerHTML = ui.modalTabs.map((t, i) => `<div class="tab-item"><img src="${esc(getFaviconUrl(t.url))}" loading="lazy"><div class="flex-1 min-w-0 pointer-events-none"><div class="text-xs truncate">${esc(t.title)}</div><div class="text-[10px] text-txt-2 truncate">${esc(t.url)}</div></div><span class="tab-remove z-10" data-click="removeModalTab" data-arg="${i}"><i class="fas fa-times text-[10px] pointer-events-none"></i></span></div>`).join(''); 
}

function removeModalTab(i) { 
  ui.modalTabs.splice(i, 1); 
  renderModalTabs(); 
}

// The exact function you posted (works perfectly!)
function addTabToWorkspace() {
  let url = document.getElementById('ws-tab-url').value.trim(); 
  if (!url) return;
  if (!url.startsWith('http')) url = 'https://' + url;
  ui.modalTabs.push({ 
    id: uid(), 
    url: url, 
    title: document.getElementById('ws-tab-title').value.trim() || autoTitle(url) 
  });
  renderModalTabs(); 
  document.getElementById('ws-tab-url').value = ''; 
  document.getElementById('ws-tab-title').value = '';
}

async function saveWorkspace() {
  let name = document.getElementById('ws-name').value.trim(); 
  if (!name) return toast('Enter a name', 'warning');
  
  if (ui.editingId) {
    let ws = state.workspaces.find(w => w.id === ui.editingId);
    ws.name = name; 
    ws.color = ui.modalColor; 
    ws.tags = ui.modalTags.slice(); 
    ws.tabs = ui.modalTabs.slice(); 
    ws.updatedAt = Date.now();
  } else {
    state.workspaces.unshift({ 
      id: uid(), 
      name, 
      color: ui.modalColor, 
      tags: ui.modalTags.slice(), 
      pinned: false, 
      createdAt: Date.now(), 
      updatedAt: Date.now(), 
      tabs: ui.modalTabs.slice() 
    });
  }
  await saveState(); 
  closeWorkspaceModal(); 
  render(); 
  toast('Saved', 'success'); 
  ui.modalTabs = [];
}

function closeWorkspaceModal() { 
  document.getElementById('workspace-modal').classList.remove('open'); 
  ui.modalTabs = []; 
}

function openTagManager() {
  renderTagManagerList();
  document.getElementById("tag-modal").classList.add("open");
}

// Updated with Color Picker Native Tool
function renderTagManagerList() {
  document.getElementById("tag-manager-list").innerHTML = state.tags
    .map(
      (tag) => `
    <div class="flex items-center gap-3 p-2.5 rounded-lg bg-surface-2">
      <div class="relative w-4 h-4 rounded-full overflow-hidden flex-shrink-0 cursor-pointer" style="background:${esc(tag.color)}; border: 1px solid var(--border)">
         <input type="color" value="${esc(rgbToHex(tag.color))}" class="absolute -inset-2 w-8 h-8 opacity-0 cursor-pointer" data-change="updateTagColor" data-arg="${esc(tag.id)}" title="Change Color">
      </div>
      <span class="text-xs font-medium flex-1">${esc(tag.name)}</span>
      <span class="text-[10px] text-txt-2 font-mono">${state.workspaces.filter((w) => w.tags.includes(tag.id)).length} ws</span>
      <button data-click="deleteTag" data-arg="${esc(tag.id)}" class="text-txt-2 hover:text-red-400 p-1"><i class="fas fa-trash-alt text-[10px] pointer-events-none"></i></button>
    </div>`,
    )
    .join("");
}

async function createTag() {
  let name = document.getElementById("tag-name-input").value.trim();
  if (!name) return;
  if (state.tags.some((t) => t.name.toLowerCase() === name.toLowerCase()))
    return toast("Tag exists", "warning");
  state.tags.push({
    id: uid(),
    name,
    color: document.getElementById("tag-color-input").value,
  });
  await saveState();
  renderTagManagerList();
  renderSidebar();
  document.getElementById("tag-name-input").value = "";
}
async function deleteTag(id) {
  state.workspaces.forEach((w) => (w.tags = w.tags.filter((t) => t !== id)));
  state.tags = state.tags.filter((t) => t.id !== id);
  await saveState();
  renderTagManagerList();
  renderSidebar();
  render();
}
function closeTagManager() {
  document.getElementById("tag-modal").classList.remove("open");
}

function openStatsModal() { 
  document.getElementById('stat-workspaces').textContent = state.workspaces.length;
  document.getElementById('stat-tabs').textContent = state.workspaces.reduce((acc, ws) => acc + ws.tabs.length, 0);
  let usedTags = new Set(); state.workspaces.forEach(w => w.tags.forEach(t => usedTags.add(t)));
  document.getElementById('stat-tags').textContent = usedTags.size;
  document.getElementById('stat-pinned').textContent = state.workspaces.filter(w => w.pinned).length;

  let dist = document.getElementById('stat-tag-dist');
  let tagCounts = {}; state.workspaces.forEach(w => w.tags.forEach(t => tagCounts[t] = (tagCounts[t] || 0) + 1));
  let sortedEntries = Object.entries(tagCounts).sort((a, b) => b[1] - a[1]);
  if (sortedEntries.length === 0) dist.innerHTML = '<p class="text-xs text-txt-2">No tags used yet</p>';
  else {
    let maxCount = sortedEntries[0][1]; let distHtml = '';
    sortedEntries.forEach(([tid, count]) => {
      let tag = getTagById(tid); if (!tag) return;
      let pct = (count / maxCount) * 100;
      distHtml += `<div class="flex items-center gap-3"><span class="w-2 h-2 rounded-full flex-shrink-0" style="background:${esc(tag.color)}"></span><span class="text-xs w-20 truncate">${esc(tag.name)}</span><div class="flex-1 h-2 bg-surface-3 rounded-full overflow-hidden"><div class="h-full rounded-full transition-all" style="width:${pct}%;background:${esc(tag.color)}"></div></div><span class="text-[11px] text-txt-2 font-mono w-6 text-right">${count}</span></div>`;
    });
    dist.innerHTML = distHtml;
  }
  
  // FIX: Read storage size directly from the live state
  let raw = JSON.stringify(state); 
  let bytes = new Blob([raw]).size;
  document.getElementById('stat-storage').textContent = `Using ${(bytes / 1024).toFixed(1)} KB of extension storage (${(bytes / (5 * 1024 * 1024) * 100).toFixed(2)}% of ~5MB limit)`;
  document.getElementById('stats-modal').classList.add('open');
}

function closeStatsModal() { document.getElementById('stats-modal').classList.remove('open'); }

function openImportExportModal() { 
  // FIX: Populate the Raw Data text box from the live state
  document.getElementById('ie-raw').value = JSON.stringify(state, null, 2);
  document.getElementById('ie-modal').classList.add('open'); 
}

function closeImportExportModal() { document.getElementById('ie-modal').classList.remove('open'); }

function exportData() {
  // FIX: Export directly from the live state
  let data = JSON.stringify(state, null, 2);
  let blob = new Blob([data], { type: 'application/json' });
  let url = URL.createObjectURL(blob); 
  let a = document.createElement('a'); 
  a.href = url; 
  a.download = 'workspaces-' + new Date().toISOString().split('T')[0] + '.json';
  document.body.appendChild(a); 
  a.click(); 
  document.body.removeChild(a); 
  URL.revokeObjectURL(url); 
  toast('Data exported successfully!', 'success');
}

function importData(event) {
  let file = event.target.files[0]; if (!file) return;
  let reader = new FileReader();
  reader.onload = async function(e) {
    try {
      let imported = JSON.parse(e.target.result);
      if (!imported.workspaces || !Array.isArray(imported.workspaces)) { toast('Invalid file format', 'error'); return; }
      let existingIds = {}; state.workspaces.forEach(w => existingIds[w.id] = true);
      let existingTagIds = {}; state.tags.forEach(t => existingTagIds[t.id] = true);
      let addedWs = 0, addedTags = 0;
      
      if (Array.isArray(imported.tags)) {
        imported.tags.forEach(tag => {
          if (!existingTagIds[tag.id] && validateTag(tag)) { state.tags.push(tag); existingTagIds[tag.id] = true; addedTags++; }
        });
      }
      imported.workspaces.forEach(ws => {
        if (!existingIds[ws.id] && validateWorkspace(ws)) {
          ws.tabs = ws.tabs.filter(t => typeof t.url === 'string' && isValidUrl(t.url));
          ws.tabs.forEach(t => { if (!t.id) t.id = uid(); });
          ws.tags = ws.tags.filter(tid => !!existingTagIds[tid]);
          state.workspaces.push(ws); addedWs++;
        }
      });
      
      await saveState(); 
      render();
      // Update the Raw text box if the modal is open
      document.getElementById('ie-raw').value = JSON.stringify(state, null, 2);
      toast(`Imported ${addedWs} workspaces and ${addedTags} tags`, 'success');
    } catch(err) { toast('Failed to parse file: ' + err.message, 'error'); }
  };
  reader.readAsText(file); 
  event.target.value = '';
}

function openConfirmModal(title, msg, onConfirm) {
  document.getElementById("confirm-title").textContent = title;
  document.getElementById("confirm-message").textContent = msg;
  ui.pendingConfirm = onConfirm;
  document.getElementById("confirm-modal").classList.add("open");
}
function confirmAction() {
  if (ui.pendingConfirm) ui.pendingConfirm();
  closeConfirmModal();
}
function closeConfirmModal() {
  document.getElementById("confirm-modal").classList.remove("open");
}

function handleSearch(query) {
  ui.searchQuery = query;
  render();
}
function setActiveTag(tagId) {
  ui.activeTag = ui.activeTag === tagId ? null : tagId;
  render();
}
function clearFilter() {
  ui.activeTag = null;
  ui.searchQuery = "";
  document.getElementById("search-input").value = "";
  render();
}
async function toggleTheme() {
  let next =
    document.documentElement.getAttribute("data-theme") === "dark"
      ? "light"
      : "dark";
  state.settings.theme = next;
  await saveState();
  applyTheme();
}
function applyTheme() {
  document.documentElement.setAttribute(
    "data-theme",
    state.settings.theme || "dark",
  );
}

document.addEventListener("click", (e) => {
  if (e.target.classList.contains("modal-backdrop")) {
    e.target.classList.remove("open");
    return;
  }
  let el = e.target.closest("[data-click]");
  if (!el) return;
  let action = el.getAttribute("data-click"),
    arg = el.getAttribute("data-arg");
  switch (action) {
    case "setActiveTag":
      setActiveTag(arg === "null" ? null : arg);
      break;
    case "openTagManager":
      openTagManager();
      break;
    case "openStatsModal":
      openStatsModal();
      break;
    case "openImportExportModal":
      openImportExportModal();
      break;
    case "toggleTheme":
      toggleTheme();
      break;
    case "bulkDelete":
      bulkDelete();
      break;
    case "clearSelection":
      clearSelection();
      break;
    case "toggleSelectMode":
      toggleSelectMode();
      break;
    case "saveCurrentWindow":
      saveCurrentWindow();
      break;
    case "openWorkspaceModal":
      openWorkspaceModal();
      break;
    case "openWorkspaceWindow":
      openWorkspaceWindow();
      break;
    case "clearFilter":
      clearFilter();
      break;
    case "closeWorkspaceModal":
      closeWorkspaceModal();
      break;
    case "addTagToWorkspace":
      addTagToWorkspace();
      break;
    case "addTabToWorkspace":
      addTabToWorkspace();
      break;
    case "saveWorkspace":
      saveWorkspace();
      break;
    case "editFromExpanded":
      editFromExpanded();
      break;
    case "duplicateFromExpanded":
      duplicateFromExpanded();
      break;
    case "closeExpandedModal":
      closeExpandedModal();
      break;
    case "openAddTabToExpanded":
      openAddTabToExpanded();
      break;
    case "deleteFromExpanded":
      deleteFromExpanded();
      break;
    case "togglePinFromExpanded":
      togglePinFromExpanded();
      break;
    case "closeTagManager":
      closeTagManager();
      break;
    case "createTag":
      createTag();
      break;
    case "closeStatsModal":
      closeStatsModal();
      break;
    case "closeImportExportModal":
      closeImportExportModal();
      break;
    case "exportData":
      exportData();
      break;
    case "closeConfirmModal":
      closeConfirmModal();
      break;
    case "confirmAction":
      confirmAction();
      break;
    case "handleCardClick":
      handleCardClick(e, arg);
      break;
    case "toggleSelect":
      toggleSelect(arg);
      break;
    case "removeModalTag":
      removeModalTag(arg);
      break;
    case "removeModalTab":
      removeModalTab(parseInt(arg));
      break;
    case "removeTabFromExpanded":
      removeTabFromExpanded(arg);
      break;
    case "confirmAddTabExpanded":
      confirmAddTabExpanded();
      break;
    case "removeAddTabInput":
      document.getElementById("exp-add-input").remove();
      break;
    case "deleteTag":
      deleteTag(arg);
      break;
    case "selectModalColor":
      selectModalColor(arg);
      break;
    case 'addSelectedTagToWorkspace': 
      addSelectedTagToWorkspace(); 
      break;
    case 'createNewTagForWorkspace': 
      createNewTagForWorkspace(); 
      break;
  }
});

// Listener for Tag Color Change Tool & File Imports
document.addEventListener("change", async (e) => {
  if (e.target.id === "ie-file-input") importData(e);

  if (e.target.id === "sort-select") {
    ui.sortBy = e.target.value;
    render();
  }
  let changeAct = e.target.getAttribute("data-change");
  if (changeAct === "updateTagColor") {
    let id = e.target.getAttribute("data-arg");
    let tag = state.tags.find((t) => t.id === id);
    if (tag) {
      tag.color = e.target.value;
      await saveState();
      renderTagManagerList();
      renderSidebar();
      render();
    }
  }
});

document.addEventListener("input", (e) => {
  if (e.target.id === "search-input") handleSearch(e.target.value);
});
document.addEventListener(
  "error",
  (e) => {
    if (e.target.tagName.toLowerCase() === "img")
      e.target.style.display = "none";
  },
  true,
);

async function init() {
  await loadState();
  applyTheme();
  render();
}
init();
