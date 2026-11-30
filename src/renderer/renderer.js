// Elementos da Interface
const appStatus = document.getElementById('appStatus');
const statusText = document.getElementById('statusText');

// Cookies
const cookieHeaderToggle = document.getElementById('cookieHeaderToggle');
const toggleCookieBtn = document.getElementById('toggleCookieBtn');
const cookieBody = document.getElementById('cookieBody');
const cookieInput = document.getElementById('cookieInput');
const saveCookieBtn = document.getElementById('saveCookieBtn');
const clearCookieBtn = document.getElementById('clearCookieBtn');
const helpCookieBtn = document.getElementById('helpCookieBtn');
const cookieHelpBox = document.getElementById('cookieHelpBox');
const cookieStatusPill = document.getElementById('cookieStatusPill');
const cookieValidationMsg = document.getElementById('cookieValidationMsg');

// Inputs & Configurações
const urlInput = document.getElementById('urlInput');
const pasteBtn = document.getElementById('pasteBtn');
const formattedUrlHint = document.getElementById('formattedUrlHint');
const folderInput = document.getElementById('folderInput');
const selectFolderBtn = document.getElementById('selectFolderBtn');
const openFolderBtn = document.getElementById('openFolderBtn');

const multiplierInput = document.getElementById('multiplierInput');
const maxReelsInput = document.getElementById('maxReelsInput');
const minViewsInput = document.getElementById('minViewsInput');
const scrollTimeoutInput = document.getElementById('scrollTimeoutInput');
const concurrencyInput = document.getElementById('concurrencyInput');
const showBrowserCheckbox = document.getElementById('showBrowserCheckbox');

// Botões Principais
const startScanBtn = document.getElementById('startScanBtn');
const stopAnalyzeBtn = document.getElementById('stopAnalyzeBtn');
const cancelBtn = document.getElementById('cancelBtn');

// Painel de Estatísticas
const statTotalScanned = document.getElementById('statTotalScanned');
const statProfilesSub = document.getElementById('statProfilesSub');
const statMeanViews = document.getElementById('statMeanViews');
const statMeanLabel = document.getElementById('statMeanLabel');
const statMeanSub = document.getElementById('statMeanSub');
const statThresholdLabel = document.getElementById('statThresholdLabel');
const statThresholdVal = document.getElementById('statThresholdVal');
const statOutliersCount = document.getElementById('statOutliersCount');
const statTopMultiplierSub = document.getElementById('statTopMultiplierSub');

// Tipo de Mídia
const mediaTypeChips = document.querySelectorAll('.media-chip');
const mediaTabBtns = document.querySelectorAll('.media-tab-btn');
const mediaTypeHint = document.getElementById('mediaTypeHint');

// Galeria de Outliers & Filtro Dinâmico
const outliersSection = document.getElementById('outliersSection');
const outliersContainer = document.getElementById('outliersContainer');
const liveMultiplierFilter = document.getElementById('liveMultiplierFilter');
const selectFilterBtns = document.querySelectorAll('.select-filter-btn');
const deselectAllBtn = document.getElementById('deselectAllBtn');
const selectedCountText = document.getElementById('selectedCountText');
const startDownloadBtn = document.getElementById('startDownloadBtn');
const downloadBtnText = document.getElementById('downloadBtnText');
const downloadFilteredBtn = document.getElementById('downloadFilteredBtn');
const btnFilteredVal = document.getElementById('btnFilteredVal');

// Progresso
const downloadProgressSection = document.getElementById('downloadProgressSection');
const overallPercentText = document.getElementById('overallPercentText');
const overallProgressBar = document.getElementById('overallProgressBar');
const currentItemName = document.getElementById('currentItemName');
const itemSpeedText = document.getElementById('itemSpeedText');
const itemProgressBar = document.getElementById('itemProgressBar');

// Logs
const logsTerminal = document.getElementById('logsTerminal');
const clearLogsBtn = document.getElementById('clearLogsBtn');

// Chips de corte
const presetChips = document.querySelectorAll('.chip');

// Estado Local
let isRunningScan = false;
let isRunningDownload = false;
let allScannedItems = [];
let currentOutliers = [];
let selectedShortcodes = new Set();
let currentOutputFolder = '';
let targetProfiles = [];
let selectedMediaType = 'all'; // 'all', 'video', 'image'
let igLiveStatsByProfile = new Map();

// ==================== FUNÇÕES AUXILIARES ====================

function setAppStatus(text, type = 'ready') {
  statusText.innerText = text;
  appStatus.className = 'status-badge';
  if (type === 'working') appStatus.classList.add('working');
  if (type === 'error') appStatus.classList.add('error');
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.innerText = text;
  return div.innerHTML;
}

function appendLog(message, level = 'info', timestamp = null) {
  const timeStr = timestamp || new Date().toLocaleTimeString();
  const entry = document.createElement('div');
  entry.className = `log-entry log-${level}`;
  entry.innerHTML = `<span class="log-time">[${timeStr}]</span> ${escapeHtml(message)}`;
  logsTerminal.appendChild(entry);
  logsTerminal.scrollTop = logsTerminal.scrollHeight;
}

function formatCount(num) {
  if (num === null || num === undefined || isNaN(num)) return '0';
  const n = Number(num);
  if (n >= 1_000_000_000) return (n / 1_000_000_000).toFixed(1).replace(/\.0$/, '') + 'B';
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1).replace(/\.0$/, '') + 'M';
  if (n >= 1_000) return (n / 1_000).toFixed(1).replace(/\.0$/, '') + 'K';
  return n.toLocaleString('pt-BR');
}

// ==================== INICIALIZAÇÃO ====================

async function init() {
  currentOutputFolder = await window.api.getDefaultDownloadPath();
  folderInput.value = currentOutputFolder;

  const savedCookie = await window.api.loadSavedCookies();
  if (savedCookie) {
    cookieInput.value = savedCookie;
    validateAndDisplayCookieStatus(savedCookie);
  } else {
    updateCookiePill(false, 'Nenhum cookie salvo');
  }

  appendLog('Aplicativo pronto! Visualizações são extraídas estritamente do View Count, ignorando likes.', 'info');
}

init();

// ==================== GERENCIAMENTO DE COOKIES ====================

async function validateAndDisplayCookieStatus(val) {
  const res = await window.api.validateCookies(val);
  if (res.valid && res.hasSessionId) {
    updateCookiePill(true, '✅ Sessão ativa (sessionid)');
    cookieValidationMsg.innerText = res.message;
    cookieValidationMsg.className = 'validation-msg success';
  } else if (res.valid && !res.hasSessionId) {
    updateCookiePill(false, '⚠️ Sem sessionid');
    cookieValidationMsg.innerText = res.message;
    cookieValidationMsg.className = 'validation-msg warn';
  } else {
    updateCookiePill(false, '❌ Nenhum cookie');
    cookieValidationMsg.innerText = res.message;
    cookieValidationMsg.className = 'validation-msg error';
  }
}

function updateCookiePill(isValid, label) {
  cookieStatusPill.innerText = label;
  cookieStatusPill.className = 'cookie-status-pill ' + (isValid ? 'valid' : 'missing');
}

function toggleCookieSection() {
  const isHidden = cookieBody.style.display === 'none';
  cookieBody.style.display = isHidden ? 'block' : 'none';
  toggleCookieBtn.innerText = isHidden ? 'Ocultar Cookie' : 'Configurar Cookie';
}

cookieHeaderToggle.addEventListener('click', (e) => {
  if (e.target !== toggleCookieBtn) toggleCookieSection();
});
toggleCookieBtn.addEventListener('click', toggleCookieSection);

saveCookieBtn.addEventListener('click', async () => {
  const val = cookieInput.value.trim();
  const res = await window.api.saveCookies(val);
  if (res.success) {
    appendLog('Cookies salvos com sucesso no sistema local.', 'success');
    validateAndDisplayCookieStatus(val);
  } else {
    appendLog('Erro ao salvar cookies.', 'error');
  }
});

clearCookieBtn.addEventListener('click', async () => {
  await window.api.clearSavedCookies();
  cookieInput.value = '';
  updateCookiePill(false, 'Nenhum cookie');
  cookieValidationMsg.innerText = 'Cookies removidos.';
  cookieValidationMsg.className = 'validation-msg';
  appendLog('Cookies limpos.', 'info');
});

helpCookieBtn.addEventListener('click', () => {
  const isHidden = cookieHelpBox.style.display === 'none';
  cookieHelpBox.style.display = isHidden ? 'block' : 'none';
});

// ==================== DETECÇÃO DE MÚLTIPLOS PERFIS ====================

function parseProfilesFromInput(raw) {
  if (!raw) return [];
  const parts = raw.split(',').map((p) => p.trim()).filter(Boolean);
  const profiles = [];
  const seen = new Set();

  for (let part of parts) {
    part = part.split('?')[0].split('#')[0].trim();
    if (part.includes('/')) {
      const segments = part.split('/').map((s) => s.trim().toLowerCase()).filter(Boolean);
      const valid = segments.filter(
        (s) => !s.includes('http') && !s.includes('instagram.com') && s !== 'reel' && s !== 'reels' && s !== 'p'
      );
      if (valid.length > 0) {
        part = valid[0];
      }
    }
    const clean = part.replace(/^@/, '').replace(/\//g, '').trim().toLowerCase();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      profiles.push(clean);
    }
  }
  return profiles;
}

function updateUrlHint() {
  const raw = urlInput.value.trim();
  const profiles = parseProfilesFromInput(raw);

  if (profiles.length === 0) {
    formattedUrlHint.innerText = 'Insira 1 ou mais perfis separados por vírgula (ex: alok, neymarjr, @cristiano)';
    return;
  }

  if (profiles.length === 1) {
    if (selectedMediaType === 'video') {
      formattedUrlHint.innerText = `1 perfil detectado: @${profiles[0]} (varredura apenas na aba /reels/)`;
    } else if (selectedMediaType === 'image') {
      formattedUrlHint.innerText = `1 perfil detectado: @${profiles[0]} (varredura apenas no feed principal do perfil)`;
    } else {
      formattedUrlHint.innerText = `1 perfil detectado: @${profiles[0]} (varredura no perfil principal + aba /reels/ para vídeos completos)`;
    }
  } else {
    formattedUrlHint.innerHTML = `<strong>${profiles.length} perfis detectados:</strong> ${profiles.map(p => '@' + p).join(', ')} &mdash; <span style="color:#38bdf8;">serão analisados simultaneamente!</span>`;
  }
}

urlInput.addEventListener('input', updateUrlHint);

pasteBtn.addEventListener('click', async () => {
  try {
    const text = await navigator.clipboard.readText();
    if (text) {
      urlInput.value = text.trim();
      updateUrlHint();
    }
  } catch (_) {
    appendLog('Não foi possível ler a área de transferência.', 'warn');
  }
});

selectFolderBtn.addEventListener('click', async () => {
  const selected = await window.api.selectFolder();
  if (selected) {
    currentOutputFolder = selected;
    folderInput.value = selected;
    appendLog(`Pasta de destino alterada para: ${selected}`, 'info');
  }
});

openFolderBtn.addEventListener('click', async () => {
  const folder = folderInput.value || currentOutputFolder;
  await window.api.openFolder(folder);
});

// ==================== CONTROLES DE TIPO DE MÍDIA ====================

function setMediaType(type) {
  selectedMediaType = type;

  mediaTypeChips.forEach((chip) => {
    chip.classList.toggle('active', chip.dataset.type === type);
  });

  mediaTabBtns.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.type === type);
  });

  if (mediaTypeHint) {
    if (type === 'video') {
      mediaTypeHint.innerText = 'Modo Só Vídeos: imagens são excluídas da média e o app analisa apenas o desempenho de vídeos/reels.';
    } else if (type === 'image') {
      mediaTypeHint.innerText = 'Modo Só Imagens: vídeos são excluídos da média e o app analisa apenas o desempenho de fotos e carrosséis.';
    } else {
      mediaTypeHint.innerText = 'Modo Ambos (Tudo): calcula a média separadamente para vídeos e imagens, destacando os melhores de cada categoria.';
    }
  }

  updateUrlHint();
  recalculateAndUpdateUI();
}

mediaTypeChips.forEach((chip) => {
  chip.addEventListener('click', () => {
    setMediaType(chip.dataset.type);
  });
});

mediaTabBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    setMediaType(btn.dataset.type);
  });
});

// ==================== CONTROLES DE MULTIPLICADOR ====================

presetChips.forEach((chip) => {
  chip.addEventListener('click', () => {
    presetChips.forEach((c) => c.classList.remove('active'));
    chip.classList.add('active');
    const val = chip.dataset.val;
    multiplierInput.value = val;
    liveMultiplierFilter.value = val;
    btnFilteredVal.innerText = val;
    recalculateAndUpdateUI();
  });
});

multiplierInput.addEventListener('input', () => {
  const val = multiplierInput.value;
  presetChips.forEach((c) => {
    c.classList.toggle('active', c.dataset.val === val);
  });
  liveMultiplierFilter.value = val;
  btnFilteredVal.innerText = val;
  recalculateAndUpdateUI();
});

liveMultiplierFilter.addEventListener('input', () => {
  const val = liveMultiplierFilter.value;
  multiplierInput.value = val;
  btnFilteredVal.innerText = val;
  presetChips.forEach((c) => {
    c.classList.toggle('active', c.dataset.val === val);
  });
  recalculateAndUpdateUI();
});

minViewsInput.addEventListener('input', recalculateAndUpdateUI);

async function recalculateAndUpdateUI() {
  if (allScannedItems.length === 0) return;

  const minMult = Number(liveMultiplierFilter.value) || 2.0;
  const minViews = Number(minViewsInput.value) || 0;

  const updatedStats = await window.api.recalculateStats(allScannedItems, minMult, minViews, selectedMediaType);
  updateStatsDisplay(updatedStats);

  currentOutliers = updatedStats.outliers;
  renderOutliersGrid(currentOutliers);
}

// ==================== EXIBIÇÃO DE ESTATÍSTICAS ====================

function updateStatsDisplay(stats) {
  if (!stats) return;
  statTotalScanned.innerText = stats.total || 0;

  const numProfiles = targetProfiles.length > 0 ? targetProfiles.length : Object.keys(stats.profilesStats || {}).length;
  statProfilesSub.innerText = `${numProfiles} perfil(is)`;

  // Média limpa (sem outliers)
  statMeanViews.innerText = formatCount(stats.mean || 0);

  if (statMeanLabel) {
    if (selectedMediaType === 'video') {
      statMeanLabel.innerText = 'Média Base (Vídeos)';
      if (statMeanSub) statMeanSub.innerText = 'calculada por views';
    } else if (selectedMediaType === 'image') {
      statMeanLabel.innerText = 'Média Base (Imagens)';
      if (statMeanSub) statMeanSub.innerText = 'calculada por curtidas';
    } else {
      statMeanLabel.innerText = 'Média Base Ponderada';
      if (statMeanSub) statMeanSub.innerText = 'separada por categoria';
    }
  }

  const mult = Number(liveMultiplierFilter.value || multiplierInput.value) || 2.0;
  statThresholdLabel.innerText = `Filtro de Multiplicador (≥ ${mult}x)`;
  statThresholdVal.innerText = `≥ ${mult}x`;

  statOutliersCount.innerText = stats.outliersCount || 0;

  if (stats.outliers && stats.outliers.length > 0) {
    const topRatio = stats.outliers[0].ratio;
    statTopMultiplierSub.innerText = `🔥 Maior: ${topRatio}x da média`;
  } else {
    statTopMultiplierSub.innerText = `Maior: 0x`;
  }
}

// ==================== RENDERIZAÇÃO DA GALERIA EM ORDEM DESC ====================

function renderOutliersGrid(outliers = []) {
  outliersContainer.innerHTML = '';
  const currentCutoff = Number(liveMultiplierFilter.value) || 2.0;

  if (outliers.length === 0) {
    outliersSection.style.display = 'block';
    const mediaName = selectedMediaType === 'video' ? 'vídeo' : (selectedMediaType === 'image' ? 'imagem' : 'post');
    outliersContainer.innerHTML = `
      <div style="grid-column: 1 / -1; text-align: center; padding: 40px; color: var(--text-muted);">
        Nenhum ${mediaName} atingiu o multiplicador de ≥ ${currentCutoff}x a média base desta categoria. Tente reduzir o multiplicador ou alternar o tipo de mídia acima.
      </div>
    `;
    updateSelectedCount();
    return;
  }

  outliersSection.style.display = 'block';

  selectedShortcodes.clear();
  outliers.forEach((o) => selectedShortcodes.add(o.shortcode));

  outliers.forEach((item) => {
    const isSelected = selectedShortcodes.has(item.shortcode);
    const card = document.createElement('div');
    card.className = `reel-outlier-card ${isSelected ? 'selected' : ''}`;
    card.dataset.shortcode = item.shortcode;

    const isImage = item.mediaType === 'image';
    const isCarousel = Boolean(item.isCarousel);
    const isSuperViral = item.ratio >= 5.0;

    let mediaBadge = '';
    let downloadButtonText = '';

    if (isCarousel) {
      mediaBadge = `<div class="reel-media-type-badge carousel-badge">🎠 Carrossel</div>`;
      downloadButtonText = 'Baixar Foto de Capa';
    } else if (isImage) {
      mediaBadge = `<div class="reel-media-type-badge image-badge">🖼️ Imagem</div>`;
      downloadButtonText = 'Baixar Esta Imagem';
    } else {
      mediaBadge = `<div class="reel-media-type-badge video-badge">📹 Vídeo</div>`;
      downloadButtonText = 'Baixar Este Vídeo';
    }

    const metricBadgeText = isImage
      ? `❤️ ${formatCount(item.likes || item.metricValue)} curtidas`
      : `👁️ ${formatCount(item.views || item.metricValue)} views`;

    card.innerHTML = `
      <div class="reel-thumb-container">
        ${mediaBadge}
        ${
          item.thumb
            ? `<img src="${item.thumb}" class="reel-thumb-img" alt="${isCarousel ? 'Carrossel' : (isImage ? 'Imagem' : 'Reel')} ${item.shortcode}" loading="lazy" />`
            : `<div class="reel-thumb-placeholder">Sem miniatura</div>`
        }
        <div class="reel-profile-badge">@${escapeHtml(item.username || 'instagram')}</div>
        <div class="reel-overlay-badge">${metricBadgeText}</div>
        <div class="reel-ratio-badge ${isSuperViral ? 'super-viral' : ''}">
          ${isSuperViral ? '🚀' : '🔥'} ${item.ratio}x da média base
        </div>
        <div class="reel-checkbox-wrap">
          <input type="checkbox" class="reel-checkbox" ${isSelected ? 'checked' : ''} />
        </div>
      </div>
      <div class="reel-card-footer">
        <div class="reel-info-row">
          <a href="${item.href}" target="_blank" class="reel-link">#${item.shortcode}</a>
          <span class="reel-views-raw">
            ${isCarousel ? '<span style="color:#d8b4fe;">🎠 Carrossel • </span>' : ''}${item.views ? item.views.toLocaleString('pt-BR') + ' views' : ''}
            ${item.likes ? (item.views ? ' • ' : '') + '❤️ ' + formatCount(item.likes) : ''}
          </span>
        </div>
        <button class="btn-download-single" data-shortcode="${item.shortcode}">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
            <polyline points="7 10 12 15 17 10"></polyline>
            <line x1="12" y1="15" x2="12" y2="3"></line>
          </svg>
          ${downloadButtonText}
        </button>
      </div>
    `;

    // Interações de Checkbox
    const checkbox = card.querySelector('.reel-checkbox');
    const toggleSelect = () => {
      if (selectedShortcodes.has(item.shortcode)) {
        selectedShortcodes.delete(item.shortcode);
        card.classList.remove('selected');
        checkbox.checked = false;
      } else {
        selectedShortcodes.add(item.shortcode);
        card.classList.add('selected');
        checkbox.checked = true;
      }
      updateSelectedCount();
    };

    checkbox.addEventListener('click', (e) => {
      e.stopPropagation();
      if (checkbox.checked) {
        selectedShortcodes.add(item.shortcode);
        card.classList.add('selected');
      } else {
        selectedShortcodes.delete(item.shortcode);
        card.classList.remove('selected');
      }
      updateSelectedCount();
    });

    card.addEventListener('click', (e) => {
      if (e.target.tagName !== 'A' && e.target !== checkbox && !e.target.closest('.btn-download-single')) {
        toggleSelect();
      }
    });

    // Botão de Download Individual
    const singleDownloadBtn = card.querySelector('.btn-download-single');
    singleDownloadBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      singleDownloadBtn.disabled = true;
      singleDownloadBtn.classList.add('downloading');
      singleDownloadBtn.innerText = 'Baixando...';

      const res = await window.api.downloadSingleItem({
        item,
        outputDir: folderInput.value || currentOutputFolder,
        cookieString: cookieInput.value.trim(),
      });

      if (res && res.success) {
        singleDownloadBtn.classList.remove('downloading');
        singleDownloadBtn.classList.add('downloaded');
        singleDownloadBtn.innerText = '✅ Baixado!';
      } else {
        singleDownloadBtn.classList.remove('downloading');
        singleDownloadBtn.classList.add('failed');
        singleDownloadBtn.innerText = '❌ Falha ao Baixar';
        setTimeout(() => {
          singleDownloadBtn.disabled = false;
          singleDownloadBtn.classList.remove('failed');
          singleDownloadBtn.innerText = 'Tentar Novamente';
        }, 3000);
      }
    });

    outliersContainer.appendChild(card);
  });

  updateSelectedCount();
}

function updateSelectedCount() {
  const count = selectedShortcodes.size;
  selectedCountText.innerText = `${count} de ${currentOutliers.length} posts selecionados`;
  downloadBtnText.innerText = `Baixar ${count} Selecionados`;
  startDownloadBtn.disabled = count === 0 || isRunningDownload;
}

// Filtros de seleção rápida
selectFilterBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    selectFilterBtns.forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');

    const filter = btn.dataset.filter;
    selectedShortcodes.clear();

    let targetItems = [];
    if (filter === 'all') targetItems = currentOutliers;
    if (filter === 'top3') targetItems = currentOutliers.slice(0, 3);
    if (filter === 'top5') targetItems = currentOutliers.slice(0, 5);
    if (filter === 'top10') targetItems = currentOutliers.slice(0, 10);

    targetItems.forEach((i) => selectedShortcodes.add(i.shortcode));

    document.querySelectorAll('.reel-outlier-card').forEach((card) => {
      const sc = card.dataset.shortcode;
      const isSel = selectedShortcodes.has(sc);
      card.classList.toggle('selected', isSel);
      const chk = card.querySelector('.reel-checkbox');
      if (chk) chk.checked = isSel;
    });

    updateSelectedCount();
  });
});

deselectAllBtn.addEventListener('click', () => {
  selectFilterBtns.forEach((b) => b.classList.remove('active'));
  selectedShortcodes.clear();
  document.querySelectorAll('.reel-outlier-card').forEach((card) => {
    card.classList.remove('selected');
    const chk = card.querySelector('.reel-checkbox');
    if (chk) chk.checked = false;
  });
  updateSelectedCount();
});

// Botão "Baixar Todos Filtrados"
downloadFilteredBtn.addEventListener('click', () => {
  selectedShortcodes.clear();
  currentOutliers.forEach((i) => selectedShortcodes.add(i.shortcode));

  document.querySelectorAll('.reel-outlier-card').forEach((card) => {
    card.classList.add('selected');
    const chk = card.querySelector('.reel-checkbox');
    if (chk) chk.checked = true;
  });

  updateSelectedCount();
  startDownloadBtn.click();
});

// ==================== FLUXO DE RASPAGEM SIMULTÂNEA ====================

function setScanningState(running) {
  isRunningScan = running;
  startScanBtn.disabled = running;
  stopAnalyzeBtn.disabled = !running;
  cancelBtn.disabled = !running;

  urlInput.disabled = running;
  pasteBtn.disabled = running;
  selectFolderBtn.disabled = running;
  maxReelsInput.disabled = running;
  scrollTimeoutInput.disabled = running;
  showBrowserCheckbox.disabled = running;
  mediaTypeChips.forEach((chip) => chip.disabled = running);

  if (running) {
    setAppStatus('Analisando perfis simultaneamente...', 'working');
  } else {
    setAppStatus('Pronto', 'ready');
  }
}

startScanBtn.addEventListener('click', async () => {
  const urlVal = urlInput.value.trim();
  if (!urlVal) {
    alert('Por favor, informe ao menos um nome de usuário ou link do Instagram.');
    urlInput.focus();
    return;
  }

  targetProfiles = parseProfilesFromInput(urlVal);
  if (targetProfiles.length === 0) {
    alert('Nenhum perfil válido detectado.');
    return;
  }

  allScannedItems = [];
  currentOutliers = [];
  selectedShortcodes.clear();
  igLiveStatsByProfile.clear();
  statTotalScanned.innerText = '0';
  statMeanViews.innerText = '0';
  statOutliersCount.innerText = '0';
  statProfilesSub.innerText = `${targetProfiles.length} perfil(is)`;
  statTopMultiplierSub.innerText = 'Maior: 0x';
  outliersContainer.innerHTML = '';
  outliersSection.style.display = 'none';
  downloadProgressSection.style.display = 'none';

  setScanningState(true);
  const typeText = selectedMediaType === 'video' ? 'só vídeos' : (selectedMediaType === 'image' ? 'só imagens' : 'ambos (tudo)');
  appendLog(`=== INICIANDO ANÁLISE (${typeText}) DE ${targetProfiles.length} PERFIL/IS ===`, 'info');

  const minMult = Number(multiplierInput.value) || 2.0;

  const options = {
    targetUrl: urlVal,
    minMultiplier: minMult,
    minViews: Number(minViewsInput.value) || 0,
    maxReels: Number(maxReelsInput.value) || 0,
    scrollWaitTimeout: Number(scrollTimeoutInput.value) || 7500,
    showBrowser: showBrowserCheckbox.checked,
    cookieString: cookieInput.value.trim(),
    mediaType: selectedMediaType,
  };

  const response = await window.api.startScraping(options);

  if (!response.success) {
    setScanningState(false);
    setAppStatus('Erro na varredura', 'error');
    appendLog(`Varredura interrompida: ${response.error || response.message}`, 'error');
    return;
  }

  setScanningState(false);
  const data = response.result;
  allScannedItems = data.items;
  currentOutliers = data.outliers;

  updateStatsDisplay(data.stats);
  renderOutliersGrid(currentOutliers);

  const mediaLabel = selectedMediaType === 'video' ? 'vídeos' : (selectedMediaType === 'image' ? 'imagens' : 'mídias');
  appendLog(
    `Análise concluída! ${allScannedItems.length} ${mediaLabel} coletados. Média realista base calculada excluindo o tipo não desejado. ${currentOutliers.length} posts ≥ ${minMult}x a média base.`,
    'success'
  );
  setAppStatus('Análise Concluída', 'ready');
});

stopAnalyzeBtn.addEventListener('click', async () => {
  appendLog('Interrompendo rolagem para analisar os reels já coletados...', 'warn');
  await window.api.stopAndAnalyze();
  stopAnalyzeBtn.disabled = true;
});

cancelBtn.addEventListener('click', async () => {
  appendLog('Cancelando operação...', 'warn');
  await window.api.cancelOperation();
  setScanningState(false);
  setDownloadingState(false);
  setAppStatus('Cancelado', 'ready');
});

// ==================== FLUXO DE DOWNLOAD EM MASSA ====================

function setDownloadingState(downloading) {
  isRunningDownload = downloading;
  startDownloadBtn.disabled = downloading;
  downloadFilteredBtn.disabled = downloading;
  startScanBtn.disabled = downloading;
  cancelBtn.disabled = !downloading;

  if (downloading) {
    downloadProgressSection.style.display = 'block';
    setAppStatus('Baixando mídias selecionadas...', 'working');
  } else {
    setAppStatus('Pronto', 'ready');
  }
}

startDownloadBtn.addEventListener('click', async () => {
  const selectedItems = currentOutliers.filter((item) => selectedShortcodes.has(item.shortcode));
  if (selectedItems.length === 0) {
    alert('Nenhuma mídia selecionada para download.');
    return;
  }

  setDownloadingState(true);
  appendLog(`=== INICIANDO DOWNLOAD DE ${selectedItems.length} MÍDIAS SELECIONADAS ===`, 'info');

  overallProgressBar.style.width = '0%';
  overallPercentText.innerText = `0% (0 / ${selectedItems.length})`;
  itemProgressBar.style.width = '0%';
  currentItemName.innerText = 'Iniciando conexões...';
  itemSpeedText.innerText = '--';

  const downloadOptions = {
    items: selectedItems,
    outputDir: folderInput.value || currentOutputFolder,
    concurrency: Number(concurrencyInput.value) || 2,
    cookieString: cookieInput.value.trim(),
  };

  const response = await window.api.startDownload(downloadOptions);

  setDownloadingState(false);

  if (response.success) {
    const s = response.summary;
    appendLog(
      `Downloads concluídos! Baixados: ${s.downloaded} | Pulados: ${s.skipped} | Erros: ${s.errors}`,
      'success'
    );
    setAppStatus('Downloads Concluídos!', 'ready');
    currentItemName.innerText = `Todas as ${selectedItems.length} mídias foram processadas.`;
    itemProgressBar.style.width = '100%';
    overallProgressBar.style.width = '100%';
    overallPercentText.innerText = `100% (${selectedItems.length} / ${selectedItems.length})`;
  } else {
    setAppStatus('Erro nos downloads', 'error');
    appendLog(`Erro no processo de download: ${response.error}`, 'error');
  }
});

// ==================== LISTENERS DE EVENTOS IPC ====================

window.api.onLog(({ message, level, timestamp }) => {
  appendLog(message, level, timestamp);
});

window.api.onScraperProgress(({ username, cycle, totalFound, meanViews, outliersCount }) => {
  setAppStatus(`Rolando @${username} (${totalFound} reels)...`, 'working');
});

window.api.onLiveStats(({ username, stats }) => {
  if (!stats) return;
  igLiveStatsByProfile.set(username || 'perfil', stats);

  let totalScanned = 0;
  let totalOutliers = 0;
  let meanSum = 0;
  let meanCount = 0;
  let topRatio = 0;

  for (const s of igLiveStatsByProfile.values()) {
    totalScanned += Number(s.total) || 0;
    totalOutliers += Number(s.outliersCount) || 0;
    if (s.mean > 0) {
      meanSum += s.mean;
      meanCount++;
    }
    if (s.outliers && s.outliers.length > 0 && s.outliers[0].ratio > topRatio) {
      topRatio = s.outliers[0].ratio;
    }
  }

  statTotalScanned.innerText = totalScanned;
  statProfilesSub.innerText = `${igLiveStatsByProfile.size}/${targetProfiles.length || igLiveStatsByProfile.size} perfil(is)`;
  statMeanViews.innerText = formatCount(meanCount > 0 ? Math.round(meanSum / meanCount) : 0);
  statOutliersCount.innerText = totalOutliers;
  statTopMultiplierSub.innerText = topRatio > 0 ? `🔥 Maior: ${topRatio}x da média` : 'Maior: 0x';
});

window.api.onItemStart(({ item, filename, index, total }) => {
  currentItemName.innerText = `[${index}/${total}] ${filename}`;
  itemProgressBar.style.width = '0%';
  itemSpeedText.innerText = 'Conectando...';
});

window.api.onItemProgress(({ percent, speed, formattedLoaded, formattedTotal }) => {
  itemProgressBar.style.width = `${percent}%`;
  const sizeInfo = formattedLoaded && formattedTotal ? `${formattedLoaded} / ${formattedTotal}` : '';
  itemSpeedText.innerText = `${sizeInfo} ${speed ? '| ' + speed : ''}`;
});

window.api.onOverallProgress(({ completed, total, percent }) => {
  overallProgressBar.style.width = `${percent}%`;
  overallPercentText.innerText = `${percent}% (${completed} / ${total})`;
});

window.api.onError(({ message }) => {
  appendLog(`Erro: ${message}`, 'error');
  setAppStatus('Erro', 'error');
});

clearLogsBtn.addEventListener('click', () => {
  logsTerminal.innerHTML = '';
});
