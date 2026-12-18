# Palco Karaokê — guia rápido

App de karaokê para Fire TV Stick, Android TV / Smart TV Android, celular e tablet Android (Android 5 ou mais novo).

O APK pronto está em [`PalcoKaraoke.apk`](PalcoKaraoke.apk).

| Início | Cantando | Nota | Celular |
|---|---|---|---|
| ![](capturas/1-inicio.png) | ![](capturas/2-cantando.png) | ![](capturas/3-nota.png) | ![](capturas/4-celular.png) |

## Instalar no Fire TV Stick 4K

1. No Fire Stick: **Configurações → Minha Fire TV → Opções do desenvolvedor → Instalar apps de fontes desconhecidas → ativar** (para o app que você vai usar abaixo).
   - Se "Opções do desenvolvedor" não aparecer: **Configurações → Minha Fire TV → Sobre**, clique 7 vezes no nome do aparelho.
2. Escolha um jeito de levar o arquivo `PalcoKaraoke.apk` para o Fire Stick:
   - **Pelo celular:** instale o app **"Send Files to TV"** no celular e no Fire Stick, e envie o APK.
   - **Pelo app Downloader:** coloque o APK num link de download direto (ex.: Dropbox) e abra esse link no app **Downloader** do Fire Stick.
   - **Pelo computador (ADB):** ative "Depuração ADB" nas opções do desenvolvedor e rode `adb connect IP-DO-FIRESTICK` e `adb install PalcoKaraoke.apk`.
3. Abra o **Palco Karaokê** em "Seus apps". Na primeira vez, permita o acesso aos arquivos.

> Atenção: o **Fire TV Stick 4K Select** (modelo de 2025 com Vega OS) não instala APKs. Todos os outros Fire Sticks 4K (Fire OS) funcionam.

## Instalar no celular ou tablet Android

Baixe o `PalcoKaraoke.apk` no aparelho, toque nele e permita "instalar apps desta fonte".

## Colocar músicas

- **Pelo celular (mais fácil):** no Palco, abra **Conectar celular**, aponte a câmera para o QR Code e vá na aba **⬆️ Enviar**. O celular precisa estar no mesmo Wi-Fi.
- **Pendrive / cartão:** qualquer pasta serve, e o nome da pasta vira categoria. Ex.: `Sertanejo/Artista - Música.mp4`.
- **No celular/tablet:** **Adicionar → Escolher arquivos**.

Nomes no formato `Artista - Música.mp4` ou `00123 - Artista - Música.mp4` (com código) são lidos automaticamente.

## Música normal → karaokê

- Vídeos e músicas normais têm a **voz removida na hora**. Use "Voz guia" no player para deixar um pouco da voz.
- A **letra sincronizada** é buscada sozinha na internet (LRCLIB). Se não achar, use **✨ Transformar em karaokê**: cole a letra pelo celular e sincronize apertando OK no começo de cada frase.
- Arquivos com "karaokê", "playback" ou "instrumental" no nome ou na pasta tocam sem remover nada.

### Limites honestos da remoção de voz

- Funciona bem em gravações de estúdio estéreo, onde a voz fica no centro.
- Gravações **ao vivo** removem pior.
- Arquivos **mono** não permitem remover a voz (o app avisa).
- Reverb e backing vocals espalhados podem sobrar baixinho.

## Controle remoto (Fire TV)

| Tecla | Na música |
|---|---|
| OK / ↑ / ↓ | mostra os controles (pausa, próxima, voz, tom, letra, canal) |
| ◀ / ▶ | volta / avança 10 s |
| ⏯ | pausa |
| ☰ | controles |
| Voltar | sair da música |

Os números do controle (se tiver) buscam a música pelo código.

## Nota

- **Celular/tablet:** ative **Ajustes → Dar nota pelo microfone**. A nota avalia ritmo, afinação e melodia.
- **Fire Stick/TV:** não têm microfone. Quem estiver na festa vota de 1 a 10 pelo celular (aba ❤️ Reagir). Se ninguém votar, aparece uma "nota surpresa" (dá para desligar nos Ajustes).

## Dicas

- Caixa de som **Bluetooth** atrasa o áudio. Ajuste em **Ajustes → Atraso padrão da letra** ou no player (**📝 Letra +/−**).
- Karaokês com voz guia num canal só: use **🎧 Canal E / Canal D** no player.
- Para instalar uma versão nova por cima, ela precisa ser assinada com a mesma chave (`keystore/palco.jks`). Por segurança, a chave **não fica no repositório**: guarde o arquivo `palco.jks` e coloque-o em `keystore/` antes de compilar. Sem ele, o `build.sh` cria uma chave nova, e aí é preciso desinstalar o app antigo antes de instalar o novo.

## Compilar de novo

```bash
./build.sh
```

Precisa de: `aapt`, `dalvik-exchange` (dx), `zipalign`, `apksigner`, JDK e `android.jar` (API 23). O APK sai em `build/PalcoKaraoke.apk`.
