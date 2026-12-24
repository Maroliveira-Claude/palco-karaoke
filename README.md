# Palco Karaokê — guia rápido

App de karaokê para Fire TV Stick, Android TV / Smart TV Android, celular e tablet Android (Android 5 ou mais novo), e também para computador com **Linux** (Arch e derivados, ou qualquer distribuição com Java).

- Android / Fire TV: [`PalcoKaraoke.apk`](PalcoKaraoke.apk)
- Linux: [`dist/palco-karaoke-linux-1.7.0.tar.gz`](dist/palco-karaoke-linux-1.7.0.tar.gz) + [`dist/PKGBUILD`](dist/PKGBUILD)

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

## Instalar no Linux (Arch e derivados)

Precisa de **Java 17 ou mais novo** e de um navegador. Com Chromium, Chrome, Brave ou Edge, o app abre numa janela própria. O Firefox também funciona, em tela cheia.

```bash
sudo pacman -S --needed jre-openjdk chromium
```

**Opção 1: pacote do pacman (para todos os usuários)**: na pasta do `PKGBUILD` (se o `.tar.gz` não estiver junto, ele é baixado do GitHub):

```bash
makepkg -si
```

**Opção 2: só para o seu usuário (sem senha de administrador)**:

```bash
tar xzf palco-karaoke-linux-1.7.0.tar.gz
cd palco-karaoke-linux-1.7.0
./instalar.sh
```

Depois procure **Palco Karaokê** no menu de aplicativos, ou rode `palco-karaoke` no terminal. Fechar a janela encerra o app.

- **Músicas:** a biblioteca é a pasta `~/Músicas/Palco`, mais as pastas que você adicionar em **Pastas de músicas** e os pendrives/HDs conectados (`/run/media/...`).
- **Celular como controle:** funciona igual (QR Code na tela, mesmo Wi-Fi). Se tiver firewall ligado, libere a porta 8320: `sudo ufw allow 8320/tcp` ou `sudo firewall-cmd --add-port=8320/tcp`.
- **Nota pelo microfone:** ative em **Ajustes**. Usa o microfone padrão do sistema (PipeWire/PulseAudio).
- **Teclado:** setas e Enter navegam, Esc volta. O mouse também funciona.
- **Opções:** `palco-karaoke --sem-janela` só liga o servidor (abra `http://127.0.0.1:8320/?device=desktop` em qualquer navegador). `--navegador /caminho` escolhe o navegador. `--porta N` troca a porta.
- **Dados** (cantores, ranking, letras): `~/.local/share/palco`. Para desinstalar: `sudo pacman -R palco-karaoke` ou `./desinstalar.sh`.

Para gerar o pacote Linux de novo: `./build-linux.sh` (saída em `dist/`).

## Colocar músicas

- **Pelo celular (mais fácil):** no Palco, abra **Conectar celular**, aponte a câmera para o QR Code e vá na aba **⬆️ Enviar**. O celular precisa estar no mesmo Wi-Fi.
- **Pendrive / cartão:** qualquer pasta serve, e o nome da pasta vira categoria. Ex.: `Sertanejo/Artista - Música.mp4`.
- **No celular/tablet:** **Adicionar → Escolher arquivos**.

Nomes no formato `Artista - Música.mp4` ou `00123 - Artista - Música.mp4` (com código) são lidos automaticamente.
Títulos de canais de karaokê também são entendidos sozinhos: `Karaokê - Música - Artista`, `Música - Artista (Karaokê Version)`, `KARAOKÊ | Música - Artista`, `Música (Artista) - Karaokê` etc. O Palco descobre a ordem certa entre artista e música pelos outros arquivos da biblioteca e, com internet, conferindo no banco de letras. Se ainda assim errar, use ✏️ Editar informações.

## Biblioteca: de onde vêm as músicas

Como o KaraFun e outros apps do mercado, o Palco mostra só as músicas das pastas que você escolhe. Ele não vasculha o computador inteiro.

- **Pasta do Palco**: sempre faz parte da biblioteca. No Linux é `~/Músicas/Palco` (ou `~/Música/Palco`). No Android é a pasta `Palco` do armazenamento. As músicas adicionadas pelo app e pelo celular vão para ela.
- **Outras pastas**: **Biblioteca → 📁 Pastas de músicas → ➕ Adicionar pasta**. Para tirar, use **Remover da lista**. Os arquivos continuam no computador.
- **Pendrives e cartões**: são lidos automaticamente (dá para desligar na mesma tela).
- **A biblioteca se atualiza sozinha** em alguns segundos quando um arquivo entra, sai ou é baixado de novo.
- **Remover uma música**: abra a música → **🗑 Remover música** (apaga o arquivo da pasta do Palco). Músicas de outras pastas ou de pendrives podem ser **ocultadas**.

## Música normal → karaokê

- Vídeos e músicas normais têm a **voz removida na hora**. Use "Voz guia" no player para deixar um pouco da voz.
- A **letra sincronizada** é buscada sozinha na internet (LRCLIB). Se não achar, use **✨ Transformar em karaokê**: cole a letra pelo celular e sincronize apertando OK no começo de cada frase.
- Arquivos com "karaokê", "playback" ou "instrumental" no nome ou na pasta tocam sem remover nada.

### Limites honestos da remoção de voz

- Funciona bem em gravações de estúdio estéreo, onde a voz fica no centro.
- Gravações **ao vivo** removem pior.
- Arquivos **mono** não permitem remover a voz (o app avisa).
- Reverb e backing vocals espalhados podem sobrar baixinho.

## Jeito recomendado: só o áudio do karaokê

1. Baixe o karaokê do YouTube **só como áudio** (no ClipGrab, formato **MP3**), por exemplo `LS Jack - Carla (Karaokê).mp3`, na pasta do Palco.
2. Pronto: o Palco busca a letra sincronizada, analisa o som uma vez, acerta sozinho onde a música começa **e a velocidade** (karaokês um pouco mais rápidos ou lentos que a gravação original) e toca com o Fundo do Palco.

Arquivos só de áudio sempre usam o Fundo do Palco.

## Tudo automático

Salvou uma música na pasta do Palco (com o app aberto ou fechado)? Sem clicar em nada, o Palco encontra o arquivo, busca a letra, acerta o tempo dela, gera a capa e corrige a ordem artista/música.

## Recursos de festa

- **⏩ Andamento**: no player, 🐢/🐇 deixa a música de 80% a 120% da velocidade sem mudar o tom (a letra acompanha).
- **🎶 Playlists**: abra uma música → 🎶 Playlist. Na playlist: ▶ Pôr todas na fila, 🔀 Embaralhar, renomear, reordenar.
- **🎵 Música de intervalo**: músicas na pasta `Intervalo` (dentro da pasta do Palco, ou celular → Enviar) tocam baixinho na chamada do próximo cantor e na tela da nota. Ajustes → Intervalo entre cantores.
- **🔤 Aparência da letra**: Ajustes → tamanho (pequena a enorme), cor da letra cantada e posição (embaixo ou no meio).
- **📺 Tela do público** (computador): botão no topo abre uma segunda janela só com a música e a letra. Arraste para a TV/projetor e dê dois cliques para tela cheia; você controla tudo no monitor do PC.

## Fundo do Palco (sem logos e propagandas dos canais)

Em **Ajustes → Fundo durante a música → Fundo do Palco** (ou no botão **🖼** do player, por música), o Palco usa só o som do vídeo e desenha:
- um fundo animado: **🎄 Natal** (automático em dezembro), **💜 Neon**, **🪩 Discoteca**, **🌅 Luau** ou **🖼 Minhas fotos**;
- a letra sincronizada do Palco (buscada na internet) e só o nome **Palco Karaokê** no canto.

**Minhas fotos**: coloque fotos (JPG/PNG) ou vídeos curtos (MP4) na pasta `Fundos` dentro da pasta do Palco, ou envie pelo celular (aba **Enviar → Enviar fundos**).

**Tempo da letra automático**: quando a letra é encontrada, o Palco analisa o som do arquivo uma vez (sem tocar), descobre onde a música realmente começa (pulando vinhetas e cenas iniciais) e se ela é um pouco mais rápida ou lenta que a gravação da letra, e acerta sozinho. O botão **🤖 Auto** refaz o cálculo.

**Se ainda ficar fora do tempo**: no player, toque em **🎯 Acertar** e aperte **OK** (ou clique, ou **✋ Agora!** no celular) quando o cantor deveria começar a primeira frase. O ajuste fica salvo para a música. **📝 Letra −/+** faz o ajuste fino.

**Cortes**: no player, **✂️ Começar daqui** e **Terminar aqui** pulam as vinhetas de "inscreva-se" do começo e do fim. O **✕** tira os cortes.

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
