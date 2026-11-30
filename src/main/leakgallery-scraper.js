const { BrowserWindow } = require('electron');

class Scraper {
  constructor(options = {}) {
    this.targetUrl = options.targetUrl;
    this.showBrowser = options.showBrowser || false;
    this.clickDelay = options.clickDelay || 1800; // ms
    this.maxItems = options.maxItems || 0; // 0 = sem limite (carregar tudo)
    this.onLog = options.onLog || (() => {});
    this.onProgress = options.onProgress || (() => {});
    
    this.browserWindow = null;
    this.isCancelled = false;
  }

  cancel() {
    this.isCancelled = true;
    this.onLog('[Scraper] Interrupção solicitada pelo usuário.', 'warn');
    if (this.browserWindow && !this.browserWindow.isDestroyed()) {
      try {
        this.browserWindow.destroy();
      } catch (_) {}
    }
  }

  extractUsername(urlStr) {
    try {
      const parsed = new URL(urlStr);
      const segments = parsed.pathname.split('/').filter(Boolean);
      if (segments.length > 0) {
        return segments[0].toLowerCase().trim();
      }
    } catch (_) {}
    return 'perfil_desconhecido';
  }

  async sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async run() {
    this.onLog(`[Scraper] Iniciando navegação para: ${this.targetUrl}`);
    const username = this.extractUsername(this.targetUrl);
    this.onLog(`[Scraper] Usuário identificado: ${username}`);

    this.browserWindow = new BrowserWindow({
      width: 1280,
      height: 900,
      show: this.showBrowser,
      title: `LeakDownloader - Raspando ${username}`,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        webSecurity: false,
      },
    });

    // Bloquear janelas popups/anúncios para evitar requisições XDG
    this.browserWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

    // Se o usuário fechar a janela manualmente
    this.browserWindow.on('closed', () => {
      this.browserWindow = null;
    });

    try {
      // 1. Carregar a página principal
      this.onLog('[Scraper] Carregando página no navegador interno...');
      await this.browserWindow.loadURL(this.targetUrl, {
        waitUntil: 'domready',
      });

      if (this.isCancelled) return null;

      // 2. Aguardar o Angular renderizar o componente <app-medias-album> ou #scroller
      this.onLog('[Scraper] Aguardando renderização do grid de mídias (<app-medias-album>)...');
      let gridFound = false;
      const startTime = Date.now();
      const timeoutMs = 25000;

      while (!gridFound && Date.now() - startTime < timeoutMs) {
        if (this.isCancelled || !this.browserWindow) return null;

        gridFound = await this.browserWindow.webContents.executeJavaScript(`
          (() => {
            const el = document.querySelector('app-medias-album #scroller.album, app-medias-album .album, app-medias-album');
            return !!el;
          })();
        `).catch(() => false);

        if (!gridFound) {
          await this.sleep(800);
        }
      }

      if (!gridFound) {
        this.onLog('[Scraper] Aviso: Seletor exato não apareceu de imediato, prosseguindo com verificação geral...', 'warn');
      }

      // Pequena pausa para garantir carregamento dos primeiros cards
      await this.sleep(1500);

      // 3. Loop para clicar no botão "Load more"
      this.onLog('[Scraper] Iniciando detecção e cliques no botão "Load more"...');
      let clickCount = 0;
      let unchangedCount = 0;
      let lastItemCount = 0;

      while (!this.isCancelled && this.browserWindow) {
        // Verificar status do botão e contagem de itens
        const state = await this.browserWindow.webContents.executeJavaScript(`
          (() => {
            const album = document.querySelector('app-medias-album #scroller.album, app-medias-album .album, app-medias-album');
            const items = album ? album.querySelectorAll('a.media-content') : document.querySelectorAll('app-medias-album a.media-content');
            const itemCount = items.length;

            const btn = document.querySelector('app-load-more button.load-more-button') ||
                        document.querySelector('app-load-more button') ||
                        document.querySelector('button.load-more-button') ||
                        document.querySelector('app-load-more .load-more button');

            const isVisible = btn && !!(btn.offsetWidth || btn.offsetHeight || btn.getClientRects().length);
            const isDisabled = btn ? btn.disabled : true;

            return {
              itemCount,
              hasButton: !!btn,
              canClick: isVisible && !isDisabled
            };
          })();
        `).catch(() => ({ itemCount: 0, hasButton: false, canClick: false }));

        this.onProgress({
          stage: 'loading_more',
          itemsFound: state.itemCount,
          clicks: clickCount,
        });

        // Checar se atingiu o limite solicitado pelo usuário
        if (this.maxItems > 0 && state.itemCount >= this.maxItems) {
          this.onLog(`[Scraper] Limite definido pelo usuário atingido (${state.itemCount} itens).`);
          break;
        }

        // Se o botão não pode ser clicado
        if (!state.canClick) {
          unchangedCount++;
          if (unchangedCount >= 3) {
            this.onLog(`[Scraper] Botão "Load more" não está mais disponível. Total de mídias no grid: ${state.itemCount}.`);
            break;
          }
          await this.sleep(1000);
          continue;
        }

        // Clicar no botão
        await this.browserWindow.webContents.executeJavaScript(`
          (() => {
            const btn = document.querySelector('app-load-more button.load-more-button') ||
                        document.querySelector('app-load-more button') ||
                        document.querySelector('button.load-more-button') ||
                        document.querySelector('app-load-more .load-more button');
            if (btn) {
              btn.scrollIntoView({ behavior: 'smooth', block: 'center' });
              btn.click();
            }
          })();
        `).catch(() => {});

        clickCount++;
        this.onLog(`[Scraper] Clique #${clickCount} em "Load more". Mídias visíveis: ${state.itemCount}`);

        // Aguardar o Angular requisitar e renderizar novos elementos
        await this.sleep(this.clickDelay);

        if (state.itemCount === lastItemCount) {
          unchangedCount++;
        } else {
          unchangedCount = 0;
          lastItemCount = state.itemCount;
        }

        if (unchangedCount >= 5) {
          this.onLog('[Scraper] Não há novos itens após múltiplos cliques. Finalizando paginação.');
          break;
        }
      }

      if (this.isCancelled || !this.browserWindow) return null;

      // 4. Extração exata dos itens do grid solicitado
      this.onLog('[Scraper] Extraindo lista de mídias de <app-medias-album>...');
      const extractedItems = await this.browserWindow.webContents.executeJavaScript(`
        (() => {
          const album = document.querySelector('app-medias-album #scroller.album, app-medias-album .album, app-medias-album');
          if (!album) return [];

          const linkElements = album.querySelectorAll('a.media-content');
          const results = [];

          linkElements.forEach((a, i) => {
            const href = a.getAttribute('href') || '';
            const playIcon = a.querySelector('.play-icon, img[src*="icon-play"]');
            const duration = a.querySelector('.duration-badge');
            const isPhoto = Boolean(href && href.includes('-photo-'));
            const isVideo = !isPhoto && Boolean(playIcon || duration || (href && href.includes('-video-')));

            const imgEl = a.querySelector('.thumbnail-container img, img');
            const thumb = imgEl ? (imgEl.getAttribute('src') || imgEl.src || '') : '';
            const alt = imgEl ? (imgEl.getAttribute('alt') || '') : '';

            const titleEl = a.querySelector('.media-title span, .media-title');
            const title = titleEl ? titleEl.innerText.trim() : (alt || 'midia_' + (i + 1));

            results.push({
              index: i + 1,
              href,
              title,
              thumb,
              isVideo,
              type: isVideo ? 'video' : 'image'
            });
          });

          return results;
        })();
      `);

      this.onLog(`[Scraper] Extração concluída! Total de ${extractedItems.length} mídias encontradas no grid.`);

      // 5. Capturar cookies e User-Agent da sessão ativa do Electron
      const cookies = await this.browserWindow.webContents.session.cookies.get({
        url: this.targetUrl,
      });
      const cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join('; ');
      const userAgent = this.browserWindow.webContents.getUserAgent();

      // Fechar a janela se não foi solicitado para manter aberta
      if (this.browserWindow && !this.showBrowser && !this.browserWindow.isDestroyed()) {
        this.browserWindow.close();
        this.browserWindow = null;
      }

      // Filtrar itens pelo limite se houver
      const finalItems = this.maxItems > 0 ? extractedItems.slice(0, this.maxItems) : extractedItems;

      return {
        username,
        items: finalItems,
        cookieHeader,
        userAgent,
      };
    } catch (err) {
      if (this.browserWindow && !this.browserWindow.isDestroyed()) {
        try { this.browserWindow.destroy(); } catch (_) {}
      }
      throw err;
    }
  }
}

module.exports = Scraper;
