// ==================== ELEMENTOS DA ABA LEAKGALLERY ====================
const lgUrlInput = document.getElementById('lgUrlInput');
const lgPasteBtn = document.getElementById('lgPasteBtn');
const lgFolderInput = document.getElementById('lgFolderInput');
const lgSelectFolderBtn = document.getElementById('lgSelectFolderBtn');
const lgOpenFolderBtn = document.getElementById('lgOpenFolderBtn');

const lgMaxItemsInput = document.getElementById('lgMaxItemsInput');
const lgMediaTypeSelect = document.getElementById('lgMediaTypeSelect');
const lgSortOrderSelect = document.getElementById('lgSortOrderSelect');
const lgUrlPreview = document.getElementById('lgUrlPreview');
const lgClickDelayInput = document.getElementById('lgClickDelayInput');
const lgConcurrencyInput = document.getElementById('lgConcurrencyInput');
const lgShowBrowserCheckbox = document.getElementById('lgShowBrowserCheckbox');

const lgStartBtn = document.getElementById('lgStartBtn');
const lgCancelBtn = document.getElementById('lgCancelBtn');

const lgStatTotal = document.getElementById('lgStatTotal');
const lgStatVideos = document.getElementById('lgStatVideos');
const lgStatImages = document.getElementById('lgStatImages');
const lgStatDownloaded = document.getElementById('lgStatDownloaded');
const lgStatErrors = document.getElementById('lgStatErrors');

// Estado local LeakGallery
let lgIsRunning = false;
let lgStats = {
  total: 0,
  videos: 0,
  images: 0,
  downloaded: 0,
  errors: 0,
};

function lgFormatBytes(bytes) {
  if (!bytes || bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}

function lgUpdateStatsDisplay() {
  lgStatTotal.innerText = lgStats.total;
  lgStatVideos.innerText = lgStats.videos;
  lgStatImages.innerText = lgStats.images;
  lgStatDownloaded.innerText = lgStats.downloaded;
  lgStatErrors.innerText = lgStats.errors;
}

function lgResetStats() {
  lgStats = { total: 0, videos: 0, images: 0, downloaded: 0, errors: 0 };
  lgUpdateStatsDisplay();
  overallProgressBar.style.width = '0%';
  overallPercentText.innerText = '0% (0 / 0)';
  itemProgressBar.style.width = '0%';
  currentItemName.innerText = 'Aguardando início...';
  itemSpeedText.innerText = '--';
}

function lgBuildTargetUrl(rawUrl, mediaType = 'All', sortOrder = 'default') {
  let url = (rawUrl || '').trim();
  if (!url) return '';
  if (!url.startsWith('http://') && !url.startsWith('https://')) {
    url = 'https://' + url;
  }

  try {
    const parsed = new URL(url);
    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.length === 0) return parsed.toString();

    const username = segments[0];
    const validType = ['All', 'Photos', 'Videos'].includes(mediaType) ? mediaType : 'All';

    if (sortOrder === 'MostViewed') {
      parsed.pathname = `/${username}/${validType}/MostViewed`;
    } else if (validType !== 'All') {
      parsed.pathname = `/${username}/${validType}`;
    } else {
      parsed.pathname = `/${username}`;
    }

    parsed.search = '';
    parsed.hash = '';
    return parsed.toString();
  } catch (_) {
    return url;
  }
}

function lgSyncControlsFromUrl(rawUrl) {
  let url = (rawUrl || '').trim();
  if (!url) return;
  if (!url.startsWith('http://') && !url.startsWith('https://')) {
    url = 'https://' + url;
  }
  try {
    const parsed = new URL(url);
    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.length >= 2) {
      const seg1 = segments[1].toLowerCase();
      if (seg1 === 'all') lgMediaTypeSelect.value = 'All';
      else if (seg1 === 'photos') lgMediaTypeSelect.value = 'Photos';
      else if (seg1 === 'videos') lgMediaTypeSelect.value = 'Videos';
    }
    if (segments.length >= 3 && segments[2].toLowerCase() === 'mostviewed') {
      lgSortOrderSelect.value = 'MostViewed';
    }
  } catch (_) {}
}

function lgUpdateUrlPreview() {
  const raw = lgUrlInput.value.trim();
  if (!raw) {
    lgUrlPreview.style.display = 'none';
    lgUrlPreview.innerText = '';
    return;
  }
  const built = lgBuildTargetUrl(raw, lgMediaTypeSelect.value, lgSortOrderSelect.value);
  lgUrlPreview.innerText = `URL final: ${built}`;
  lgUrlPreview.style.display = 'block';
}

function lgSetControlsState(running) {
  lgIsRunning = running;
  lgStartBtn.disabled = running;
  lgCancelBtn.disabled = !running;
  lgUrlInput.disabled = running;
  lgSelectFolderBtn.disabled = running;
  lgMaxItemsInput.disabled = running;
  lgMediaTypeSelect.disabled = running;
  lgSortOrderSelect.disabled = running;
  lgClickDelayInput.disabled = running;
  lgConcurrencyInput.disabled = running;
  lgShowBrowserCheckbox.disabled = running;
}

// ==================== INICIALIZAÇÃO LEAKGALLERY ====================
async function initLeakGallery() {
  try {
    const defaultPath = await window.api.lgGetDefaultDownloadPath();
    lgFolderInput.value = defaultPath;
  } catch (err) {
    appendLog(`[LeakGallery] Erro ao obter pasta padrão: ${err.message}`, 'error');
  }
}

initLeakGallery();

// ==================== EVENTOS DA INTERFACE ====================
lgUrlInput.addEventListener('input', () => {
  lgSyncControlsFromUrl(lgUrlInput.value);
  lgUpdateUrlPreview();
});

lgMediaTypeSelect.addEventListener('change', lgUpdateUrlPreview);
lgSortOrderSelect.addEventListener('change', lgUpdateUrlPreview);

lgPasteBtn.addEventListener('click', async () => {
  try {
    const text = await navigator.clipboard.readText();
    if (text) {
      lgUrlInput.value = text.trim();
      lgSyncControlsFromUrl(lgUrlInput.value);
      lgUpdateUrlPreview();
      appendLog('[LeakGallery] Link colado da área de transferência.', 'info');
    }
  } catch (_) {
    appendLog('[LeakGallery] Não foi possível acessar a área de transferência.', 'warn');
  }
});

lgSelectFolderBtn.addEventListener('click', async () => {
  const selected = await window.api.selectFolder();
  if (selected) {
    lgFolderInput.value = selected;
    appendLog(`[LeakGallery] Pasta de destino alterada para: ${selected}`, 'info');
  }
});

lgOpenFolderBtn.addEventListener('click', async () => {
  const folder = lgFolderInput.value;
  if (folder) {
    const ok = await window.api.openFolder(folder);
    if (!ok) {
      appendLog('[LeakGallery] A pasta ainda não existe no disco.', 'warn');
    }
  }
});

lgStartBtn.addEventListener('click', async () => {
  const url = lgUrlInput.value.trim();
  if (!url) {
    alert('Por favor, informe a URL do perfil no LeakGallery.');
    lgUrlInput.focus();
    return;
  }

  const outputDir = lgFolderInput.value.trim();
  if (!outputDir) {
    alert('Por favor, selecione uma pasta de destino.');
    return;
  }

  lgResetStats();
  lgSetControlsState(true);
  downloadProgressSection.style.display = 'block';
  setAppStatus('[LeakGallery] Raspando...', 'working');

  const options = {
    url,
    outputDir,
    mediaType: lgMediaTypeSelect.value,
    sortOrder: lgSortOrderSelect.value,
    maxItems: Math.max(0, parseInt(lgMaxItemsInput.value, 10) || 0),
    clickDelay: parseInt(lgClickDelayInput.value, 10) || 1800,
    concurrency: parseInt(lgConcurrencyInput.value, 10) || 4,
    showBrowser: lgShowBrowserCheckbox.checked,
  };

  appendLog('=== [LeakGallery] Iniciando Extração e Download ===', 'info');

  try {
    const res = await window.api.lgStartScraping(options);
    if (!res.success) {
      setAppStatus('Interrompido', 'ready');
      appendLog(res.message || '[LeakGallery] Processo encerrado.', 'warn');
    }
  } catch (err) {
    setAppStatus('Erro no LeakGallery', 'error');
    appendLog(`[LeakGallery] Erro fatal: ${err.message}`, 'error');
  } finally {
    lgSetControlsState(false);
  }
});

lgCancelBtn.addEventListener('click', async () => {
  setAppStatus('[LeakGallery] Cancelando...', 'working');
  appendLog('[LeakGallery] Solicitando cancelamento do processo...', 'warn');
  await window.api.lgCancelScraping();
});

// ==================== OUVINTES IPC LEAKGALLERY ====================
window.api.onLgScraperProgress((prog) => {
  if (prog.stage === 'loading_more') {
    lgStats.total = prog.itemsFound;
    lgUpdateStatsDisplay();
    setAppStatus(`[LeakGallery] Página ${prog.clicks} (${prog.itemsFound} itens)`, 'working');
  }
});

window.api.onLgItemStart(({ filename, subFolder }) => {
  currentItemName.innerText = `[${subFolder}] ${filename}`;
  itemProgressBar.style.width = '0%';
  itemSpeedText.innerText = 'Iniciando...';
});

window.api.onLgItemProgress(({ downloadedBytes, totalBytes, percent, speedBps }) => {
  itemProgressBar.style.width = `${percent}%`;
  const speedStr = lgFormatBytes(speedBps) + '/s';
  const sizeStr = `${lgFormatBytes(downloadedBytes)} / ${lgFormatBytes(totalBytes)}`;
  itemSpeedText.innerText = `${sizeStr} (${percent}%) - ${speedStr}`;
});

window.api.onLgItemComplete(({ item }) => {
  if (item.isVideo) {
    lgStats.videos++;
  } else {
    lgStats.images++;
  }
  lgStats.downloaded++;
  lgUpdateStatsDisplay();
});

window.api.onLgOverallProgress(({ completed, errors, total, percent }) => {
  lgStats.downloaded = completed;
  lgStats.errors = errors;
  lgStats.total = total;
  lgUpdateStatsDisplay();

  overallProgressBar.style.width = `${percent}%`;
  overallPercentText.innerText = `${percent}% (${completed} / ${total})`;
  setAppStatus(`[LeakGallery] Baixando (${percent}%)`, 'working');
});

window.api.onLgDone((result) => {
  setAppStatus('LeakGallery Finalizado!', 'ready');
  lgSetControlsState(false);
  appendLog(`[LeakGallery] Processo 100% concluído! ${result.completed} mídias baixadas com sucesso.`, 'success');
  appendLog(`[LeakGallery] Arquivos organizados em: ${result.userFolder}`, 'info');
});

window.api.onLgError((err) => {
  setAppStatus('Erro no LeakGallery', 'error');
  lgSetControlsState(false);
  appendLog(`[LeakGallery] Falha na execução: ${err.message}`, 'error');
});
