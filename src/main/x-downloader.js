const fs = require('fs');
const path = require('path');
const axios = require('axios');
const { spawn } = require('child_process');
const { formatBytes } = require('./utils');

class XDownloader {
  constructor(options = {}) {
    this.baseDir =
      options.baseDir ||
      path.join(process.env.HOME || process.env.USERPROFILE, 'Downloads', 'XDownloads');
    this.cookieManager = options.cookieManager;
    this.cookieString = options.cookieString || '';
    this.concurrency = Math.min(Math.max(Number(options.concurrency) || 2, 1), 6);

    this.onLog = options.onLog || (() => {});
    this.onItemStart = options.onItemStart || (() => {});
    this.onItemProgress = options.onItemProgress || (() => {});
    this.onItemComplete = options.onItemComplete || (() => {});
    this.onOverallProgress = options.onOverallProgress || (() => {});

    this.isCancelled = false;
    this.activeProcesses = new Set();
  }

  cancel() {
    this.isCancelled = true;
    this.onLog('[X Downloader] Cancelamento solicitado.', 'warn');
    for (const proc of this.activeProcesses) {
      try {
        proc.kill('SIGTERM');
      } catch (_) {}
    }
    this.activeProcesses.clear();
  }

  buildBaseFilename(item) {
    const id = item.tweetId || item.shortcode || Date.now();
    const rankStr = item.rank ? String(item.rank).padStart(3, '0') + '_' : '';
    return `${rankStr}${id}`;
  }

  async downloadSingleItem(item, customBaseDir = null) {
    const base = customBaseDir || this.baseDir;
    const user = item.username || item.profileTarget || 'x_user';
    const subFolder = path.join(base, `${user}_x`);

    if (!fs.existsSync(subFolder)) {
      fs.mkdirSync(subFolder, { recursive: true });
    }

    const isImage = item.mediaType === 'image';
    const baseName = this.buildBaseFilename(item);
    const ext = isImage ? 'jpg' : 'mp4';
    const filename = `${baseName}.${ext}`;
    const destPath = path.join(subFolder, filename);

    if (!isImage && fs.existsSync(destPath) && fs.statSync(destPath).size > 5000) {
      this.onLog(`[X Downloader] Arquivo já existe no disco: ${filename}`, 'info');
      return { success: true, alreadyExists: true, destPath, filename };
    }

    try {
      const ok = isImage
        ? await this.downloadImagesForTweet(item, subFolder, baseName)
        : await this.downloadVideo(item, destPath);

      if (ok) {
        this.onLog(`[X Downloader] Salvo com sucesso: ${filename}`, 'success');
        return { success: true, destPath, filename };
      }
      this.onLog(`[X Downloader] Falha ao baixar ${item.postUrl}`, 'error');
      return { success: false, error: 'Falha no download da mídia', filename };
    } catch (err) {
      this.onLog(`[X Downloader] Erro em ${filename}: ${err.message}`, 'error');
      return { success: false, error: err.message, filename };
    }
  }

  async downloadBatch(items) {
    if (!items || items.length === 0) {
      this.onLog('[X Downloader] Nenhum item selecionado para download.', 'warn');
      return { total: 0, downloaded: 0, skipped: 0, errors: 0 };
    }

    this.onLog(`[X Downloader] Iniciando lote de ${items.length} mídias do X...`);

    let completedCount = 0;
    let successCount = 0;
    let skippedCount = 0;
    let errorCount = 0;
    const total = items.length;
    const queue = [...items];

    const worker = async () => {
      while (queue.length > 0 && !this.isCancelled) {
        const item = queue.shift();
        if (!item) break;

        const user = item.username || item.profileTarget || 'x_user';
        const subFolder = path.join(this.baseDir, `${user}_x`);
        if (!fs.existsSync(subFolder)) {
          fs.mkdirSync(subFolder, { recursive: true });
        }

        const isImage = item.mediaType === 'image';
        const baseName = this.buildBaseFilename(item);
        const filename = `${baseName}.${isImage ? 'jpg' : 'mp4'}`;
        const destPath = path.join(subFolder, filename);

        const itemIdx = completedCount + 1;
        this.onItemStart(item, filename, `${user}_x`, itemIdx, total);

        if (!isImage && fs.existsSync(destPath) && fs.statSync(destPath).size > 5000) {
          skippedCount++;
          completedCount++;
          this.onLog(`[X Downloader] Pulado (já existe): ${filename}`, 'info');
          this.onItemComplete(item, destPath, true, null);
          this.onOverallProgress({
            completed: completedCount,
            total,
            percent: Math.round((completedCount / total) * 100),
          });
          continue;
        }

        try {
          const ok = isImage
            ? await this.downloadImagesForTweet(item, subFolder, baseName)
            : await this.downloadVideo(item, destPath);

          if (ok) {
            successCount++;
            this.onItemComplete(item, destPath, true, null);
          } else {
            errorCount++;
            this.onItemComplete(item, destPath, false, 'Falha na extração');
          }
        } catch (err) {
          errorCount++;
          this.onLog(`[X Downloader] Erro em ${filename}: ${err.message}`, 'error');
          this.onItemComplete(item, destPath, false, err.message);
        }

        completedCount++;
        this.onOverallProgress({
          completed: completedCount,
          total,
          percent: Math.round((completedCount / total) * 100),
        });
      }
    };

    const workers = [];
    const numWorkers = Math.min(this.concurrency, total);
    for (let i = 0; i < numWorkers; i++) {
      workers.push(worker());
    }
    await Promise.all(workers);

    return {
      total,
      downloaded: successCount,
      skipped: skippedCount,
      errors: errorCount,
    };
  }

  async downloadImagesForTweet(item, subFolder, baseName) {
    const urls =
      Array.isArray(item.imageUrls) && item.imageUrls.length > 0
        ? item.imageUrls
        : item.thumbnail
          ? [item.thumbnail]
          : [];

    if (urls.length === 0) return false;

    let anySaved = false;
    for (let i = 0; i < urls.length; i++) {
      if (this.isCancelled) break;
      const imgUrl = urls[i];
      const suffix = urls.length > 1 ? `_${i + 1}` : '';
      const destPath = path.join(subFolder, `${baseName}${suffix}.jpg`);

      if (fs.existsSync(destPath) && fs.statSync(destPath).size > 2000) {
        anySaved = true;
        continue;
      }

      const ok = await this.downloadFileAxios(imgUrl, destPath);
      if (ok) anySaved = true;
    }

    return anySaved;
  }

  async downloadFileAxios(url, destPath) {
    try {
      const response = await axios({
        method: 'GET',
        url,
        responseType: 'stream',
        timeout: 30000,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
          Referer: 'https://x.com/',
        },
      });

      const totalLength = Number(response.headers['content-length']) || 0;
      let loaded = 0;

      return new Promise((resolve) => {
        const writer = fs.createWriteStream(destPath);
        response.data.on('data', (chunk) => {
          loaded += chunk.length;
          if (totalLength > 0) {
            const percent = Math.min(100, Math.round((loaded / totalLength) * 100));
            this.onItemProgress({
              percent,
              formattedLoaded: formatBytes(loaded),
              formattedTotal: formatBytes(totalLength),
              speed: '',
            });
          }
        });

        response.data.pipe(writer);
        writer.on('finish', () => {
          this.onItemProgress({ percent: 100, formattedLoaded: formatBytes(loaded), formattedTotal: formatBytes(loaded), speed: '' });
          resolve(true);
        });
        writer.on('error', () => {
          try { fs.unlinkSync(destPath); } catch (_) {}
          resolve(false);
        });
      });
    } catch (_) {
      return false;
    }
  }

  async downloadVideo(item, destPath) {
    if (item.videoUrl) {
      const directOk = await this.downloadFileAxios(item.videoUrl, destPath);
      if (directOk && fs.existsSync(destPath) && fs.statSync(destPath).size > 2000) {
        return true;
      }
    }
    return this.downloadVideoWithYtDlp(item, destPath);
  }

  async downloadVideoWithYtDlp(item, destPath) {
    if (!item.postUrl) return false;

    let tempCookieFile = null;
    if (this.cookieManager && this.cookieString) {
      try {
        tempCookieFile = this.cookieManager.writeTempNetscapeFile(this.cookieString);
      } catch (_) {}
    }

    const args = [
      '--no-playlist',
      '--newline',
      '-f',
      'bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best',
      '--merge-output-format',
      'mp4',
      '-o',
      destPath,
    ];

    if (tempCookieFile) {
      args.push('--cookies', tempCookieFile);
    }

    args.push(item.postUrl);

    return new Promise((resolve) => {
      const proc = spawn('yt-dlp', args);
      this.activeProcesses.add(proc);

      let stderrOutput = '';

      proc.stdout.on('data', (data) => {
        const lines = data.toString().split(/\r?\n/);
        for (const line of lines) {
          const match = line.match(/\[download\]\s+([\d.]+)%(?:\s+of\s+~?\s*([\S]+))?(?:\s+at\s+([\S]+))?/);
          if (match) {
            const percent = Math.min(100, Math.round(parseFloat(match[1])));
            this.onItemProgress({
              percent,
              formattedLoaded: '',
              formattedTotal: match[2] || '',
              speed: match[3] || '',
            });
          }
        }
      });

      proc.stderr.on('data', (data) => {
        stderrOutput += data.toString();
      });

      proc.on('close', (code) => {
        this.activeProcesses.delete(proc);
        if (tempCookieFile) {
          try { fs.unlinkSync(tempCookieFile); } catch (_) {}
        }

        if (code === 0 && fs.existsSync(destPath) && fs.statSync(destPath).size > 2000) {
          this.onItemProgress({ percent: 100, formattedLoaded: '', formattedTotal: '', speed: '' });
          resolve(true);
        } else {
          if (!this.isCancelled && stderrOutput) {
            const firstErr = stderrOutput.trim().split('\n').pop();
            if (firstErr) this.onLog(`[yt-dlp] ${firstErr}`, 'warn');
          }
          resolve(false);
        }
      });

      proc.on('error', (err) => {
        this.activeProcesses.delete(proc);
        if (tempCookieFile) {
          try { fs.unlinkSync(tempCookieFile); } catch (_) {}
        }
        this.onLog(`[yt-dlp] Erro ao executar yt-dlp: ${err.message}`, 'error');
        resolve(false);
      });
    });
  }
}

module.exports = XDownloader;
