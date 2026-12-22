#!/bin/sh
# Instala o Palco Karaokê só para o seu usuário (não precisa de senha de administrador).
set -e
cd "$(dirname "$0")"
DEST="$HOME/.local/share/palco-karaoke"
mkdir -p "$DEST" "$HOME/.local/bin" "$HOME/.local/share/applications" "$HOME/.local/share/icons/hicolor/512x512/apps"
rm -rf "$DEST/assets"
cp -r palco-karaoke.jar assets "$DEST/"
install -m 755 palco-karaoke "$HOME/.local/bin/palco-karaoke"
sed "s|^Exec=palco-karaoke|Exec=$HOME/.local/bin/palco-karaoke|" palco-karaoke.desktop > "$HOME/.local/share/applications/palco-karaoke.desktop"
cp palco-karaoke.png "$HOME/.local/share/icons/hicolor/512x512/apps/palco-karaoke.png"
command -v update-desktop-database >/dev/null && update-desktop-database "$HOME/.local/share/applications" 2>/dev/null || true
command -v gtk-update-icon-cache >/dev/null && gtk-update-icon-cache -q "$HOME/.local/share/icons/hicolor" 2>/dev/null || true
echo "✅ Palco Karaokê instalado. Procure por \"Palco\" no menu de aplicativos."
command -v java >/dev/null || echo "⚠️  Falta o Java:      sudo pacman -S jre-openjdk"
if ! command -v chromium >/dev/null && ! command -v google-chrome-stable >/dev/null && ! command -v brave >/dev/null && ! command -v firefox >/dev/null; then
  echo "⚠️  Falta um navegador: sudo pacman -S chromium"
fi
