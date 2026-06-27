const $ = (selector, root = document) => root.querySelector(selector);
const boardEl = $('#board');
const boardStage = $('#boardStage');
const boardWrap = $('#boardWrap');
const calendarEl = $('#calendar');
const workbenchEl = $('#workbench');
const syncStatus = $('#syncStatus');
const presenceEl = $('#presence');
const zoomLabel = $('#zoomLabel');
const boardViewBtn = $('#boardViewBtn');
const calendarViewBtn = $('#calendarViewBtn');
const undoBtn = $('#undoBtn');
const historyBtn = $('#historyBtn');
const historyDialog = $('#historyDialog');
const historyList = $('#historyList');
const undoFromHistoryBtn = $('#undoFromHistoryBtn');

const profileDialog = $('#profileDialog');
const nameInput = $('#nameInput');
const colorInput = $('#colorInput');
const colorSwatch = $('#colorSwatch');
const startTutorialBtn = $('#startTutorialBtn');
const tutorialDialog = $('#tutorialDialog');
const editorDialog = $('#editorDialog');
const editorTitle = $('#editorTitle');
const cardTitleInput = $('#cardTitleInput');
const cardTypeInput = $('#cardTypeInput');
const cardNotesInput = $('#cardNotesInput');
const linkInput = $('#linkInput');
const fetchCardLinkBtn = $('#fetchCardLinkBtn');
const cardLinkStatus = $('#cardLinkStatus');
const editorLinks = $('#editorLinks');
const editorDays = $('#editorDays');
const editorSubcards = $('#editorSubcards');
const addSubcardBtn = $('#addSubcardBtn');
const cardImageLinkInput = $('#cardImageLinkInput');
const cardImageFileInput = $('#cardImageFileInput');
const editorImages = $('#editorImages');
const cancelCardEditBtn = $('#cancelCardEditBtn');
const subcardDialog = $('#subcardDialog');
const subcardEditorTitle = $('#subcardEditorTitle');
const subcardParentSelect = $('#subcardParentSelect');
const viewParentCardBtn = $('#viewParentCardBtn');
const subcardTitleInput = $('#subcardTitleInput');
const subcardNotesInput = $('#subcardNotesInput');
const subcardLinkInput = $('#subcardLinkInput');
const fetchSubcardLinkBtn = $('#fetchSubcardLinkBtn');
const subcardLinkStatus = $('#subcardLinkStatus');
const subcardLinks = $('#subcardLinks');
const subcardImageLinkInput = $('#subcardImageLinkInput');
const subcardImageFileInput = $('#subcardImageFileInput');
const subcardImages = $('#subcardImages');
const subcardDays = $('#subcardDays');
const saveSubcardBtn = $('#saveSubcardBtn');
const deleteSubcardBtn = $('#deleteSubcardBtn');
const cancelSubcardEditBtn = $('#cancelSubcardEditBtn');
const imageDialog = $('#imageDialog');
const imageDialogImg = $('#imageDialogImg');
const imageDialogCaption = $('#imageDialogCaption');
const discardDialog = $('#discardDialog');
const keepEditingBtn = $('#keepEditingBtn');
const discardChangesBtn = $('#discardChangesBtn');
const deleteConfirmDialog = $('#deleteConfirmDialog');
const deleteConfirmText = $('#deleteConfirmText');
const cancelDeleteBtn = $('#cancelDeleteBtn');
const confirmDeleteBtn = $('#confirmDeleteBtn');

const STORAGE_USER = 'travel-board-user';
const STORAGE_BOARD = 'travel-board-local';
const STORAGE_ZOOM = 'travel-board-zoom';
const UPLOAD_ENDPOINT = '/travel/api/upload';
const CARD_TYPES = ['hotel', 'destination', 'daytrip', 'restaurant', 'note', 'transport'];
const palette = ['#2f6fed', '#1f8a5b', '#c43d31', '#a65f00', '#6f42c1', '#007c89'];
const BOARD_WIDTH = 1400;
const BOARD_HEIGHT = 980;
const BOARD_EXTRA_SPACE = 900;
const MIN_ZOOM = 0.18;
const MAX_ZOOM = 1.8;
const ZOOM_STEP = 0.15;
const HISTORY_LIMIT = 99;
const SUBCARD_PREVIEW_LIMIT = 15;
const LOCAL_IMAGE_MAX_EDGE = 1600;
const LOCAL_IMAGE_QUALITY = 0.84;

let board = loadLocalBoard();
let ws;
let retryTimer;
let editingCardId = null;
let editingLinks = [];
let editingImages = [];
let editingDayIds = new Set();
let editingSubcardParentId = null;
let editingSubcardId = null;
let editingSubcardLinks = [];
let editingSubcardImages = [];
let editingSubcardDayIds = new Set();
let cardEditorSnapshot = '';
let subcardEditorSnapshot = '';
let discardDecision = null;
let deleteDecision = null;
let user = loadUser();
let boardZoom = loadZoom();
let lastLocalMutationAt = 0;
let boardViewSaveTimer = null;
let restoringBoardView = false;
let pendingBoardViewRestore = null;
let boardViewRestoreTimer = 0;
let boardViewRestoreAttempts = 0;
let pinch = null;
let touchPan = null;
let rightPan = null;
let boardGestureActive = false;
let activeItemCancel = null;
let boardWidth = BOARD_WIDTH;
let boardHeight = BOARD_HEIGHT;

init();

async function init() {
  wireControls();
  queueBoardViewRestore();
  applyBoardZoom();
  renderHistory();
  render();
  connect();
  try {
    const res = await fetch('/travel/api/board');
    if (res.ok) {
      const json = await res.json();
      board = mergeIncomingBoard(normalizeClientBoard(json.board));
      saveLocalBoard();
      render();
      queueBoardViewRestore();
    }
  } catch {
    setStatus('Offline draft', false);
  }
}

function wireControls() {
  lockPageZoom();

  $('#addCardBtn').addEventListener('click', () => {
    setMobileView('board');
    const id = idFor('card');
    const pos = viewportCenter();
    mutate('upsert', 'cards', id, {
      title: 'New travel note',
      type: 'note',
      notes: '',
      links: [],
      areaId: areaAt(pos.x, pos.y)?.id || null,
      x: pos.x,
      y: pos.y,
      w: 270,
      h: 190,
    });
  });

  $('#addAreaBtn').addEventListener('click', () => {
    setMobileView('board');
    const id = idFor('area');
    const pos = viewportCenter();
    mutate('upsert', 'areas', id, {
      title: 'New city',
      color: randomAreaColor(),
      x: Math.max(0, pos.x - 40),
      y: Math.max(0, pos.y - 40),
      w: 580,
      h: 380,
    });
  });

  $('#addDayBtn').addEventListener('click', () => {
    setMobileView('calendar');
    const id = idFor('day');
    mutate('upsert', 'days', id, {
      title: `Day ${Object.keys(board.days).length + 1}`,
      date: nextDayDate(),
      notes: '',
      items: [],
      areaIds: [],
    });
  });

  $('#fitBtn').addEventListener('click', () => {
    setMobileView('board');
    updateBoardBounds();
    const nextZoom = clamp(Math.min(boardWrap.clientWidth / boardWidth, boardWrap.clientHeight / boardHeight), MIN_ZOOM, 1);
    setBoardZoom(nextZoom);
    boardWrap.scrollTo({ left: 0, top: 0, behavior: 'smooth' });
  });

  $('#zoomOutBtn').addEventListener('click', () => {
    setMobileView('board');
    setBoardZoom(boardZoom - ZOOM_STEP);
  });
  $('#zoomInBtn').addEventListener('click', () => {
    setMobileView('board');
    setBoardZoom(boardZoom + ZOOM_STEP);
  });
  boardViewBtn.addEventListener('click', () => setMobileView('board'));
  calendarViewBtn.addEventListener('click', () => setMobileView('calendar'));
  boardWrap.addEventListener('wheel', (event) => {
    event.preventDefault();
    setMobileView('board');
    const direction = event.deltaY > 0 ? -1 : 1;
    setBoardZoom(boardZoom + direction * ZOOM_STEP, {
      originX: event.clientX,
      originY: event.clientY,
    });
  }, { passive: false });
  boardWrap.addEventListener('scroll', saveBoardViewDebounced, { passive: true });
  window.addEventListener('pagehide', flushBoardViewSave);
  window.addEventListener('beforeunload', flushBoardViewSave);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushBoardViewSave();
  });
  document.addEventListener('click', (event) => {
    if (!event.target.closest?.('.day-area-picker')) closeDayAreaPickers();
  });
  boardWrap.addEventListener('touchstart', handleBoardTouchStart, { passive: false, capture: true });
  boardWrap.addEventListener('touchmove', handleBoardTouchMove, { passive: false, capture: true });
  boardWrap.addEventListener('touchend', handleBoardTouchEnd, { passive: true, capture: true });
  boardWrap.addEventListener('touchcancel', handleBoardTouchEnd, { passive: true, capture: true });
  boardWrap.addEventListener('pointerdown', handleBoardPointerDown);
  boardWrap.addEventListener('pointermove', handleBoardPointerMove);
  boardWrap.addEventListener('pointerup', handleBoardPointerEnd);
  boardWrap.addEventListener('pointercancel', handleBoardPointerEnd);
  boardWrap.addEventListener('contextmenu', (event) => {
    if (event.target.closest('#boardWrap')) event.preventDefault();
  });

  undoBtn.addEventListener('click', undoLatest);
  historyBtn.addEventListener('click', () => {
    renderHistory();
    historyDialog.showModal();
  });
  undoFromHistoryBtn.addEventListener('click', undoLatest);

  $('#profileBtn').addEventListener('click', () => {
    nameInput.value = user.name;
    colorInput.value = user.color;
    updateColorSwatch();
    profileDialog.showModal();
  });
  colorInput.addEventListener('input', updateColorSwatch);
  startTutorialBtn.addEventListener('click', () => {
    tutorialDialog.showModal();
    window.lucide?.createIcons();
  });

  $('#saveProfileBtn').addEventListener('click', () => {
    user = {
      ...user,
      name: nameInput.value.trim() || 'Traveler',
      color: colorInput.value || user.color,
    };
    saveUser();
    sendPresence();
    renderPresence([user, ...Object.values(board.people || {})]);
  });

  $('#saveCardBtn').addEventListener('click', () => {
    if (!editingCardId) return;
    const card = board.cards[editingCardId];
    if (!card) return;
    const link = normalizeUrl(linkInput.value.trim());
    const links = link && !editingLinks.includes(link) ? [...editingLinks, link] : editingLinks;
    const pendingImageUrl = normalizeUrl(cardImageLinkInput.value.trim());
    const images = pendingImageUrl ? uniqueImages([...editingImages, makeImage(pendingImageUrl, trimUrl(pendingImageUrl))]) : editingImages;
    const selectedDayIds = new Set([...editorDays.querySelectorAll('input[type="checkbox"]:checked')].map((input) => input.value));
    const patch = {
      title: cardTitleInput.value.trim() || 'Untitled',
      type: cardTypeInput.value,
      notes: cardNotesInput.value.trim(),
      links,
      images,
    };
    if (cardPatchChanged(card, patch)) mutate('upsert', 'cards', editingCardId, patch);
    editingImages = images;
    cardImageLinkInput.value = '';
    setCardDays(editingCardId, selectedDayIds);
    cardEditorSnapshot = cardEditorState();
  });

  $('#deleteBtn').addEventListener('click', async () => {
    if (!editingCardId) return;
    if (cardEditorHasContent() && !(await confirmContentDelete('This card has content. Deleting it can be undone from the changelog.'))) return;
    mutate('delete', 'cards', editingCardId);
    editorDialog.close();
  });

  addSubcardBtn.addEventListener('click', () => {
    if (!editingCardId) return;
    addSubcard(editingCardId);
  });

  cardImageLinkInput.addEventListener('change', () => addImageFromLink('card'));
  cardImageFileInput.addEventListener('change', () => addImageFromFile('card', cardImageFileInput));
  cardNotesInput.addEventListener('paste', (event) => addImagesFromPaste(event, 'card'));
  fetchCardLinkBtn.addEventListener('click', () => enrichFromLinkInput('card'));
  cancelCardEditBtn.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    requestEditorClose(editorDialog, isCardEditorDirty);
  });
  editorDialog.addEventListener('click', (event) => {
    if (event.target === editorDialog) requestEditorClose(editorDialog, isCardEditorDirty);
  });
  editorDialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    requestEditorClose(editorDialog, isCardEditorDirty);
  });

  saveSubcardBtn.addEventListener('click', () => {
    saveSubcardEditor();
  });

  deleteSubcardBtn.addEventListener('click', async () => {
    await deleteEditingSubcard();
  });
  viewParentCardBtn.addEventListener('click', viewSubcardParentCard);
  subcardParentSelect.addEventListener('change', () => moveEditingSubcardToParent(subcardParentSelect.value));
  subcardImageLinkInput.addEventListener('change', () => addImageFromLink('subcard'));
  subcardImageFileInput.addEventListener('change', () => addImageFromFile('subcard', subcardImageFileInput));
  subcardNotesInput.addEventListener('paste', (event) => addImagesFromPaste(event, 'subcard'));
  fetchSubcardLinkBtn.addEventListener('click', () => enrichFromLinkInput('subcard'));
  cancelSubcardEditBtn.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    requestEditorClose(subcardDialog, isSubcardEditorDirty);
  });
  subcardDialog.addEventListener('click', (event) => {
    if (event.target === subcardDialog) requestEditorClose(subcardDialog, isSubcardEditorDirty);
  });
  subcardDialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    requestEditorClose(subcardDialog, isSubcardEditorDirty);
  });

  keepEditingBtn.addEventListener('click', () => resolveDiscard(false));
  discardChangesBtn.addEventListener('click', () => resolveDiscard(true));
  discardDialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    resolveDiscard(false);
  });
  cancelDeleteBtn.addEventListener('click', () => resolveDelete(false));
  confirmDeleteBtn.addEventListener('click', () => resolveDelete(true));
  deleteConfirmDialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    resolveDelete(false);
  });
  imageDialog.addEventListener('click', (event) => {
    if (event.target === imageDialog) imageDialog.close();
  });
}

function connect() {
  clearTimeout(retryTimer);
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${proto}//${location.host}/travel/ws`);
  setStatus('Connecting', false);

  ws.addEventListener('open', () => {
    setStatus('Live', true);
    sendPresence();
  });

  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.board) {
      const incomingBoard = normalizeClientBoard(message.board);
      if (Number(incomingBoard.updatedAt || 0) < lastLocalMutationAt) return;
      board = mergeIncomingBoard(incomingBoard);
      saveLocalBoard();
      render();
      queueBoardViewRestore();
    }
    if (message.users) renderPresence(message.users);
    if (message.type === 'error') setStatus(message.error, false);
  });

  ws.addEventListener('close', () => {
    setStatus('Reconnecting', false);
    retryTimer = setTimeout(connect, 1400);
  });
}

function sendPresence() {
  if (ws?.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: 'presence', user }));
  }
}

function mutate(op, entity, id, patch = null, value = null, options = {}) {
  let historyEntry = null;
  if (options.record !== false) {
    historyEntry = createHistoryEntry(op, entity, id, patch, value);
    if (historyEntry) pushHistoryLocal(historyEntry);
  }
  applyLocal(op, entity, id, patch, value);
  board.updatedAt = Date.now();
  lastLocalMutationAt = board.updatedAt;
  render();
  saveLocalBoard();
  renderHistory();
  sendMutation({ type: 'mutation', op, entity, id, patch, value, user, historyEntry, suppressHistory: options.record === false });
}

function sendMutation(payload) {
  if (ws?.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  } else {
    fetch('/travel/api/board', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    }).catch(() => setStatus('Offline draft', false));
  }
}

function applyLocal(op, entity, id, patch, value) {
  if (op === 'upsert') {
    board[entity][id] = { ...(board[entity][id] || {}), ...sanitizeImageSources(patch), id, updatedBy: user.id, updatedAt: Date.now() };
  }
  if (op === 'delete') {
    delete board[entity][id];
    if (entity === 'areas') {
      for (const card of Object.values(board.cards || {})) {
        if (card.areaId === id) card.areaId = null;
      }
    }
    if (entity === 'cards') {
      for (const day of Object.values(board.days || {})) {
        day.items = normalizeDayItems(day.items).filter((item) => !dayItemBelongsToCard(item, id));
      }
    }
  }
  if (op === 'reorder-day') board.days[id].items = normalizeDayItems(value);
}

function render() {
  const viewBeforeRender = pendingBoardViewRestore ? null : currentBoardViewOrNull();
  boardEl.replaceChildren();
  const areas = Object.values(board.areas || {}).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  const cards = Object.values(board.cards || {}).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));

  for (const area of areas) boardEl.appendChild(renderArea(area));
  for (const card of cards) boardEl.appendChild(renderCard(card));
  renderCalendar();
  updateBoardBounds();
  applyBoardZoom();
  if (pendingBoardViewRestore) schedulePendingBoardViewRestore();
  else if (viewBeforeRender) applyBoardView(viewBeforeRender);
  window.lucide?.createIcons();
}

function renderArea(area) {
  const el = document.createElement('section');
  el.className = 'area';
  el.style.setProperty('--area-color', area.color || '#f6d365');
  position(el, area);
  el.dataset.id = area.id;
  el.innerHTML = `
    <div class="area-title">
      <div class="area-move-handle" role="button" aria-label="Move area" title="Move area"><i data-lucide="grip-vertical"></i></div>
      <input aria-label="Area title" value="${escapeAttr(area.title || 'Area')}">
      <button class="area-delete-btn" type="button" aria-label="Delete area" title="Delete area"><i data-lucide="trash-2"></i></button>
    </div>
  `;
  const input = $('input', el);
  input.addEventListener('change', () => mutate('upsert', 'areas', area.id, { title: input.value.trim() || 'Area' }));
  $('.area-delete-btn', el).addEventListener('click', () => deleteArea(area.id));
  enableDrag(el, area, 'areas', {
    handleSelector: '.area-move-handle',
    skipSelector: 'input,button',
    onDrop: (next) => moveAreaWithCards(area, next),
  });
  addResizeHandle(el, area, 'areas', { minW: 260, minH: 180, maxW: 5000, maxH: 4000 });
  return el;
}

function renderCard(card) {
  const el = document.createElement('article');
  const subcards = cardSubcards(card);
  const images = cardImages(card);
  el.className = [
    'card',
    card.notes?.trim() ? 'has-notes' : '',
    subcards.length ? 'has-subcards' : '',
    images.length ? 'has-images' : '',
    (card.links || []).length ? 'has-links' : '',
  ].filter(Boolean).join(' ');
  el.tabIndex = 0;
  position(el, card);
  el.dataset.id = card.id;
  el.innerHTML = `
    <div class="card-head">
      <h3 class="card-title" contenteditable="true" spellcheck="true" aria-label="Card title">${escapeHtml(card.title || 'Untitled')}</h3>
      <span class="badge">${escapeHtml(card.type || 'note')}</span>
    </div>
    <div class="image-strip">${images.slice(0, 4).map(imageThumb).join('')}</div>
    <div class="links">${(card.links || []).slice(0, 3).map(linkChip).join('')}</div>
    <p class="card-notes" contenteditable="true" spellcheck="true" data-placeholder="Add notes, prices, ideas, or paste a link">${escapeHtml(card.notes || '')}</p>
    <div class="subcard-list">${subcards.slice(0, SUBCARD_PREVIEW_LIMIT).map((subcard) => subcardChip(subcard)).join('')}</div>
    <div class="meta">
      <span>${ownerName(card.updatedBy)}</span>
      <button class="card-edit-btn" type="button" aria-label="Open card details" title="Open details"><i data-lucide="settings-2"></i></button>
    </div>
  `;
  const titleInput = $('.card-title', el);
  const notesInput = $('.card-notes', el);
  titleInput.addEventListener('blur', () => mutate('upsert', 'cards', card.id, { title: titleInput.textContent.trim() || 'Untitled' }));
  notesInput.addEventListener('blur', () => mutate('upsert', 'cards', card.id, { notes: notesInput.textContent.trim() }));
  notesInput.addEventListener('paste', (event) => handleCardPaste(event, card));
  $('.card-edit-btn', el).addEventListener('click', () => openEditor(card.id));
  for (const image of el.querySelectorAll('.image-thumb')) {
    image.addEventListener('click', (event) => {
      event.stopPropagation();
      openImageViewer(image.dataset.imageSrc, image.alt || 'Card image');
    });
  }
  for (const button of el.querySelectorAll('.subcard-chip')) {
    button.addEventListener('click', () => openSubcardEditor(card.id, button.dataset.subcardId));
  }
  for (const image of el.querySelectorAll('.subcard-preview')) {
    image.addEventListener('click', (event) => {
      event.stopPropagation();
      openImageViewer(image.dataset.imageSrc, image.alt || 'Subcard image');
    });
  }
  enableDrag(el, card, 'cards', {
    skipSelector: 'a,button,input,select,textarea,[contenteditable="true"],.resize-handle,.subcard-list',
    onDrop: (next, event) => {
      const day = dayUnderPointer(event);
      if (day) addCardToDay(card.id, day);
      const targetArea = areaAt(next.x + 16, next.y + 16);
      mutate('upsert', 'cards', card.id, { ...next, areaId: targetArea?.id || null });
    },
  });
  el.addEventListener('paste', (event) => {
    handleCardPaste(event, card);
  });
  addResizeHandle(el, card, 'cards', { minW: 220, minH: 160 });
  return el;
}

function renderCalendar() {
  calendarEl.replaceChildren();
  const days = Object.values(board.days || {}).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  for (const day of days) {
    const el = document.createElement('section');
    el.className = 'day';
    el.dataset.dayId = day.id;
    const items = normalizeDayItems(day.items)
      .map(resolveDayItem)
      .filter(Boolean)
      .map((item) => dayItemButton(item))
      .join('');
    el.innerHTML = `
      <div class="day-title">
        <div class="day-title-row">
          <input class="day-name" value="${escapeAttr(day.title || 'Day')}" aria-label="Day title">
          <button class="day-delete-btn" type="button" aria-label="Delete day" title="Delete day"><i data-lucide="trash-2"></i></button>
        </div>
        <input class="day-date" type="date" value="${escapeAttr(day.date || '')}" aria-label="Date">
        <div class="day-area-picker">
          <button class="day-area-toggle" type="button" aria-expanded="false">
            <span>Areas</span>
            <strong>${escapeHtml(dayAreaSummary(day))}</strong>
            <i data-lucide="chevron-down"></i>
          </button>
          <div class="day-area-options" hidden>${renderDayAreaOptions(day)}</div>
        </div>
        <p class="day-notes" contenteditable="true" spellcheck="true" data-placeholder="Add day notes">${escapeHtml(day.notes || '')}</p>
      </div>
      <div class="day-items">${items}</div>
    `;
    $('.day-name', el).addEventListener('change', (event) => mutate('upsert', 'days', day.id, { title: event.target.value.trim() || 'Day' }));
    $('.day-date', el).addEventListener('change', (event) => mutate('upsert', 'days', day.id, { date: event.target.value }));
    $('.day-notes', el).addEventListener('blur', (event) => mutate('upsert', 'days', day.id, { notes: event.target.textContent.trim() }));
    $('.day-delete-btn', el).addEventListener('click', () => deleteDay(day.id));
    $('.day-area-toggle', el).addEventListener('click', (event) => toggleDayAreaPicker(event.currentTarget));
    for (const input of el.querySelectorAll('.day-area-options input[type="checkbox"]')) {
      input.addEventListener('change', () => updateDayAreas(day.id, el));
    }
    el.addEventListener('click', (event) => {
      const item = event.target.closest('.day-item');
      if (!item) return;
      if (item.dataset.subcardId) openSubcardEditor(item.dataset.cardId, item.dataset.subcardId);
      else openEditor(item.dataset.cardId);
    });
    calendarEl.appendChild(el);
  }
}

function dayAreaIds(day) {
  return new Set(Array.isArray(day?.areaIds) ? day.areaIds.filter(Boolean).map(String) : []);
}

function dayAreaSummary(day) {
  const ids = [...dayAreaIds(day)];
  if (!ids.length) return 'None';
  if (ids.length === 1) return areaName(ids[0]);
  return `${ids.length} selected`;
}

function renderDayAreaOptions(day) {
  const areas = Object.values(board.areas || {}).sort((a, b) => String(a.title || '').localeCompare(String(b.title || '')));
  const selected = dayAreaIds(day);
  if (!areas.length) return '<div class="day-area-empty">No areas yet</div>';
  return areas.map((area) => `
    <label>
      <input type="checkbox" value="${escapeAttr(area.id)}" ${selected.has(area.id) ? 'checked' : ''}>
      <span>${escapeHtml(area.title || 'Area')}</span>
    </label>
  `).join('');
}

function updateDayAreas(dayId, dayEl) {
  const areaIds = [...dayEl.querySelectorAll('.day-area-options input[type="checkbox"]:checked')].map((input) => input.value);
  mutate('upsert', 'days', dayId, { areaIds });
}

function toggleDayAreaPicker(button) {
  const picker = button.closest('.day-area-picker');
  const options = $('.day-area-options', picker);
  const open = options.hidden;
  closeDayAreaPickers(picker);
  options.hidden = !open;
  button.setAttribute('aria-expanded', String(open));
}

function closeDayAreaPickers(except = null) {
  for (const picker of document.querySelectorAll('.day-area-picker')) {
    if (picker === except) continue;
    const options = $('.day-area-options', picker);
    const button = $('.day-area-toggle', picker);
    if (options) options.hidden = true;
    if (button) button.setAttribute('aria-expanded', 'false');
  }
}

function enableDrag(el, model, entity, options = {}) {
  let start = null;
  const canStartDrag = (target) => {
    if (!(target instanceof Element)) return false;
    if (target.closest(options.skipSelector || 'a,button,input,select,textarea,[contenteditable="true"],.resize-handle')) return false;
    if (options.handleSelector && !target.closest(options.handleSelector)) return false;
    return true;
  };
  const beginDrag = (id, clientX, clientY) => {
    start = {
      id,
      x: clientX,
      y: clientY,
      modelX: Number(model.x || 0),
      modelY: Number(model.y || 0),
      moved: false,
    };
    el.classList.add('dragging');
    el.dataset.dragged = 'false';
    activeItemCancel = cancelDrag;
  };
  const dragValue = (clientX, clientY) => {
    const dx = (clientX - start.x) / boardZoom;
    const dy = (clientY - start.y) / boardZoom;
    if (Math.abs(dx) + Math.abs(dy) > 5) start.moved = true;
    return clampPosition(start.modelX + dx, start.modelY + dy, model);
  };
  const updateDrag = (clientX, clientY) => {
    const next = dragValue(clientX, clientY);
    el.style.left = `${next.x}px`;
    el.style.top = `${next.y}px`;
  };
  const finishDrag = (clientX, clientY, event) => {
    const next = dragValue(clientX, clientY);
    el.classList.remove('dragging');
    el.dataset.dragged = String(start.moved);
    setTimeout(() => { el.dataset.dragged = 'false'; }, 120);
    start = null;
    if (activeItemCancel === cancelDrag) activeItemCancel = null;
    if (options.onDrop) options.onDrop(next, event);
    else mutate('upsert', entity, model.id, next);
  };
  const cancelDrag = (rerender = false) => {
    if (!start) return;
    el.classList.remove('dragging');
    el.dataset.dragged = 'false';
    start = null;
    if (activeItemCancel === cancelDrag) activeItemCancel = null;
    if (rerender) render();
  };
  el.addEventListener('pointerdown', (event) => {
    if (boardGestureActive) return;
    if (event.button !== 0 || !canStartDrag(event.target)) return;
    event.preventDefault();
    event.stopPropagation();
    beginDrag(event.pointerId, event.clientX, event.clientY);
    safeSetPointerCapture(el, event.pointerId);
  });
  el.addEventListener('pointermove', (event) => {
    if (!start || event.pointerId !== start.id) return;
    if (boardGestureActive) {
      cancelDrag(true);
      return;
    }
    event.preventDefault();
    updateDrag(event.clientX, event.clientY);
  });
  el.addEventListener('pointerup', (event) => {
    if (!start || event.pointerId !== start.id) return;
    event.preventDefault();
    finishDrag(event.clientX, event.clientY, event);
  });
  el.addEventListener('pointercancel', () => {
    cancelDrag(true);
  });
}

function addResizeHandle(el, model, entity, options = {}) {
  const handle = document.createElement('div');
  handle.className = 'resize-handle';
  handle.setAttribute('role', 'button');
  handle.setAttribute('aria-label', `Resize ${entity === 'cards' ? 'card' : 'area'}`);
  handle.title = 'Resize';
  el.appendChild(handle);

  let start = null;
  const cancelResize = (rerender = false) => {
    if (!start) return;
    el.classList.remove('resizing');
    start = null;
    if (activeItemCancel === cancelResize) activeItemCancel = null;
    if (rerender) render();
  };
  handle.addEventListener('pointerdown', (event) => {
    if (boardGestureActive) return;
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    start = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      w: Number(model.w || el.offsetWidth),
      h: Number(model.h || el.offsetHeight),
    };
    safeSetPointerCapture(handle, event.pointerId);
    el.classList.add('resizing');
    activeItemCancel = cancelResize;
  });

  handle.addEventListener('pointermove', (event) => {
    if (!start || event.pointerId !== start.id) return;
    if (boardGestureActive) {
      cancelResize(true);
      return;
    }
    const next = resizeValue(start, event, options);
    el.style.width = `${next.w}px`;
    el.style.height = `${next.h}px`;
  });

  handle.addEventListener('pointerup', (event) => {
    if (!start || event.pointerId !== start.id) return;
    const next = resizeValue(start, event, options);
    el.classList.remove('resizing');
    start = null;
    if (activeItemCancel === cancelResize) activeItemCancel = null;
    mutate('upsert', entity, model.id, next);
  });

  handle.addEventListener('pointercancel', () => {
    cancelResize(true);
  });
}

function resizeValue(start, event, options) {
  return {
    w: clamp(Math.round(start.w + (event.clientX - start.x) / boardZoom), options.minW || 180, options.maxW || 900),
    h: clamp(Math.round(start.h + (event.clientY - start.y) / boardZoom), options.minH || 140, options.maxH || 760),
  };
}

function handleCardPaste(event, card) {
  const text = event.clipboardData?.getData('text') || '';
  const url = normalizeUrl(text.trim());
  if (!url) return;
  event.preventDefault();
  event.stopPropagation();
  mutate('upsert', 'cards', card.id, { links: unique([...(card.links || []), url]) });
}

function openEditor(cardId) {
  const card = board.cards[cardId];
  if (!card) return;
  editingCardId = cardId;
  editingLinks = [...(card.links || [])];
  editingImages = cardImages(card);
  editingDayIds = daysForCard(cardId);
  editorTitle.textContent = card.title || 'Card';
  cardTitleInput.value = card.title || '';
  cardTypeInput.value = CARD_TYPES.includes(card.type) ? card.type : 'note';
  cardNotesInput.value = card.notes || '';
  linkInput.value = '';
  setLinkStatus('card', '');
  cardImageLinkInput.value = '';
  cardImageFileInput.value = '';
  renderEditorLinks();
  renderEditorImages();
  renderEditorDays();
  renderEditorSubcards();
  cardEditorSnapshot = cardEditorState();
  editorDialog.showModal();
}

function renderEditorLinks() {
  editorLinks.replaceChildren();
  for (const link of editingLinks) {
    const row = renderEditableLink(link, () => {
      editingLinks = editingLinks.filter((item) => item !== link);
      renderEditorLinks();
    });
    editorLinks.appendChild(row);
  }
  window.lucide?.createIcons();
}

function renderEditorImages() {
  renderImageList(editorImages, editingImages, (id) => {
    editingImages = editingImages.filter((image) => image.id !== id);
    renderEditorImages();
  });
}

function renderEditorDays() {
  editorDays.replaceChildren();
  renderDayCheckboxes(editorDays, editingDayIds);
}

function renderSubcardDays() {
  subcardDays.replaceChildren();
  renderDayCheckboxes(subcardDays, editingSubcardDayIds);
}

function renderDayCheckboxes(root, selectedDayIds) {
  const days = Object.values(board.days || {}).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  if (!days.length) {
    const empty = document.createElement('div');
    empty.className = 'editor-day-empty';
    empty.textContent = 'No days yet.';
    root.appendChild(empty);
    return;
  }
  for (const day of days) {
    const label = document.createElement('label');
    label.className = 'editor-day-option';
    label.innerHTML = `
      <input type="checkbox" value="${escapeAttr(day.id)}" ${selectedDayIds.has(day.id) ? 'checked' : ''}>
      <span>${escapeHtml(day.title || 'Day')}</span>
      <small>${escapeHtml(day.date || '')}</small>
    `;
    root.appendChild(label);
  }
}

function renderEditorSubcards() {
  editorSubcards.replaceChildren();
  const card = board.cards[editingCardId];
  const subcards = cardSubcards(card);
  if (!subcards.length) {
    const empty = document.createElement('div');
    empty.className = 'editor-subcard-empty';
    empty.textContent = 'No subcards yet.';
    editorSubcards.appendChild(empty);
    return;
  }
  for (const subcard of subcards) {
    const row = document.createElement('div');
    row.className = 'editor-subcard-row';
    row.innerHTML = `
      <strong>${escapeHtml(subcard.title || 'Untitled subcard')}</strong>
      <button type="button" data-subcard-id="${escapeAttr(subcard.id)}">Edit</button>
    `;
    $('button', row).addEventListener('click', () => openSubcardEditor(editingCardId, subcard.id));
    editorSubcards.appendChild(row);
  }
}

function addSubcard(cardId) {
  const card = board.cards[cardId];
  if (!card) return;
  const subcard = {
    id: idFor('subcard'),
    title: 'New subcard',
    notes: '',
    links: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  const subcards = [...cardSubcards(card), subcard];
  mutate('upsert', 'cards', cardId, { subcards });
  renderEditorSubcards();
  openSubcardEditor(cardId, subcard.id);
}

function openSubcardEditor(cardId, subcardId) {
  const card = board.cards[cardId];
  const subcard = cardSubcards(card).find((item) => item.id === subcardId);
  if (!card || !subcard) return;
  editingSubcardParentId = cardId;
  editingSubcardId = subcardId;
  editingSubcardLinks = [...(subcard.links || [])];
  editingSubcardImages = cardImages(subcard);
  editingSubcardDayIds = daysForSubcard(cardId, subcardId);
  subcardEditorTitle.textContent = subcard.title || 'Subcard';
  subcardTitleInput.value = subcard.title || '';
  subcardNotesInput.value = subcard.notes || '';
  subcardLinkInput.value = '';
  setLinkStatus('subcard', '');
  subcardImageLinkInput.value = '';
  subcardImageFileInput.value = '';
  renderSubcardParentOptions();
  renderSubcardLinks();
  renderSubcardImages();
  renderSubcardDays();
  subcardEditorSnapshot = subcardEditorState();
  subcardDialog.showModal();
}

function renderSubcardParentOptions() {
  subcardParentSelect.replaceChildren();
  const current = board.cards[editingSubcardParentId];
  const currentAreaId = current?.areaId || null;
  const cards = Object.values(board.cards || {})
    .sort((a, b) => {
      const sameAreaA = (a.areaId || null) === currentAreaId ? 0 : 1;
      const sameAreaB = (b.areaId || null) === currentAreaId ? 0 : 1;
      if (sameAreaA !== sameAreaB) return sameAreaA - sameAreaB;
      return `${areaName(a.areaId)} ${a.title || ''}`.localeCompare(`${areaName(b.areaId)} ${b.title || ''}`);
    });
  for (const card of cards) {
    const option = document.createElement('option');
    option.value = card.id;
    option.textContent = `${areaName(card.areaId)} - ${card.title || 'Untitled'}`;
    option.selected = card.id === editingSubcardParentId;
    subcardParentSelect.appendChild(option);
  }
  viewParentCardBtn.disabled = !current;
}

function viewSubcardParentCard() {
  if (!editingSubcardParentId) return;
  subcardDialog.close();
  openEditor(editingSubcardParentId);
}

function moveEditingSubcardToParent(nextParentId) {
  if (!editingSubcardParentId || !editingSubcardId || !nextParentId || nextParentId === editingSubcardParentId) return;
  const currentCard = board.cards[editingSubcardParentId];
  const nextCard = board.cards[nextParentId];
  if (!currentCard || !nextCard) return;
  const nextSubcard = currentSubcardDraft();
  const currentSubcards = cardSubcards(currentCard).filter((subcard) => subcard.id !== editingSubcardId);
  const targetSubcards = [
    ...cardSubcards(nextCard).filter((subcard) => subcard.id !== editingSubcardId),
    nextSubcard,
  ];
  mutate('upsert', 'cards', editingSubcardParentId, { subcards: currentSubcards });
  mutate('upsert', 'cards', nextParentId, { subcards: targetSubcards });
  moveSubcardDayRefs(editingSubcardParentId, nextParentId, editingSubcardId);
  editingSubcardParentId = nextParentId;
  subcardEditorSnapshot = subcardEditorState();
  renderSubcardParentOptions();
  renderSubcardDays();
  renderEditorSubcards();
}

function saveSubcardEditor() {
  if (!editingSubcardParentId || !editingSubcardId) return;
  const card = board.cards[editingSubcardParentId];
  if (!card) return;
  const selectedDayIds = new Set([...subcardDays.querySelectorAll('input[type="checkbox"]:checked')].map((input) => input.value));
  const nextSubcard = currentSubcardDraft();
  setSubcardDays(editingSubcardParentId, editingSubcardId, selectedDayIds);
  const subcards = cardSubcards(card).map((subcard) => {
    if (subcard.id !== editingSubcardId) return subcard;
    return nextSubcard;
  });
  mutate('upsert', 'cards', editingSubcardParentId, { subcards });
  editingSubcardDayIds = selectedDayIds;
  editingSubcardImages = nextSubcard.images;
  subcardImageLinkInput.value = '';
  subcardEditorSnapshot = subcardEditorState();
  renderEditorSubcards();
}

function currentSubcardDraft() {
  const link = normalizeUrl(subcardLinkInput.value.trim());
  const links = link && !editingSubcardLinks.includes(link) ? [...editingSubcardLinks, link] : editingSubcardLinks;
  const pendingImageUrl = normalizeUrl(subcardImageLinkInput.value.trim());
  const images = pendingImageUrl ? uniqueImages([...editingSubcardImages, makeImage(pendingImageUrl, trimUrl(pendingImageUrl))]) : editingSubcardImages;
  return {
    ...(cardSubcards(board.cards[editingSubcardParentId]).find((subcard) => subcard.id === editingSubcardId) || {}),
    id: editingSubcardId,
    title: subcardTitleInput.value.trim() || 'Untitled subcard',
    notes: subcardNotesInput.value.trim(),
    links,
    images,
    updatedAt: Date.now(),
  };
}

async function deleteEditingSubcard() {
  if (!editingSubcardParentId || !editingSubcardId) return;
  const card = board.cards[editingSubcardParentId];
  if (!card) return;
  if (subcardEditorHasContent() && !(await confirmContentDelete('This subcard has content. Deleting it can be undone from the changelog.'))) return;
  const subcards = cardSubcards(card).filter((subcard) => subcard.id !== editingSubcardId);
  mutate('upsert', 'cards', editingSubcardParentId, { subcards });
  setSubcardDays(editingSubcardParentId, editingSubcardId, new Set());
  subcardDialog.close();
  editingSubcardParentId = null;
  editingSubcardId = null;
  editingSubcardLinks = [];
  editingSubcardImages = [];
  editingSubcardDayIds = new Set();
  renderEditorSubcards();
}

function cardEditorHasContent() {
  const title = cardTitleInput.value.trim();
  const pendingLink = normalizeUrl(linkInput.value.trim());
  const pendingImageUrl = normalizeUrl(cardImageLinkInput.value.trim());
  const selectedDayIds = [...editorDays.querySelectorAll('input[type="checkbox"]:checked')].filter((input) => input.checked);
  const card = board.cards[editingCardId];
  return Boolean(
    !isDefaultCardTitle(title) ||
    cardTypeInput.value !== 'note' ||
    cardNotesInput.value.trim() ||
    editingLinks.length ||
    pendingLink ||
    editingImages.length ||
    pendingImageUrl ||
    selectedDayIds.length ||
    cardSubcards(card).length
  );
}

function subcardEditorHasContent() {
  const selectedDayIds = [...subcardDays.querySelectorAll('input[type="checkbox"]:checked')].filter((input) => input.checked);
  return Boolean(
    !isDefaultSubcardTitle(subcardTitleInput.value) ||
    subcardNotesInput.value.trim() ||
    editingSubcardLinks.length ||
    normalizeUrl(subcardLinkInput.value.trim()) ||
    editingSubcardImages.length ||
    normalizeUrl(subcardImageLinkInput.value.trim()) ||
    selectedDayIds.length
  );
}

function renderSubcardLinks() {
  subcardLinks.replaceChildren();
  for (const link of editingSubcardLinks) {
    const row = renderEditableLink(link, () => {
      editingSubcardLinks = editingSubcardLinks.filter((item) => item !== link);
      renderSubcardLinks();
    });
    subcardLinks.appendChild(row);
  }
  window.lucide?.createIcons();
}

function renderEditableLink(link, onRemove) {
  const row = document.createElement('div');
  row.className = 'editor-link-row';
  row.innerHTML = `
    <a class="editor-link-open" href="${escapeAttr(link)}" target="_blank" rel="noreferrer">${escapeHtml(trimUrl(link))}</a>
    <button class="remove-link" type="button" aria-label="Remove link" title="Remove link"><i data-lucide="trash-2"></i></button>
  `;
  $('.remove-link', row).addEventListener('click', onRemove);
  return row;
}

async function enrichFromLinkInput(target) {
  const input = target === 'card' ? linkInput : subcardLinkInput;
  const url = normalizeUrl(input.value.trim());
  if (!url) {
    setLinkStatus(target, 'Paste a valid http or https link first.', true);
    return;
  }
  addLinkToEditor(target, url);
  setLinkStatus(target, 'Fetching title, description, and picture...');
  setFetchLinkBusy(target, true);
  try {
    const preview = await fetchLinkPreview(url);
    applyLinkPreview(target, preview, url);
    setLinkStatus(target, previewHasUsefulData(preview) ? 'Added link details.' : 'Saved link. No useful preview details found.');
    input.value = '';
  } catch {
    setLinkStatus(target, 'Saved link. Preview details could not be fetched.', true);
  } finally {
    setFetchLinkBusy(target, false);
  }
}

function setFetchLinkBusy(target, isBusy) {
  const button = target === 'card' ? fetchCardLinkBtn : fetchSubcardLinkBtn;
  button.disabled = isBusy;
  button.querySelector('span').textContent = isBusy ? 'Fetching' : 'Fetch';
}

function setLinkStatus(target, message, isError = false) {
  const status = target === 'card' ? cardLinkStatus : subcardLinkStatus;
  status.textContent = message;
  status.classList.toggle('error', Boolean(isError));
}

async function fetchLinkPreview(url) {
  const path = `/travel/api/link-preview?url=${encodeURIComponent(url)}`;
  const direct = `${location.protocol}//${location.hostname}:3579${path}`;
  for (const endpoint of [path, direct]) {
    try {
      const res = await fetch(endpoint);
      if (res.ok) return res.json();
    } catch {}
  }
  throw new Error('Preview unavailable');
}

function addLinkToEditor(target, url) {
  if (target === 'card') {
    editingLinks = unique([...editingLinks, url]);
    renderEditorLinks();
  } else {
    editingSubcardLinks = unique([...editingSubcardLinks, url]);
    renderSubcardLinks();
  }
}

function applyLinkPreview(target, preview, fallbackUrl) {
  const title = usefulPreviewTitle(preview?.title);
  const description = String(preview?.description || '').trim();
  const image = normalizeUrl(preview?.image || '');
  if (target === 'card') {
    if (title && isDefaultCardTitle(cardTitleInput.value)) cardTitleInput.value = title;
    if (description && !cardNotesInput.value.trim()) cardNotesInput.value = description;
    if (image) {
      editingImages = uniqueImages([...editingImages, makeImage(image, title || trimUrl(image))]);
      renderEditorImages();
    }
  } else {
    if (title && isDefaultSubcardTitle(subcardTitleInput.value)) subcardTitleInput.value = title;
    if (description && !subcardNotesInput.value.trim()) subcardNotesInput.value = description;
    if (image) {
      editingSubcardImages = uniqueImages([...editingSubcardImages, makeImage(image, title || trimUrl(image))]);
      renderSubcardImages();
    }
  }
}

function previewHasUsefulData(preview) {
  return Boolean(usefulPreviewTitle(preview?.title) || String(preview?.description || '').trim() || normalizeUrl(preview?.image || ''));
}

function usefulPreviewTitle(value) {
  const title = String(value || '').trim();
  if (!title) return '';
  const normalized = title.toLowerCase().replace(/\s+/g, ' ');
  if (['google search', 'google', 'search'].includes(normalized)) return '';
  return title;
}

function isDefaultCardTitle(value) {
  return ['', 'Untitled', 'New travel note', 'Card'].includes(String(value || '').trim());
}

function isDefaultSubcardTitle(value) {
  return ['', 'Untitled subcard', 'New subcard', 'Subcard'].includes(String(value || '').trim());
}

function renderSubcardImages() {
  renderImageList(subcardImages, editingSubcardImages, (id) => {
    editingSubcardImages = editingSubcardImages.filter((image) => image.id !== id);
    renderSubcardImages();
  });
}

function renderImageList(root, images, onRemove) {
  root.replaceChildren();
  if (!images.length) {
    const empty = document.createElement('div');
    empty.className = 'editor-image-empty';
    empty.textContent = 'No pictures yet.';
    root.appendChild(empty);
    return;
  }
  for (const image of images) {
    const row = document.createElement('div');
    row.className = 'editor-image-row';
    row.innerHTML = `
      <img src="${escapeAttr(image.src)}" alt="${escapeAttr(image.name || 'Image')}" data-image-src="${escapeAttr(image.src)}">
      <span>${escapeHtml(image.name || trimUrl(image.src))}</span>
      <button type="button" data-image-id="${escapeAttr(image.id)}">Remove</button>
    `;
    $('img', row).addEventListener('click', () => openImageViewer(image.src, image.name || 'Image'));
    $('button', row).addEventListener('click', () => onRemove(image.id));
    root.appendChild(row);
  }
}

function cardEditorState() {
  return JSON.stringify({
    title: cardTitleInput.value.trim(),
    type: cardTypeInput.value,
    notes: cardNotesInput.value.trim(),
    links: editingLinks,
    pendingLink: linkInput.value.trim(),
    images: editingImages,
    pendingImageLink: cardImageLinkInput.value.trim(),
    days: [...editorDays.querySelectorAll('input[type="checkbox"]:checked')].map((input) => input.value).sort(),
  });
}

function subcardEditorState() {
  return JSON.stringify({
    parentId: editingSubcardParentId,
    title: subcardTitleInput.value.trim(),
    notes: subcardNotesInput.value.trim(),
    links: editingSubcardLinks,
    pendingLink: subcardLinkInput.value.trim(),
    images: editingSubcardImages,
    pendingImageLink: subcardImageLinkInput.value.trim(),
    days: [...subcardDays.querySelectorAll('input[type="checkbox"]:checked')].map((input) => input.value).sort(),
  });
}

function isCardEditorDirty() {
  return editorDialog.open && cardEditorState() !== cardEditorSnapshot;
}

function isSubcardEditorDirty() {
  return subcardDialog.open && subcardEditorState() !== subcardEditorSnapshot;
}

async function requestEditorClose(dialog, isDirty) {
  if (!dialog.open) return;
  if (isDirty() && !(await confirmDiscardChanges())) return;
  dialog.close('cancel');
}

function confirmDiscardChanges() {
  if (discardDecision) return discardDecision.promise;
  discardDecision = {};
  discardDecision.promise = new Promise((resolve) => {
    discardDecision.resolve = resolve;
  });
  discardDialog.showModal();
  return discardDecision.promise;
}

function resolveDiscard(shouldDiscard) {
  if (!discardDecision) return;
  const { resolve } = discardDecision;
  discardDecision = null;
  if (discardDialog.open) discardDialog.close(shouldDiscard ? 'discard' : 'keep');
  resolve(shouldDiscard);
}

function confirmContentDelete(message) {
  if (deleteDecision) return deleteDecision.promise;
  deleteDecision = {};
  deleteDecision.promise = new Promise((resolve) => {
    deleteDecision.resolve = resolve;
  });
  deleteConfirmText.textContent = message;
  deleteConfirmDialog.showModal();
  return deleteDecision.promise;
}

function resolveDelete(shouldDelete) {
  if (!deleteDecision) return;
  const { resolve } = deleteDecision;
  deleteDecision = null;
  if (deleteConfirmDialog.open) deleteConfirmDialog.close(shouldDelete ? 'delete' : 'cancel');
  resolve(shouldDelete);
}

function addImageFromLink(target) {
  const input = target === 'card' ? cardImageLinkInput : subcardImageLinkInput;
  const url = normalizeUrl(input.value.trim());
  if (!url) return;
  const image = makeImage(url, trimUrl(url));
  if (target === 'card') {
    editingImages = uniqueImages([...editingImages, image]);
    renderEditorImages();
  } else {
    editingSubcardImages = uniqueImages([...editingSubcardImages, image]);
    renderSubcardImages();
  }
  input.value = '';
}

function addImageFromFile(target, input) {
  const file = input.files?.[0];
  if (!file) return;
  if (!file.type.startsWith('image/')) return;
  addImageFile(target, file);
  input.value = '';
}

function addImagesFromPaste(event, target) {
  const files = [...(event.clipboardData?.files || [])].filter((file) => file.type.startsWith('image/'));
  const itemFiles = [...(event.clipboardData?.items || [])]
    .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
    .map((item) => item.getAsFile())
    .filter(Boolean);
  const images = uniqueClipboardFiles([...files, ...itemFiles]);
  if (!images.length) return;
  event.preventDefault();
  for (const image of images) addImageFile(target, image);
}

function addImageFile(target, file) {
  uploadImageFile(file)
    .then((src) => addImageObject(target, makeImage(src, file.name || 'Pasted image')))
    .catch((error) => setStatus(error.message || 'Image upload failed', false));
}

function addImageObject(target, image) {
  if (target === 'card') {
    editingImages = [...editingImages, image];
    renderEditorImages();
  } else {
    editingSubcardImages = [...editingSubcardImages, image];
    renderSubcardImages();
  }
}

function uniqueClipboardFiles(files) {
  const seen = new Set();
  return files.filter((file) => {
    const key = `${file.name}:${file.type}:${file.size}:${file.lastModified}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function makeImage(src, name) {
  return {
    id: idFor('image'),
    src,
    name: name || 'Image',
    createdAt: Date.now(),
  };
}

function readImageFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('error', reject);
    reader.addEventListener('load', () => {
      const source = String(reader.result || '');
      resizeDataImage(source, file.type).then(resolve, () => resolve(source));
    });
    reader.readAsDataURL(file);
  });
}

async function uploadImageFile(file) {
  const dataUrl = await readImageFile(file);
  const blob = dataUrlToBlob(dataUrl, file.type || 'image/jpeg');
  const response = await fetch(UPLOAD_ENDPOINT, {
    method: 'POST',
    headers: {
      'content-type': blob.type || file.type || 'application/octet-stream',
      'x-file-name': encodeURIComponent(file.name || 'image'),
    },
    body: blob,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.url) throw new Error(payload.error || 'Image upload failed');
  return payload.url;
}

function dataUrlToBlob(dataUrl, fallbackType) {
  const [header, body = ''] = String(dataUrl).split(',');
  const type = header.match(/^data:([^;]+)/)?.[1] || fallbackType || 'application/octet-stream';
  const binary = atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return new Blob([bytes], { type });
}

function resizeDataImage(src, type) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.addEventListener('error', reject);
    image.addEventListener('load', () => {
      const scale = Math.min(1, LOCAL_IMAGE_MAX_EDGE / Math.max(image.naturalWidth || 1, image.naturalHeight || 1));
      if (type === 'image/gif') {
        resolve(src);
        return;
      }
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round((image.naturalWidth || 1) * scale));
      canvas.height = Math.max(1, Math.round((image.naturalHeight || 1) * scale));
      const context = canvas.getContext('2d');
      if (!context) {
        resolve(src);
        return;
      }
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', LOCAL_IMAGE_QUALITY));
    });
    image.src = src;
  });
}

function openImageViewer(src, caption = 'Image') {
  if (!src) return;
  imageDialogImg.src = src;
  imageDialogImg.alt = caption;
  imageDialogCaption.textContent = caption;
  imageDialog.showModal();
  window.lucide?.createIcons();
}

function deleteArea(areaId) {
  if (!board.areas[areaId]) return;
  mutate('delete', 'areas', areaId);
}

function moveAreaWithCards(area, next) {
  const dx = next.x - Number(area.x || 0);
  const dy = next.y - Number(area.y || 0);
  const patch = { x: next.x, y: next.y };
  if (!dx && !dy) {
    mutate('upsert', 'areas', area.id, patch);
    return;
  }
  const cardPatches = Object.values(board.cards || {})
    .filter((card) => card.areaId === area.id)
    .map((card) => ({
      id: card.id,
      patch: clampPosition(Number(card.x || 0) + dx, Number(card.y || 0) + dy, card),
    }));
  const historyEntry = createHistoryEntry('upsert', 'areas', area.id, patch);
  for (const item of cardPatches) {
    historyEntry?.inverse.push(...inverseFor('upsert', 'cards', item.id, item.patch));
  }
  if (historyEntry) pushHistoryLocal(historyEntry);
  applyLocal('upsert', 'areas', area.id, patch);
  for (const item of cardPatches) {
    applyLocal('upsert', 'cards', item.id, item.patch);
  }
  render();
  saveLocalBoard();
  renderHistory();
  sendMutation({ type: 'mutation', op: 'upsert', entity: 'areas', id: area.id, patch, user, historyEntry });
  for (const item of cardPatches) {
    sendMutation({ type: 'mutation', op: 'upsert', entity: 'cards', id: item.id, patch: item.patch, user });
  }
}

function deleteDay(dayId) {
  if (!board.days[dayId]) return;
  mutate('delete', 'days', dayId);
}

function setCardDays(cardId, selectedDayIds) {
  for (const day of Object.values(board.days || {})) {
    const items = normalizeDayItems(day.items);
    const hasCard = items.some((item) => dayItemMatchesCard(item, cardId));
    const shouldHaveCard = selectedDayIds.has(day.id);
    if (shouldHaveCard && !hasCard) {
      mutate('reorder-day', 'days', day.id, null, uniqueDayItems([...items, cardId]));
    }
    if (!shouldHaveCard && hasCard) {
      mutate('reorder-day', 'days', day.id, null, items.filter((item) => !dayItemMatchesCard(item, cardId)));
    }
  }
}

function cardPatchChanged(card, patch) {
  return ['title', 'type', 'notes', 'links', 'images'].some((field) => JSON.stringify(card?.[field] ?? fieldFallback(field)) !== JSON.stringify(patch[field] ?? fieldFallback(field)));
}

function fieldFallback(field) {
  return ['links', 'images'].includes(field) ? [] : '';
}

function daysForCard(cardId) {
  return new Set(Object.values(board.days || {})
    .filter((day) => normalizeDayItems(day.items).some((item) => dayItemMatchesCard(item, cardId)))
    .map((day) => day.id));
}

function setSubcardDays(cardId, subcardId, selectedDayIds) {
  const ref = subcardDayItem(cardId, subcardId);
  for (const day of Object.values(board.days || {})) {
    const items = normalizeDayItems(day.items);
    const hasSubcard = items.some((item) => dayItemMatchesSubcard(item, cardId, subcardId));
    const shouldHaveSubcard = selectedDayIds.has(day.id);
    if (shouldHaveSubcard && !hasSubcard) {
      mutate('reorder-day', 'days', day.id, null, uniqueDayItems([...items, ref]));
    }
    if (!shouldHaveSubcard && hasSubcard) {
      mutate('reorder-day', 'days', day.id, null, items.filter((item) => !dayItemMatchesSubcard(item, cardId, subcardId)));
    }
  }
}

function daysForSubcard(cardId, subcardId) {
  return new Set(Object.values(board.days || {})
    .filter((day) => normalizeDayItems(day.items).some((item) => dayItemMatchesSubcard(item, cardId, subcardId)))
    .map((day) => day.id));
}

function moveSubcardDayRefs(previousCardId, nextCardId, subcardId) {
  for (const day of Object.values(board.days || {})) {
    const items = normalizeDayItems(day.items);
    if (!items.some((item) => dayItemMatchesSubcard(item, previousCardId, subcardId))) continue;
    const nextItems = items.map((item) => (
      dayItemMatchesSubcard(item, previousCardId, subcardId)
        ? subcardDayItem(nextCardId, subcardId, item)
        : item
    ));
    mutate('reorder-day', 'days', day.id, null, uniqueDayItems(nextItems));
  }
}

function nextDayDate() {
  const dates = Object.values(board.days || {})
    .map((day) => parseDateInput(day.date))
    .filter(Boolean)
    .sort((a, b) => a.getTime() - b.getTime());
  const last = dates.at(-1);
  if (!last) return '';
  last.setUTCDate(last.getUTCDate() + 1);
  return formatDateInput(last);
}

function undoLatest() {
  const entry = board.history.shift();
  if (!entry) return;
  for (const inverse of entry.inverse || []) {
    mutate(inverse.op, inverse.entity, inverse.id, inverse.patch ?? null, inverse.value ?? null, { record: false });
  }
  sendMutation({ type: 'mutation', op: 'undo', entity: 'history', id: entry.id, value: entry, user });
  saveLocalBoard();
  renderHistory();
}

function createHistoryEntry(op, entity, id, patch, value) {
  const inverse = inverseFor(op, entity, id, patch, value);
  if (!inverse.length) return null;
  return {
    id: idFor('history'),
    at: Date.now(),
    actor: user.name,
    action: describeMutation(op, entity, id, patch, value),
    details: mutationDetails(op, entity, id, patch, value),
    inverse,
  };
}

function pushHistoryLocal(entry) {
  board.history = [entry, ...(board.history || [])].slice(0, HISTORY_LIMIT);
}

function inverseFor(op, entity, id, patch, value) {
  const current = clone(board[entity]?.[id]);
  if (op === 'upsert') {
    if (!current) return [{ op: 'delete', entity, id }];
    return [{ op: 'upsert', entity, id, patch: previousPatch(current, patch) }];
  }
  if (op === 'delete') {
    if (!current) return [];
    const inverse = [{ op: 'upsert', entity, id, patch: current }];
    if (entity === 'areas') {
      for (const card of Object.values(board.cards || {})) {
        if (card.areaId === id) inverse.push({ op: 'upsert', entity: 'cards', id: card.id, patch: clone(card) });
      }
    }
    return inverse;
  }
  if (op === 'reorder-day') {
    const previous = normalizeDayItems(current?.items);
    return [{ op: 'reorder-day', entity, id, value: previous }];
  }
  return [];
}

function previousPatch(current, patch) {
  return Object.fromEntries(Object.keys(patch || {}).map((field) => [field, clone(current[field] ?? fieldFallback(field))]));
}

function describeMutation(op, entity, id, patch, value) {
  const item = board[entity]?.[id];
  const name = patch?.title || item?.title || readableEntity(entity);
  if (op === 'delete') return `Deleted ${singularEntity(entity)} "${name}"`;
  if (op === 'reorder-day') return `Updated day order for "${item?.title || 'Day'}"`;
  if (!item) return `Created ${singularEntity(entity)} "${name}"`;
  const fields = patch ? Object.keys(patch).filter((key) => !['updatedAt', 'updatedBy'].includes(key)) : [];
  const subcardChange = fields.includes('subcards') ? describeSubcardChange(item, patch.subcards) : null;
  if (subcardChange) return `${subcardChange.action} in "${item.title || 'Card'}"`;
  if (fields.includes('x') || fields.includes('y')) return `Moved ${singularEntity(entity)} "${name}"`;
  if (fields.includes('w') || fields.includes('h')) return `Resized ${singularEntity(entity)} "${name}"`;
  return `Updated ${singularEntity(entity)} "${name}"`;
}

function mutationDetails(op, entity, id, patch, value) {
  const before = clone(board[entity]?.[id]) || null;
  let after = null;
  if (op === 'upsert') after = { ...(before || {}), ...patch, id };
  if (op === 'delete') after = null;
  if (op === 'reorder-day') after = { ...(before || {}), items: Array.isArray(value) ? [...value] : [] };
  const subcardChange = entity === 'cards' && patch?.subcards ? describeSubcardChange(before, patch.subcards) : null;
  return {
    entity: subcardChange ? 'subcard' : singularEntity(entity),
    id: subcardChange?.id || id,
    parent: subcardChange ? { entity: 'card', id, title: before?.title || '' } : null,
    fields: subcardChange?.fields || changedFields(op, patch, value),
    before: compactSnapshot(subcardChange ? subcardChange.before : before),
    after: compactSnapshot(subcardChange ? subcardChange.after : after),
  };
}

function describeSubcardChange(card, nextSubcards = []) {
  const before = new Map(cardSubcards(card).map((subcard) => [subcard.id, subcard]));
  const after = new Map(cardSubcards({ subcards: nextSubcards }).map((subcard) => [subcard.id, subcard]));
  for (const [id, subcard] of after) {
    if (!before.has(id)) {
      return {
        id,
        action: `Created subcard "${subcard.title || 'Untitled subcard'}"`,
        fields: ['created'],
        before: null,
        after: subcard,
      };
    }
  }
  for (const [id, subcard] of before) {
    if (!after.has(id)) {
      return {
        id,
        action: `Deleted subcard "${subcard.title || 'Untitled subcard'}"`,
        fields: ['deleted'],
        before: subcard,
        after: null,
      };
    }
  }
  for (const [id, next] of after) {
    const previous = before.get(id);
    if (!previous) continue;
    const fields = ['title', 'notes', 'links', 'images'].filter((field) => JSON.stringify(previous[field] || null) !== JSON.stringify(next[field] || null));
    if (fields.length) {
      return {
        id,
        action: `Updated subcard "${next.title || previous.title || 'Untitled subcard'}"`,
        fields,
        before: previous,
        after: next,
      };
    }
  }
  return null;
}

function changedFields(op, patch, value) {
  if (op === 'delete') return ['deleted'];
  if (op === 'reorder-day') return ['items'];
  return Object.keys(patch || {}).filter((key) => !['updatedAt', 'updatedBy'].includes(key));
}

function compactSnapshot(value) {
  if (value == null) return null;
  if (Array.isArray(value)) return value.map(compactSnapshot);
  if (typeof value === 'object') {
    const result = {};
    for (const [key, item] of Object.entries(value)) {
      if (key === 'src' && typeof item === 'string') {
        result[key] = item.startsWith('data:') ? `[pasted image ${Math.round(item.length / 1024)}KB]` : item;
      } else {
        result[key] = compactSnapshot(item);
      }
    }
    return result;
  }
  return value;
}

function renderHistory() {
  const history = board.history || [];
  undoBtn.disabled = history.length === 0;
  undoFromHistoryBtn.disabled = history.length === 0;
  historyList.replaceChildren();
  if (!history.length) {
    const empty = document.createElement('div');
    empty.className = 'history-empty';
    empty.textContent = 'No local changes yet.';
    historyList.appendChild(empty);
    return;
  }
  for (const entry of history) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'history-entry';
    row.innerHTML = `
      <span class="history-entry-main">
        <strong>${escapeHtml(entry.action)}</strong>
        <span>${escapeHtml(relativeTime(entry.at))} ago by ${escapeHtml(entry.actor || 'Traveler')}</span>
      </span>
      <span class="history-detail">${historyDetail(entry)}</span>
    `;
    row.addEventListener('click', () => row.classList.toggle('expanded'));
    historyList.appendChild(row);
  }
}

function historyDetail(entry) {
  const details = entry.details;
  if (!details) return escapeHtml(fallbackHistoryDetail(entry));
  const fields = details.fields?.length ? details.fields.join(', ') : 'state';
  return escapeHtml([
    `${details.entity || 'Item'} ${details.id || ''}`,
    details.parent ? `Parent: ${details.parent.title || details.parent.id}` : '',
    `Changed: ${fields}`,
    'Before:',
    formatHistoryState(details.before),
    'After:',
    formatHistoryState(details.after),
  ].filter(Boolean).join('\n'));
}

function formatHistoryState(value) {
  if (value == null) return 'None';
  return JSON.stringify(value, null, 2);
}

function fallbackHistoryDetail(entry) {
  const inverse = Array.isArray(entry.inverse) ? entry.inverse : [];
  if (!inverse.length) return 'No state payload is available for this entry.';
  return [
    'This older entry has an undo snapshot, but no saved after-state.',
    'Undo snapshot:',
    JSON.stringify(compactSnapshot(inverse), null, 2),
  ].join('\n');
}

function mergeIncomingBoard(incoming) {
  const localDetails = new Map((board.history || [])
    .filter((entry) => entry?.id && entry.details)
    .map((entry) => [entry.id, entry.details]));
  incoming.history = (incoming.history || []).map((entry) => (
    entry.details || !localDetails.has(entry.id)
      ? entry
      : { ...entry, details: localDetails.get(entry.id) }
  ));
  return incoming;
}

function updateColorSwatch() {
  colorSwatch.style.background = colorInput.value || user.color;
}

function handleBoardTouchStart(event) {
  if (event.touches.length >= 2) {
    event.preventDefault();
    event.stopPropagation();
    setMobileView('board');
    boardGestureActive = true;
    activeItemCancel?.(false);
    touchPan = null;
    const midpoint = touchMidpoint(event.touches);
    pinch = {
      distance: touchDistance(event.touches),
      midpoint,
      zoom: boardZoom,
      lastZoom: boardZoom,
      scrollLeft: boardWrap.scrollLeft,
      scrollTop: boardWrap.scrollTop,
      mode: null,
    };
    return;
  }
  if (event.touches.length === 1 && canStartCanvasTouchPan(event.target)) {
    event.preventDefault();
    event.stopPropagation();
    const touch = event.touches[0];
    touchPan = {
      x: touch.clientX,
      y: touch.clientY,
      scrollLeft: boardWrap.scrollLeft,
      scrollTop: boardWrap.scrollTop,
    };
  }
}

function canStartCanvasTouchPan(target) {
  if (!(target instanceof Element)) return true;
  return !target.closest('.card,.area-title,.resize-handle,button,input,select,textarea,[contenteditable="true"],a');
}

function handleBoardTouchMove(event) {
  if (event.touches.length >= 2) {
    event.preventDefault();
    event.stopPropagation();
    boardGestureActive = true;
    activeItemCancel?.(false);
    if (!pinch) {
      const midpoint = touchMidpoint(event.touches);
      pinch = {
        distance: touchDistance(event.touches),
        midpoint,
        zoom: boardZoom,
        lastZoom: boardZoom,
        scrollLeft: boardWrap.scrollLeft,
        scrollTop: boardWrap.scrollTop,
        mode: null,
      };
    }
    const distance = touchDistance(event.touches);
    const midpoint = touchMidpoint(event.touches);
    if (!pinch.distance) return;
    const distanceDelta = Math.abs(distance - pinch.distance);
    const midpointDelta = Math.hypot(midpoint.x - pinch.midpoint.x, midpoint.y - pinch.midpoint.y);
    if (!pinch.mode && midpointDelta > 5 && distanceDelta < 24) pinch.mode = 'pan';
    if (!pinch.mode && distanceDelta > 7) pinch.mode = 'zoom';
    if (pinch.mode === 'pan') {
      boardWrap.scrollLeft = pinch.scrollLeft - (midpoint.x - pinch.midpoint.x);
      boardWrap.scrollTop = pinch.scrollTop - (midpoint.y - pinch.midpoint.y);
      return;
    }
    const nextZoom = pinch.zoom * (distance / pinch.distance);
    if (Math.abs(nextZoom - pinch.lastZoom) < 0.003) return;
    pinch.lastZoom = nextZoom;
    setBoardZoom(nextZoom, {
      originX: midpoint.x,
      originY: midpoint.y,
    }, { persist: false, updateBounds: false, precise: true });
    return;
  }
  if (touchPan && event.touches.length === 1) {
    event.preventDefault();
    const touch = event.touches[0];
    boardWrap.scrollLeft = touchPan.scrollLeft - (touch.clientX - touchPan.x);
    boardWrap.scrollTop = touchPan.scrollTop - (touch.clientY - touchPan.y);
  }
}

function handleBoardTouchEnd(event) {
  if (event.touches.length < 2) pinch = null;
  if (event.touches.length === 0) {
    touchPan = null;
    boardGestureActive = false;
    saveBoardView();
    updateBoardBounds();
    applyBoardZoom();
  }
}

function lockPageZoom() {
  const preventMultiTouchZoom = (event) => {
    if (event.touches?.length > 1) event.preventDefault();
  };
  document.addEventListener('touchmove', preventMultiTouchZoom, { passive: false });
  for (const eventName of ['gesturestart', 'gesturechange', 'gestureend']) {
    document.addEventListener(eventName, (event) => event.preventDefault(), { passive: false });
  }
}

function handleBoardPointerDown(event) {
  if (event.button !== 2 || event.pointerType === 'touch') return;
  event.preventDefault();
  setMobileView('board');
  rightPan = {
    id: event.pointerId,
    x: event.clientX,
    y: event.clientY,
    scrollLeft: boardWrap.scrollLeft,
    scrollTop: boardWrap.scrollTop,
  };
  safeSetPointerCapture(boardWrap, event.pointerId);
  boardWrap.classList.add('panning');
}

function handleBoardPointerMove(event) {
  if (!rightPan || event.pointerId !== rightPan.id) return;
  event.preventDefault();
  boardWrap.scrollLeft = rightPan.scrollLeft - (event.clientX - rightPan.x);
  boardWrap.scrollTop = rightPan.scrollTop - (event.clientY - rightPan.y);
}

function handleBoardPointerEnd(event) {
  if (!rightPan || event.pointerId !== rightPan.id) return;
  rightPan = null;
  boardWrap.classList.remove('panning');
  saveBoardView();
}

function addCardToDay(cardId, dayId) {
  const day = board.days[dayId];
  if (!day) return;
  mutate('reorder-day', 'days', dayId, null, uniqueDayItems([...normalizeDayItems(day.items), cardId]));
}

function normalizeDayItems(items) {
  if (!Array.isArray(items)) return [];
  return items
    .map((item) => {
      if (typeof item === 'string') return item;
      if (!item || typeof item !== 'object') return null;
      const subcardId = item.subcardId || item.id;
      const cardId = item.cardId || item.parentId;
      if ((item.type === 'subcard' || subcardId) && cardId && subcardId) {
        return {
          type: 'subcard',
          cardId: String(cardId),
          subcardId: String(subcardId),
          title: String(item.title || item.subcardTitle || ''),
          parentTitle: String(item.parentTitle || item.cardTitle || ''),
        };
      }
      if (item.type === 'card' && item.cardId) return String(item.cardId);
      return null;
    })
    .filter(Boolean);
}

function normalizeAreaIds(areaIds) {
  return Array.isArray(areaIds) ? unique(areaIds.map(String).filter(Boolean)) : [];
}

function uniqueDayItems(items) {
  const seen = new Set();
  return normalizeDayItems(items).filter((item) => {
    const key = dayItemKey(item);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function subcardDayItem(cardId, subcardId, fallback = {}) {
  const card = board.cards?.[cardId];
  const subcard = cardSubcards(card).find((item) => item.id === subcardId);
  return {
    type: 'subcard',
    cardId,
    subcardId,
    title: subcard?.title || fallback.title || fallback.subcardTitle || 'Untitled subcard',
    parentTitle: card?.title || fallback.parentTitle || fallback.cardTitle || 'Card',
  };
}

function dayItemKey(item) {
  return typeof item === 'string' ? `card:${item}` : `subcard:${item.cardId}:${item.subcardId}`;
}

function dayItemMatchesCard(item, cardId) {
  return typeof item === 'string' ? item === cardId : item?.type === 'card' && item.cardId === cardId;
}

function dayItemMatchesSubcard(item, cardId, subcardId) {
  return item && typeof item === 'object' && item.type === 'subcard' && item.cardId === cardId && item.subcardId === subcardId;
}

function dayItemBelongsToCard(item, cardId) {
  return typeof item === 'string' ? item === cardId : item?.cardId === cardId;
}

function resolveDayItem(item) {
  if (typeof item === 'string') {
    const card = board.cards[item];
    return card ? { type: 'card', card, title: card.title || 'Untitled' } : null;
  }
  const card = board.cards[item.cardId];
  const subcard = cardSubcards(card).find((candidate) => candidate.id === item.subcardId);
  return {
    type: 'subcard',
    card: card || { id: item.cardId, title: item.parentTitle || 'Card' },
    subcard: subcard || { id: item.subcardId, title: item.title || 'Untitled subcard' },
    title: subcard?.title || item.title || 'Untitled subcard',
    parentTitle: card?.title || item.parentTitle || 'Card',
    missingTarget: !card || !subcard,
  };
}

function dayItemButton(item) {
  if (item.type === 'card') {
    return `<button class="day-item" data-card-id="${escapeAttr(item.card.id)}">${escapeHtml(item.title)}</button>`;
  }
  return `
    <button class="day-item subcard-day-item ${item.missingTarget ? 'missing-target' : ''}" data-card-id="${escapeAttr(item.card.id)}" data-subcard-id="${escapeAttr(item.subcard.id)}" ${item.missingTarget ? 'disabled' : ''}>
      <span>${escapeHtml(item.title)}</span>
      <small>${escapeHtml(item.parentTitle)}</small>
    </button>
  `;
}

function dayUnderPointer(event) {
  if (!event) return null;
  const node = document.elementFromPoint(event.clientX, event.clientY)?.closest('.day');
  return node?.dataset.dayId || null;
}

function areaAt(x, y) {
  return Object.values(board.areas || {})
    .filter((area) => x >= area.x && y >= area.y && x <= area.x + area.w && y <= area.y + area.h)
    .sort((a, b) => (b.w * b.h) - (a.w * a.h))[0] || null;
}

function areaName(areaId) {
  if (!areaId) return 'No area';
  return board.areas?.[areaId]?.title || 'Unknown area';
}

function viewportCenter() {
  return {
    x: (boardWrap.scrollLeft + Math.min(boardWrap.clientWidth / 2, 560)) / boardZoom,
    y: (boardWrap.scrollTop + Math.min(boardWrap.clientHeight / 2, 360)) / boardZoom,
  };
}

function updateBoardBounds() {
  const items = [
    ...Object.values(board.areas || {}),
    ...Object.values(board.cards || {}),
  ];
  const contentRight = items.reduce((max, item) => Math.max(max, Number(item.x || 0) + Number(item.w || 0)), 0);
  const contentBottom = items.reduce((max, item) => Math.max(max, Number(item.y || 0) + Number(item.h || 0)), 0);
  const visibleWidth = boardWrap.clientWidth ? boardWrap.clientWidth / boardZoom : BOARD_WIDTH;
  const visibleHeight = boardWrap.clientHeight ? boardWrap.clientHeight / boardZoom : BOARD_HEIGHT;
  boardWidth = Math.ceil(Math.max(BOARD_WIDTH, contentRight + BOARD_EXTRA_SPACE, visibleWidth + BOARD_EXTRA_SPACE));
  boardHeight = Math.ceil(Math.max(BOARD_HEIGHT, contentBottom + BOARD_EXTRA_SPACE, visibleHeight + BOARD_EXTRA_SPACE));
}

function clampPosition(x, y, model = {}) {
  const width = Number(model.w || 220);
  const height = Number(model.h || 140);
  return {
    x: clamp(Math.round(x), 0, Math.max(0, boardWidth - Math.min(width, boardWidth))),
    y: clamp(Math.round(y), 0, Math.max(0, boardHeight - Math.min(height, boardHeight))),
  };
}

function setMobileView(view) {
  workbenchEl.dataset.mobileView = view;
  boardViewBtn.classList.toggle('active', view === 'board');
  calendarViewBtn.classList.toggle('active', view === 'calendar');
  boardViewBtn.setAttribute('aria-pressed', String(view === 'board'));
  calendarViewBtn.setAttribute('aria-pressed', String(view === 'calendar'));
}

function setBoardZoom(nextZoom, origin = null, options = {}) {
  const persist = options.persist !== false;
  const shouldUpdateBounds = options.updateBounds !== false;
  const rect = boardWrap.getBoundingClientRect();
  const logicalX = origin ? (boardWrap.scrollLeft + origin.originX - rect.left) / boardZoom : null;
  const logicalY = origin ? (boardWrap.scrollTop + origin.originY - rect.top) / boardZoom : null;
  const precision = options.precise ? 1000 : 100;
  boardZoom = clamp(Math.round(nextZoom * precision) / precision, MIN_ZOOM, MAX_ZOOM);
  if (shouldUpdateBounds) updateBoardBounds();
  applyBoardZoom();
  if (origin) {
    boardWrap.scrollLeft = logicalX * boardZoom - (origin.originX - rect.left);
    boardWrap.scrollTop = logicalY * boardZoom - (origin.originY - rect.top);
  }
  if (persist) saveBoardView();
}

function applyBoardZoom() {
  boardEl.style.transform = `scale(${boardZoom})`;
  boardEl.style.width = `${boardWidth}px`;
  boardEl.style.height = `${boardHeight}px`;
  boardStage.style.width = `${Math.round(boardWidth * boardZoom)}px`;
  boardStage.style.height = `${Math.round(boardHeight * boardZoom)}px`;
  zoomLabel.textContent = `${Math.round(boardZoom * 100)}%`;
}

function position(el, item) {
  el.style.left = `${Number(item.x || 0)}px`;
  el.style.top = `${Number(item.y || 0)}px`;
  if (item.w) el.style.width = `${item.w}px`;
  if (item.h) el.style.height = `${item.h}px`;
}

function renderPresence(users) {
  const seen = new Map();
  for (const person of [user, ...(users || [])]) seen.set(person.id, person);
  presenceEl.replaceChildren(...[...seen.values()].slice(0, 5).map((person) => {
    const avatar = document.createElement('div');
    avatar.className = 'avatar';
    avatar.style.background = person.color;
    avatar.title = person.name;
    avatar.textContent = initials(person.name);
    return avatar;
  }));
}

function setStatus(text, live) {
  syncStatus.textContent = text;
  syncStatus.style.color = live ? 'var(--green)' : 'var(--muted)';
}

function loadUser() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_USER) || 'null');
    if (saved?.id) return saved;
  } catch {}
  const next = {
    id: idFor('user'),
    name: `Traveler ${Math.floor(Math.random() * 90) + 10}`,
    color: palette[Math.floor(Math.random() * palette.length)],
  };
  localStorage.setItem(STORAGE_USER, JSON.stringify(next));
  return next;
}

function loadZoom() {
  const legacyUserZoom = localStorage.getItem(legacyZoomStorageKey());
  cleanupLegacyZoomKeys();
  const savedZooms = loadZoomSettings();
  const rawSavedView = savedZooms[user?.id];
  const savedView = normalizeBoardViewSetting(savedZooms[user?.id]);
  const saved = Number(savedView?.zoom ?? legacyUserZoom ?? normalizeBoardViewSetting(savedZooms.__legacy)?.zoom ?? 1);
  const zoom = Number.isFinite(saved) ? clamp(saved, MIN_ZOOM, MAX_ZOOM) : 1;
  if (user?.id && (!savedView || !hasSavedBoardCenter(rawSavedView))) {
    const nextView = savedView || { zoom, centerX: 0, centerY: 0 };
    localStorage.setItem(STORAGE_ZOOM, JSON.stringify({
      ...savedZooms,
      [user.id]: nextView,
    }));
  }
  return zoom;
}

function saveBoardView() {
  if (!user?.id) return;
  if (restoringBoardView) return;
  const savedZooms = loadZoomSettings();
  localStorage.setItem(STORAGE_ZOOM, JSON.stringify({
    ...savedZooms,
    [user.id]: currentBoardView(),
  }));
  cleanupLegacyZoomKeys();
}

function saveBoardViewDebounced() {
  if (restoringBoardView) return;
  clearTimeout(boardViewSaveTimer);
  boardViewSaveTimer = setTimeout(saveBoardView, 160);
}

function flushBoardViewSave() {
  clearTimeout(boardViewSaveTimer);
  boardViewSaveTimer = null;
  if (restoringBoardView) return;
  saveBoardView();
}

function currentBoardViewOrNull() {
  if (!boardWrap.clientWidth || !boardWrap.clientHeight || !boardZoom) return null;
  return currentBoardView();
}

function currentBoardView() {
  return {
    zoom: boardZoom,
    centerX: Math.max(0, Math.round(((boardWrap.scrollLeft || 0) + boardWrap.clientWidth / 2) / boardZoom)),
    centerY: Math.max(0, Math.round(((boardWrap.scrollTop || 0) + boardWrap.clientHeight / 2) / boardZoom)),
  };
}

function restoreBoardView() {
  queueBoardViewRestore();
}

function queueBoardViewRestore(view = loadSavedBoardView()) {
  if (!view) return;
  pendingBoardViewRestore = view;
  boardViewRestoreAttempts = Math.max(boardViewRestoreAttempts, 10);
  schedulePendingBoardViewRestore();
}

function schedulePendingBoardViewRestore() {
  if (!pendingBoardViewRestore || boardViewRestoreTimer) return;
  restoringBoardView = true;
  boardViewRestoreTimer = requestAnimationFrame(runPendingBoardViewRestore);
}

function runPendingBoardViewRestore() {
  boardViewRestoreTimer = 0;
  if (!pendingBoardViewRestore) {
    restoringBoardView = false;
    return;
  }
  applyBoardView(pendingBoardViewRestore);
  boardViewRestoreAttempts -= 1;
  if (boardViewRestoreAttempts > 0) {
    schedulePendingBoardViewRestore();
    return;
  }
  pendingBoardViewRestore = null;
  requestAnimationFrame(() => {
    restoringBoardView = false;
  });
}

function applyBoardView(view) {
  if (!view || !boardWrap.clientWidth || !boardWrap.clientHeight) return false;
  const maxLeft = Math.max(0, boardStage.scrollWidth - boardWrap.clientWidth);
  const maxTop = Math.max(0, boardStage.scrollHeight - boardWrap.clientHeight);
  const targetLeft = view.centerX * boardZoom - boardWrap.clientWidth / 2;
  const targetTop = view.centerY * boardZoom - boardWrap.clientHeight / 2;
  boardWrap.scrollLeft = clamp(targetLeft, 0, maxLeft);
  boardWrap.scrollTop = clamp(targetTop, 0, maxTop);
  return true;
}

function loadSavedBoardView() {
  const savedZooms = loadZoomSettings();
  return normalizeBoardViewSetting(savedZooms[user?.id]);
}

function loadZoomSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_ZOOM) || '{}');
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) return saved;
  } catch {
    const legacy = Number(localStorage.getItem(STORAGE_ZOOM));
    if (Number.isFinite(legacy)) return { __legacy: legacy };
  }
  const legacy = Number(localStorage.getItem(STORAGE_ZOOM));
  return Number.isFinite(legacy) ? { __legacy: legacy } : {};
}

function normalizeBoardViewSetting(value) {
  if (typeof value === 'number') return { zoom: value, centerX: 0, centerY: 0 };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const zoom = Number(value.zoom);
  const normalizedZoom = Number.isFinite(zoom) ? clamp(zoom, MIN_ZOOM, MAX_ZOOM) : 1;
  const centerX = Number(value.centerX);
  const centerY = Number(value.centerY);
  if (Number.isFinite(centerX) || Number.isFinite(centerY)) {
    return {
      zoom: normalizedZoom,
      centerX: Math.max(0, centerX || 0),
      centerY: Math.max(0, centerY || 0),
    };
  }
  const scrollLeft = Math.max(0, Number(value.scrollLeft || 0));
  const scrollTop = Math.max(0, Number(value.scrollTop || 0));
  return {
    zoom: normalizedZoom,
    centerX: scrollLeft / normalizedZoom,
    centerY: scrollTop / normalizedZoom,
  };
}

function hasSavedBoardCenter(value) {
  return value && typeof value === 'object' && !Array.isArray(value)
    && (Number.isFinite(Number(value.centerX)) || Number.isFinite(Number(value.centerY)));
}

function legacyZoomStorageKey() {
  return `${STORAGE_ZOOM}:${user?.id || 'guest'}`;
}

function cleanupLegacyZoomKeys() {
  for (let index = localStorage.length - 1; index >= 0; index -= 1) {
    const key = localStorage.key(index);
    if (key?.startsWith(`${STORAGE_ZOOM}:`)) localStorage.removeItem(key);
  }
}

function saveUser() {
  localStorage.setItem(STORAGE_USER, JSON.stringify(user));
}

function loadLocalBoard() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_BOARD) || 'null');
    if (saved?.cards && saved?.areas && saved?.days) return normalizeClientBoard(saved);
  } catch {}
  const now = Date.now();
  return {
    version: 1,
    updatedAt: now,
    title: 'Shared Travel Board',
    people: {},
    history: [],
    areas: {
      'area-lisbon': {
        id: 'area-lisbon',
        title: 'Lisbon',
        color: '#f6d365',
        x: 24,
        y: 36,
        w: 720,
        h: 500,
        createdAt: now,
        updatedAt: now,
      },
    },
    cards: {
      'card-hotel-shortlist': {
        id: 'card-hotel-shortlist',
        areaId: 'area-lisbon',
        type: 'hotel',
        title: 'Hotel shortlist',
        notes: 'Paste booking links here and add pros, cons, prices, or room notes.',
        links: [],
        x: 44,
        y: 102,
        w: 270,
        h: 220,
        createdAt: now,
        updatedAt: now,
      },
      'card-dinner-ideas': {
        id: 'card-dinner-ideas',
        areaId: 'area-lisbon',
        type: 'restaurant',
        title: 'Dinner ideas',
        notes: 'Add neighborhoods, reservation notes, and must-try dishes.',
        links: [],
        x: 338,
        y: 102,
        w: 270,
        h: 220,
        createdAt: now,
        updatedAt: now,
      },
    },
    days: {
      'day-1': {
        id: 'day-1',
        title: 'Day 1',
        date: '',
        notes: '',
        items: ['card-hotel-shortlist', 'card-dinner-ideas'],
        areaIds: [],
        createdAt: now,
        updatedAt: now,
      },
    },
  };
}

function saveLocalBoard() {
  try {
    localStorage.setItem(STORAGE_BOARD, JSON.stringify(localBoardSnapshot(board)));
  } catch (error) {
    if (error?.name === 'QuotaExceededError') {
      try {
        localStorage.removeItem(STORAGE_BOARD);
      } catch {}
      setStatus('Local cache skipped', false);
      return;
    }
    throw error;
  }
}

function localBoardSnapshot(source) {
  return {
    ...source,
    history: [],
    cards: sanitizeImageSources(source?.cards),
  };
}

function normalizeClientBoard(value) {
  const days = value?.days && typeof value.days === 'object' ? value.days : {};
  for (const day of Object.values(days)) {
    if (day && typeof day === 'object') {
      day.items = normalizeDayItems(day.items);
      day.areaIds = normalizeAreaIds(day.areaIds);
    }
  }
  return {
    version: Number(value?.version || 0),
    updatedAt: Number(value?.updatedAt || Date.now()),
    title: String(value?.title || 'Shared Travel Board'),
    people: value?.people && typeof value.people === 'object' ? value.people : {},
    areas: value?.areas && typeof value.areas === 'object' ? value.areas : {},
    cards: sanitizeImageSources(value?.cards && typeof value.cards === 'object' ? value.cards : {}),
    days,
    history: Array.isArray(value?.history) ? value.history.map(sanitizeHistoryEntry).filter(Boolean).slice(0, HISTORY_LIMIT) : [],
  };
}

function sanitizeHistoryEntry(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const inverse = Array.isArray(entry.inverse)
    ? entry.inverse.map((operation) => ({
        ...operation,
        patch: sanitizeImageSources(operation.patch),
        value: operation.op === 'reorder-day' ? normalizeDayItems(operation.value) : sanitizeImageSources(operation.value),
      })).filter((operation) => operation.op && operation.entity)
    : [];
  if (!inverse.length) return null;
  return {
    ...entry,
    details: compactSnapshot(entry.details),
    inverse,
  };
}

function sanitizeImageSources(value) {
  if (value == null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(sanitizeImageSources);
  const result = {};
  for (const [key, item] of Object.entries(value)) {
    if (key === 'images' && Array.isArray(item)) {
      result[key] = item.filter((image) => image && typeof image === 'object' && !String(image.src || '').startsWith('data:'));
    } else if (key === 'src' && typeof item === 'string' && item.startsWith('data:')) {
      result[key] = '';
    } else {
      result[key] = sanitizeImageSources(item);
    }
  }
  return result;
}

function idFor(prefix) {
  return `${prefix}-${crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;
}

function normalizeUrl(text) {
  if (!text) return '';
  text = String(text).trim().replace(/^https?;\/\//i, (match) => match.replace(';', ':'));
  try {
    const url = new URL(text.match(/https?:\/\/\S+/i)?.[0] || text);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
  } catch {
    return '';
  }
}

function linkChip(url) {
  return `<a class="link-chip" href="${escapeAttr(url)}" target="_blank" rel="noreferrer">${escapeHtml(trimUrl(url))}</a>`;
}

function imageThumb(image) {
  return `<img class="image-thumb" src="${escapeAttr(image.src)}" data-image-src="${escapeAttr(image.src)}" alt="${escapeAttr(image.name || 'Card image')}">`;
}

function subcardChip(subcard) {
  const linkCount = Array.isArray(subcard.links) ? subcard.links.length : 0;
  const images = cardImages(subcard);
  const meta = linkCount ? `${linkCount} link${linkCount === 1 ? '' : 's'}` : 'Open';
  const preview = images[0] ? `<img class="subcard-preview" src="${escapeAttr(images[0].src)}" data-image-src="${escapeAttr(images[0].src)}" alt="${escapeAttr(images[0].name || 'Subcard image')}">` : '';
  return `
    <button class="subcard-chip ${images[0] ? 'has-preview' : ''}" type="button" data-subcard-id="${escapeAttr(subcard.id)}">
      ${preview}
      <strong>${escapeHtml(subcard.title || 'Untitled subcard')}</strong>
      <span>${escapeHtml(meta)}</span>
    </button>
  `;
}

function cardSubcards(card) {
  return Array.isArray(card?.subcards)
    ? card.subcards
        .filter((subcard) => subcard && typeof subcard === 'object')
        .map((subcard) => ({
          id: String(subcard.id || idFor('subcard')),
          title: String(subcard.title || ''),
          notes: String(subcard.notes || ''),
          links: Array.isArray(subcard.links) ? subcard.links.filter(Boolean).map(String) : [],
          images: cardImages(subcard),
          createdAt: Number(subcard.createdAt || Date.now()),
          updatedAt: Number(subcard.updatedAt || subcard.createdAt || Date.now()),
        }))
    : [];
}

function cardImages(item) {
  return Array.isArray(item?.images)
    ? item.images
        .filter((image) => image && typeof image === 'object' && image.src)
        .map((image) => ({
          id: String(image.id || idFor('image')),
          src: String(image.src),
          name: String(image.name || 'Image'),
          createdAt: Number(image.createdAt || Date.now()),
        }))
    : [];
}

function uniqueImages(images) {
  const seen = new Set();
  return images.filter((image) => {
    if (seen.has(image.src)) return false;
    seen.add(image.src);
    return true;
  });
}

function trimUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./, '') + parsed.pathname.replace(/\/$/, '').slice(0, 24);
  } catch {
    return url.slice(0, 32);
  }
}

function ownerName(id) {
  if (!id) return 'Shared';
  if (id === user.id) return 'You';
  return board.people?.[id]?.name || 'Traveler';
}

function relativeTime(ts) {
  if (!ts) return '';
  const seconds = Math.max(1, Math.floor((Date.now() - ts) / 1000));
  if (seconds < 60) return 'now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

function randomAreaColor() {
  return ['#f6d365', '#a8e6cf', '#9fd3ff', '#f7a8a8', '#c7b8ff'][Math.floor(Math.random() * 5)];
}

function initials(name) {
  return String(name || 'T').split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
}

function unique(items) {
  return [...new Set(items.filter(Boolean))];
}

function clone(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value));
}

function singularEntity(entity) {
  return {
    cards: 'card',
    areas: 'area',
    days: 'day',
  }[entity] || 'item';
}

function readableEntity(entity) {
  return {
    cards: 'Card',
    areas: 'Area',
    days: 'Day',
  }[entity] || 'Item';
}

function touchDistance(touches) {
  const [a, b] = touches;
  return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
}

function touchMidpoint(touches) {
  const [a, b] = touches;
  return {
    x: (a.clientX + b.clientX) / 2,
    y: (a.clientY + b.clientY) / 2,
  };
}

function parseDateInput(value) {
  const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatDateInput(date) {
  return [
    date.getUTCFullYear(),
    String(date.getUTCMonth() + 1).padStart(2, '0'),
    String(date.getUTCDate()).padStart(2, '0'),
  ].join('-');
}

function safeSetPointerCapture(el, pointerId) {
  try {
    el.setPointerCapture(pointerId);
  } catch {}
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[char]));
}

function escapeAttr(value) {
  return escapeHtml(value).replace(/`/g, '&#96;');
}
