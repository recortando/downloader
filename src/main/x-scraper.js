const { BrowserWindow, session } = require('electron');
const { parseInstagramCount, normalizeXInput } = require('./utils');

class XScraper {
  constructor(options = {}) {
    this.rawInput = options.targetUrl || '';
    const usePopularSort = options.usePopularSort !== false;
    const normalized = normalizeXInput(this.rawInput, usePopularSort);

    this.username = options.username || normalized.username;
    this.targetUrl = options.resolvedUrl || normalized.targetUrl;
    this.isDirectStatus = Boolean(options.isDirectStatus || normalized.isDirectStatus);
    this.mediaType = options.mediaType || 'all'; // 'all', 'video', 'image'

    this.cookieManager = options.cookieManager;
    this.cookieString = options.cookieString || '';
    this.maxPosts = Number(options.maxPosts) || 0; // 0 = sem limite
    this.scrollWaitTimeout = Number(options.scrollWaitTimeout) || 6000;
    this.showBrowser = Boolean(options.showBrowser);

    this.onLog = options.onLog || (() => {});
    this.onProgress = options.onProgress || (() => {});

    this.browserWindow = null;
    this.isCancelled = false;
    this.shouldStopScrolling = false;
    this.extractedMap = new Map(); // tweetId -> item (preserva ordem do ?sort=popular)
    this.graphqlBuffer = []; // itens capturados via Network (GraphQL)
    this.pendingNetworkRequests = new Map();
  }

  cancel() {
    this.isCancelled = true;
    this.onLog(`[X Scraper @${this.username}] Operação cancelada pelo usuário.`, 'warn');
    this.closeWindow();
  }

  stopAndAnalyze() {
    this.shouldStopScrolling = true;
    this.onLog(`[X Scraper @${this.username}] Rolagem pausada. Preparando mídias coletadas...`, 'info');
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
    if (!this.targetUrl) {
      throw new Error('Perfil ou URL do X (Twitter) inválido.');
    }

    const ses = session.fromPartition('persist:x_session');
    const englishUserAgent =
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';
    ses.setUserAgent(englishUserAgent, 'en-US,en;q=0.9');

    ses.webRequest.onBeforeSendHeaders((details, callback) => {
      details.requestHeaders['Accept-Language'] = 'en-US,en;q=0.9';
      callback({ cancel: false, requestHeaders: details.requestHeaders });
    });

    if (this.cookieManager && this.cookieString) {
      await this.cookieManager.injectIntoSession(ses, this.cookieString);
    }

    this.browserWindow = new BrowserWindow({
      width: 1280,
      height: 900,
      show: false,
      skipTaskbar: !this.showBrowser,
      focusable: this.showBrowser,
      title: `X (Twitter) Scanner - @${this.username}`,
      webPreferences: {
        session: ses,
        nodeIntegration: false,
        contextIsolation: true,
        webSecurity: false,
        backgroundThrottling: false,
      },
    });

    if (this.showBrowser) {
      this.browserWindow.show();
    } else {
      // Manter a janela ativa para o Chromium rodar IntersectionObserver e scroll do X sem exibir ao usuário
      this.browserWindow.setOpacity(0);
      this.browserWindow.setIgnoreMouseEvents(true);
      this.browserWindow.showInactive();
    }

    this.browserWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    this.browserWindow.on('closed', () => {
      this.browserWindow = null;
    });

    this.setupNetworkInterceptor();

    try {
      this.onLog(`[X @${this.username}] Abrindo: ${this.targetUrl}`);
      await this.browserWindow.loadURL(this.targetUrl);

      // Aguardar carregamento inicial dos tweets ou detecção de login
      const loaded = await this.waitForTimelineLoad();
      if (!loaded || this.isCancelled || !this.browserWindow) {
        return { username: this.username, items: Array.from(this.extractedMap.values()) };
      }

      let scrollCycle = 0;
      let idleAtBottomCount = 0;
      const seenTweetIds = new Set();

      while (!this.isCancelled && !this.shouldStopScrolling && this.browserWindow) {
        scrollCycle++;
        const prevMediaSize = this.extractedMap.size;
        const prevSeenSize = seenTweetIds.size;

        const domBatch = await this.extractVisibleTweets();
        const networkBatch = this.graphqlBuffer.splice(0, this.graphqlBuffer.length);
        const batch = [...networkBatch, ...domBatch];

        for (const raw of batch) {
          seenTweetIds.add(raw.shortcode);
          if (!raw.mediaType) continue;
          if (this.mediaType === 'video' && raw.mediaType !== 'video') continue;
          if (this.mediaType === 'image' && raw.mediaType !== 'image') continue;

          if (!this.extractedMap.has(raw.shortcode)) {
            if (this.maxPosts > 0 && this.extractedMap.size >= this.maxPosts) {
              continue;
            }
            const likes = raw.likes !== undefined ? raw.likes : parseInstagramCount(raw.likesText);
            const retweets = raw.retweets !== undefined ? raw.retweets : parseInstagramCount(raw.retweetsText);
            const views = raw.views !== undefined ? raw.views : parseInstagramCount(raw.viewsText);

            this.extractedMap.set(raw.shortcode, {
              shortcode: raw.shortcode,
              tweetId: raw.shortcode,
              username: raw.author || this.username,
              profileTarget: this.username,
              postUrl: raw.postUrl,
              mediaType: raw.mediaType,
              thumbnail: raw.thumbnail,
              imageUrls: raw.imageUrls || [],
              videoUrl: raw.videoUrl || '',
              text: raw.text || '',
              likes,
              retweets,
              views,
              rank: this.extractedMap.size + 1,
            });
          } else if (raw.fromNetwork) {
            // Atualizar item já capturado pelo DOM com dados mais precisos do GraphQL (ex: videoUrl direto)
            const existing = this.extractedMap.get(raw.shortcode);
            if (raw.videoUrl && !existing.videoUrl) existing.videoUrl = raw.videoUrl;
            if (raw.mediaType === 'video' && existing.mediaType !== 'video') existing.mediaType = 'video';
            if (raw.thumbnail && !existing.thumbnail) existing.thumbnail = raw.thumbnail;
            if (raw.imageUrls && raw.imageUrls.length > (existing.imageUrls || []).length) {
              existing.imageUrls = raw.imageUrls;
            }
            if (raw.views > (existing.views || 0)) existing.views = raw.views;
            if (raw.likes > (existing.likes || 0)) existing.likes = raw.likes;
            if (raw.retweets > (existing.retweets || 0)) existing.retweets = raw.retweets;
            this.extractedMap.set(raw.shortcode, existing);
          }
        }

        const currentItems = Array.from(this.extractedMap.values());
        const currentSize = currentItems.length;
        const videosCount = currentItems.filter((i) => i.mediaType === 'video').length;
        const imagesCount = currentItems.filter((i) => i.mediaType === 'image').length;

        this.onProgress({
          username: this.username,
          cycle: scrollCycle,
          totalFound: currentSize,
          videosCount,
          imagesCount,
        });

        if (this.isDirectStatus && currentSize > 0) {
          this.onLog(`[X @${this.username}] Post direto extraído com sucesso.`);
          break;
        }

        if (this.maxPosts > 0 && currentSize >= this.maxPosts) {
          this.onLog(`[X @${this.username}] Limite de ${this.maxPosts} posts atingido.`);
          break;
        }

        if (currentSize > prevMediaSize) {
          this.onLog(
            `[X @${this.username}] Ciclo ${scrollCycle}: ${currentSize} mídias (${videosCount} vídeos, ${imagesCount} imagens)...`
          );
        }

        // Rolar a página em incrementos para não pular itens da lista virtualizada do X
        const scrollState = await this.browserWindow.webContents
          .executeJavaScript(`
            (() => {
              const beforeY = window.scrollY;
              const step = Math.max(window.innerHeight * 0.75, 700);
              window.scrollBy(0, step);
              window.dispatchEvent(new Event('scroll'));
              const afterY = window.scrollY;
              const scrollHeight = document.documentElement.scrollHeight || document.body.scrollHeight;
              const atBottom = (afterY + window.innerHeight) >= (scrollHeight - 250);
              const moved = Math.abs(afterY - beforeY) > 10;
              return { afterY, scrollHeight, atBottom, moved };
            })();
          `)
          .catch(() => ({ atBottom: true, moved: false, scrollHeight: 0 }));

        if (seenTweetIds.size > prevSeenSize || (!scrollState.atBottom && scrollState.moved)) {
          idleAtBottomCount = 0;
          await this.sleep(800);
          continue;
        }

        // Bateu no fim do scroll ou nenhum novo tweet apareceu: aguardar carregamento do X
        const waitStart = Date.now();
        let loadedMore = false;
        let nudged = false;
        const heightBeforeWait = scrollState.scrollHeight;

        while (Date.now() - waitStart < this.scrollWaitTimeout) {
          if (this.isCancelled || this.shouldStopScrolling || !this.browserWindow) break;
          await this.sleep(600);

          const check = await this.browserWindow.webContents
            .executeJavaScript(`
              (() => {
                const scrollHeight = document.documentElement.scrollHeight || document.body.scrollHeight;
                const articles = Array.from(document.querySelectorAll('article[data-testid="tweet"], article[role="article"]'));
                const ids = [];
                for (const art of articles) {
                  const a = art.querySelector('a[href*="/status/"]');
                  const m = a ? (a.getAttribute('href') || '').match(/(?:^|\\/)([A-Za-z0-9_]+)\\/status\\/(\\d+)/) : null;
                  if (m) ids.push(m[2]);
                }
                return { scrollHeight, ids };
              })();
            `)
            .catch(() => ({ scrollHeight: heightBeforeWait, ids: [] }));

          const hasUnseenId = check.ids.some((id) => !seenTweetIds.has(id));
          if (hasUnseenId || check.scrollHeight > heightBeforeWait + 100) {
            loadedMore = true;
            break;
          }

          // Nudge no meio da espera para destravar o loader infinito do X
          if (!nudged && Date.now() - waitStart > 2200) {
            nudged = true;
            await this.browserWindow.webContents
              .executeJavaScript(`
                (() => {
                  window.scrollBy(0, -450);
                  setTimeout(() => {
                    window.scrollTo(0, document.documentElement.scrollHeight || document.body.scrollHeight);
                    window.dispatchEvent(new Event('scroll'));
                  }, 300);
                })();
              `)
              .catch(() => {});
          }
        }

        if (loadedMore) {
          idleAtBottomCount = 0;
        } else {
          idleAtBottomCount++;
          this.onLog(
            `[X @${this.username}] Aguardando mais posts no fim do scroll (${idleAtBottomCount}/3)...`
          );
          if (idleAtBottomCount >= 3) {
            this.onLog(
              `[X @${this.username}] Fim da timeline atingido (${currentSize} mídias coletadas).`
            );
            break;
          }
        }
      }

      const items = Array.from(this.extractedMap.values());
      this.onLog(`[X @${this.username}] Coleta finalizada: ${items.length} posts com mídia.`, 'success');
      return { username: this.username, items };
    } catch (err) {
      if (!this.isCancelled) {
        this.onLog(`[X @${this.username}] Erro durante varredura: ${err.message}`, 'error');
      }
      return { username: this.username, items: Array.from(this.extractedMap.values()) };
    } finally {
      this.closeWindow();
    }
  }

  async waitForTimelineLoad() {
    const maxWait = 20000;
    const interval = 700;
    let elapsed = 0;

    while (elapsed < maxWait && !this.isCancelled && !this.shouldStopScrolling && this.browserWindow) {
      try {
        const state = await this.browserWindow.webContents.executeJavaScript(`
          (() => {
            const url = window.location.href;
            const tweets = document.querySelectorAll('article[data-testid="tweet"], article[role="article"]').length;
            const loginRedirect = url.includes('/i/flow/login') || /x\\.com\\/login/i.test(url) || /twitter\\.com\\/login/i.test(url);
            const bodyText = document.body ? document.body.innerText : '';
            const emptyState =
              bodyText.includes('This account doesn’t exist') ||
              bodyText.includes("This account doesn't exist") ||
              bodyText.includes('Account suspended') ||
              bodyText.includes("hasn't posted");
            return { url, tweets, loginRedirect, emptyState };
          })()
        `);

        if (state.tweets > 0) {
          await this.sleep(800);
          return true;
        }

        if (state.emptyState) {
          this.onLog(`[X @${this.username}] Perfil não encontrado, suspenso ou sem posts.`, 'warn');
          return false;
        }

        if (state.loginRedirect && elapsed > 3500) {
          this.onLog(
            `[X @${this.username}] O X redirecionou para login (${state.url}). Configure o cookie (auth_token) na aba do X!`,
            'warn'
          );
          return false;
        }

        // Dar pequenos scrolls enquanto aguarda para forçar a renderização abaixo do cabeçalho do perfil
        if (elapsed > 2000 && elapsed % 2800 < interval) {
          await this.browserWindow.webContents
            .executeJavaScript(`window.scrollBy(0, 450); window.dispatchEvent(new Event('scroll'));`)
            .catch(() => {});
        }
      } catch (_) {}

      await this.sleep(interval);
      elapsed += interval;
    }

    this.onLog(`[X @${this.username}] Aguardando timeline: iniciando rolagem mesmo assim...`, 'warn');
    return true;
  }

  async extractVisibleTweets() {
    if (!this.browserWindow || this.browserWindow.isDestroyed()) return [];

    const mediaTypeFilter = this.mediaType;

    try {
      const results = await this.browserWindow.webContents.executeJavaScript(`
        (() => {
          const filter = ${JSON.stringify(mediaTypeFilter)};
          const articles = Array.from(document.querySelectorAll('article[data-testid="tweet"], article[role="article"]'));
          const extracted = [];

          for (const article of articles) {
            try {
              // Ignorar anúncios / promovidos
              if (article.querySelector('[data-testid="placementTracking"]')) continue;

              // Encontrar link de status do tweet (preferencialmente o que envolve <time>)
              let statusLink = null;
              const timeEl = article.querySelector('time');
              if (timeEl && timeEl.closest('a[href*="/status/"]')) {
                statusLink = timeEl.closest('a[href*="/status/"]');
              } else {
                statusLink = article.querySelector('a[href*="/status/"]');
              }

              if (!statusLink) continue;
              const href = statusLink.getAttribute('href') || '';
              const match = href.match(/(?:^|\\/)([A-Za-z0-9_]+)\\/status\\/(\\d+)/);
              if (!match) continue;

              const author = match[1];
              const tweetId = match[2];
              const postUrl = 'https://x.com/' + author + '/status/' + tweetId;

              // Detectar mídia (vídeo ou imagens)
              const videoPlayer = article.querySelector(
                '[data-testid="videoPlayer"], [data-testid="videoComponent"], [data-testid="playButton"], [aria-label*="Embedded video" i], [aria-label*="Play" i], video[poster], [poster*="video_thumb"]'
              );
              const videoEl = article.querySelector('video');
              const videoThumbImg = article.querySelector(
                'img[src*="ext_tw_video_thumb"], img[src*="amplify_video_thumb"], img[src*="tweet_video_thumb"]'
              );
              const photoNodes = Array.from(
                article.querySelectorAll('[data-testid="tweetPhoto"] img, a[href*="/photo/"] img, img[src*="pbs.twimg.com/media/"]')
              );

              let mediaType = null;
              let thumbnail = '';
              let imageUrls = [];

              if (videoPlayer || videoEl || videoThumbImg) {
                mediaType = 'video';
                const posterAttr = videoEl ? (videoEl.getAttribute('poster') || videoEl.poster || '') : '';
                if (posterAttr) {
                  thumbnail = posterAttr;
                } else if (videoThumbImg) {
                  thumbnail = videoThumbImg.getAttribute('src') || videoThumbImg.src || '';
                } else if (videoPlayer) {
                  const thumbImg = videoPlayer.querySelector('img[src*="pbs.twimg.com"]');
                  if (thumbImg) thumbnail = thumbImg.getAttribute('src') || thumbImg.src || '';
                }
              } else if (photoNodes.length > 0) {
                const seenSrc = new Set();
                const validImgs = [];
                for (const img of photoNodes) {
                  const src = img.getAttribute('src') || img.src || '';
                  if (!src || src.includes('profile_images') || src.includes('emoji') || seenSrc.has(src)) continue;
                  seenSrc.add(src);
                  validImgs.push(src);
                }

                if (validImgs.length > 0) {
                  mediaType = 'image';
                  thumbnail = validImgs[0];
                  imageUrls = validImgs.map((src) => {
                    if (src.includes('name=')) {
                      return src.replace(/name=[^&]+/, 'name=orig');
                    }
                    return src.includes('?') ? src + '&name=orig' : src + '?name=orig';
                  });
                }
              }

              if (!mediaType) continue;
              if (filter === 'video' && mediaType !== 'video') continue;
              if (filter === 'image' && mediaType !== 'image') continue;

              const textEl = article.querySelector('[data-testid="tweetText"]');
              const text = textEl ? textEl.innerText.trim().slice(0, 180) : '';

              const likeEl = article.querySelector('[data-testid="like"], [data-testid="unlike"]');
              const rtEl = article.querySelector('[data-testid="retweet"], [data-testid="unretweet"]');
              const viewsEl = article.querySelector('a[href$="/analytics"]');

              const likesText = likeEl ? (likeEl.innerText || '').trim() : '0';
              const retweetsText = rtEl ? (rtEl.innerText || '').trim() : '0';
              const viewsText = viewsEl ? (viewsEl.innerText || '').trim() : '0';

              extracted.push({
                shortcode: tweetId,
                author,
                postUrl,
                mediaType,
                thumbnail,
                imageUrls,
                text,
                likesText,
                retweetsText,
                viewsText,
              });
            } catch (_) {}
          }

          return extracted;
        })()
      `);

      return Array.isArray(results) ? results : [];
    } catch (_) {
      return [];
    }
  }

  setupNetworkInterceptor() {
    if (!this.browserWindow || this.browserWindow.isDestroyed()) return;
    const dbg = this.browserWindow.webContents.debugger;
    try {
      dbg.attach('1.3');
      dbg.sendCommand('Network.enable');

      dbg.on('message', async (event, method, params) => {
        if (this.isCancelled || !this.browserWindow || this.browserWindow.isDestroyed()) return;

        if (method === 'Network.responseReceived') {
          const url = params?.response?.url || '';
          if (url.includes('/graphql/')) {
            this.pendingNetworkRequests.set(params.requestId, url);
          }
        } else if (method === 'Network.loadingFinished') {
          const reqId = params?.requestId;
          if (!reqId || !this.pendingNetworkRequests.has(reqId)) return;
          const reqUrl = this.pendingNetworkRequests.get(reqId);
          this.pendingNetworkRequests.delete(reqId);

          try {
            const body = await dbg.sendCommand('Network.getResponseBody', { requestId: reqId });
            const rawStr = body.base64Encoded
              ? Buffer.from(body.body, 'base64').toString('utf8')
              : body.body;
            const json = JSON.parse(rawStr);
            const beforeLen = this.graphqlBuffer.length;
            this.parseGraphqlPayload(json);
            const added = this.graphqlBuffer.length - beforeLen;
            if (added > 0) {
              const addedSlice = this.graphqlBuffer.slice(beforeLen);
              const vids = addedSlice.filter((i) => i.mediaType === 'video').length;
              const imgs = addedSlice.filter((i) => i.mediaType === 'image').length;
              const opMatch = reqUrl.match(/\/graphql\/[^/]+\/([^/?]+)/);
              const opName = opMatch ? opMatch[1] : 'GraphQL';
              this.onLog(`[X Network] ${opName}: +${added} mídias (${vids} vídeos, ${imgs} imagens)`);
            }
          } catch (_) {}
        }
      });
    } catch (err) {
      this.onLog(`[X @${this.username}] Aviso: interceptador de rede indisponível (${err.message}).`, 'warn');
    }
  }

  parseGraphqlPayload(node) {
    if (!node || typeof node !== 'object') return;

    // Desembrulhar TweetWithVisibilityResults
    const tweetObj = node.tweet && node.tweet.legacy ? node.tweet : node;

    if (tweetObj.rest_id && tweetObj.legacy) {
      const legacy = tweetObj.legacy;
      const rtResult = legacy.retweeted_status_result?.result;
      const rtTweet = rtResult?.tweet && rtResult.tweet.legacy ? rtResult.tweet : rtResult;
      const mediaList =
        legacy.extended_entities?.media ||
        legacy.entities?.media ||
        rtTweet?.legacy?.extended_entities?.media ||
        rtTweet?.legacy?.entities?.media ||
        [];

      if (mediaList.length > 0) {
        try {
          const tweetId = String(tweetObj.rest_id);
          const userRes = tweetObj.core?.user_results?.result;
          const author =
            userRes?.legacy?.screen_name ||
            userRes?.core?.screen_name ||
            this.username;
          const postUrl = `https://x.com/${author}/status/${tweetId}`;

          const videoMedia = mediaList.find(
            (m) => m.type === 'video' || m.type === 'animated_gif'
          );

          if (videoMedia) {
            const variants = (videoMedia.video_info?.variants || [])
              .filter((v) => v.content_type === 'video/mp4' && v.url)
              .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));

            this.graphqlBuffer.push({
              fromNetwork: true,
              shortcode: tweetId,
              author,
              postUrl,
              mediaType: 'video',
              thumbnail: videoMedia.media_url_https || '',
              imageUrls: [],
              videoUrl: variants.length > 0 ? variants[0].url : '',
              text: (legacy.full_text || '').slice(0, 180),
              likes: Number(legacy.favorite_count) || 0,
              retweets: Number(legacy.retweet_count) || 0,
              views: Number(tweetObj.views?.count) || 0,
            });
          } else {
            const photoUrls = mediaList
              .filter((m) => m.type === 'photo' && m.media_url_https)
              .map((m) => {
                const u = m.media_url_https;
                return u.includes('?') ? `${u}&name=orig` : `${u}?name=orig`;
              });

            if (photoUrls.length > 0) {
              this.graphqlBuffer.push({
                fromNetwork: true,
                shortcode: tweetId,
                author,
                postUrl,
                mediaType: 'image',
                thumbnail: mediaList[0].media_url_https || photoUrls[0],
                imageUrls: photoUrls,
                videoUrl: '',
                text: (legacy.full_text || '').slice(0, 180),
                likes: Number(legacy.favorite_count) || 0,
                retweets: Number(legacy.retweet_count) || 0,
                views: Number(tweetObj.views?.count) || 0,
              });
            }
          }
        } catch (_) {}
      }
      return;
    }

    if (Array.isArray(node)) {
      for (const item of node) {
        this.parseGraphqlPayload(item);
      }
    } else {
      for (const key of Object.keys(node)) {
        if (key === 'user_results') continue;
        this.parseGraphqlPayload(node[key]);
      }
    }
  }
}

module.exports = XScraper;
