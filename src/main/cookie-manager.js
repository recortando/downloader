const fs = require('fs');
const path = require('path');
const os = require('os');

class CookieManager {
  constructor(options = null) {
    // Suporte legado para string (configFilePath) ou objeto de opções
    const opts = typeof options === 'string' ? { configFilePath: options } : (options || {});
    const defaultDir = path.join(os.homedir(), '.config', 'instagram_downloader');
    if (!fs.existsSync(defaultDir)) {
      try {
        fs.mkdirSync(defaultDir, { recursive: true });
      } catch (_) {}
    }
    this.defaultDomain = opts.defaultDomain || '.instagram.com';
    this.extraDomains = opts.extraDomains || [];
    this.primaryCookie = opts.primaryCookie || 'sessionid';
    this.sessionUrl = opts.sessionUrl || 'https://www.instagram.com';
    this.platformName = opts.platformName || 'Instagram';
    const fileName = opts.configFileName || 'session_cookies.json';
    this.configPath = opts.configFilePath || path.join(defaultDir, fileName);
    this.cachedCookies = this.loadSavedCookies();
  }

  /**
   * Lê os cookies gravados em disco
   */
  loadSavedCookies() {
    try {
      if (fs.existsSync(this.configPath)) {
        const raw = fs.readFileSync(this.configPath, 'utf8');
        const parsed = JSON.parse(raw);
        return parsed.cookieString || '';
      }
    } catch (_) {}
    return '';
  }

  /**
   * Salva os cookies em disco
   */
  saveCookies(cookieStr) {
    try {
      fs.writeFileSync(this.configPath, JSON.stringify({ cookieString: cookieStr, updatedAt: new Date().toISOString() }, null, 2), 'utf8');
      this.cachedCookies = cookieStr;
      return true;
    } catch (err) {
      console.error('[CookieManager] Erro ao salvar cookies:', err);
      return false;
    }
  }

  /**
   * Limpa cookies salvos
   */
  clearSavedCookies() {
    try {
      if (fs.existsSync(this.configPath)) {
        fs.unlinkSync(this.configPath);
      }
      this.cachedCookies = '';
      return true;
    } catch (_) {
      return false;
    }
  }

  /**
   * Converte qualquer formato de entrada (header, json ou sessionid avulso) em array de objetos { name, value }
   */
  parse(cookieInput) {
    if (!cookieInput) return [];
    const trimmed = String(cookieInput).trim();

    // 1. Tentar parsear se for JSON (export de extensões como EditThisCookie)
    if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
      try {
        const jsonList = JSON.parse(trimmed);
        if (Array.isArray(jsonList)) {
          return jsonList
            .filter((c) => c && c.name && c.value !== undefined)
            .map((c) => ({
              name: String(c.name).trim(),
              value: String(c.value).trim(),
              domain: c.domain || this.defaultDomain,
              path: c.path || '/'
            }));
        }
      } catch (_) {}
    }

    // 2. Se o usuário colou apenas o valor puro do cookie principal (sem '=')
    if (!trimmed.includes('=') && trimmed.length > 20) {
      return [
        {
          name: this.primaryCookie,
          value: trimmed,
          domain: this.defaultDomain,
          path: '/'
        }
      ];
    }

    // 3. Formato padrão de cabeçalho HTTP: "name=value; name2=value2"
    const result = [];
    const pairs = trimmed.split(';');

    for (const pair of pairs) {
      const trimmedPair = pair.trim();
      if (!trimmedPair) continue;
      const eqIdx = trimmedPair.indexOf('=');
      if (eqIdx === -1) continue;

      const name = trimmedPair.substring(0, eqIdx).trim();
      const value = trimmedPair.substring(eqIdx + 1).trim();

      if (name) {
        result.push({
          name,
          value,
          domain: this.defaultDomain,
          path: '/'
        });
      }
    }

    return result;
  }

  /**
   * Valida se há cookies válidos e se o cookie principal está presente
   */
  validate(cookieInput) {
    const list = this.parse(cookieInput);
    if (list.length === 0) {
      return {
        valid: false,
        hasSessionId: false,
        count: 0,
        message: 'Nenhum cookie detectado. Por favor, cole o cookie da sua sessão.'
      };
    }

    const hasPrimary = list.some(
      (c) => c.name.toLowerCase() === this.primaryCookie.toLowerCase() && c.value.length > 5
    );

    if (!hasPrimary) {
      return {
        valid: true,
        hasSessionId: false,
        count: list.length,
        message: `Aviso: Cookie "${this.primaryCookie}" não encontrado. O ${this.platformName} pode bloquear ou solicitar login.`
      };
    }

    return {
      valid: true,
      hasSessionId: true,
      count: list.length,
      message: `Cookies válidos! Detectados ${list.length} itens (incluindo ${this.primaryCookie} autenticado).`
    };
  }

  /**
   * Transforma a lista de cookies em header padrão "name=val; name2=val2"
   */
  toHeaderString(cookieInput = null) {
    const cookies = this.parse(cookieInput || this.cachedCookies);
    return cookies.map((c) => `${c.name}=${c.value}`).join('; ');
  }

  /**
   * Converte para o formato de arquivo Netscape (utilizado pelo yt-dlp e curl)
   */
  toNetscapeFormat(cookieInput = null) {
    const cookies = this.parse(cookieInput || this.cachedCookies);
    const lines = [
      '# Netscape HTTP Cookie File',
      '# Created by Instagram Outlier Downloader',
      ''
    ];
    const expiry = Math.floor(Date.now() / 1000) + 365 * 24 * 3600;

    for (const c of cookies) {
      const domain = c.domain ? (c.domain.startsWith('.') ? c.domain : '.' + c.domain) : this.defaultDomain;
      lines.push(`${domain}\tTRUE\t/\tTRUE\t${expiry}\t${c.name}\t${c.value}`);
      for (const extraDom of this.extraDomains) {
        lines.push(`${extraDom}\tTRUE\t/\tTRUE\t${expiry}\t${c.name}\t${c.value}`);
      }
    }

    return lines.join('\n');
  }

  /**
   * Grava temporariamente o arquivo Netscape para o yt-dlp usar
   */
  writeTempNetscapeFile(cookieInput = null) {
    const content = this.toNetscapeFormat(cookieInput);
    const prefix = this.platformName.toLowerCase().replace(/[^a-z0-9]/g, '');
    const tmpPath = path.join(os.tmpdir(), `${prefix}_cookies_${Date.now()}.txt`);
    fs.writeFileSync(tmpPath, content, 'utf8');
    return tmpPath;
  }

  /**
   * Injeta os cookies na sessão do Electron
   */
  async injectIntoSession(electronSession, cookieInput = null) {
    if (!electronSession || !electronSession.cookies) return false;
    const cookies = this.parse(cookieInput || this.cachedCookies);

    const targets = [
      { url: this.sessionUrl, domain: this.defaultDomain },
      ...this.extraDomains.map((d) => ({
        url: `https://${d.replace(/^\./, '')}`,
        domain: d
      }))
    ];

    for (const c of cookies) {
      for (const target of targets) {
        try {
          await electronSession.cookies.set({
            url: target.url,
            name: c.name,
            value: c.value,
            domain: target.domain,
            path: '/',
            secure: true,
            httpOnly: c.name.toLowerCase() === this.primaryCookie.toLowerCase()
          });
        } catch (err) {
          // Ignora pequenos erros de cookies pontuais mal formatados
        }
      }
    }
    return true;
  }
}

module.exports = CookieManager;
