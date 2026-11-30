# Git & Release — LATERA Downloader

Repositório Oficial: [https://github.com/recortando/downloader](https://github.com/recortando/downloader)

---

### 1. Comando Único para Lançar Nova Versão (Incremental Automático)

Incrementa automaticamente a versão no `package.json` (+1 patch, ex: `1.0.0` → `1.0.1`), limpa artefatos temporários, cria o commit e envia para `main`.  
O GitHub Actions compila para Windows (`.exe`), macOS (`.dmg`) e Linux (`.deb`, `.AppImage`) e publica na Release do próprio repositório.

```bash
./release.sh
```

> **Para definir uma versão específica manualmente:**
> ```bash
> ./release.sh 1.2.0
> ```

---

### 2. PUSH Simples (Sem alterar versão)

```bash
git add . && git commit -m "chore: update" && git push -u origin main
```

---

### 3. Configurar Remote (caso necessário)

```bash
git remote set-url origin https://github.com/recortando/downloader.git
```
