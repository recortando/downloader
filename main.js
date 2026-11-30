const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const InstagramScraper = require('./src/main/instagram-scraper');
const InstagramDownloader = require('./src/main/instagram-downloader');
const XScraper = require('./src/main/x-scraper');
const XDownloader = require('./src/main/x-downloader');
const LeakGalleryScraper = require('./src/main/leakgallery-scraper');
const LeakGalleryDownloader = require('./src/main/leakgallery-downloader');
const CookieManager = require('./src/main/cookie-manager');
const {
  calculateStats,
  parseMultipleInstagramInputs,
  parseMultipleXInputs,
} = require('./src/main/utils');

let mainWindow = null;
let activeScrapers = [];
let activeDownloader = null;
let activeXScrapers = [];
let activeXDownloader = null;
let activeLgScraper = null;
let activeLgDownloader = null;
const cookieManager = new CookieManager();
const xCookieManager = new CookieManager({
  configFileName: 'x_session_cookies.json',
  defaultDomain: '.x.com',
  extraDomains: ['.twitter.com'],
  primaryCookie: 'auth_token',
  sessionUrl: 'https://x.com',
  platformName: 'X (Twitter)',
});

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 900,
    minWidth: 920,
    minHeight: 700,
    title: 'LATERA Downloader — Instagram, X & LeakGallery',
    backgroundColor: '#09090b',
    webPreferences: {
      preload: path.join(__dirname, 'src', 'preload', 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false,
      webSecurity: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.loadFile(path.join(__dirname, 'src', 'renderer', 'index.html'));

  mainWindow.on('closed', () => {
    mainWindow = null;
    activeScrapers.forEach((s) => s.cancel());
    activeScrapers = [];
    if (activeDownloader) activeDownloader.cancel();
    activeXScrapers.forEach((s) => s.cancel());
    activeXScrapers = [];
    if (activeXDownloader) activeXDownloader.cancel();
    if (activeLgScraper) activeLgScraper.cancel();
    if (activeLgDownloader) activeLgDownloader.cancel();
  });
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

function sendLog(message, level = 'info') {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('log', {
      message,
      level,
      timestamp: new Date().toLocaleTimeString(),
    });
  }
}

// ==================== IPC HANDLERS ====================

// Pastas
ipcMain.handle('app:getDefaultDownloadPath', () => {
  const defaultDir = path.join(app.getPath('downloads'), 'LATERA Downloader', 'Instagram');
  if (!fs.existsSync(defaultDir)) {
    try {
      fs.mkdirSync(defaultDir, { recursive: true });
    } catch (_) {}
  }
  return defaultDir;
});

ipcMain.handle('dialog:selectFolder', async () => {
  if (!mainWindow) return null;
  try {
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ['openDirectory', 'createDirectory'],
      title: 'Selecione a pasta de destino dos reels',
    });
    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    return result.filePaths[0];
  } catch (_) {
    return null;
  }
});

ipcMain.handle('shell:openFolder', async (event, folderPath) => {
  if (folderPath && fs.existsSync(folderPath)) {
    await shell.openPath(folderPath);
    return true;
  }
  return false;
});

// Cookies
ipcMain.handle('cookies:load', () => {
  return cookieManager.cachedCookies || '';
});

ipcMain.handle('cookies:save', (event, cookieStr) => {
  const ok = cookieManager.saveCookies(cookieStr);
  const validation = cookieManager.validate(cookieStr);
  return { success: ok, validation };
});

ipcMain.handle('cookies:clear', () => {
  const ok = cookieManager.clearSavedCookies();
  return { success: ok };
});

ipcMain.handle('cookies:validate', (event, cookieStr) => {
  return cookieManager.validate(cookieStr);
});

// Recálculo dinâmico (ordena DESC por multiplicador e suporta filtro de tipo de mídia)
ipcMain.handle('stats:recalculate', (event, { items, minMultiplier, minViews, mediaType }) => {
  return calculateStats(items, Number(minMultiplier) || 2.0, Number(minViews) || 0, mediaType || 'all');
});

// Cancelar operações
ipcMain.handle('scraper:cancel', () => {
  activeScrapers.forEach((s) => s.cancel());
  activeScrapers = [];
  if (activeDownloader) {
    activeDownloader.cancel();
    activeDownloader = null;
  }
  return true;
});

// Parar rolagem e analisar o que já foi coletado
ipcMain.handle('scraper:stopAndAnalyze', () => {
  let stoppedAny = false;
  activeScrapers.forEach((s) => {
    s.stopAndAnalyze();
    stoppedAny = true;
  });
  return stoppedAny;
});

// Iniciar Raspagem Simultânea (Suporta múltiplos perfis por vírgula)
ipcMain.handle('scraper:start', async (event, options) => {
  try {
    const rawTarget = (options.targetUrl || '').trim();
    if (!rawTarget) {
      throw new Error('Informe o nome de usuário ou links dos perfis.');
    }

    // Dividir múltiplos perfis separados por vírgula
    const targets = parseMultipleInstagramInputs(rawTarget);
    if (targets.length === 0) {
      throw new Error('Nenhum perfil válido detectado na entrada.');
    }

    const cookieString = options.cookieString || cookieManager.cachedCookies || '';
    const cookieValidation = cookieManager.validate(cookieString);

    if (!cookieValidation.valid) {
      sendLog('Atenção: Nenhum cookie configurado. O Instagram pode exigir login para visualizar os reels.', 'warn');
    }

    const minMultiplier = Number(options.minMultiplier) || 2.0;
    const minViews = Number(options.minViews) || 0;
    const maxReels = Number(options.maxReels) || 0;
    const scrollWaitTimeout = Number(options.scrollWaitTimeout) || 7500;
    const showBrowser = Boolean(options.showBrowser);
    const mediaType = options.mediaType || 'all'; // 'all', 'video', 'image'

    const typeDesc = mediaType === 'video' ? 'só vídeos' : (mediaType === 'image' ? 'só imagens' : 'ambos (tudo)');
    sendLog(
      `Iniciando análise simultânea (${typeDesc}) de ${targets.length} perfil(is): ${targets.map((t) => '@' + t.username).join(', ')}`
    );

    activeScrapers = targets.map((t) => {
      return new InstagramScraper({
        username: t.username,
        targetUrl: mediaType === 'video' ? t.reelsUrl : t.profileUrl,
        cookieManager,
        cookieString,
        minMultiplier,
        minViews,
        maxReels,
        scrollWaitTimeout,
        showBrowser,
        mediaType,
        onLog: sendLog,
        onProgress: (prog) => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('scraper:progress', prog);
          }
        },
        onLiveStats: (stats) => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('scraper:liveStats', stats);
          }
        },
      });
    });

    // Executar todos os scrapers SIMULTANEAMENTE!
    const results = await Promise.all(activeScrapers.map((s) => s.run()));
    activeScrapers = [];

    // Mesclar todos os itens coletados de todos os perfis
    const allCollectedItems = [];
    results.forEach((res) => {
      if (res && Array.isArray(res.items)) {
        allCollectedItems.push(...res.items);
      }
    });

    if (allCollectedItems.length === 0) {
      sendLog('Operação cancelada ou nenhum reel encontrado nos perfis.', 'warn');
      return { success: false, message: 'Nenhum reel coletado' };
    }

    // Calcular métricas individuais e ordenar DESC pelo multiplicador
    const finalStats = calculateStats(allCollectedItems, minMultiplier, minViews, mediaType);

    const mediaLabel = mediaType === 'video' ? 'vídeos' : (mediaType === 'image' ? 'imagens' : 'mídias');
    sendLog(
      `Varredura concluída! Total geral: ${finalStats.total} ${mediaLabel} analisados. ${finalStats.outliersCount} com multiplicador ≥ ${minMultiplier}x.`,
      'success'
    );

    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('scraper:done', {
        targets: targets.map((t) => t.username),
        stats: finalStats,
        items: finalStats.items,
        outliers: finalStats.outliers,
      });
    }

    return {
      success: true,
      result: {
        targets: targets.map((t) => t.username),
        stats: finalStats,
        items: finalStats.items,
        outliers: finalStats.outliers,
      },
    };
  } catch (err) {
    activeScrapers = [];
    sendLog(`Erro na análise: ${err.message}`, 'error');
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('app:error', { message: err.message });
    }
    return { success: false, error: err.message };
  }
});

// Download de um ÚNICO vídeo selecionado pelo usuário no card
ipcMain.handle('downloader:downloadSingle', async (event, { item, outputDir, cookieString }) => {
  try {
    const cookie = cookieString || cookieManager.cachedCookies || '';
    const downloader = new InstagramDownloader({
      baseDir: outputDir,
      cookieManager,
      cookieString: cookie,
      onLog: sendLog,
    });

    const result = await downloader.downloadSingleItem(item, outputDir);
    return result;
  } catch (err) {
    sendLog(`Erro no download individual: ${err.message}`, 'error');
    return { success: false, error: err.message };
  }
});

// Iniciar Download em Lote (com filtro de multiplicador ou seleção)
ipcMain.handle('downloader:start', async (event, options) => {
  try {
    const { items, outputDir, concurrency } = options;
    if (!items || items.length === 0) {
      throw new Error('Nenhum vídeo selecionado para download.');
    }

    const cookieString = options.cookieString || cookieManager.cachedCookies || '';

    activeDownloader = new InstagramDownloader({
      baseDir: outputDir,
      cookieManager,
      cookieString,
      concurrency: Number(concurrency) || 2,
      onLog: sendLog,
      onItemStart: (item, filename, subFolder, index, total) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('download:itemStart', { item, filename, subFolder, index, total });
        }
      },
      onItemProgress: (prog) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('download:itemProgress', prog);
        }
      },
      onItemComplete: (item, destinationPath, success, error) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('download:itemComplete', { item, destinationPath, success, error });
        }
      },
      onOverallProgress: (prog) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('download:overallProgress', prog);
        }
      },
    });

    const downloadSummary = await activeDownloader.downloadBatch(items);
    activeDownloader = null;

    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('download:done', downloadSummary);
    }

    return { success: true, summary: downloadSummary };
  } catch (err) {
    activeDownloader = null;
    sendLog(`Erro durante os downloads: ${err.message}`, 'error');
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('app:error', { message: err.message });
    }
    return { success: false, error: err.message };
  }
});

// ==================== X (TWITTER) IPC HANDLERS ====================

ipcMain.handle('x:getDefaultDownloadPath', () => {
  const defaultDir = path.join(app.getPath('downloads'), 'LATERA Downloader', 'X');
  if (!fs.existsSync(defaultDir)) {
    try {
      fs.mkdirSync(defaultDir, { recursive: true });
    } catch (_) {}
  }
  return defaultDir;
});

ipcMain.handle('x:cookies:load', () => {
  return xCookieManager.cachedCookies || '';
});

ipcMain.handle('x:cookies:save', (event, cookieStr) => {
  const ok = xCookieManager.saveCookies(cookieStr);
  const validation = xCookieManager.validate(cookieStr);
  return { success: ok, validation };
});

ipcMain.handle('x:cookies:clear', () => {
  const ok = xCookieManager.clearSavedCookies();
  return { success: ok };
});

ipcMain.handle('x:cookies:validate', (event, cookieStr) => {
  return xCookieManager.validate(cookieStr);
});

ipcMain.handle('x:scraper:cancel', () => {
  activeXScrapers.forEach((s) => s.cancel());
  activeXScrapers = [];
  if (activeXDownloader) {
    activeXDownloader.cancel();
    activeXDownloader = null;
  }
  return true;
});

ipcMain.handle('x:scraper:stopAndAnalyze', () => {
  let stoppedAny = false;
  activeXScrapers.forEach((s) => {
    s.stopAndAnalyze();
    stoppedAny = true;
  });
  return stoppedAny;
});

ipcMain.handle('x:scraper:start', async (event, options) => {
  try {
    const rawTarget = (options.targetUrl || '').trim();
    if (!rawTarget) {
      throw new Error('Informe o nome de usuário ou URL do X (Twitter).');
    }

    const usePopularSort = options.usePopularSort !== false;
    const targets = parseMultipleXInputs(rawTarget, usePopularSort);
    if (targets.length === 0) {
      throw new Error('Nenhum perfil ou link válido do X detectado.');
    }

    const cookieString = options.cookieString || xCookieManager.cachedCookies || '';
    const cookieValidation = xCookieManager.validate(cookieString);
    if (!cookieValidation.valid) {
      sendLog('Atenção: Nenhum cookie do X configurado. O X pode exigir login para carregar o perfil.', 'warn');
    }

    const maxPosts = Number(options.maxPosts) || 0;
    const scrollWaitTimeout = Number(options.scrollWaitTimeout) || 6000;
    const showBrowser = Boolean(options.showBrowser);
    const mediaType = options.mediaType || 'all';

    const typeDesc = mediaType === 'video' ? 'só vídeos' : (mediaType === 'image' ? 'só imagens' : 'ambos (tudo)');
    sendLog(
      `[X] Iniciando varredura (${typeDesc}, ${usePopularSort ? 'ordenado por ?sort=popular' : 'ordem padrão'}) de ${targets.length} alvo(s): ${targets.map((t) => '@' + t.username).join(', ')}`
    );

    activeXScrapers = targets.map((t) => {
      return new XScraper({
        username: t.username,
        targetUrl: t.targetUrl,
        resolvedUrl: t.targetUrl,
        isDirectStatus: t.isDirectStatus,
        usePopularSort,
        cookieManager: xCookieManager,
        cookieString,
        maxPosts,
        scrollWaitTimeout,
        showBrowser,
        mediaType,
        onLog: sendLog,
        onProgress: (prog) => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('x:scraper:progress', prog);
          }
        },
      });
    });

    const results = await Promise.all(activeXScrapers.map((s) => s.run()));
    activeXScrapers = [];

    const allItems = [];
    let rankCounter = 1;
    results.forEach((res) => {
      if (res && Array.isArray(res.items)) {
        res.items.forEach((item) => {
          allItems.push({ ...item, rank: rankCounter++ });
        });
      }
    });

    if (allItems.length === 0) {
      sendLog('[X] Operação cancelada ou nenhuma mídia encontrada.', 'warn');
      return { success: false, message: 'Nenhuma mídia coletada no X' };
    }

    sendLog(`[X] Varredura concluída! ${allItems.length} posts com mídia coletados.`, 'success');

    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('x:scraper:done', {
        targets: targets.map((t) => t.username),
        items: allItems,
        usePopularSort,
      });
    }

    return {
      success: true,
      result: {
        targets: targets.map((t) => t.username),
        items: allItems,
        usePopularSort,
      },
    };
  } catch (err) {
    activeXScrapers = [];
    sendLog(`[X] Erro na varredura: ${err.message}`, 'error');
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('app:error', { message: err.message });
    }
    return { success: false, error: err.message };
  }
});

ipcMain.handle('x:downloader:downloadSingle', async (event, { item, outputDir, cookieString }) => {
  try {
    const cookie = cookieString || xCookieManager.cachedCookies || '';
    const downloader = new XDownloader({
      baseDir: outputDir,
      cookieManager: xCookieManager,
      cookieString: cookie,
      onLog: sendLog,
    });
    return await downloader.downloadSingleItem(item, outputDir);
  } catch (err) {
    sendLog(`[X] Erro no download individual: ${err.message}`, 'error');
    return { success: false, error: err.message };
  }
});

ipcMain.handle('x:downloader:start', async (event, options) => {
  try {
    const { items, outputDir, concurrency } = options;
    if (!items || items.length === 0) {
      throw new Error('Nenhuma mídia do X selecionada para download.');
    }

    const cookieString = options.cookieString || xCookieManager.cachedCookies || '';

    activeXDownloader = new XDownloader({
      baseDir: outputDir,
      cookieManager: xCookieManager,
      cookieString,
      concurrency: Number(concurrency) || 2,
      onLog: sendLog,
      onItemStart: (item, filename, subFolder, index, total) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('download:itemStart', { item, filename, subFolder, index, total });
        }
      },
      onItemProgress: (prog) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('download:itemProgress', prog);
        }
      },
      onItemComplete: (item, destinationPath, success, error) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('download:itemComplete', { item, destinationPath, success, error });
        }
      },
      onOverallProgress: (prog) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('download:overallProgress', prog);
        }
      },
    });

    const summary = await activeXDownloader.downloadBatch(items);
    activeXDownloader = null;

    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('x:download:done', summary);
    }

    return { success: true, summary };
  } catch (err) {
    activeXDownloader = null;
    sendLog(`[X] Erro durante os downloads: ${err.message}`, 'error');
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('app:error', { message: err.message });
    }
    return { success: false, error: err.message };
  }
});

// ==================== LEAKGALLERY IPC HANDLERS ====================

ipcMain.handle('lg:getDefaultDownloadPath', () => {
  const defaultDir = path.join(app.getPath('downloads'), 'LATERA Downloader', 'LeakGallery');
  if (!fs.existsSync(defaultDir)) {
    try {
      fs.mkdirSync(defaultDir, { recursive: true });
    } catch (_) {}
  }
  return defaultDir;
});

ipcMain.handle('lg:scraper:cancel', () => {
  if (activeLgScraper) {
    activeLgScraper.cancel();
    activeLgScraper = null;
  }
  if (activeLgDownloader) {
    activeLgDownloader.cancel();
    activeLgDownloader = null;
  }
  return true;
});

function buildLeakGalleryTargetUrl(rawUrl, mediaType = 'All', sortOrder = 'default') {
  let url = (rawUrl || '').trim();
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

ipcMain.handle('lg:scraper:start', async (event, options) => {
  try {
    const url = buildLeakGalleryTargetUrl(options.url, options.mediaType, options.sortOrder);
    const maxItems = Math.max(0, Number(options.maxItems) || 0);

    sendLog(`[LeakGallery] Iniciando processo para: ${url}` + (maxItems > 0 ? ` (limite: ${maxItems} itens)` : ''));

    activeLgScraper = new LeakGalleryScraper({
      targetUrl: url,
      showBrowser: Boolean(options.showBrowser),
      clickDelay: Number(options.clickDelay) || 1800,
      maxItems,
      onLog: sendLog,
      onProgress: (prog) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('lg:scraper:progress', prog);
        }
      },
    });

    const scrapeResult = await activeLgScraper.run();
    activeLgScraper = null;

    if (!scrapeResult) {
      sendLog('[LeakGallery] Operação cancelada ou nenhuma mídia encontrada.', 'warn');
      return { success: false, message: 'Operação cancelada ou vazia' };
    }

    const { username, items, cookieHeader, userAgent } = scrapeResult;

    if (!items || items.length === 0) {
      sendLog('[LeakGallery] Nenhuma mídia encontrada no grid <app-medias-album>.', 'warn');
      return { success: false, message: 'Nenhuma mídia encontrada' };
    }

    sendLog(`[LeakGallery] Iniciando download de ${items.length} itens para: ${options.outputDir}/${username}`);

    activeLgDownloader = new LeakGalleryDownloader({
      baseDir: options.outputDir,
      concurrency: Number(options.concurrency) || 4,
      cookieHeader,
      userAgent,
      onLog: sendLog,
      onItemStart: (item, filename, subFolder) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('lg:download:itemStart', { item, filename, subFolder });
        }
      },
      onItemProgress: (prog) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('lg:download:itemProgress', prog);
        }
      },
      onItemComplete: (item, destinationPath, alreadyExists) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('lg:download:itemComplete', { item, destinationPath, alreadyExists });
        }
      },
      onOverallProgress: (prog) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('lg:download:overallProgress', prog);
        }
      },
    });

    const downloadResult = await activeLgDownloader.downloadBatch(items, username, url);
    activeLgDownloader = null;

    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('lg:scraper:done', downloadResult);
    }

    return { success: true, result: downloadResult };
  } catch (err) {
    activeLgScraper = null;
    activeLgDownloader = null;
    sendLog(`[LeakGallery] Erro durante o processo: ${err.message}`, 'error');
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('lg:scraper:error', { message: err.message });
    }
    return { success: false, error: err.message };
  }
});
