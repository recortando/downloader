const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  // Pastas
  selectFolder: () => ipcRenderer.invoke('dialog:selectFolder'),
  openFolder: (path) => ipcRenderer.invoke('shell:openFolder', path),
  getDefaultDownloadPath: () => ipcRenderer.invoke('app:getDefaultDownloadPath'),

  // Cookies
  loadSavedCookies: () => ipcRenderer.invoke('cookies:load'),
  saveCookies: (cookieStr) => ipcRenderer.invoke('cookies:save', cookieStr),
  clearSavedCookies: () => ipcRenderer.invoke('cookies:clear'),
  validateCookies: (cookieStr) => ipcRenderer.invoke('cookies:validate', cookieStr),

  // Raspador / Scanner
  startScraping: (options) => ipcRenderer.invoke('scraper:start', options),
  stopAndAnalyze: () => ipcRenderer.invoke('scraper:stopAndAnalyze'),
  cancelOperation: () => ipcRenderer.invoke('scraper:cancel'),

  // Recálculo dinâmico (ordena DESC por multiplicador e suporta filtro de tipo de mídia)
  recalculateStats: (items, minMultiplier, minViews, mediaType) =>
    ipcRenderer.invoke('stats:recalculate', { items, minMultiplier, minViews, mediaType }),

  // Downloads
  startDownload: (options) => ipcRenderer.invoke('downloader:start', options),
  downloadSingleItem: (options) => ipcRenderer.invoke('downloader:downloadSingle', options),

  // Event Listeners (Main -> Renderer)
  onLog: (callback) => {
    const handler = (event, data) => callback(data);
    ipcRenderer.on('log', handler);
    return () => ipcRenderer.removeListener('log', handler);
  },

  onScraperProgress: (callback) => {
    const handler = (event, data) => callback(data);
    ipcRenderer.on('scraper:progress', handler);
    return () => ipcRenderer.removeListener('scraper:progress', handler);
  },

  onLiveStats: (callback) => {
    const handler = (event, data) => callback(data);
    ipcRenderer.on('scraper:liveStats', handler);
    return () => ipcRenderer.removeListener('scraper:liveStats', handler);
  },

  onItemStart: (callback) => {
    const handler = (event, data) => callback(data);
    ipcRenderer.on('download:itemStart', handler);
    return () => ipcRenderer.removeListener('download:itemStart', handler);
  },

  onItemProgress: (callback) => {
    const handler = (event, data) => callback(data);
    ipcRenderer.on('download:itemProgress', handler);
    return () => ipcRenderer.removeListener('download:itemProgress', handler);
  },

  onItemComplete: (callback) => {
    const handler = (event, data) => callback(data);
    ipcRenderer.on('download:itemComplete', handler);
    return () => ipcRenderer.removeListener('download:itemComplete', handler);
  },

  onOverallProgress: (callback) => {
    const handler = (event, data) => callback(data);
    ipcRenderer.on('download:overallProgress', handler);
    return () => ipcRenderer.removeListener('download:overallProgress', handler);
  },

  onScraperDone: (callback) => {
    const handler = (event, data) => callback(data);
    ipcRenderer.on('scraper:done', handler);
    return () => ipcRenderer.removeListener('scraper:done', handler);
  },

  onDownloadDone: (callback) => {
    const handler = (event, data) => callback(data);
    ipcRenderer.on('download:done', handler);
    return () => ipcRenderer.removeListener('download:done', handler);
  },

  onError: (callback) => {
    const handler = (event, data) => callback(data);
    ipcRenderer.on('app:error', handler);
    return () => ipcRenderer.removeListener('app:error', handler);
  },

  // ==================== X (TWITTER) API ====================
  xGetDefaultDownloadPath: () => ipcRenderer.invoke('x:getDefaultDownloadPath'),
  xLoadSavedCookies: () => ipcRenderer.invoke('x:cookies:load'),
  xSaveCookies: (cookieStr) => ipcRenderer.invoke('x:cookies:save', cookieStr),
  xClearSavedCookies: () => ipcRenderer.invoke('x:cookies:clear'),
  xValidateCookies: (cookieStr) => ipcRenderer.invoke('x:cookies:validate', cookieStr),

  xStartScraping: (options) => ipcRenderer.invoke('x:scraper:start', options),
  xStopAndAnalyze: () => ipcRenderer.invoke('x:scraper:stopAndAnalyze'),
  xCancelOperation: () => ipcRenderer.invoke('x:scraper:cancel'),

  xStartDownload: (options) => ipcRenderer.invoke('x:downloader:start', options),
  xDownloadSingleItem: (options) => ipcRenderer.invoke('x:downloader:downloadSingle', options),

  onXScraperProgress: (callback) => {
    const handler = (event, data) => callback(data);
    ipcRenderer.on('x:scraper:progress', handler);
    return () => ipcRenderer.removeListener('x:scraper:progress', handler);
  },

  onXScraperDone: (callback) => {
    const handler = (event, data) => callback(data);
    ipcRenderer.on('x:scraper:done', handler);
    return () => ipcRenderer.removeListener('x:scraper:done', handler);
  },

  onXDownloadDone: (callback) => {
    const handler = (event, data) => callback(data);
    ipcRenderer.on('x:download:done', handler);
    return () => ipcRenderer.removeListener('x:download:done', handler);
  },

  // ==================== LEAKGALLERY API ====================
  lgGetDefaultDownloadPath: () => ipcRenderer.invoke('lg:getDefaultDownloadPath'),
  lgStartScraping: (options) => ipcRenderer.invoke('lg:scraper:start', options),
  lgCancelScraping: () => ipcRenderer.invoke('lg:scraper:cancel'),

  onLgScraperProgress: (callback) => {
    const handler = (event, data) => callback(data);
    ipcRenderer.on('lg:scraper:progress', handler);
    return () => ipcRenderer.removeListener('lg:scraper:progress', handler);
  },

  onLgItemStart: (callback) => {
    const handler = (event, data) => callback(data);
    ipcRenderer.on('lg:download:itemStart', handler);
    return () => ipcRenderer.removeListener('lg:download:itemStart', handler);
  },

  onLgItemProgress: (callback) => {
    const handler = (event, data) => callback(data);
    ipcRenderer.on('lg:download:itemProgress', handler);
    return () => ipcRenderer.removeListener('lg:download:itemProgress', handler);
  },

  onLgItemComplete: (callback) => {
    const handler = (event, data) => callback(data);
    ipcRenderer.on('lg:download:itemComplete', handler);
    return () => ipcRenderer.removeListener('lg:download:itemComplete', handler);
  },

  onLgOverallProgress: (callback) => {
    const handler = (event, data) => callback(data);
    ipcRenderer.on('lg:download:overallProgress', handler);
    return () => ipcRenderer.removeListener('lg:download:overallProgress', handler);
  },

  onLgDone: (callback) => {
    const handler = (event, data) => callback(data);
    ipcRenderer.on('lg:scraper:done', handler);
    return () => ipcRenderer.removeListener('lg:scraper:done', handler);
  },

  onLgError: (callback) => {
    const handler = (event, data) => callback(data);
    ipcRenderer.on('lg:scraper:error', handler);
    return () => ipcRenderer.removeListener('lg:scraper:error', handler);
  },
});
