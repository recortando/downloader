# LATERA Downloader

**LATERA Downloader** é um aplicativo desktop Electron multiplataforma para descoberta e download em lote de mídias do **Instagram (Outliers)**, **X (Twitter)** e **LeakGallery** em uma única interface.

---

## Principais Funcionalidades

1. **Instagram Outliers**:
   - Varredura simultânea de múltiplos perfis (separados por vírgula).
   - Cálculo automático da média de visualizações por criador e ordenação decrescente (`DESC`) por multiplicador de performance (ex: `10x`, `5x`, `2.0x`).
   - Filtro em tempo real por multiplicador mínimo, views mínimas e tipo de mídia (`Tudo`, `Vídeos`, `Imagens`).
   - Download individual ou em massa (`Top 3`, `Top 5`, `Top 10`, `Filtrados`, `Selecionados`).

2. **X (Twitter) Downloader**:
   - Suporte a múltiplos perfis ou links diretos (`/status/`).
   - Ordenação automática por popularidade (`?sort=popular`).
   - Filtro por vídeos (MP4) ou imagens e download em lote ou individual.

3. **LeakGallery Downloader**:
   - Paginação automática (`Load more`) e extração de álbuns completos.
   - Filtros por tipo de mídia (`Tudo`, `Só Fotos`, `Só Vídeos`), ordenação (`Mais recentes` ou `MostViewed`) e limite configurável.
   - Organização automática em subpastas por usuário (`video/` e `image/`).

4. **Design System**:
   - Interface clara, direta e minimalista inspirada em Stripe e ActiveCampaign.
   - Terminal de logs unificado e barra de progresso em tempo real.

---

## Como Executar em Desenvolvimento

```bash
npm install
npm start
```

---

## Build dos Instaladores

Os instaladores (`.exe`, `.dmg`, `.deb`, `.AppImage`) são gerados automaticamente via GitHub Actions ao executar:

```bash
./release.sh
```

Ou manualmente por plataforma:

```bash
npm run dist:linux   # .deb e .AppImage
npm run dist:win     # .exe (NSIS)
npm run dist:mac     # .dmg (x64 e arm64)
```
