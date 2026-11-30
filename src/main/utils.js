/**
 * Funções utilitárias para o Instagram Outlier Downloader
 */

/**
 * Converte strings de contagem do Instagram para inteiros.
 * Exemplos: "19.3K" -> 19300, "1.2M" -> 1200000, "828K" -> 828000, "500 mil" -> 500000
 */
function parseInstagramCount(str) {
  if (!str) return 0;
  let clean = String(str)
    .trim()
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .toUpperCase()
    .replace(/,/g, '.');

  // Regex priorizando MIL / MI antes de M / K
  const match = clean.match(/([\d.]+)\s*(MIL|MI|[KMB])?/i);
  if (match) {
    const val = parseFloat(match[1]);
    if (isNaN(val)) return 0;
    const unit = match[2];
    if (unit === 'K' || unit === 'MIL') return Math.round(val * 1000);
    if (unit === 'M' || unit === 'MI') return Math.round(val * 1000000);
    if (unit === 'B') return Math.round(val * 1000000000);
    return Math.round(val);
  }

  const fallback = parseFloat(clean.replace(/[^\d.]/g, ''));
  return isNaN(fallback) ? 0 : Math.round(fallback);
}

/**
 * Formata números grandes em formato legível K / M
 */
function formatCount(num) {
  if (num === null || num === undefined || isNaN(num)) return '0';
  const n = Number(num);
  if (n >= 1_000_000_000) {
    return (n / 1_000_000_000).toFixed(1).replace(/\.0$/, '') + 'B';
  }
  if (n >= 1_000_000) {
    return (n / 1_000_000).toFixed(1).replace(/\.0$/, '') + 'M';
  }
  if (n >= 1_000) {
    return (n / 1_000).toFixed(1).replace(/\.0$/, '') + 'K';
  }
  return n.toLocaleString('pt-BR');
}

/**
 * Formata bytes para KB, MB, GB
 */
function formatBytes(bytes) {
  if (!bytes || bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}

/**
 * Normaliza qualquer formato de entrada para username limpo e URL canônica de reels
 */
function normalizeInstagramInput(input) {
  if (!input) return { username: '', reelsUrl: '', profileUrl: '' };
  let str = String(input).trim().split('?')[0].split('#')[0];

  if (str.includes('/')) {
    const segments = str.split('/').map((s) => s.trim().toLowerCase()).filter(Boolean);
    const valid = segments.filter(
      (s) =>
        !s.includes('http') &&
        !s.includes('instagram.com') &&
        s !== 'reel' &&
        s !== 'reels' &&
        s !== 'p'
    );
    if (valid.length > 0) {
      const u = valid[0].replace(/^@/, '');
      return {
        username: u,
        reelsUrl: `https://www.instagram.com/${u}/reels/`,
        profileUrl: `https://www.instagram.com/${u}/`
      };
    }
  }

  const clean = str.replace(/^@/, '').replace(/\//g, '').trim().toLowerCase();
  return {
    username: clean,
    reelsUrl: clean ? `https://www.instagram.com/${clean}/reels/` : '',
    profileUrl: clean ? `https://www.instagram.com/${clean}/` : ''
  };
}

/**
 * Processa string com múltiplos perfis separados por vírgula
 */
function parseMultipleInstagramInputs(inputStr) {
  if (!inputStr) return [];
  const rawParts = inputStr.split(',').map((p) => p.trim()).filter(Boolean);
  const seenUsernames = new Set();
  const results = [];

  for (const part of rawParts) {
    const normalized = normalizeInstagramInput(part);
    if (normalized.username && !seenUsernames.has(normalized.username)) {
      seenUsernames.add(normalized.username);
      results.push(normalized);
    }
  }

  return results;
}

/**
 * Calcula a média realista de um perfil, REMOVENDO os vídeos fora da curva (>= 2x a base)
 * para evitar que picos extremos (ex: 10M vs 200k) joguem a média para cima de forma irreal.
 */
function calculateProfileBaseline(viewsList) {
  if (!viewsList || viewsList.length === 0) {
    return { cleanMean: 0, rawMean: 0, median: 0, removedCount: 0 };
  }

  const rawSum = viewsList.reduce((a, b) => a + b, 0);
  const rawMean = Math.round(rawSum / viewsList.length);

  const sorted = [...viewsList].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 !== 0
      ? sorted[mid]
      : Math.round((sorted[mid - 1] + sorted[mid]) / 2);

  if (viewsList.length <= 2) {
    return { cleanMean: rawMean, rawMean, median, removedCount: 0 };
  }

  // 1. Filtrar posts que estão abaixo de 2.0x a mediana (base inicial de normalidade)
  let inliers = viewsList.filter((v) => v < 2.0 * median);
  if (inliers.length === 0) inliers = viewsList;

  // 2. Média limpa preliminar dos inliers normais
  let cleanMean = Math.round(inliers.reduce((a, b) => a + b, 0) / inliers.length);

  // 3. Refinar os inliers excluindo qualquer post >= 2.0x cleanMean
  const refinedInliers = viewsList.filter((v) => v < 2.0 * cleanMean);
  if (refinedInliers.length > 0) {
    cleanMean = Math.round(refinedInliers.reduce((a, b) => a + b, 0) / refinedInliers.length);
  }

  const inliersCount = refinedInliers.length > 0 ? refinedInliers.length : inliers.length;
  const removedCount = viewsList.length - inliersCount;

  return {
    cleanMean: cleanMean > 0 ? cleanMean : rawMean,
    rawMean,
    median,
    totalPosts: viewsList.length,
    inliersCount,
    removedCount
  };
}

/**
 * Calcula a média individual limpa de cada perfil, calcula o multiplicador individual
 * e ordena os posts em ordem DECRESCENTE (DESC) por multiplicador.
 * Permite filtrar por tipo de mídia: 'all' (ambos), 'video' (só vídeo) ou 'image' (só imagem).
 * O tipo de mídia que o usuário não quer é retirado da média/cálculo.
 */
function calculateStats(items = [], minMultiplier = 2.0, minViews = 0, mediaTypeFilter = 'all') {
  if (!items || items.length === 0) {
    return {
      total: 0,
      mean: 0,
      rawMean: 0,
      median: 0,
      minMultiplier,
      mediaTypeFilter,
      outliersCount: 0,
      items: [],
      outliers: [],
      profilesStats: {}
    };
  }

  // Filtrar itens pelo tipo de mídia selecionado ('all', 'video', 'image')
  let filteredItems = items;
  if (mediaTypeFilter === 'video') {
    filteredItems = items.filter((i) => (i.mediaType || 'video') === 'video');
  } else if (mediaTypeFilter === 'image') {
    filteredItems = items.filter((i) => (i.mediaType || 'video') === 'image');
  }

  if (filteredItems.length === 0) {
    return {
      total: 0,
      mean: 0,
      rawMean: 0,
      median: 0,
      minMultiplier,
      mediaTypeFilter,
      outliersCount: 0,
      items: [],
      outliers: [],
      profilesStats: {}
    };
  }

  // Agrupar itens filtrados por perfil
  const itemsByProfile = new Map();
  for (const item of filteredItems) {
    const u = item.username || 'perfil';
    if (!itemsByProfile.has(u)) {
      itemsByProfile.set(u, []);
    }
    itemsByProfile.get(u).push(item);
  }

  const profilesStats = {};

  // Calcular média realista LIMPA de cada perfil
  for (const [user, userItems] of itemsByProfile.entries()) {
    if (mediaTypeFilter === 'video') {
      const metricList = userItems.map((i) => Number(i.views || i.metricValue || 0));
      const baseline = calculateProfileBaseline(metricList);
      profilesStats[user] = {
        username: user,
        total: userItems.length,
        mean: baseline.cleanMean,
        rawMean: baseline.rawMean,
        median: baseline.median,
        videoMean: baseline.cleanMean,
        imageMean: 0,
        removedOutliersCount: baseline.removedCount
      };
    } else if (mediaTypeFilter === 'image') {
      const metricList = userItems.map((i) => Number(i.likes || i.metricValue || 0));
      const baseline = calculateProfileBaseline(metricList);
      profilesStats[user] = {
        username: user,
        total: userItems.length,
        mean: baseline.cleanMean,
        rawMean: baseline.rawMean,
        median: baseline.median,
        videoMean: 0,
        imageMean: baseline.cleanMean,
        removedOutliersCount: baseline.removedCount
      };
    } else {
      // 'all': separar vídeos e imagens para que um não distorça a média do outro
      const videoItems = userItems.filter((i) => (i.mediaType || 'video') === 'video');
      const imageItems = userItems.filter((i) => (i.mediaType || 'video') === 'image');

      const videoMetrics = videoItems.map((i) => Number(i.views || i.metricValue || 0));
      const imageMetrics = imageItems.map((i) => Number(i.likes || i.metricValue || 0));

      const videoBaseline = calculateProfileBaseline(videoMetrics);
      const imageBaseline = calculateProfileBaseline(imageMetrics);

      const totalCount = userItems.length;
      const combinedMean = totalCount > 0
        ? Math.round((videoBaseline.cleanMean * videoItems.length + imageBaseline.cleanMean * imageItems.length) / totalCount)
        : 0;

      profilesStats[user] = {
        username: user,
        total: userItems.length,
        mean: combinedMean,
        videoMean: videoBaseline.cleanMean,
        imageMean: imageBaseline.cleanMean,
        median: videoBaseline.median || imageBaseline.median,
        removedOutliersCount: (videoBaseline.removedCount || 0) + (imageBaseline.removedCount || 0)
      };
    }
  }

  // Calcular multiplicador de cada item com base na média limpa do respectivo tipo
  const enrichedItems = filteredItems.map((item) => {
    const u = item.username || 'perfil';
    const prof = profilesStats[u] || { mean: 0, videoMean: 0, imageMean: 0 };
    const isImg = (item.mediaType || 'video') === 'image';

    const itemMetric = isImg
      ? (Number(item.likes) || Number(item.metricValue) || 0)
      : (Number(item.views) || Number(item.metricValue) || 0);

    let baselineMean = 0;
    if (mediaTypeFilter === 'video') {
      baselineMean = prof.videoMean || prof.mean;
    } else if (mediaTypeFilter === 'image') {
      baselineMean = prof.imageMean || prof.mean;
    } else {
      baselineMean = isImg ? prof.imageMean : prof.videoMean;
      if (baselineMean === 0) baselineMean = prof.mean;
    }

    const ratio = baselineMean > 0 ? parseFloat((itemMetric / baselineMean).toFixed(1)) : 0;
    const isOutlier = ratio >= minMultiplier && itemMetric >= minViews;

    return {
      ...item,
      metricValue: itemMetric,
      ratio,
      profileMean: baselineMean,
      profileRawMean: prof.rawMean || baselineMean,
      isOutlier
    };
  });

  // Ordenar TODOS os outliers em ordem DECRESCENTE (DESC) por multiplicador
  // Exemplo: 10x, 9.5x, 9.2x, 5.0x, 4.2x, 2.0x...
  const outliers = enrichedItems
    .filter((i) => i.isOutlier)
    .sort((a, b) => {
      if (b.ratio !== a.ratio) {
        return b.ratio - a.ratio; // Maior multiplicador primeiro
      }
      return (b.metricValue || b.views) - (a.metricValue || a.views);
    });

  // Médias globais
  const cleanMeansList = Object.values(profilesStats).map((p) => p.mean);
  const globalCleanMean = cleanMeansList.length > 0
    ? Math.round(cleanMeansList.reduce((a, b) => a + b, 0) / cleanMeansList.length)
    : 0;

  return {
    total: enrichedItems.length,
    mean: globalCleanMean,
    minMultiplier,
    mediaTypeFilter,
    outliersCount: outliers.length,
    items: enrichedItems,
    outliers,
    profilesStats
  };
}

/**
 * Normaliza entrada de perfil ou URL do X (Twitter)
 * Suporta: @username, username, https://x.com/username, https://x.com/username?sort=popular,
 * https://twitter.com/username, ou link direto de post https://x.com/user/status/123456
 */
function normalizeXInput(input, usePopularSort = true) {
  if (!input) return { username: '', targetUrl: '', isDirectStatus: false, statusId: '' };
  let raw = String(input).trim().split('#')[0];

  // Verificar se é link direto de status/post
  const statusMatch = raw.match(/(?:x\.com|twitter\.com)\/([A-Za-z0-9_]+)\/status\/(\d+)/i);
  if (statusMatch) {
    const username = statusMatch[1];
    const statusId = statusMatch[2];
    return {
      username,
      statusId,
      targetUrl: `https://x.com/${username}/status/${statusId}`,
      isDirectStatus: true
    };
  }

  // Verificar se já tem /media
  const hasMediaPath = /\/media(?:[/?]|$)/i.test(raw);
  const withoutQuery = raw.split('?')[0];

  let username = '';
  if (withoutQuery.includes('/')) {
    const segments = withoutQuery.split('/').map((s) => s.trim()).filter(Boolean);
    const valid = segments.filter(
      (s) =>
        !s.toLowerCase().includes('http') &&
        !s.toLowerCase().includes('x.com') &&
        !s.toLowerCase().includes('twitter.com') &&
        s.toLowerCase() !== 'media' &&
        s.toLowerCase() !== 'with_replies' &&
        s.toLowerCase() !== 'highlights' &&
        s.toLowerCase() !== 'likes'
    );
    if (valid.length > 0) {
      username = valid[0].replace(/^@/, '');
    }
  } else {
    username = withoutQuery.replace(/^@/, '').replace(/\//g, '').trim();
  }

  if (!username) {
    return { username: '', targetUrl: '', isDirectStatus: false, statusId: '' };
  }

  const basePath = hasMediaPath ? `https://x.com/${username}/media` : `https://x.com/${username}`;
  const targetUrl = usePopularSort ? `${basePath}?sort=popular` : basePath;

  return {
    username,
    statusId: '',
    targetUrl,
    isDirectStatus: false
  };
}

/**
 * Processa string com múltiplos perfis ou links do X separados por vírgula
 */
function parseMultipleXInputs(inputStr, usePopularSort = true) {
  if (!inputStr) return [];
  const rawParts = inputStr.split(',').map((p) => p.trim()).filter(Boolean);
  const seenKeys = new Set();
  const results = [];

  for (const part of rawParts) {
    const normalized = normalizeXInput(part, usePopularSort);
    const key = normalized.isDirectStatus
      ? `status:${normalized.statusId}`
      : `user:${normalized.username.toLowerCase()}`;
    if ((normalized.username || normalized.statusId) && !seenKeys.has(key)) {
      seenKeys.add(key);
      results.push(normalized);
    }
  }

  return results;
}

module.exports = {
  parseInstagramCount,
  formatCount,
  formatBytes,
  normalizeInstagramInput,
  parseMultipleInstagramInputs,
  normalizeXInput,
  parseMultipleXInputs,
  calculateProfileBaseline,
  calculateStats
};
