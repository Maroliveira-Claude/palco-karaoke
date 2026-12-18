# Testes da interface

Rodam o app num navegador (Playwright), com tela de TV e de celular, contra o servidor de desenvolvimento (`dev/DevMain.java`).

```bash
# compilar e subir o servidor com uma pasta de músicas de teste
javac -d /tmp/palco-classes app/src/com/palco/karaoke/PalcoServer.java dev/DevMain.java
LANG=C.UTF-8 java -cp /tmp/palco-classes DevMain app/assets /caminho/musicas /tmp/palco-dados 8320
# em outro terminal
MEDIA=/caminho/musicas node dev/tests/t2.js
```

Os testes esperam as músicas de teste geradas com ffmpeg: "Artista Teste - Musica Normal (Official Video).mp4" (com .lrc), "Mono Artist - Mono Song.mp4" e "Banda X - Cancao So Audio.mp3".
