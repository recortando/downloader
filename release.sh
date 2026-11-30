#!/usr/bin/env bash
set -e

GREEN='\033[0;32m'
BLUE='\033[0;34m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

REMOTE_URL="https://github.com/recortando/downloader.git"

if [ ! -d ".git" ]; then
  git init -b main
fi

if ! git remote get-url origin >/dev/null 2>&1; then
  git remote add origin "$REMOTE_URL"
fi

if [ ! -f "package.json" ]; then
  echo -e "${RED}Erro: package.json não encontrado!${NC}"
  exit 1
fi

OLD_VERSION=$(node -p "require('./package.json').version")

TARGET="$1"
if [ -n "$TARGET" ] && [[ "$TARGET" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  NEW_VERSION="$TARGET"
else
  NEW_VERSION=$(node -e "
    let [maj, min, patch] = '$OLD_VERSION'.split('.').map(Number);
    if (patch >= 9) {
      patch = 0;
      min += 1;
      if (min >= 10) {
        min = 0;
        maj += 1;
      }
    } else {
      patch += 1;
    }
    console.log(\`\${maj}.\${min}.\${patch}\`);
  ")
fi

echo -e "${BLUE}=== Lançando LATERA Downloader ===${NC}"
echo -e "Versão anterior : ${YELLOW}$OLD_VERSION${NC}"
echo -e "Nova versão     : ${GREEN}$NEW_VERSION${NC}\n"

node -e "
  const fs = require('fs');
  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf-8'));
  pkg.version = '$NEW_VERSION';
  fs.writeFileSync('package.json', JSON.stringify(pkg, null, 2) + '\n');
"

# Remove artefatos temporários antes do upload para manter o repositório enxuto
rm -rf release dist dist-electron logs.txt

git add .
git commit -m "feat(downloader): release v$NEW_VERSION"

echo -e "${BLUE}Enviando para origin (branch main)...${NC}"
git push -u origin main

echo -e "\n${GREEN}Versão v$NEW_VERSION enviada com sucesso!${NC}"
echo -e "Acompanhe o build dos instaladores (.exe, .dmg, .deb, .AppImage) em:"
echo -e "https://github.com/recortando/downloader/actions"
echo -e "Releases disponíveis em:"
echo -e "https://github.com/recortando/downloader/releases\n"
