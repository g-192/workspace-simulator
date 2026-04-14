function esc(str) {
  if (typeof str !== "string") return "";
  const d = document.createElement("div");
  d.textContent = str;
  return d.innerHTML;
}

let state = { workspaces: [], tags:[] };
let activeTagId = null;
let searchQuery = '';
let lastActiveWsId = null;

async function loadData() {
  const data = await chrome.storage.local.get(['ws_manager_data', 'lastOpenedWorkspaceId']);
  if (data.ws_manager_data) state = data.ws_manager_data;

  // Check if a workspace was recently opened to show the Quick Update banner
  if (data.lastOpenedWorkspaceId) {
    lastActiveWsId = data.lastOpenedWorkspaceId;
    const activeWs = state.workspaces.find(w => w.id === lastActiveWsId);
    if (activeWs) {
      document.getElementById('active-ws-banner').style.display = 'block';
      document.getElementById('active-ws-name').textContent = activeWs.name;
    }
  }

  renderTags();
  renderList();
}

function renderTags() {
  const container = document.getElementById('tags-container');
  if (state.tags.length === 0) { container.style.display = 'none'; return; }
  container.style.display = 'flex';
  
  container.innerHTML = state.tags.map(tag => `
    <div class="tag-pill ${activeTagId === tag.id ? 'active' : ''}" data-id="${esc(tag.id)}">
      ${esc(tag.name)}
    </div>
  `).join('');

  document.querySelectorAll('.tag-pill').forEach(el => {
    el.addEventListener('click', () => {
      const id = el.getAttribute('data-id');
      activeTagId = activeTagId === id ? null : id; // toggle
      renderTags();
      renderList();
    });
  });
}

// Map vertical mouse wheel to horizontal scrolling for tags
const tagsContainer = document.getElementById('tags-container');
tagsContainer.addEventListener('wheel', (e) => {
  const atLeft = tagsContainer.scrollLeft === 0 && e.deltaY < 0;
  const atRight = Math.abs(tagsContainer.scrollWidth - tagsContainer.clientWidth - tagsContainer.scrollLeft) < 1 && e.deltaY > 0;
  if (!atLeft && !atRight) {
    e.preventDefault();
    tagsContainer.scrollLeft += e.deltaY;
  }
});

function renderList() {
  const list = document.getElementById('list');
  let filtered = state.workspaces;

  if (searchQuery) filtered = filtered.filter(w => w.name.toLowerCase().includes(searchQuery.toLowerCase()));
  if (activeTagId) filtered = filtered.filter(w => w.tags.includes(activeTagId));
  
  filtered.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.updatedAt - a.updatedAt;
  });

  if (filtered.length === 0) {
    list.innerHTML = `<div class="empty">No workspaces found</div>`;
    return;
  }

  list.innerHTML = filtered.map(ws => {
    let tagDots = ws.tags.map(tid => {
      let t = state.tags.find(tag => tag.id === tid);
      return t ? `<span class="meta-tag" style="background:${esc(t.color)}"></span>` : '';
    }).join('');

    return `
    <div class="item" data-id="${esc(ws.id)}">
      <div class="color-dot" style="background: ${esc(ws.color)}"></div>
      <div class="info">
        <div class="title">${ws.pinned ? '📌 ' : ''}${esc(ws.name)}</div>
        <div class="meta">${ws.tabs.length} tabs ${tagDots ? `<span style="margin:0 4px">•</span> ${tagDots}` : ''}</div>
      </div>
    </div>
  `}).join('');

  document.querySelectorAll('.item').forEach(el => {
    el.addEventListener('click', async () => {
      const id = el.getAttribute('data-id');
      const ws = state.workspaces.find(w => w.id === id);
      if (ws && ws.tabs.length > 0) {
        // Track as last opened
        await chrome.storage.local.set({ lastOpenedWorkspaceId: ws.id });
        chrome.windows.create({ url: ws.tabs.map(t => t.url) });
      }
    });
  });
}

document.getElementById('search').addEventListener('input', e => { searchQuery = e.target.value; renderList(); });
document.getElementById('btn-dash').addEventListener('click', () => { chrome.tabs.create({ url: "index.html" }); });

async function getValidTabs() {
  const tabs = await chrome.tabs.query({ currentWindow: true });
  return tabs.filter(t => !t.url.startsWith('chrome://') && !t.url.startsWith('chrome-extension://'));
}

function showMsgAndClose() {
  const msg = document.getElementById('save-msg');
  msg.style.display = 'block';
  setTimeout(() => window.close(), 1000);
}

// ---------------------------------------------
// OVERWRITE ONE-CLICK BANNER (NEW)
// ---------------------------------------------
document.getElementById('btn-quick-overwrite').addEventListener('click', async () => {
  if (!lastActiveWsId) return;
  const validTabs = await getValidTabs();
  const wsIndex = state.workspaces.findIndex(w => w.id === lastActiveWsId);
  if (wsIndex > -1) {
    state.workspaces[wsIndex].tabs = validTabs.map(t => ({ id: Date.now() + Math.random(), url: t.url, title: t.title }));
    state.workspaces[wsIndex].updatedAt = Date.now();
    await chrome.storage.local.set({ 'ws_manager_data': state, lastOpenedWorkspaceId: lastActiveWsId });

    const btn = document.getElementById('btn-quick-overwrite');
    btn.innerHTML = '✔ Workspace Updated!';
    btn.style.borderColor = "#10b981";
    btn.style.color = "#10b981";
    setTimeout(() => window.close(), 1000);
  }
});

// Show Save Menu & Pre-select Dropdown
document.getElementById('btn-show-save').addEventListener('click', () => {
  document.getElementById('main-view').style.display = 'none';
  document.getElementById('save-view').style.display = 'block';
  document.getElementById('save-name').value = 'Window ' + new Date().toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'});
  
  const sel = document.getElementById('overwrite-select');
  let sortedWs = [...state.workspaces].sort((a,b) => a.name.localeCompare(b.name));
  sel.innerHTML = '<option value="">-- Select Workspace to Update --</option>' +
                  sortedWs.map(w => `<option value="${esc(w.id)}">${esc(w.name)}</option>`).join('');

  // Pre-select the active workspace automatically if it exists
  if (lastActiveWsId && state.workspaces.some(w => w.id === lastActiveWsId)) {
    sel.value = lastActiveWsId;
  }
});

document.getElementById('btn-cancel-save').addEventListener('click', () => {
  document.getElementById('save-view').style.display = 'none';
  document.getElementById('main-view').style.display = 'block';
});

document.getElementById('btn-save-new').addEventListener('click', async () => {
  const validTabs = await getValidTabs();
  const name = document.getElementById('save-name').value.trim() || 'Untitled Window';
  
  const newWs = {
    id: Date.now().toString(36) + Math.random().toString(36).substr(2, 5), name: name, color: '#f59e0b', tags:[], pinned: false,
    createdAt: Date.now(), updatedAt: Date.now(),
    tabs: validTabs.map(t => ({ id: Date.now() + Math.random(), url: t.url, title: t.title }))
  };

  state.workspaces.unshift(newWs);
  await chrome.storage.local.set({ 'ws_manager_data': state, lastOpenedWorkspaceId: newWs.id });
  showMsgAndClose();
});

document.getElementById('btn-overwrite').addEventListener('click', async () => {
  const validTabs = await getValidTabs();
  const wsId = document.getElementById('overwrite-select').value;
  if (!wsId) return;

  const wsIndex = state.workspaces.findIndex(w => w.id === wsId);
  if (wsIndex > -1) {
    state.workspaces[wsIndex].tabs = validTabs.map(t => ({ id: Date.now() + Math.random(), url: t.url, title: t.title }));
    state.workspaces[wsIndex].updatedAt = Date.now();
    await chrome.storage.local.set({ 'ws_manager_data': state, lastOpenedWorkspaceId: wsId });
    showMsgAndClose();
  }
});

loadData();