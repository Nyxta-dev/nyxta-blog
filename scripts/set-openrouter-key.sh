#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "$SCRIPT_DIR/.." && pwd)"
ENV_FILE="$REPO_ROOT/.env"
ENV_EXAMPLE="$REPO_ROOT/.env.example"
DEFAULT_MODEL="google/gemini-2.5-flash"

TARGET=""
MODEL=""
NAMESPACE=""
SECRET_NAME=""
DEPLOYMENT=""
SKIP_VERIFY=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --local) TARGET="local"; shift ;;
    --k8s) TARGET="k8s"; shift ;;
    --model) MODEL="${2:-}"; shift 2 ;;
    --namespace|-n) NAMESPACE="${2:-}"; shift 2 ;;
    --secret) SECRET_NAME="${2:-}"; shift 2 ;;
    --deployment) DEPLOYMENT="${2:-}"; shift 2 ;;
    --skip-verify) SKIP_VERIFY=1; shift ;;
    -h|--help)
      cat <<'EOF'
Usage: ./scripts/set-openrouter-key.sh [--local|--k8s] [--model <slug>] [--namespace <ns>] [--secret <name>] [--deployment <name>] [--skip-verify]
EOF
      exit 0
      ;;
    *)
      echo "Unbekannte Option: $1" >&2
      exit 1
      ;;
  esac
done

echo ""
echo "nyxta-blog — OpenRouter API-Key einrichten"
echo "------------------------------------------"

if [[ -z "$TARGET" ]]; then
  echo "Ziel auswählen:"
  echo "  [1] Lokal in .env (Standard)"
  echo "  [2] Kubernetes-Secret patchen (kubectl)"
  read -r -p "Auswahl [1]: " CHOICE
  if [[ "$CHOICE" == "2" ]]; then
    TARGET="k8s"
  else
    TARGET="local"
  fi
fi

read -r -s -p "OpenRouter API-Key (sk-or-v1-...): " API_KEY
echo ""
API_KEY="${API_KEY//$'\r'/}"

if [[ -z "$API_KEY" ]]; then
  echo "Kein API-Key eingegeben. Abbruch." >&2
  exit 1
fi

if [[ "$API_KEY" != sk-or-* ]]; then
  echo "Hinweis: OpenRouter-Keys beginnen normalerweise mit 'sk-or-'." >&2
fi

if [[ "$SKIP_VERIFY" -eq 0 ]] && command -v curl >/dev/null 2>&1; then
  echo "Prüfe API-Key gegen OpenRouter ..."
  HTTP_CODE="$(curl -sS -o /dev/null -w '%{http_code}' \
    -H "Authorization: Bearer $API_KEY" \
    "https://openrouter.ai/api/v1/auth/key" || echo "000")"
  if [[ "$HTTP_CODE" == "200" ]]; then
    echo "OK: OpenRouter-Key gültig."
  else
    echo "Warnung: OpenRouter-Prüfung gab HTTP $HTTP_CODE zurück." >&2
    read -r -p "Trotzdem speichern? [j/N]: " CONT
    if [[ ! "$CONT" =~ ^([jJ]|[jJ][aA]|[yY]|[yY][eE][sS])$ ]]; then
      echo "Abgebrochen, nichts geändert."
      exit 1
    fi
  fi
fi

if [[ -z "$MODEL" ]]; then
  read -r -p "OpenRouter-Modell (Enter für Standard: $DEFAULT_MODEL): " MODEL_INPUT
  MODEL="${MODEL_INPUT:-$DEFAULT_MODEL}"
fi

upsert_env_var() {
  local file="$1"
  local key="$2"
  local val="$3"
  node -e '
const fs = require("node:fs");
const [file, key, val] = process.argv.slice(1);
const lines = fs.existsSync(file) ? fs.readFileSync(file, "utf8").replace(/\r\n?/g, "\n").split("\n") : [];
while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
const esc = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const activeRe = new RegExp(`^\\s*${esc}\\s*=`);
const commentedRe = new RegExp(`^\\s*#\\s*${esc}\\s*=`);
const nextLine = `${key}=${val}`;
let idx = lines.findIndex((l) => activeRe.test(l));
if (idx === -1) idx = lines.findIndex((l) => commentedRe.test(l));
if (idx !== -1) lines[idx] = nextLine;
else {
  if (lines.length > 0) lines.push("");
  lines.push(nextLine);
}
fs.writeFileSync(file, lines.join("\n") + "\n", "utf8");
' "$file" "$key" "$val"
}

if [[ "$TARGET" == "local" ]]; then
  if [[ ! -f "$ENV_FILE" && -f "$ENV_EXAMPLE" ]]; then
    cp "$ENV_EXAMPLE" "$ENV_FILE"
    echo "Neue .env aus .env.example erstellt: $ENV_FILE"
  fi
  upsert_env_var "$ENV_FILE" "OPENROUTER_API_KEY" "$API_KEY"
  upsert_env_var "$ENV_FILE" "OPENROUTER_MODEL" "$MODEL"
  chmod 600 "$ENV_FILE" 2>/dev/null || true
  echo ""
  echo "Gespeichert in $ENV_FILE"
  echo "  OPENROUTER_API_KEY = ******** (gesetzt)"
  echo "  OPENROUTER_MODEL   = $MODEL"
  echo "Hinweis: Starte den Dev-Server (npm run dev) neu, damit die neue .env geladen wird."
  exit 0
fi

if ! command -v kubectl >/dev/null 2>&1; then
  echo "kubectl wurde nicht im PATH gefunden." >&2
  exit 1
fi

if [[ -z "$NAMESPACE" ]]; then
  read -r -p "Kubernetes Namespace (z. B. tenant-root oder nyxta-blog): " NAMESPACE
fi
if [[ -z "$SECRET_NAME" ]]; then
  read -r -p "Secret-Name (z. B. nyxta-blog-env): " SECRET_NAME
fi
if [[ -z "$NAMESPACE" || -z "$SECRET_NAME" ]]; then
  echo "Namespace und Secret-Name müssen angegeben werden." >&2
  exit 1
fi

KEY_B64="$(printf '%s' "$API_KEY" | base64 | tr -d '\n')"
MODEL_B64="$(printf '%s' "$MODEL" | base64 | tr -d '\n')"
PATCH_JSON="{\"data\":{\"OPENROUTER_API_KEY\":\"${KEY_B64}\",\"OPENROUTER_MODEL\":\"${MODEL_B64}\"}}"

echo "Patche Secret ${NAMESPACE}/${SECRET_NAME} ..."
kubectl -n "$NAMESPACE" patch secret "$SECRET_NAME" --type=merge -p "$PATCH_JSON"
echo "OK: Secret ${NAMESPACE}/${SECRET_NAME} aktualisiert (OPENROUTER_MODEL=${MODEL})."

if [[ -z "$DEPLOYMENT" ]]; then
  read -r -p "Optionales Deployment zum Neustarten (Enter zum Überspringen, z. B. nyxta-blog): " DEPLOYMENT
fi
if [[ -n "$DEPLOYMENT" ]]; then
  kubectl -n "$NAMESPACE" rollout restart "deployment/${DEPLOYMENT}"
  echo "Rollout für deployment/${DEPLOYMENT} ausgelöst."
fi
