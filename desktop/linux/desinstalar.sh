#!/bin/sh
# Remove o Palco Karaokê instalado pelo instalar.sh. Suas músicas e dados (~/.local/share/palco) ficam.
rm -rf "$HOME/.local/share/palco-karaoke" "$HOME/.local/bin/palco-karaoke" \
  "$HOME/.local/share/applications/palco-karaoke.desktop" "$HOME/.local/share/icons/hicolor/512x512/apps/palco-karaoke.png"
echo "Palco Karaokê removido. Para apagar também ranking, cantores e letras: rm -rf ~/.local/share/palco"
