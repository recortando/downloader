const fs = require('fs');
const path = require('path');
const axios = require('axios');
const { spawn } = require('child_process');
const { BrowserWindow, session } = require('electron');
const { formatBytes, formatCount } = require('./utils');

class InstagramDownloader {
  constructor(options = {}) {
    this.baseDir = options.baseDir || path.join(process.env.HOME || process.env.USERPROFILE, 'Downloads', 'InstagramOutliers');
    this.cookieManager = options.cookieManager;
    this.cookieString = options.cookieString || '';
    this.concurrency = Math.min(Math.max(Number(options.concurrency) || 2, 1), 6);

    this.onLog = options.onLog || (() => {});
    this.onItemStart = options.onItemStart || (() => {});
    this.onItemProgress = options.onItemProgress || (() => {});
    this.onItemComplete = options.onItemComplete || (() => {});
    this.onOverallProgress = options.onOverallProgress || (() => {});

    this.isCancelled = false;
    this.activeWorkers = new Set();
  }

  cancel() {
    this.isCancelled = true;
    this.onLog('[Downloader] Cancelamento solicitado.', 'warn');
    for (const worker of this.activeWorkers) {
      try {
        if (typeof worker.cancel === 'function') worker.cancel();
      } catch (_) {}
    }
    this.activeWorkers.clear();
  }

  async sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * Limpa caracteres de escape comuns em URLs extraídas do HTML / JSON
   */
  cleanUrl(rawUrl) {
    if (!rawUrl) return null;
    return rawUrl
      .replace(/\\u0026/g, '&')
      .replace(/\\u0025/g, '%')
      .replace(/\\\//g, '/')
      .replace(/\\/g, '')
      .trim();
  }

  /**
   * Baixa um único item avulso (usado no botão "Baixar Este Vídeo/Imagem" do card)
   */
  async downloadSingleItem(item, customBaseDir = null) {
    const base = customBaseDir || this.baseDir;
    const user = item.username || 'instagram';
    const subFolder = path.join(base, `${user}_outliers`);

    if (!fs.existsSync(subFolder)) {
      fs.mkdirSync(subFolder, { recursive: true });
    }

    const isImage = item.mediaType === 'image';
    const safeRatio = String(item.ratio || '0').replace('.', '-');
    const metricVal = isImage ? (item.likes || item.metricValue || 0) : (item.views || item.metricValue || 0);
    const safeMetric = formatCount(metricVal).replace('.', '-');
    const ext = isImage ? 'jpg' : 'mp4';
    const filename = `${safeMetric}_${safeRatio}x_${item.shortcode}.${ext}`;
    const destPath = path.join(subFolder, filename);

    const mediaLabel = isImage ? 'imagem' : 'vídeo';
    this.onLog(`[Downloader] Download individual de ${mediaLabel} iniciado para @${user}: ${filename}`);

    if (fs.existsSync(destPath) && fs.statSync(destPath).size > 5000) {
      this.onLog(`[Downloader] Arquivo já existe no disco: ${filename}`, 'info');
      return { success: true, alreadyExists: true, destPath, filename };
    }

    try {
      const success = isImage
        ? await this.downloadSingleImage(item, destPath)
        : await this.downloadSingleReel(item, destPath);

      if (success) {
        this.onLog(`[Downloader] ${isImage ? 'Imagem salva' : 'Vídeo salvo'} com sucesso: ${filename}`, 'success');
        return { success: true, destPath, filename };
      } else {
        this.onLog(`[Downloader] Falha ao extrair mídia de ${item.shortcode}`, 'error');
        return { success: false, error: 'Falha na extração de mídia', filename };
      }
    } catch (err) {
      this.onLog(`[Downloader] Erro em ${item.shortcode}: ${err.message}`, 'error');
      return { success: false, error: err.message, filename };
    }
  }

  /**
   * Baixa a lista de itens com controle de concorrência
   */
  async downloadBatch(items, defaultUsername = 'instagram') {
    if (!items || items.length === 0) {
      this.onLog('[Downloader] Nenhum item selecionado para download.', 'warn');
      return { total: 0, downloaded: 0, skipped: 0, errors: 0 };
    }

    this.onLog(`[Downloader] Iniciando lote de download de ${items.length} mídias fora da curva...`);

    let completedCount = 0;
    let successCount = 0;
    let skippedCount = 0;
    let errorCount = 0;
    const total = items.length;

    const queue = [...items];

    const worker = async (workerId) => {
      while (queue.length > 0 && !this.isCancelled) {
        const item = queue.shift();
        if (!item) break;

        const isImage = item.mediaType === 'image';
        const user = item.username || defaultUsername;
        const subFolder = path.join(this.baseDir, `${user}_outliers`);
        if (!fs.existsSync(subFolder)) {
          fs.mkdirSync(subFolder, { recursive: true });
        }

        const safeRatio = String(item.ratio || '0').replace('.', '-');
        const metricVal = isImage ? (item.likes || item.metricValue || 0) : (item.views || item.metricValue || 0);
        const safeMetric = formatCount(metricVal).replace('.', '-');
        const ext = isImage ? 'jpg' : 'mp4';
        const filename = `${safeMetric}_${safeRatio}x_${item.shortcode}.${ext}`;
        const destPath = path.join(subFolder, filename);

        this.onItemStart(item, filename, subFolder, completedCount + 1, total);

        if (fs.existsSync(destPath) && fs.statSync(destPath).size > 5000) {
          this.onLog(`[Downloader] [${completedCount + 1}/${total}] Arquivo já existe: ${filename} (pulando)`);
          skippedCount++;
          completedCount++;
          this.onItemComplete(item, destPath, true, null);
          this.onOverallProgress({
            completed: completedCount,
            total,
            percent: Math.round((completedCount / total) * 100),
          });
          continue;
        }

        try {
          const metricText = isImage
            ? `${item.likesText || formatCount(item.likes)} curtidas`
            : `${item.viewsText || formatCount(item.views)} views`;

          this.onLog(`[Downloader] [${completedCount + 1}/${total}] Baixando @${user} - ${item.shortcode} (${metricText}, ${item.ratio}x)...`);
          const success = isImage
            ? await this.downloadSingleImage(item, destPath)
            : await this.downloadSingleReel(item, destPath);

          if (success) {
            successCount++;
            this.onLog(`[Downloader] [${completedCount + 1}/${total}] Salvo com sucesso: ${filename}`);
            this.onItemComplete(item, destPath, true, null);
          } else {
            errorCount++;
            this.onLog(`[Downloader] [${completedCount + 1}/${total}] Falha ao baixar ${item.shortcode}`, 'error');
            this.onItemComplete(item, destPath, false, 'Falha na extração de mídia');
          }
        } catch (err) {
          errorCount++;
          this.onLog(`[Downloader] [${completedCount + 1}/${total}] Erro em ${item.shortcode}: ${err.message}`, 'error');
          this.onItemComplete(item, destPath, false, err.message);
        }

        completedCount++;
        this.onOverallProgress({
          completed: completedCount,
          total,
          percent: Math.round((completedCount / total) * 100),
        });

        if (queue.length > 0 && !this.isCancelled) {
          await this.sleep(1000);
        }
      }
    };

    const workers = [];
    const actualConcurrency = Math.min(this.concurrency, items.length);
    for (let i = 0; i < actualConcurrency; i++) {
      workers.push(worker(i + 1));
    }

    await Promise.all(workers);

    const summary = {
      total,
      downloaded: successCount,
      skipped: skippedCount,
      errors: errorCount,
      outputDir: this.baseDir,
    };

    this.onLog(`[Downloader] Fim dos downloads. Concluídos: ${successCount} | Pulados: ${skippedCount} | Erros: ${errorCount}`);
    return summary;
  }

  /**
   * Baixa uma imagem individual (alta resolução)
   */
  async downloadSingleImage(item, destPath) {
    if (this.isCancelled) return false;

    // 1. Download direto se tivermos highResUrl ou thumb
    const directUrl = item.highResUrl || item.thumb;
    if (directUrl && directUrl.startsWith('http')) {
      try {
        const ok = await this.streamDownload(directUrl, destPath, item);
        if (ok && fs.existsSync(destPath) && fs.statSync(destPath).size > 5000) {
          return true;
        }
      } catch (e) {
        this.onLog(`[Downloader] Download direto da imagem falhou (${e.message}). Tentando extração avançada...`, 'warn');
      }
    }

    if (this.isCancelled) return false;

    // 2. Extração multi-estratégia in-page
    try {
      this.onLog(`[Downloader] Buscando imagem em alta resolução para ${item.shortcode}...`);
      const imgUrl = await this.extractImageUrlMultiStrategy(item.shortcode);
      if (imgUrl && !this.isCancelled) {
        const ok = await this.streamDownload(imgUrl, destPath, item);
        if (ok && fs.existsSync(destPath) && fs.statSync(destPath).size > 5000) {
          return true;
        }
      }
    } catch (e) {
      this.onLog(`[Downloader] Extração da imagem falhou para ${item.shortcode}: ${e.message}`, 'warn');
    }

    if (this.isCancelled) return false;

    // 3. Fallback via yt-dlp
    try {
      this.onLog(`[Downloader] Tentando fallback com yt-dlp para foto ${item.shortcode}...`);
      const ytdlpOk = await this.downloadViaYtDlp(item.shortcode, destPath);
      if (ytdlpOk && fs.existsSync(destPath) && fs.statSync(destPath).size > 5000) {
        return true;
      }
    } catch (_) {}

    return false;
  }

  /**
   * Extração de Imagem Multi-Estratégia (meta og:image, scripts Relay, article img)
   */
  async extractImageUrlMultiStrategy(shortcode) {
    return new Promise(async (resolve) => {
      const ses = session.fromPartition('persist:instagram_session');
      let win = null;

      if (this.cookieManager) {
        await this.cookieManager.injectIntoSession(ses, this.cookieString);
      }
      ses.setUserAgent(
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
        'en-US,en;q=0.9'
      );

      const timeout = setTimeout(() => {
        cleanup();
        resolve(null);
      }, 12000);

      const cleanup = () => {
        clearTimeout(timeout);
        if (win && !win.isDestroyed()) {
          try { win.destroy(); } catch (_) {}
        }
      };

      try {
        win = new BrowserWindow({
          show: false,
          width: 1280,
          height: 800,
          webPreferences: {
            session: ses,
            nodeIntegration: false,
            contextIsolation: true,
            webSecurity: false,
          },
        });

        win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

        await win.loadURL(`https://www.instagram.com/p/${shortcode}/`, {
          waitUntil: 'domready',
        });

        for (let attempt = 0; attempt < 5; attempt++) {
          if (this.isCancelled) break;
          await this.sleep(600);

          const foundUrl = await win.webContents.executeJavaScript(`
            (() => {
              // 1. Meta og:image
              const og = document.querySelector('meta[property="og:image"]');
              if (og && og.content && og.content.startsWith('http')) return og.content;

              // 2. Script Relay / JSON
              const scripts = Array.from(document.querySelectorAll('script'));
              for (const s of scripts) {
                const txt = s.innerText || '';
                if (txt.includes('display_url') || txt.includes('image_versions2')) {
                  const m = txt.match(/"display_url"\\s*:\\s*"([^"]+)"/);
                  if (m && m[1]) return m[1];
                  const m2 = txt.match(/"display_uri"\\s*:\\s*"([^"]+)"/);
                  if (m2 && m2[1]) return m2[1];
                }
              }

              // 3. Img em article ou main
              const img = document.querySelector('article img[srcset], main img[srcset], article img, main img');
              if (img) {
                const ss = img.getAttribute('srcset');
                if (ss) {
                  const parts = ss.split(',').map(p => p.trim());
                  const last = parts[parts.length - 1];
                  const match = last.match(/(https?:\\/\\/[^\\s]+)/);
                  if (match) return match[1];
                }
                if (img.src && img.src.startsWith('http')) return img.src;
              }

              return null;
            })();
          `).catch(() => null);

          if (foundUrl) {
            cleanup();
            return resolve(this.cleanUrl(foundUrl));
          }
        }

        cleanup();
        resolve(null);
      } catch (err) {
        cleanup();
        resolve(null);
      }
    });
  }

  /**
   * Baixa um único Reel utilizando pipeline multi-estratégia (GraphQL nativo + script cache + stream network + yt-dlp)
   */
  async downloadSingleReel(item, destPath) {
    if (this.isCancelled) return false;

    // 1. Extração de URL de vídeo com múltiplas estratégias (suporta vídeos privados e públicos)
    try {
      const videoUrl = await this.extractVideoUrlMultiStrategy(item.shortcode);
      if (videoUrl && !this.isCancelled) {
        this.onLog(`[Downloader] Stream de vídeo obtido para ${item.shortcode}. Iniciando download...`);
        const ok = await this.streamDownload(videoUrl, destPath, item);
        if (ok) return true;
      }
    } catch (e) {
      this.onLog(`[Downloader] Extração direta falhou (${e.message}). Tentando método alternativo...`, 'warn');
    }

    if (this.isCancelled) return false;

    // 2. Fallback via yt-dlp utilizando o arquivo de cookies Netscape da sessão
    try {
      this.onLog(`[Downloader] Tentando fallback com yt-dlp para ${item.shortcode}...`);
      const ytdlpOk = await this.downloadViaYtDlp(item.shortcode, destPath);
      if (ytdlpOk) return true;
    } catch (e) {
      this.onLog(`[Downloader] yt-dlp falhou para ${item.shortcode}: ${e.message}`, 'error');
    }

    return false;
  }

  /**
   * Extração de Vídeo Multi-Estratégia:
   * 1. Varredura dos blocos de dados pré-carregados (Relay/xdt_api/video_versions) dentro da página
   * 2. Consulta GraphQL oficial do Instagram (doc_id: 24368985919464652)
   * 3. Interceptação de respostas de rede (.mp4 de alta resolução do fbcdn / cdninstagram)
   * 4. Tags DOM (<video> e <meta og:video>)
   */
  async extractVideoUrlMultiStrategy(shortcode) {
    return new Promise(async (resolve) => {
      const ses = session.fromPartition('persist:instagram_session');
      let capturedNetworkUrl = null;
      let win = null;

      // Injetar cookies e configurar User-Agent da sessão
      if (this.cookieManager) {
        await this.cookieManager.injectIntoSession(ses, this.cookieString);
      }
      ses.setUserAgent(
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
        'en-US,en;q=0.9'
      );

      // Interceptar respostas de rede para capturar URLs de streams reais (> 100KB)
      const listener = (details) => {
        const ctHeader = (details.responseHeaders && (details.responseHeaders['content-type'] || details.responseHeaders['Content-Type'])) || [];
        const ct = ctHeader.join(' ').toLowerCase();
        const lenHeader = (details.responseHeaders && (details.responseHeaders['content-length'] || details.responseHeaders['Content-Length'])) || ['0'];
        const len = parseInt(lenHeader[0] || '0', 10);

        const isVideo = ct.includes('video') || details.url.includes('.mp4');
        const isFromCDN = details.url.includes('cdninstagram.com') || details.url.includes('fbcdn.net');

        // Capturar streams maiores que 100KB para ignorar pacotes de inicialização DASH de 56 bytes
        if (isVideo && isFromCDN && len > 100000 && !capturedNetworkUrl) {
          capturedNetworkUrl = details.url;
        }
      };

      ses.webRequest.onResponseStarted(listener);

      const timeout = setTimeout(() => {
        cleanup();
        resolve(capturedNetworkUrl);
      }, 16000);

      const cleanup = () => {
        clearTimeout(timeout);
        try {
          ses.webRequest.removeListener('onResponseStarted', listener);
        } catch (_) {}
        if (win && !win.isDestroyed()) {
          try { win.destroy(); } catch (_) {}
        }
      };

      try {
        win = new BrowserWindow({
          show: false,
          width: 1280,
          height: 800,
          webPreferences: {
            session: ses,
            nodeIntegration: false,
            contextIsolation: true,
            webSecurity: false,
            autoplayPolicy: 'no-user-gesture-required',
          },
        });

        win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

        await win.loadURL(`https://www.instagram.com/reel/${shortcode}/`, {
          waitUntil: 'domready',
        });

        // Loop de busca por até 4 segundos para os scripts terminarem de montar
        for (let attempt = 0; attempt < 6; attempt++) {
          if (this.isCancelled) break;
          await this.sleep(700);

          // ESTRATÉGIA 1: Extrair video_versions do cache do Relay/ScheduledServerJS dos <script> tags
          const scriptVideoUrl = await win.webContents.executeJavaScript(`
            (() => {
              const scripts = Array.from(document.querySelectorAll('script'));
              for (const s of scripts) {
                const content = s.innerText || '';
                if (content.includes('video_versions') || content.includes('xdt_api__v1__media__shortcode__web_info') || content.includes('xdt_shortcode_media')) {
                  // Regex para capturar a primeira e maior resolução dentro de video_versions
                  const match = content.match(/"video_versions"\\s*:\\s*\\[\\s*\\{[^}]*?"url"\\s*:\\s*"([^"]+)"/);
                  if (match && match[1]) {
                    return match[1];
                  }
                  // Fallback para video_url direto
                  const matchDirect = content.match(/"video_url"\\s*:\\s*"([^"]+)"/);
                  if (matchDirect && matchDirect[1]) {
                    return matchDirect[1];
                  }
                }
              }
              return null;
            })();
          `).catch(() => null);

          if (scriptVideoUrl) {
            cleanup();
            return resolve(this.cleanUrl(scriptVideoUrl));
          }

          // ESTRATÉGIA 2: Tag <video> direta (se não for blob:) ou <meta property="og:video">
          const domUrl = await win.webContents.executeJavaScript(`
            (() => {
              const video = document.querySelector('video');
              if (video && video.src && video.src.startsWith('http')) return video.src;
              const og = document.querySelector('meta[property="og:video"]');
              if (og && og.content && og.content.startsWith('http')) return og.content;
              return null;
            })();
          `).catch(() => null);

          if (domUrl) {
            cleanup();
            return resolve(this.cleanUrl(domUrl));
          }

          // Se já capturamos um stream grande pelo listener de rede
          if (capturedNetworkUrl) {
            cleanup();
            return resolve(this.cleanUrl(capturedNetworkUrl));
          }
        }

        // ESTRATÉGIA 3: Consulta GraphQL nativa in-page com as credenciais da sessão (doc_id 24368985919464652)
        const graphqlUrl = await win.webContents.executeJavaScript(`
          (async () => {
            try {
              const variables = encodeURIComponent(JSON.stringify({
                shortcode: "${shortcode}",
                fetch_tagged_user_count: null,
                hoisted_comment_id: null,
                hoisted_reply_id: null
              }));
              const url = 'https://www.instagram.com/graphql/query/?doc_id=24368985919464652&variables=' + variables;
              const res = await fetch(url, {
                headers: {
                  'X-IG-App-ID': '936619743392459',
                  'X-Requested-With': 'XMLHttpRequest'
                },
                credentials: 'include'
              });
              const json = await res.json();
              const media = json?.data?.xdt_shortcode_media || json?.data?.shortcode_media;
              if (media?.video_versions && media.video_versions.length > 0) {
                return media.video_versions[0].url;
              }
              if (media?.video_url) {
                return media.video_url;
              }
              if (media?.edge_sidecar_to_children?.edges?.length > 0) {
                for (const edge of media.edge_sidecar_to_children.edges) {
                  if (edge.node?.video_versions?.length > 0) return edge.node.video_versions[0].url;
                  if (edge.node?.video_url) return edge.node.video_url;
                }
              }
              return null;
            } catch (e) {
              return null;
            }
          })();
        `).catch(() => null);

        cleanup();
        resolve(this.cleanUrl(graphqlUrl || capturedNetworkUrl));
      } catch (err) {
        cleanup();
        resolve(this.cleanUrl(capturedNetworkUrl));
      }
    });
  }

  /**
   * Baixa o arquivo do link direto com acompanhamento de progresso
   */
  async streamDownload(videoUrl, destPath, item) {
    const writer = fs.createWriteStream(destPath);
    const cookieHeader = this.cookieManager ? this.cookieManager.toHeaderString(this.cookieString) : '';

    const response = await axios({
      url: videoUrl,
      method: 'GET',
      responseType: 'stream',
      headers: {
        'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
        'Referer': 'https://www.instagram.com/',
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      },
      timeout: 45000,
    });

    const totalBytes = parseInt(response.headers['content-length'] || 0, 10);
    let downloadedBytes = 0;
    let lastTime = Date.now();
    let lastBytes = 0;
    let speedStr = '--';

    return new Promise((resolve, reject) => {
      response.data.on('data', (chunk) => {
        if (this.isCancelled) {
          response.data.destroy();
          writer.destroy();
          try { if (fs.existsSync(destPath)) fs.unlinkSync(destPath); } catch (_) {}
          return resolve(false);
        }

        downloadedBytes += chunk.length;

        const now = Date.now();
        if (now - lastTime >= 600) {
          const deltaBytes = downloadedBytes - lastBytes;
          const deltaTime = (now - lastTime) / 1000;
          const bps = deltaBytes / deltaTime;
          speedStr = formatBytes(bps) + '/s';

          lastTime = now;
          lastBytes = downloadedBytes;

          const percent = totalBytes > 0 ? Math.round((downloadedBytes / totalBytes) * 100) : 0;
          this.onItemProgress({
            item,
            percent,
            downloadedBytes,
            totalBytes,
            formattedLoaded: formatBytes(downloadedBytes),
            formattedTotal: formatBytes(totalBytes),
            speed: speedStr,
          });
        }
      });

      response.data.pipe(writer);

      writer.on('finish', () => {
        if (fs.existsSync(destPath) && fs.statSync(destPath).size > 10000) {
          resolve(true);
        } else {
          resolve(false);
        }
      });

      writer.on('error', (err) => {
        try { if (fs.existsSync(destPath)) fs.unlinkSync(destPath); } catch (_) {}
        reject(err);
      });
    });
  }

  /**
   * Baixa via yt-dlp caso o método direto não funcione
   */
  async downloadViaYtDlp(shortcode, destPath) {
    return new Promise((resolve) => {
      let tempCookieFile = null;
      try {
        if (this.cookieManager) {
          tempCookieFile = this.cookieManager.writeTempNetscapeFile(this.cookieString);
        }
      } catch (_) {}

      const args = [
        '--no-warnings',
        '-f', 'best',
        '-o', destPath,
        `https://www.instagram.com/reel/${shortcode}/`,
      ];

      if (tempCookieFile && fs.existsSync(tempCookieFile)) {
        args.unshift('--cookies', tempCookieFile);
      }

      const proc = spawn('yt-dlp', args);
      const workerRef = {
        cancel: () => {
          try { proc.kill('SIGKILL'); } catch (_) {}
        },
      };
      this.activeWorkers.add(workerRef);

      proc.stdout.on('data', (data) => {
        const text = data.toString();
        const match = text.match(/\[download\]\s+([\d.]+)%\s+of\s+~?([\d.]+\w+)\s+at\s+([\d.]+\w+\/s)/);
        if (match) {
          const percent = parseFloat(match[1]);
          const totalStr = match[2];
          const speedStr = match[3];
          this.onItemProgress({
            percent: Math.round(percent),
            formattedLoaded: '',
            formattedTotal: totalStr,
            speed: speedStr,
          });
        }
      });

      proc.on('close', (code) => {
        this.activeWorkers.delete(workerRef);
        if (tempCookieFile && fs.existsSync(tempCookieFile)) {
          try { fs.unlinkSync(tempCookieFile); } catch (_) {}
        }
        if (code === 0 && fs.existsSync(destPath) && fs.statSync(destPath).size > 10000) {
          resolve(true);
        } else {
          resolve(false);
        }
      });

      proc.on('error', () => {
        this.activeWorkers.delete(workerRef);
        if (tempCookieFile && fs.existsSync(tempCookieFile)) {
          try { fs.unlinkSync(tempCookieFile); } catch (_) {}
        }
        resolve(false);
      });
    });
  }
}

module.exports = InstagramDownloader;
