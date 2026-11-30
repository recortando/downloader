const fs = require('fs');
const path = require('path');
const { net } = require('electron');
const axios = require('axios');

class Downloader {
  constructor(options = {}) {
    this.baseDir = options.baseDir || path.join(process.env.HOME || process.env.USERPROFILE, 'Downloads', 'LeakGalleryDownloads');
    this.concurrency = options.concurrency || 4;
    this.cookieHeader = options.cookieHeader || '';
    this.userAgent = options.userAgent || 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
    this.abortController = new AbortController();
    this.isCancelled = false;

    // Callbacks
    this.onLog = options.onLog || (() => {});
    this.onItemStart = options.onItemStart || (() => {});
    this.onItemProgress = options.onItemProgress || (() => {});
    this.onItemComplete = options.onItemComplete || (() => {});
    this.onItemError = options.onItemError || (() => {});
    this.onOverallProgress = options.onOverallProgress || (() => {});
  }

  cancel() {
    this.isCancelled = true;
    this.abortController.abort();
    this.onLog('[Downloader] Cancelamento solicitado pelo usuário.', 'warn');
  }

  sanitizeFilename(str) {
    if (!str) return 'media';
    return str
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9_\-\.]/g, '_')
      .replace(/_{2,}/g, '_')
      .slice(0, 70)
      .trim();
  }

  async resolveMediaUrl(item, origin = 'https://leakgallery.com') {
    // 1. Para imagens que já possuem URL da mídia direta do grid:
    if (!item.isVideo && item.thumb) {
      return item.thumb;
    }

    let fullPageUrl = item.href;
    if (fullPageUrl && !fullPageUrl.startsWith('http')) {
      fullPageUrl = new URL(item.href, origin).toString();
    }

    try {
      this.onLog(`[Resolver] Abrindo página da mídia #${item.index} para extrair link original do vídeo...`);
      let html = '';

      // Tentar via net.fetch (pilha Chromium nativa do Electron, sem CORS)
      try {
        const response = await net.fetch(fullPageUrl, {
          method: 'GET',
          headers: {
            'User-Agent': this.userAgent,
            'Referer': origin + '/',
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          },
          signal: this.abortController.signal,
        });
        if (response.ok) {
          html = await response.text();
        }
      } catch (netErr) {
        // Fallback via axios caso net.fetch encontre algum problema
        const axRes = await axios.get(fullPageUrl, {
          headers: {
            'User-Agent': this.userAgent,
            'Cookie': this.cookieHeader,
            'Referer': origin,
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          },
          signal: this.abortController.signal,
          timeout: 25000,
        });
        html = axRes.data;
      }

      if (typeof html === 'string') {
        // 1. Procurar em <script type="application/ld+json"> (VideoObject -> contentUrl)
        const ldJsonMatches = html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
        for (const match of ldJsonMatches) {
          try {
            const data = JSON.parse(match[1]);
            if (data.contentUrl && typeof data.contentUrl === 'string') {
              let cUrl = data.contentUrl.replace(/\\u002F/gi, '/').replace(/\\/g, '');
              if (!cUrl.startsWith('http')) cUrl = new URL(cUrl, origin).toString();
              item.isVideo = true;
              return cUrl;
            }
          } catch (_) {
            const contentUrlMatch = match[1].match(/"contentUrl"\s*:\s*"([^"]+)"/);
            if (contentUrlMatch && contentUrlMatch[1]) {
              let cUrl = contentUrlMatch[1].replace(/\\u002F/gi, '/').replace(/\\/g, '');
              if (!cUrl.startsWith('http')) cUrl = new URL(cUrl, origin).toString();
              item.isVideo = true;
              return cUrl;
            }
          }
        }

        // 2. Procurar em <video id="video-element_html5_api"> ou qualquer <video><source>
        const videoElemMatch = html.match(/id=["']video-element_html5_api["'][^>]*>[\s\S]*?<source[^>]*src=["']([^"']+)["']/i) ||
                               html.match(/<video[^>]*>[\s\S]*?<source[^>]*src=["']([^"']+)["']/i) ||
                               html.match(/<source[^>]*src=["']([^"']+\.mp4[^"']*)["']/i) ||
                               html.match(/<video[^>]*src=["']([^"']+)["']/i);
        if (videoElemMatch && videoElemMatch[1]) {
          let vUrl = videoElemMatch[1].replace(/&amp;/g, '&');
          if (!vUrl.startsWith('http')) vUrl = new URL(vUrl, origin).toString();
          item.isVideo = true;
          return vUrl;
        }

        // 3. Procurar file_path no JSON do Angular ou scripts
        const match = html.match(/"file_path"\s*:\s*"([^"]+)"/);
        if (match && match[1]) {
          let cleanPath = match[1]
            .replace(/\\u002F/gi, '/')
            .replace(/\\\//g, '/')
            .replace(/\\/g, '');
          
          let mediaUrl = cleanPath.startsWith('http')
            ? cleanPath
            : `https://cdn.leakgallery.com/${cleanPath.replace(/^\/+/, '')}`;

          const videoMatch = html.match(/"is_video"\s*:\s*(true|false)/i);
          if (videoMatch) {
            item.isVideo = videoMatch[1].toLowerCase() === 'true';
          }

          return mediaUrl;
        }

        // 4. Procurar meta tags og:video ou og:image
        const ogVideo = html.match(/<meta[^>]*property=["']og:video["'][^>]*content=["']([^"']+)["']/i);
        if (ogVideo && ogVideo[1]) {
          item.isVideo = true;
          return ogVideo[1];
        }

        const ogImage = html.match(/<meta[^>]*property=["']og:image["'][^>]*content=["']([^"']+)["']/i);
        if (ogImage && ogImage[1]) {
          return ogImage[1];
        }
      }
    } catch (err) {
      if (this.isCancelled) return null;
      this.onLog(`[Resolver] Erro ao obter página de detalhes #${item.index} (${err.message}). Usando fallback...`, 'warn');
    }

    // Fallback: usar thumbnail
    if (item.thumb) {
      return item.thumb;
    }

    return null;
  }

  async downloadSingleFile(item, username, targetUrl) {
    if (this.isCancelled) return;

    // 1. Resolver URL final da mídia
    let mediaUrl = await this.resolveMediaUrl(item, new URL(targetUrl).origin);
    if (!mediaUrl) {
      throw new Error(`Não foi possível resolver o link direto da mídia #${item.index}`);
    }

    // 2. Definir pasta destino: <baseDir>/<username>/<video ou image>
    const subFolder = item.isVideo ? 'video' : 'image';
    const userFolder = path.join(this.baseDir, username);
    const mediaFolder = path.join(userFolder, subFolder);

    if (!fs.existsSync(mediaFolder)) {
      fs.mkdirSync(mediaFolder, { recursive: true });
    }

    // 3. Determinar extensão correta
    let ext = '.mp4';
    if (!item.isVideo) {
      ext = '.webp';
    }

    try {
      const parsedUrl = new URL(mediaUrl);
      const urlExt = path.extname(parsedUrl.pathname);
      if (urlExt && urlExt.length <= 5) {
        ext = urlExt.toLowerCase();
      }
    } catch (_) {}

    // 4. Nome do arquivo
    const padIndex = String(item.index).padStart(4, '0');
    const safeTitle = this.sanitizeFilename(item.title || `midia_${padIndex}`);
    const filename = `${padIndex}_${safeTitle}${ext}`;
    const destinationPath = path.join(mediaFolder, filename);
    const tempPath = `${destinationPath}.tmp`;

    // 5. Se arquivo já existe, pular
    if (fs.existsSync(destinationPath)) {
      const stats = fs.statSync(destinationPath);
      if (stats.size > 1024) {
        this.onLog(`[Arquivo existente] #${item.index} já baixado: ${filename}`);
        this.onItemComplete(item, destinationPath, true);
        return destinationPath;
      }
    }

    this.onItemStart(item, filename, subFolder);

    // 6. Iniciar stream de download usando net.fetch (motor Chromium nativo)
    let downloadedBytes = 0;
    let totalBytes = 0;
    let lastReportTime = Date.now();
    let bytesSinceLastReport = 0;

    const writer = fs.createWriteStream(tempPath);

    try {
      const response = await net.fetch(mediaUrl, {
        method: 'GET',
        headers: {
          'User-Agent': this.userAgent,
          'Referer': 'https://leakgallery.com/',
          'Accept': '*/*',
        },
        signal: this.abortController.signal,
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status} ao baixar arquivo: ${response.statusText}`);
      }

      totalBytes = parseInt(response.headers.get('content-length') || '0', 10);
      const reader = response.body.getReader();

      while (true) {
        if (this.isCancelled) {
          writer.destroy();
          try { if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath); } catch (_) {}
          throw new Error('Download cancelado');
        }

        const { done, value } = await reader.read();
        if (done) break;

        writer.write(Buffer.from(value));
        downloadedBytes += value.length;
        bytesSinceLastReport += value.length;

        const now = Date.now();
        if (now - lastReportTime >= 350 || (totalBytes && downloadedBytes === totalBytes)) {
          const deltaSec = (now - lastReportTime) / 1000;
          const speedBps = deltaSec > 0 ? (bytesSinceLastReport / deltaSec) : 0;
          const percent = totalBytes > 0 ? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100)) : 0;

          this.onItemProgress({
            item,
            filename,
            downloadedBytes,
            totalBytes,
            percent,
            speedBps,
          });

          lastReportTime = now;
          bytesSinceLastReport = 0;
        }
      }

      await new Promise((resolveEnd, rejectEnd) => {
        writer.end(resolveEnd);
        writer.on('error', rejectEnd);
      });

      if (fs.existsSync(tempPath)) {
        fs.renameSync(tempPath, destinationPath);
      }
      this.onLog(`[Concluído] #${item.index} salvo em: ${subFolder}/${filename}`);
      this.onItemComplete(item, destinationPath, false);
      return destinationPath;
    } catch (err) {
      writer.destroy();
      try { if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath); } catch (_) {}
      throw err;
    }
  }

  async downloadBatch(items, username, targetUrl) {
    const total = items.length;
    let completedCount = 0;
    let errorCount = 0;

    this.onLog(`[Downloader] Iniciando fila com ${this.concurrency} conexões simultâneas para ${username}: ${total} mídias.`);

    const queue = [...items];
    const workers = [];

    const runWorker = async (workerId) => {
      while (queue.length > 0 && !this.isCancelled) {
        const item = queue.shift();
        if (!item) break;

        try {
          await this.downloadSingleFile(item, username, targetUrl);
          completedCount++;
        } catch (err) {
          if (this.isCancelled) break;
          errorCount++;
          this.onLog(`[Erro] Falha ao baixar #${item.index}: ${err.message}`, 'error');
          this.onItemError(item, err);
        }

        const overallPercent = Math.round((completedCount / total) * 100);
        this.onOverallProgress({
          completed: completedCount,
          errors: errorCount,
          total: total,
          percent: overallPercent,
        });
      }
    };

    const activeWorkers = Math.min(this.concurrency, total);
    for (let i = 0; i < activeWorkers; i++) {
      workers.push(runWorker(i + 1));
    }

    await Promise.all(workers);

    this.onLog(`[Downloader] Processamento finalizado! Sucessos: ${completedCount}, Erros: ${errorCount}.`);
    return {
      total,
      completed: completedCount,
      errors: errorCount,
      userFolder: path.join(this.baseDir, username),
    };
  }
}

module.exports = Downloader;
