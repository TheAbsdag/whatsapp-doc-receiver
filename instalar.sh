#!/usr/bin/env bash
# ============================================================================
# Instalador de UN SOLO CLIC para whatsapp-doc-receiver (Fedora, GNOME).
#
# Qué hace (sin pedir nada al usuario):
#   1. Verifica/instala Node.js 20+ y cups-client (si hay sudo sin contraseña).
#   2. npm install (baileys + pino + qrcode).
#   3. Si la carpeta es un clon Git, ACTUALIZA el código (git pull).
#   4. Genera e instala el servicio systemd de USUARIO y lo REINICIA (aplica
#      el código nuevo aunque ya estuviera corriendo).
#   5. Configura la apertura AUTOMÁTICA en el navegador predeterminado (una vez,
#      sin pantalla completa) para el próximo login + acceso directo para reabrir.
#   6. Espera la web y la abre para escanear el QR de WhatsApp.
#
# Sin teclado: los mensajes van por ventanas zenity (mouse) y todo el detalle
# queda en instalar.log dentro de la carpeta del proyecto.
# Re-ejecutable: si ya está instalado, lo deja arriba y vuelve a intentar.
# ============================================================================
set -u

SCRIPT="${BASH_SOURCE[0]}"
cd "$(dirname "$SCRIPT")" || exit 1
DIR=$(pwd)
LOG="$DIR/instalacion.log"
URL="http://127.0.0.1:8787"

log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" | tee -a "$LOG"; }

aviso() { # $1 = info|error, $2 = texto (puede contener \n)
  log "$1: $2"
  if command -v zenity >/dev/null 2>&1; then
    if [ "$1" = "error" ]; then
      zenity --error --title="whatsapp-doc-receiver" --text="$2" --timeout=30 >/dev/null 2>&1 || true
    else
      zenity --info --title="whatsapp-doc-receiver" --text="$2" --timeout=30 >/dev/null 2>&1 || true
    fi
  fi
}

log "=== Instalación de whatsapp-doc-receiver (carpeta: $DIR) ==="
cd "$DIR" || { aviso error "No se pudo entrar en $DIR"; exit 1; }

# ---------------------------------------------------------------------------
# 0) Una sola instalación a la vez: dos dobles clics seguidos se pisan el .git
#    y npm entre sí (index.lock, refs) y la actualización termina fallando.
#    El candado vive en /tmp (no ensucia el repo) y se libera al salir.
# ---------------------------------------------------------------------------
if command -v flock >/dev/null 2>&1; then
  exec 9>"${TMPDIR:-/tmp}/whatsapp-doc-receiver-instalar.lock"
  if ! flock -n 9; then
    aviso info "Ya hay una instalación en curso.\nEsperá a que termine (la ventana se cierra sola) y volvé a intentar."
    exit 0
  fi
else
  log "aviso: no está 'flock'; no se puede evitar una instalación simultánea"
fi

# ---------------------------------------------------------------------------
# 1) Node.js >= 20
# ---------------------------------------------------------------------------
if ! command -v node >/dev/null 2>&1; then
  log "Node no está instalado; intento instalarlo con sudo no interactivo…"
  if ! sudo -n dnf install -y nodejs npm >/dev/null 2>&1; then
    aviso error "Falta Node.js 20+ y no hay sudo sin contraseña.\n\nPrepará la máquina una vez (con teclado):\nsudo dnf install nodejs npm cups-client\n\nDespués volvé a ejecutar este instalador."
    exit 1
  fi
fi
NODE_MAYOR=$(node -v 2>/dev/null | sed 's/^v//' | cut -d. -f1)
if [ "${NODE_MAYOR:-0}" -lt 20 ]; then
  aviso error "Node $(node -v) es demasiado viejo. Se necesita Node 20+.\nsudo dnf install nodejs npm"
  exit 1
fi
log "Node $(node -v) OK"

# ---------------------------------------------------------------------------
# 2) CUPS (solo aviso: el receptor funciona sin impresora)
# ---------------------------------------------------------------------------
if ! command -v lp >/dev/null 2>&1; then
  log "lp (CUPS) no está; intento instalar cups-client…"
  sudo -n dnf install -y cups-client >/dev/null 2>&1 \
    && log "cups-client instalado" \
    || aviso error "No se pudo instalar cups-client.\nLa recepción y la web funcionan, pero imprimir no.\n(Una vez, con teclado: sudo dnf install cups-client)"
fi

# ---------------------------------------------------------------------------
# 3) Dependencias
# ---------------------------------------------------------------------------
if ! command -v npm >/dev/null 2>&1; then
  aviso error "npm no está disponible (en Fedora el paquete es 'nodejs npm').\nsudo dnf install nodejs npm"
  exit 1
fi
log "npm install… (puede tardar un poco la primera vez)"
if ! npm install --no-audit --no-fund --loglevel=error >>"$LOG" 2>&1; then
  aviso error "Falló 'npm install'. Revisá $LOG"
  exit 1
fi
log "Dependencias OK"

# ---------------------------------------------------------------------------
# 3-bis) Actualizar código: si la carpeta es un clon Git, baja la última
# versión del repositorio (con esto doble clic en Instalar.desktop = actualizar).
# Si no es un clon, avisa (la actualización se hace copiando los archivos).
# ---------------------------------------------------------------------------
if [ -d "$DIR/.git" ]; then
  if ! command -v git >/dev/null 2>&1; then
    aviso error "La carpeta es un clon Git pero 'git' no está instalado.\n(Una vez, con teclado: sudo dnf install git)"
  else
    # package-lock.json lo regenera 'npm install' en cada corrida. Si quedó
    # modificado, git rechaza el pull ("los cambios locales serán sobrescritos")
    # y la actualización no entra. Se descarta SOLO ese archivo generado; el
    # código, package.json y el resto de cambios locales quedan intactos.
    git -C "$DIR" checkout -- package-lock.json >>"$LOG" 2>&1 || true
    if git -C "$DIR" pull --ff-only origin main >>"$LOG" 2>&1; then
      log "Código actualizado: $(git -C "$DIR" log -1 --format='%h %s')"
    else
      aviso error "Falló 'git pull' de $DIR (cambios locales, bloqueo .git/index.lock o sin red).\nSe continúa con lo que hay en $DIR — revisá $LOG\n\nSi el log menciona 'index.lock': borrá el archivo .git/index.lock y volvé a ejecutar este instalador."
    fi
  fi
else
  aviso info "La carpeta NO es un clon Git: se usa el código que ya está en $DIR.\nPara actualizar: copiá los archivos nuevos (src/ y la raíz) sobre esta carpeta — este instalador igual REINICIA el servicio y los aplica.\n\nPara actualizaciones de un clic en el futuro, cloná en una carpeta nueva:\n\n  git clone https://github.com/TheAbsdag/whatsapp-doc-receiver.git\n  (y copiá la carpeta data/ de la instalación actual para conservar sesión y documentos)"
fi

# ---------------------------------------------------------------------------
# 4) Servicio systemd de usuario (con node real y ruta real del proyecto)
# ---------------------------------------------------------------------------
NODE_BIN=$(command -v node)
mkdir -p "$HOME/.config/systemd/user"
sed -e "s|^ExecStart=.*|ExecStart=$NODE_BIN src/index.js|" \
    -e "s|^WorkingDirectory=.*|WorkingDirectory=$DIR|" \
    "$DIR/whatsapp-doc-receiver.service" \
    > "$HOME/.config/systemd/user/whatsapp-doc-receiver.service"
log "Unidad del servicio: $NODE_BIN · $DIR"

systemctl --user daemon-reload >/dev/null 2>&1
systemctl --user enable whatsapp-doc-receiver >>"$LOG" 2>&1 || true
# restart (no solo --now): aplica código nuevo aunque el servicio ya estuviera
# corriendo — clave cuando se actualizan archivos copiados a mano.
systemctl --user restart whatsapp-doc-receiver >>"$LOG" 2>&1 || true

# esperar a que el servicio quede activo (hasta 15 s)
estado="inactivo"
for _ in $(seq 1 15); do
  estado=$(systemctl --user is-active whatsapp-doc-receiver 2>/dev/null || echo inactivo)
  [ "$estado" = "active" ] && break
  sleep 1
done
if [ "$estado" != "active" ]; then
  aviso error "El servicio no quedó activo (estado: $estado).\nRevisá: journalctl --user -u whatsapp-doc-receiver -n 50\n(queda registrado en $LOG)"
  exit 1
fi
log "Servicio activo (arrancará solo en cada inicio de sesión)"

# ---------------------------------------------------------------------------
# 5) Web: abrir UNA vez en el navegador predeterminado en el próximo login
#    (sin pantalla completa) + acceso directo en el escritorio para reabrir.
# ---------------------------------------------------------------------------
chmod +x "$DIR/kiosk.sh" "$DIR/Instalar.desktop" 2>/dev/null || true
mkdir -p "$HOME/.config/autostart"
sed "s|^Exec=.*|Exec=$DIR/kiosk.sh|" "$DIR/whatsapp-doc-kiosk.desktop" \
  > "$HOME/.config/autostart/whatsapp-doc-kiosk.desktop"
log "Autostart configurado: la web se abrirá UNA vez en el navegador predeterminado en el próximo login (sin pantalla completa)"

# Acceso directo manual (reabrir si se cierra)
DESKTOP_DIR=$(xdg-user-dir DESKTOP 2>/dev/null || echo "$HOME/Desktop")
if [ -d "$DESKTOP_DIR" ]; then
  cat > "$DESKTOP_DIR/Receptor de documentos.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Receptor de documentos
Comment=Reabre el receptor de documentos de WhatsApp
Exec=sh -c 'xdg-open "$URL"'
Terminal=false
EOF
  chmod +x "$DESKTOP_DIR/Receptor de documentos.desktop" 2>/dev/null || true
  log "Acceso directo 'Receptor de documentos' creado en el escritorio"
fi

# ---------------------------------------------------------------------------
# 6) Esperar la web y abrirla para escanear el QR
# ---------------------------------------------------------------------------
log "Esperando la web en $URL…"
for _ in $(seq 1 30); do
  node -e "fetch('$URL/api/status').then(()=>process.exit(0)).catch(()=>process.exit(1))" >/dev/null 2>&1 && break
  sleep 1
done
xdg-open "$URL" >/dev/null 2>&1 || true

aviso info "Instalación lista ✅\n\n$URL se abrió en el navegador:\nescaneá el QR con WhatsApp (Dispositivos vinculados).\n\nEn el PRÓXIMO inicio de sesión la web se abrirá sola UNA vez en el navegador predeterminado (sin pantalla completa); si se cierra, reabrilá con el acceso directo del escritorio."
log "=== Listo ==="
