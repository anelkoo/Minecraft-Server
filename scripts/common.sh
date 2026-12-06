# shellcheck shell=bash
cd "$(dirname "$0")/.." || exit 1

assert_docker() {
  if ! command -v docker >/dev/null 2>&1; then
    echo "Docker fehlt. Linux Mint/Ubuntu: sudo apt install docker.io docker-compose-v2"
    echo "Danach: sudo usermod -aG docker \$USER  und neu anmelden."
    exit 1
  fi
  if ! docker info >/dev/null 2>&1; then
    echo "Docker läuft nicht oder du hast keine Rechte."
    echo "  sudo systemctl enable --now docker"
    echo "  sudo usermod -aG docker \$USER   (danach ab- und wieder anmelden)"
    exit 1
  fi
}

open_browser() { xdg-open "http://localhost:8080" >/dev/null 2>&1 || true; }
