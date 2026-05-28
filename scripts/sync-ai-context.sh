#!/usr/bin/env bash
# scripts/sync-ai-context.sh
# USO: pnpm sync-ai-context
# QUANDO: dopo ogni modifica a ARCHITECTURE.md, ARCHITECTURE-REFERENCE.md o LEARNINGS.md

set -euo pipefail
BOLD='\033[1m'; GREEN='\033[0;32m'; RED='\033[0;31m'; RESET='\033[0m'

for f in ARCHITECTURE.md LEARNINGS.md; do
  [ -f "$f" ] || { echo -e "${RED}❌ $f non trovato${RESET}"; exit 1; }
done

COMBINED="$(cat ARCHITECTURE.md)

---

$(cat LEARNINGS.md)"

echo -e "${BOLD}Sincronizzazione contesto AI${RESET}"
echo ""

copy_file() {
  local dest="$1"; local content="$2"
  mkdir -p "$(dirname "$dest")"
  printf '%s\n' "$content" > "$dest"
  echo -e "  ${GREEN}✓${RESET} $dest"
}

copy_file "CLAUDE.md"                        "$COMBINED"
copy_file ".windsurfrules"                   "$COMBINED"
copy_file "AGENTS.md"                        "$COMBINED"
copy_file "GEMINI.md"                        "$COMBINED"
copy_file "CONVENTIONS.md"                   "$COMBINED"
copy_file ".github/copilot-instructions.md" "$COMBINED"
copy_file ".clinerules/architecture.md"      "$COMBINED"

# Cursor — alwaysApply: true per decisioni+learnings
mkdir -p ".cursor/rules"
{ printf -- "---\ndescription: Architettura, decisioni e learnings. Leggere prima di tutto.\nalwaysApply: true\n---\n\n"
  printf '%s\n' "$COMBINED"
} > ".cursor/rules/000-architecture.mdc"
echo -e "  ${GREEN}✓${RESET} .cursor/rules/000-architecture.mdc (always)"

# Cursor — alwaysApply: false per reference (codice on-demand)
if [ -f "ARCHITECTURE-REFERENCE.md" ]; then
  { printf -- "---\ndescription: Esempi di codice e configurazioni complete. Caricare durante implementazione.\nalwaysApply: false\n---\n\n"
    cat ARCHITECTURE-REFERENCE.md
  } > ".cursor/rules/001-reference.mdc"
  echo -e "  ${GREEN}✓${RESET} .cursor/rules/001-reference.mdc (on-demand)"
fi

echo ""
MAIN=$(wc -c < ARCHITECTURE.md)
LEARN=$(wc -c < LEARNINGS.md)
REF=$([ -f ARCHITECTURE-REFERENCE.md ] && wc -c < ARCHITECTURE-REFERENCE.md || echo 0)
echo -e "${BOLD}Token approssimativi:${RESET}"
echo "  Iniettato sempre:   ~$(( (MAIN + LEARN) / 4 )) token (decisioni + learnings)"
echo "  On-demand:          ~$(( REF / 4 )) token (reference, solo Cursor)"
echo ""
echo "  git add -A && git commit -m \"arch: [cosa]\""
