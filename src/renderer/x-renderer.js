// ==================== CONTROLE DE ABAS (INSTAGRAM / X / LEAKGALLERY) ====================
const platformTabBtns = document.querySelectorAll('.platform-tab-btn');
const instagramTabContent = document.getElementById('instagramTabContent');
const xTabContent = document.getElementById('xTabContent');
const leakgalleryTabContent = document.getElementById('leakgalleryTabContent');

platformTabBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    const tab = btn.dataset.tab;
    platformTabBtns.forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    instagramTabContent.style.display = tab === 'instagram' ? 'block' : 'none';
    xTabContent.style.display = tab === 'x' ? 'block' : 'none';
    if (leakgalleryTabContent) {
      leakgalleryTabContent.style.display = tab === 'leakgallery' ? 'block' : 'none';
    }
  });
});

// ==================== ELEMENTOS DA ABA X (TWITTER) ====================
const xCookieHeaderToggle = document.getElementById('xCookieHeaderToggle');
const xToggleCookieBtn = document.getElementById('xToggleCookieBtn');
const xCookieBody = document.getElementById('xCookieBody');
const xCookieInput = document.getElementById('xCookieInput');
const xSaveCookieBtn = document.getElementById('xSaveCookieBtn');
const xClearCookieBtn = document.getElementById('xClearCookieBtn');
const xHelpCookieBtn = document.getElementById('xHelpCookieBtn');
const xCookieHelpBox = document.getElementById('xCookieHelpBox');
const xCookieStatusPill = document.getElementById('xCookieStatusPill');
const xCookieValidationMsg = document.getElementById('xCookieValidationMsg');

const xUrlInput = document.getElementById('xUrlInput');
const xPasteBtn = document.getElementById('xPasteBtn');
const xSortPopularCheckbox = document.getElementById('xSortPopularCheckbox');
const xFormattedUrlHint = document.getElementById('xFormattedUrlHint');
const xFolderInput = document.getElementById('xFolderInput');
const xSelectFolderBtn = document.getElementById('xSelectFolderBtn');
const xOpenFolderBtn = document.getElementById('xOpenFolderBtn');

const xMediaTypeChips = document.querySelectorAll('.x-media-chip');
const xMediaTabBtns = document.querySelectorAll('.x-media-tab-btn');
const xMaxPostsInput = document.getElementById('xMaxPostsInput');
const xScrollTimeoutInput = document.getElementById('xScrollTimeoutInput');
const xConcurrencyInput = document.getElementById('xConcurrencyInput');
const xShowBrowserCheckbox = document.getElementById('xShowBrowserCheckbox');

const xStartScanBtn = document.getElementById('xStartScanBtn');
const xStopAnalyzeBtn = document.getElementById('xStopAnalyzeBtn');
const xCancelBtn = document.getElementById('xCancelBtn');

const xStatTotal = document.getElementById('xStatTotal');
const xStatProfilesSub = document.getElementById('xStatProfilesSub');
const xStatVideos = document.getElementById('xStatVideos');
const xStatImages = document.getElementById('xStatImages');
const xStatSortMode = document.getElementById('xStatSortMode');
const xStatSortSub = document.getElementById('xStatSortSub');

const xResultsSection = document.getElementById('xResultsSection');
const xResultsContainer = document.getElementById('xResultsContainer');
const xSelectFilterBtns = document.querySelectorAll('.x-select-filter-btn');
const xDeselectAllBtn = document.getElementById('xDeselectAllBtn');
const xSelectedCountText = document.getElementById('xSelectedCountText');
const xDownloadAllBtn = document.getElementById('xDownloadAllBtn');
const xBtnTotalCount = document.getElementById('xBtnTotalCount');
const xStartDownloadBtn = document.getElementById('xStartDownloadBtn');

// Estado Local X
let xIsRunningScan = false;
let xIsRunningDownload = false;
let xAllItems = [];
let xFilteredItems = [];
let xSelectedIds = new Set();
let xOutputFolder = '';
let xMediaType = 'all'; // 'all', 'video', 'image'
let xTargetProfiles = [];
let xLiveStatsByProfile = new Map();

// ==================== INICIALIZAÇÃO X ====================
async function initX() {
  xOutputFolder = await window.api.xGetDefaultDownloadPath();
  xFolderInput.value = xOutputFolder;

  const savedCookie = await window.api.xLoadSavedCookies();
  if (savedCookie) {
    xCookieInput.value = savedCookie;
    await xValidateAndDisplayCookie(savedCookie);
  } else {
    xUpdateCookiePill(false, 'Nenhum cookie salvo');
  }
}

initX();

// ==================== COOKIES DO X ====================
function xUpdateCookiePill(isOk, text) {
  xCookieStatusPill.innerText = text;
  xCookieStatusPill.className = 'cookie-status-pill ' + (isOk ? 'valid' : 'missing');
}

async function xValidateAndDisplayCookie(val) {
  const res = await window.api.xValidateCookies(val);
  if (res.valid && res.hasSessionId) {
    xUpdateCookiePill(true, '✅ Sessão X ativa (auth_token)');
    xCookieValidationMsg.innerText = res.message;
    xCookieValidationMsg.className = 'validation-msg success';
  } else if (res.valid && !res.hasSessionId) {
    xUpdateCookiePill(false, '⚠️ Sem auth_token');
    xCookieValidationMsg.innerText = res.message;
    xCookieValidationMsg.className = 'validation-msg warn';
  } else {
    xUpdateCookiePill(false, '❌ Sem Cookie');
    xCookieValidationMsg.innerText = res.message;
    xCookieValidationMsg.className = 'validation-msg error';
  }
}

xCookieHeaderToggle.addEventListener('click', (e) => {
  if (e.target === xToggleCookieBtn || xCookieHeaderToggle.contains(e.target)) {
    const isHidden = xCookieBody.style.display === 'none';
    xCookieBody.style.display = isHidden ? 'block' : 'none';
    xToggleCookieBtn.innerText = isHidden ? 'Ocultar' : 'Configurar Cookie';
  }
});

xSaveCookieBtn.addEventListener('click', async () => {
  const val = xCookieInput.value.trim();
  const res = await window.api.xSaveCookies(val);
  if (res.success) {
    await xValidateAndDisplayCookie(val);
    appendLog('[X] Cookies do X salvos com sucesso no computador.', 'success');
  }
});

xClearCookieBtn.addEventListener('click', async () => {
  await window.api.xClearSavedCookies();
  xCookieInput.value = '';
  xUpdateCookiePill(false, 'Nenhum cookie salvo');
  xCookieValidationMsg.innerText = 'Cookies do X removidos.';
  xCookieValidationMsg.className = 'validation-msg';
  appendLog('[X] Cookies salvos do X foram limpos.', 'info');
});

xHelpCookieBtn.addEventListener('click', () => {
  xCookieHelpBox.style.display = xCookieHelpBox.style.display === 'none' ? 'block' : 'none';
});

// ==================== ENTRADA E PASTAS X ====================
function updateXFormattedHint() {
  const val = xUrlInput.value.trim();
  const usePopular = xSortPopularCheckbox.checked;

  xStatSortMode.innerText = usePopular ? 'Popular' : 'Padrão';
  xStatSortSub.innerText = usePopular ? '?sort=popular' : 'timeline normal';

  if (!val) {
    xFormattedUrlHint.innerHTML = usePopular
      ? 'Converte automaticamente <code>username</code> para <code>https://x.com/username?sort=popular</code> para baixar em ordem de popularidade.'
      : 'Usa a ordem padrão da timeline do perfil informado.';
    return;
  }

  const firstPart = val.split(',')[0].trim();
  if (firstPart.includes('/status/')) {
    xFormattedUrlHint.innerText = `Post direto detectado: ${firstPart}`;
    return;
  }

  const cleanUser = firstPart
    .replace(/^https?:\/\/(www\.)?(x|twitter)\.com\//i, '')
    .split('/')[0]
    .split('?')[0]
    .replace(/^@/, '')
    .trim();

  if (cleanUser) {
    const previewUrl = usePopular ? `https://x.com/${cleanUser}?sort=popular` : `https://x.com/${cleanUser}`;
    xFormattedUrlHint.innerHTML = `URL alvo: <code>${escapeHtml(previewUrl)}</code>`;
  }
}

xUrlInput.addEventListener('input', updateXFormattedHint);
xSortPopularCheckbox.addEventListener('change', updateXFormattedHint);

xPasteBtn.addEventListener('click', async () => {
  try {
    const text = await navigator.clipboard.readText();
    if (text) {
      xUrlInput.value = text.trim();
      updateXFormattedHint();
    }
  } catch (_) {}
});

xSelectFolderBtn.addEventListener('click', async () => {
  const folder = await window.api.selectFolder();
  if (folder) {
    xOutputFolder = folder;
    xFolderInput.value = folder;
  }
});

xOpenFolderBtn.addEventListener('click', async () => {
  const folder = xFolderInput.value || xOutputFolder;
  if (folder) {
    await window.api.openFolder(folder);
  }
});

// ==================== FILTRO DE TIPO DE MÍDIA X ====================
function syncXMediaTypeUI(type) {
  xMediaType = type;
  xMediaTypeChips.forEach((chip) => {
    chip.classList.toggle('active', chip.dataset.type === type);
  });
  xMediaTabBtns.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.type === type);
  });
  if (xAllItems.length > 0) {
    renderXResults();
  }
}

xMediaTypeChips.forEach((chip) => {
  chip.addEventListener('click', () => syncXMediaTypeUI(chip.dataset.type));
});

xMediaTabBtns.forEach((btn) => {
  btn.addEventListener('click', () => syncXMediaTypeUI(btn.dataset.type));
});

// ==================== VARREDURA X ====================
function setXScanningState(scanning) {
  xIsRunningScan = scanning;
  xStartScanBtn.disabled = scanning;
  xStopAnalyzeBtn.disabled = !scanning;
  xCancelBtn.disabled = !scanning;

  if (scanning) {
    setAppStatus('Varrendo perfil(is) no X...', 'working');
  } else if (!xIsRunningDownload) {
    setAppStatus('Pronto', 'ready');
  }
}

xStartScanBtn.addEventListener('click', async () => {
  const targetUrl = xUrlInput.value.trim();
  if (!targetUrl) {
    alert('Por favor, informe um @username ou URL do X (Twitter).');
    xUrlInput.focus();
    return;
  }

  xAllItems = [];
  xFilteredItems = [];
  xSelectedIds.clear();
  xLiveStatsByProfile.clear();
  xStatTotal.innerText = '0';
  xStatVideos.innerText = '0';
  xStatImages.innerText = '0';
  xStatProfilesSub.innerText = 'varrendo...';
  xResultsSection.style.display = 'none';
  xResultsContainer.innerHTML = '';

  setXScanningState(true);
  appendLog('=== INICIANDO VARREDURA NO X (TWITTER) ===', 'info');

  const options = {
    targetUrl,
    usePopularSort: xSortPopularCheckbox.checked,
    cookieString: xCookieInput.value.trim(),
    maxPosts: Number(xMaxPostsInput.value) || 0,
    scrollWaitTimeout: Number(xScrollTimeoutInput.value) || 6000,
    showBrowser: xShowBrowserCheckbox.checked,
    mediaType: xMediaType,
  };

  const res = await window.api.xStartScraping(options);
  setXScanningState(false);

  if (!res.success && res.error) {
    appendLog(`[X] Erro: ${res.error}`, 'error');
    setAppStatus('Erro no X', 'error');
  }
});

xStopAnalyzeBtn.addEventListener('click', async () => {
  appendLog('[X] Parando rolagem para exibir mídias já coletadas...', 'warn');
  await window.api.xStopAndAnalyze();
  xStopAnalyzeBtn.disabled = true;
});

xCancelBtn.addEventListener('click', async () => {
  appendLog('[X] Cancelando operação...', 'warn');
  await window.api.xCancelOperation();
  setXScanningState(false);
  setXDownloadingState(false);
  setAppStatus('Cancelado', 'ready');
});

window.api.onXScraperProgress(({ username, totalFound, videosCount, imagesCount }) => {
  setAppStatus(`[X] Rolando @${username} (${totalFound} mídias)...`, 'working');
  xLiveStatsByProfile.set(username || 'x', {
    total: Number(totalFound) || 0,
    videos: Number(videosCount) || 0,
    images: Number(imagesCount) || 0,
  });

  let sumTotal = 0;
  let sumVideos = 0;
  let sumImages = 0;
  for (const s of xLiveStatsByProfile.values()) {
    sumTotal += s.total;
    sumVideos += s.videos;
    sumImages += s.images;
  }

  xStatTotal.innerText = sumTotal;
  xStatVideos.innerText = sumVideos;
  xStatImages.innerText = sumImages;
  xStatProfilesSub.innerText = `${xLiveStatsByProfile.size} alvo(s) em andamento`;
});

window.api.onXScraperDone((data) => {
  setXScanningState(false);
  xTargetProfiles = data.targets || [];
  xAllItems = data.items || [];
  updateXStats();
  renderXResults();
  setAppStatus('Varredura do X Concluída', 'ready');
});

function updateXStats() {
  const videosCount = xAllItems.filter((i) => i.mediaType === 'video').length;
  const imagesCount = xAllItems.filter((i) => i.mediaType === 'image').length;

  xStatTotal.innerText = xAllItems.length;
  xStatProfilesSub.innerText = `${xTargetProfiles.length || 1} alvo(s)`;
  xStatVideos.innerText = videosCount;
  xStatImages.innerText = imagesCount;
}

// ==================== RENDERIZAÇÃO DA GALERIA X ====================
function renderXResults() {
  xResultsContainer.innerHTML = '';

  if (xMediaType === 'video') {
    xFilteredItems = xAllItems.filter((i) => i.mediaType === 'video');
  } else if (xMediaType === 'image') {
    xFilteredItems = xAllItems.filter((i) => i.mediaType === 'image');
  } else {
    xFilteredItems = [...xAllItems];
  }

  xBtnTotalCount.innerText = xFilteredItems.length;
  xResultsSection.style.display = 'block';

  if (xFilteredItems.length === 0) {
    xResultsContainer.innerHTML = `
      <div style="grid-column: 1 / -1; text-align: center; padding: 40px; color: var(--text-muted);">
        Nenhuma mídia encontrada para o filtro selecionado.
      </div>
    `;
    updateXSelectedCount();
    return;
  }

  xSelectedIds.clear();
  xFilteredItems.forEach((item) => xSelectedIds.add(item.shortcode));

  xFilteredItems.forEach((item, idx) => {
    const isSelected = xSelectedIds.has(item.shortcode);
    const card = document.createElement('div');
    card.className = `reel-outlier-card ${isSelected ? 'selected' : ''}`;
    card.dataset.shortcode = item.shortcode;

    const isImage = item.mediaType === 'image';
    const imgCount = Array.isArray(item.imageUrls) ? item.imageUrls.length : 1;
    const badgeHtml = isImage
      ? `<div class="reel-media-type-badge image-badge">🖼️ Imagem${imgCount > 1 ? ` (${imgCount})` : ''}</div>`
      : `<div class="reel-media-type-badge video-badge">📹 Vídeo</div>`;

    const thumbHtml = item.thumbnail
      ? `<img src="${escapeHtml(item.thumbnail)}" alt="Mídia X" loading="lazy" />`
      : `<div style="display:flex;align-items:center;justify-content:center;height:100%;color:#64748b;font-size:13px;">Sem prévia</div>`;

    const downloadBtnLabel = isImage
      ? (imgCount > 1 ? `Baixar ${imgCount} Imagens` : 'Baixar Esta Imagem')
      : 'Baixar Este Vídeo';

    card.innerHTML = `
      <div class="reel-thumb-wrap">
        <div class="x-rank-badge">#${item.rank || idx + 1}</div>
        ${badgeHtml}
        ${thumbHtml}
        <label class="card-checkbox-wrap" title="Selecionar para download em lote">
          <input type="checkbox" class="x-item-checkbox" data-id="${escapeHtml(item.shortcode)}" ${isSelected ? 'checked' : ''} />
        </label>
      </div>
      <div class="reel-card-body">
        <div class="reel-card-top">
          <span class="reel-creator">@${escapeHtml(item.username || 'x')}</span>
          <a href="${escapeHtml(item.postUrl)}" target="_blank" class="reel-external-link" title="Abrir no X">Ver Post ↗</a>
        </div>
        <div class="reel-metrics-row">
          <span>👁️ ${formatCount(item.views || 0)}</span>
          <span>❤️ ${formatCount(item.likes || 0)}</span>
          <span>🔁 ${formatCount(item.retweets || 0)}</span>
        </div>
        <div class="x-tweet-text" title="${escapeHtml(item.text || '')}">${escapeHtml(item.text || 'Sem legenda')}</div>
        <button type="button" class="btn btn-sm btn-primary x-single-download-btn" data-id="${escapeHtml(item.shortcode)}" style="margin-top: 10px; width: 100%;">
          ⬇️ ${downloadBtnLabel}
        </button>
      </div>
    `;

    xResultsContainer.appendChild(card);
  });

  // Bind checkboxes e botões individuais
  xResultsContainer.querySelectorAll('.x-item-checkbox').forEach((cb) => {
    cb.addEventListener('change', (e) => {
      const id = e.target.dataset.id;
      const cardEl = e.target.closest('.reel-outlier-card');
      if (e.target.checked) {
        xSelectedIds.add(id);
        cardEl.classList.add('selected');
      } else {
        xSelectedIds.delete(id);
        cardEl.classList.remove('selected');
      }
      updateXSelectedCount();
    });
  });

  xResultsContainer.querySelectorAll('.x-single-download-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.id;
      const item = xFilteredItems.find((i) => i.shortcode === id);
      if (!item) return;

      btn.disabled = true;
      btn.innerText = '⏳ Baixando...';

      const res = await window.api.xDownloadSingleItem({
        item,
        outputDir: xFolderInput.value || xOutputFolder,
        cookieString: xCookieInput.value.trim(),
      });

      if (res && res.success) {
        btn.innerText = '✅ Baixado!';
        btn.classList.remove('btn-primary');
        btn.classList.add('btn-success');
      } else {
        btn.innerText = '❌ Erro (Tentar Novamente)';
        btn.disabled = false;
      }
    });
  });

  updateXSelectedCount();
}

function updateXSelectedCount() {
  xSelectedCountText.innerText = `${xSelectedIds.size} mídia(s) selecionada(s)`;
}

xSelectFilterBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    xSelectFilterBtns.forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    const filter = btn.dataset.filter;
    let limit = xFilteredItems.length;
    if (filter === 'top5') limit = 5;
    if (filter === 'top10') limit = 10;
    if (filter === 'top20') limit = 20;

    xSelectedIds.clear();
    xFilteredItems.slice(0, limit).forEach((i) => xSelectedIds.add(i.shortcode));

    xResultsContainer.querySelectorAll('.x-item-checkbox').forEach((cb) => {
      const checked = xSelectedIds.has(cb.dataset.id);
      cb.checked = checked;
      cb.closest('.reel-outlier-card').classList.toggle('selected', checked);
    });
    updateXSelectedCount();
  });
});

xDeselectAllBtn.addEventListener('click', () => {
  xSelectFilterBtns.forEach((b) => b.classList.remove('active'));
  xSelectedIds.clear();
  xResultsContainer.querySelectorAll('.x-item-checkbox').forEach((cb) => {
    cb.checked = false;
    cb.closest('.reel-outlier-card').classList.remove('selected');
  });
  updateXSelectedCount();
});

// ==================== DOWNLOAD EM MASSA X ====================
function setXDownloadingState(downloading) {
  xIsRunningDownload = downloading;
  xStartDownloadBtn.disabled = downloading;
  xDownloadAllBtn.disabled = downloading;
  xStartScanBtn.disabled = downloading;
  xCancelBtn.disabled = !downloading;

  if (downloading) {
    downloadProgressSection.style.display = 'block';
    setAppStatus('Baixando mídias do X...', 'working');
  } else if (!xIsRunningScan) {
    setAppStatus('Pronto', 'ready');
  }
}

async function runXBatchDownload(itemsToDownload) {
  if (!itemsToDownload || itemsToDownload.length === 0) {
    alert('Nenhuma mídia selecionada para download.');
    return;
  }

  setXDownloadingState(true);
  appendLog(`=== [X] INICIANDO DOWNLOAD DE ${itemsToDownload.length} MÍDIAS ===`, 'info');

  overallProgressBar.style.width = '0%';
  overallPercentText.innerText = `0% (0 / ${itemsToDownload.length})`;
  itemProgressBar.style.width = '0%';
  currentItemName.innerText = 'Iniciando downloads do X...';
  itemSpeedText.innerText = '--';

  const res = await window.api.xStartDownload({
    items: itemsToDownload,
    outputDir: xFolderInput.value || xOutputFolder,
    concurrency: Number(xConcurrencyInput.value) || 2,
    cookieString: xCookieInput.value.trim(),
  });

  setXDownloadingState(false);

  if (res.success) {
    const s = res.summary;
    appendLog(
      `[X] Downloads concluídos! Baixados: ${s.downloaded} | Pulados: ${s.skipped} | Erros: ${s.errors}`,
      'success'
    );
    setAppStatus('Downloads do X Concluídos!', 'ready');
    currentItemName.innerText = `Todas as ${itemsToDownload.length} mídias do X foram processadas.`;
    itemProgressBar.style.width = '100%';
    overallProgressBar.style.width = '100%';
    overallPercentText.innerText = `100% (${itemsToDownload.length} / ${itemsToDownload.length})`;
  } else {
    setAppStatus('Erro nos downloads do X', 'error');
    appendLog(`[X] Erro no processo de download: ${res.error}`, 'error');
  }
}

xStartDownloadBtn.addEventListener('click', () => {
  const selectedItems = xFilteredItems.filter((item) => xSelectedIds.has(item.shortcode));
  runXBatchDownload(selectedItems);
});

xDownloadAllBtn.addEventListener('click', () => {
  runXBatchDownload(xFilteredItems);
});
