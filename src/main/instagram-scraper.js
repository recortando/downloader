const { BrowserWindow, session } = require('electron');
const { parseInstagramCount, normalizeInstagramInput, calculateStats, formatCount } = require('./utils');

class InstagramScraper {
  constructor(options = {}) {
    this.rawInput = options.targetUrl || '';
    const normalized = normalizeInstagramInput(this.rawInput);
    this.username = options.username || normalized.username;
    this.mediaType = options.mediaType || 'all'; // 'all', 'video', 'image'

    this.profileUrl = normalized.profileUrl || `https://www.instagram.com/${this.username}/`;
    this.reelsUrl = normalized.reelsUrl || `https://www.instagram.com/${this.username}/reels/`;

    this.cookieManager = options.cookieManager;
    this.cookieString = options.cookieString || '';
    this.minMultiplier = Number(options.minMultiplier) || 2.0;
    this.minViews = Number(options.minViews) || 0;
    this.maxReels = Number(options.maxReels) || 0; // 0 = sem limite
    this.scrollWaitTimeout = Number(options.scrollWaitTimeout) || 7500; // ms
    this.showBrowser = Boolean(options.showBrowser);

    this.onLog = options.onLog || (() => {});
    this.onProgress = options.onProgress || (() => {});
    this.onLiveStats = options.onLiveStats || (() => {});

    this.browserWindow = null;
    this.isCancelled = false;
    this.shouldStopScrolling = false;
    this.extractedReelsMap = new Map(); // shortcode -> item
  }

  cancel() {
    this.isCancelled = true;
    this.onLog(`[Scraper @${this.username}] Operação cancelada pelo usuário.`, 'warn');
    this.closeWindow();
  }

  stopAndAnalyze() {
    this.shouldStopScrolling = true;
    this.onLog(`[Scraper @${this.username}] Rolagem pausada. Finalizando reels coletados...`, 'info');
  }

  closeWindow() {
    if (this.browserWindow && !this.browserWindow.isDestroyed()) {
      try {
        this.browserWindow.destroy();
      } catch (_) {}
    }
    this.browserWindow = null;
  }

  async sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async run() {
    if (!this.username) {
      throw new Error('Nome de usuário do Instagram inválido.');
    }

    const ses = session.fromPartition('persist:instagram_session');

    const englishUserAgent =
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';
    ses.setUserAgent(englishUserAgent, 'en-US,en;q=0.9');

    ses.webRequest.onBeforeSendHeaders((details, callback) => {
      details.requestHeaders['Accept-Language'] = 'en-US,en;q=0.9';
      details.requestHeaders['Cache-Control'] = 'no-cache';
      callback({ cancel: false, requestHeaders: details.requestHeaders });
    });

    if (this.cookieManager) {
      await this.cookieManager.injectIntoSession(ses, this.cookieString);
    }

    this.browserWindow = new BrowserWindow({
      width: 1280,
      height: 900,
      show: this.showBrowser,
      title: `Instagram Scanner - @${this.username}`,
      webPreferences: {
        session: ses,
        nodeIntegration: false,
        contextIsolation: true,
        webSecurity: false,
        backgroundThrottling: false,
      },
    });

    this.browserWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

    this.browserWindow.on('closed', () => {
      this.browserWindow = null;
    });

    // Definir as etapas de navegação com base no tipo de mídia:
    // - Só Vídeos: vai direto e apenas em /<username>/reels/
    // - Só Imagens: vai apenas no index do profile /<username>/
    // - Ambos: abre no normal /<username>/ e em seguida abre em /<username>/reels/ (pulando duplicadas)
    let steps = [];
    if (this.mediaType === 'video') {
      steps = [
        { url: this.reelsUrl, type: 'reels', label: 'aba de Reels' }
      ];
    } else if (this.mediaType === 'image') {
      steps = [
        { url: this.profileUrl, type: 'profile', label: 'perfil principal (fotos)' }
      ];
    } else {
      steps = [
        { url: this.profileUrl, type: 'profile', label: 'perfil principal (fotos e posts)' },
        { url: this.reelsUrl, type: 'reels', label: 'aba de Reels (conferir vídeos completos)' }
      ];
    }

    try {
      let scrollCycle = 0;

      for (let stepIdx = 0; stepIdx < steps.length; stepIdx++) {
        if (this.isCancelled || this.shouldStopScrolling || !this.browserWindow) break;

        const step = steps[stepIdx];
        const stepPrefix = steps.length > 1 ? `[Etapa ${stepIdx + 1}/${steps.length}] ` : '';
        this.onLog(`[Scraper @${this.username}] ${stepPrefix}Carregando ${step.label}: ${step.url}`);

        let navigatedViaSpa = false;
        if (stepIdx > 0 && step.type === 'reels') {
          try {
            const clickedReelsTab = await this.browserWindow.webContents.executeJavaScript(`
              (() => {
                window.scrollTo(0, 0);
                const links = Array.from(document.querySelectorAll('a[href*="/reels"]'));
                const reelsTab = links.find((a) => {
                  const h = (a.getAttribute('href') || '').toLowerCase();
                  return h.endsWith('/reels/') || h.endsWith('/reels');
                });
                if (reelsTab) {
                  reelsTab.click();
                  return true;
                }
                return false;
              })();
            `);

            if (clickedReelsTab) {
              const spaWaitStart = Date.now();
              while (Date.now() - spaWaitStart < 4500) {
                if (this.isCancelled || !this.browserWindow) return null;
                const urlNow = this.browserWindow.webContents.getURL();
                if (urlNow.includes('/reels')) {
                  navigatedViaSpa = true;
                  break;
                }
                await this.sleep(400);
              }
            }
          } catch (_) {}
        }

        if (!navigatedViaSpa) {
          await this.browserWindow.loadURL(step.url);
          if (this.isCancelled || !this.browserWindow) return null;
          await this.browserWindow.webContents.executeJavaScript(`window.scrollTo(0, 0);`).catch(() => {});
        }

        if (this.isCancelled || !this.browserWindow) return null;

        const currentUrl = this.browserWindow.webContents.getURL();
        if (currentUrl.includes('/accounts/login/')) {
          throw new Error(
            `[@${this.username}] Instagram redirecionou para tela de Login! Cookies inválidos ou expirados.`
          );
        }

        let gridLoaded = false;
        const startGridWait = Date.now();
        const gridTimeout = 25000;
        let nudged = false;

        while (!gridLoaded && Date.now() - startGridWait < gridTimeout) {
          if (this.isCancelled || !this.browserWindow) return null;

          gridLoaded = await this.browserWindow.webContents.executeJavaScript(`
            (() => {
              const anchors = document.querySelectorAll('a[href*="/reel/"], a[href*="/p/"]');
              return anchors.length > 0;
            })();
          `).catch(() => false);

          if (!gridLoaded) {
            if (!nudged && Date.now() - startGridWait > 8000) {
              nudged = true;
              await this.browserWindow.webContents.executeJavaScript(`
                (() => {
                  window.scrollBy(0, 350);
                  setTimeout(() => window.scrollTo(0, 0), 300);
                })();
              `).catch(() => {});
            }
            await this.sleep(1000);
          }
        }

        if (!gridLoaded) {
          const urlOnFail = this.browserWindow.webContents.getURL();
          this.onLog(
            `[Scraper @${this.username}] ${stepPrefix}Nenhum post detectado nos primeiros 25s em ${step.label} (URL atual: ${urlOnFail}).`,
            'warn'
          );
        }

        await this.sleep(1500);

        let idleScrollsCount = 0;

        while (!this.isCancelled && !this.shouldStopScrolling && this.browserWindow) {
          scrollCycle++;

          const prevSize = this.extractedReelsMap.size;
          const newBatch = await this.extractCardsFromDOM();

          for (const item of newBatch) {
            // Filtrar tipo de mídia desejado se especificado
            // (Carrosséis são classificados como 'image' com isCarousel: true)
            if (this.mediaType === 'video' && item.mediaType === 'image') continue;
            if (this.mediaType === 'image' && item.mediaType === 'video') continue;

            if (!this.extractedReelsMap.has(item.shortcode)) {
              this.extractedReelsMap.set(item.shortcode, item);
            } else {
              // Item já existente: atualizar métricas sem duplicar
              const existing = this.extractedReelsMap.get(item.shortcode);
              if ((!existing.views || existing.views === 0) && item.views > 0) {
                existing.views = item.views;
                existing.formattedViews = item.formattedViews;
              }
              if ((!existing.likes || existing.likes === 0) && item.likes > 0) {
                existing.likes = item.likes;
                existing.formattedLikes = item.formattedLikes;
              }
              if (!existing.thumb && item.thumb) existing.thumb = item.thumb;
              if (!existing.highResUrl && item.highResUrl) existing.highResUrl = item.highResUrl;
              if (item.isCarousel) existing.isCarousel = true;
              this.extractedReelsMap.set(item.shortcode, existing);
            }
          }

          const newlyAdded = this.extractedReelsMap.size - prevSize;
          if (newlyAdded > 0) {
            idleScrollsCount = 0;
          } else {
            idleScrollsCount++;
          }

          const currentItemsList = Array.from(this.extractedReelsMap.values());
          const currentStats = calculateStats(currentItemsList, this.minMultiplier, this.minViews, this.mediaType);

          this.onProgress({
            username: this.username,
            cycle: scrollCycle,
            totalFound: currentItemsList.length,
            meanViews: currentStats.mean,
            outliersCount: currentStats.outliersCount,
          });

          this.onLiveStats({
            username: this.username,
            stats: currentStats,
          });

          const mediaTypeLabel = this.mediaType === 'video' ? 'vídeos' : (this.mediaType === 'image' ? 'imagens/carrosséis' : 'mídias');
          this.onLog(
            `[Scraper @${this.username}] ${stepPrefix}Ciclo #${scrollCycle}: ${currentItemsList.length} ${mediaTypeLabel} capturados | Média Realista: ${formatCount(currentStats.mean)} | Multiplicador ≥ ${this.minMultiplier}x: ${currentStats.outliersCount}`
          );

          if (this.maxReels > 0 && currentItemsList.length >= this.maxReels) {
            this.onLog(`[Scraper @${this.username}] Limite de ${this.maxReels} ${mediaTypeLabel} alcançado.`);
            break;
          }

          if (idleScrollsCount >= 3) {
            this.onLog(`[Scraper @${this.username}] ${stepPrefix}Fim da rolagem em ${step.label} (${currentItemsList.length} mídias únicas até aqui).`);
            break;
          }

          // Salvar contagem de âncoras no DOM antes da rolagem
          const domCountBefore = await this.browserWindow.webContents.executeJavaScript(`
            (() => document.querySelectorAll('a[href*="/reel/"], a[href*="/p/"]').length)();
          `).catch(() => 0);

          // Executar rolagem direta até o final da página
          await this.browserWindow.webContents.executeJavaScript(`
            (() => {
              window.scrollTo(0, document.body.scrollHeight || document.documentElement.scrollHeight);
              window.dispatchEvent(new Event('scroll'));
            })();
          `).catch(() => {});

          const waitStart = Date.now();
          let domIncreased = false;

          while (Date.now() - waitStart < this.scrollWaitTimeout) {
            if (this.isCancelled || this.shouldStopScrolling || !this.browserWindow) break;
            await this.sleep(600);

            const domCountNow = await this.browserWindow.webContents.executeJavaScript(`
              (() => document.querySelectorAll('a[href*="/reel/"], a[href*="/p/"]').length)();
            `).catch(() => 0);

            if (domCountNow > domCountBefore) {
              domIncreased = true;
              break;
            }

            // Nudge para ativar o IntersectionObserver do Instagram se demorar > 2.5s
            if (Date.now() - waitStart > 2500 && !domIncreased) {
              await this.browserWindow.webContents.executeJavaScript(`
                (() => {
                  window.scrollBy(0, -450);
                  setTimeout(() => {
                    window.scrollTo(0, document.body.scrollHeight || document.documentElement.scrollHeight);
                    window.dispatchEvent(new Event('scroll'));
                  }, 300);
                })();
              `).catch(() => {});
            }
          }

          if (this.isCancelled || this.shouldStopScrolling) break;
        }
      }

      if (this.isCancelled) return null;

      const finalItems = Array.from(this.extractedReelsMap.values());
      const finalStats = calculateStats(finalItems, this.minMultiplier, this.minViews, this.mediaType);

      const mediaTypeLabel = this.mediaType === 'video' ? 'vídeos' : (this.mediaType === 'image' ? 'imagens' : 'mídias');
      this.onLog(
        `[Scraper @${this.username}] Concluído! Total: ${finalStats.total} ${mediaTypeLabel} únicos coletados | Média Realista: ${formatCount(finalStats.mean)} | Posts ≥ ${this.minMultiplier}x: ${finalStats.outliersCount}`
      );

      if (!this.showBrowser) {
        this.closeWindow();
      }

      return {
        username: this.username,
        stats: finalStats,
        items: finalStats.items,
        outliers: finalStats.outliers,
      };
    } catch (err) {
      this.closeWindow();
      throw err;
    }
  }

  /**
   * Extrai dados com separação estrita entre VISUALIZAÇÕES (Views) e CURTIDAS (Likes)
   * Suporta Vídeos (Reels) e Imagens (Fotos & Carrossel) via Relay Store e DOM
   */
  async extractCardsFromDOM() {
    if (!this.browserWindow || this.browserWindow.isDestroyed()) return [];

    const rawCards = await this.browserWindow.webContents.executeJavaScript(`
      (() => {
        // 1. Extração do Relay Store in-memory (para likes/views exatos do Instagram)
        const relayMap = {};
        try {
          const aFirst = document.querySelector('a[href*="/reel/"], a[href*="/p/"]');
          if (aFirst) {
            const key = Object.keys(aFirst).find(k => k.startsWith('__reactFiber'));
            let curr = aFirst[key];
            let relayEnv = null;
            while (curr && curr.return) {
              if (curr.memoizedProps?.environment) { relayEnv = curr.memoizedProps.environment; break; }
              if (curr.memoizedProps?.relay?.environment) { relayEnv = curr.memoizedProps.relay.environment; break; }
              if (curr.dependencies?.firstContext) {
                let ctx = curr.dependencies.firstContext;
                while (ctx) {
                  if (ctx.memoizedValue?.getStore || ctx.memoizedValue?.environment) {
                    relayEnv = ctx.memoizedValue.environment || ctx.memoizedValue;
                    break;
                  }
                  ctx = ctx.next;
                }
              }
              if (relayEnv) break;
              curr = curr.return;
            }
            if (relayEnv) {
              const source = relayEnv.getStore().getSource();
              const records = source.toJSON ? source.toJSON() : source._records;
              for (const id of Object.keys(records)) {
                if (id.includes('MediaDict') || id.startsWith('XDTMediaDict:')) {
                  const rec = records[id];
                  if (rec && rec.code) {
                    const isVideo = rec.media_type === 2 || rec.product_type === 'clips';
                    const isCarousel = rec.media_type === 8 || rec.product_type === 'carousel_container' || rec.product_type === 'feed_carousel';
                    relayMap[rec.code] = {
                      mediaType: isVideo ? 'video' : 'image',
                      isCarousel,
                      likes: rec.like_count || 0,
                      views: rec.play_count || rec.view_count || 0,
                      comments: rec.comment_count || 0,
                      displayUrl: rec.display_uri || null
                    };
                  }
                }
              }
            }
          }
        } catch (_) {}

        // 2. Extração dos cards do DOM
        const anchors = Array.from(document.querySelectorAll('a[href*="/reel/"], a[href*="/p/"]'));
        const results = [];

        for (const a of anchors) {
          const href = a.getAttribute('href') || '';
          const match = href.match(/\\/(reel|p)\\/([A-Za-z0-9_-]+)/);
          if (!match) continue;
          const shortcode = match[2];

          // Miniatura
          const img = a.querySelector('img');
          const thumb = img ? (img.getAttribute('src') || img.src || '') : '';
          const alt = img ? (img.getAttribute('alt') || '') : '';

          // Detecção de SVGs internos
          const svgs = Array.from(a.querySelectorAll('svg'));
          let hasVideoSvg = false;
          let hasCarouselSvg = false;

          for (const s of svgs) {
            const aria = ((s.getAttribute('aria-label') || '') + ' ' + (s.querySelector('title')?.innerText || '')).toLowerCase();
            if (aria.includes('reel') || aria.includes('video') || aria.includes('vídeo') || aria.includes('clip') || aria.includes('clipe') || aria.includes('play')) {
              hasVideoSvg = true;
            }
            if (
              aria.includes('carousel') ||
              aria.includes('carrossel') ||
              aria.includes('sidecar') ||
              aria.includes('várias') ||
              aria.includes('fotos') ||
              aria.includes('post com')
            ) {
              hasCarouselSvg = true;
            }
          }

          const relayInfo = relayMap[shortcode];
          const isCarousel = hasCarouselSvg || thumb.includes('CAROUSEL_ITEM') || Boolean(relayInfo?.isCarousel);

          // Detecção final de tipo de mídia (vídeo vs imagem)
          let mediaType = href.includes('/reel/') ? 'video' : 'image';

          if (isCarousel) {
            // Carrossel é tratado como imagem (com isCarousel: true)
            mediaType = 'image';
          } else if (hasVideoSvg || a.querySelector('div._aaj_') || (alt && alt.startsWith('Video by '))) {
            mediaType = 'video';
          } else if ((alt && alt.startsWith('Photo by ')) || thumb.includes('FEED.')) {
            mediaType = 'image';
          }

          // Se tiver dados do Relay, respeitar (exceto para carrossel, que é sempre imagem)
          if (!isCarousel && relayInfo && relayInfo.mediaType) {
            mediaType = relayInfo.mediaType;
          }

          let viewsText = '';
          let likesText = '';
          let commentsText = '';

          // ========================================================
          // 1. EXTRAÇÃO DE VIEWS (VISUALIZAÇÕES) - NUNCA PEGAR DE <ul>
          // ========================================================

          // Método A: Procurar na div._aaj_ (container nativo do Instagram para View Count)
          const aaj = a.querySelector('div._aaj_');
          if (aaj) {
            const aajSpans = Array.from(aaj.querySelectorAll('span.html-span, span'));
            for (const sp of aajSpans) {
              const txt = sp.innerText ? sp.innerText.trim() : '';
              if (/^[\\d.,]+\\s*(?:MIL|MI|[KMB])?$/i.test(txt)) {
                viewsText = txt;
                break;
              }
            }
            if (!viewsText) {
              const rawTxt = (aaj.innerText || '').trim();
              const matchCount = rawTxt.match(/([\\d.,]+\\s*(?:MIL|MI|[KMB])?)/i);
              if (matchCount) {
                viewsText = matchCount[1].trim();
              }
            }
          }

          // Método B: Procurar por SVG de View Count / Play
          if (!viewsText) {
            for (const svg of svgs) {
              const aria = (svg.getAttribute('aria-label') || '') + ' ' + (svg.querySelector('title')?.innerText || '');
              if (/view|play|visualiza/i.test(aria)) {
                const parent = svg.closest('.html-div, div')?.parentElement;
                if (parent) {
                  const spans = Array.from(parent.querySelectorAll('span.html-span, span'));
                  for (const sp of spans) {
                    const txt = sp.innerText ? sp.innerText.trim() : '';
                    if (/^[\\d.,]+\\s*(?:MIL|MI|[KMB])?$/i.test(txt)) {
                      viewsText = txt;
                      break;
                    }
                  }
                }
              }
              if (viewsText) break;
            }
          }

          // Método C: Procurar qualquer span de view que NÃO esteja dentro de <ul> (overlay de hover)
          if (!viewsText) {
            const nonUlSpans = Array.from(a.querySelectorAll('div._aajz span, div:not(ul):not(li) > span'));
            for (const sp of nonUlSpans) {
              if (sp.closest('ul')) continue; // IGNORAR <ul> (que contém likes e comments)
              const txt = sp.innerText ? sp.innerText.trim() : '';
              if (/^[\\d.,]+\\s*(?:MIL|MI|[KMB])?$/i.test(txt)) {
                viewsText = txt;
                break;
              }
            }
          }

          // ========================================================
          // 2. EXTRAÇÃO DE LIKES E COMENTÁRIOS (Overlay de Hover <ul>)
          // ========================================================
          const ul = a.querySelector('ul');
          if (ul) {
            const lis = Array.from(ul.querySelectorAll('li'));
            if (lis.length > 0) {
              likesText = lis[0].innerText ? lis[0].innerText.trim() : '';
            }
            if (lis.length > 1) {
              commentsText = lis[1].innerText ? lis[1].innerText.trim() : '';
            }
          }

          results.push({
            shortcode,
            href: (mediaType === 'video' ? 'https://www.instagram.com/reel/' : 'https://www.instagram.com/p/') + shortcode + '/',
            thumb: relayInfo?.displayUrl || thumb,
            highResUrl: relayInfo?.displayUrl || thumb,
            alt,
            mediaType,
            isCarousel: Boolean(isCarousel),
            viewsText: viewsText || (relayInfo?.views ? String(relayInfo.views) : '0'),
            likesText: likesText || (relayInfo?.likes ? String(relayInfo.likes) : ''),
            commentsText: commentsText || (relayInfo?.comments ? String(relayInfo.comments) : ''),
            relayLikes: relayInfo?.likes || 0,
            relayViews: relayInfo?.views || 0,
            relayComments: relayInfo?.comments || 0
          });
        }

        return results;
      })();
    `).catch((err) => {
      console.error('[Scraper executeJavaScript Error]:', err);
      return [];
    });

    return rawCards.map((c) => {
      const parsedViews = parseInstagramCount(c.viewsText);
      const parsedLikes = parseInstagramCount(c.likesText);
      const views = c.relayViews || parsedViews;
      const likes = c.relayLikes || parsedLikes;
      const metricValue = c.mediaType === 'image' ? (likes || views) : (views || likes);

      return {
        ...c,
        username: this.username,
        views,
        formattedViews: formatCount(views),
        likes,
        formattedLikes: formatCount(likes),
        metricValue,
        isCarousel: Boolean(c.isCarousel)
      };
    });
  }
}

module.exports = InstagramScraper;
