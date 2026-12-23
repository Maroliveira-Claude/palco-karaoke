package com.palco.karaoke;

import java.io.*;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.*;

/**
 * Palco Karaokê para Linux: liga o servidor local e abre a interface numa
 * janela própria do Chromium/Chrome/Brave/Edge (modo app) ou do Firefox (quiosque).
 * O programa termina quando a janela é fechada.
 *
 * Uso: palco [--sem-janela] [--porta N] [--navegador CAMINHO]
 */
public class LinuxMain {

    public static void main(String[] args) throws Exception {
        boolean noWindow = false;
        int port = 8320;
        String browserArg = System.getenv("PALCO_NAVEGADOR");
        for (int i = 0; i < args.length; i++) {
            if (args[i].equals("--sem-janela") || args[i].equals("--no-window")) noWindow = true;
            else if (args[i].equals("--porta") && i + 1 < args.length) port = Integer.parseInt(args[++i]);
            else if (args[i].equals("--navegador") && i + 1 < args.length) browserArg = args[++i];
            else if (args[i].equals("--help") || args[i].equals("-h")) {
                System.out.println("Uso: palco [--sem-janela] [--porta N] [--navegador CAMINHO]");
                return;
            }
        }

        String homeEnv = System.getenv("HOME");
        final File home = new File(homeEnv != null && !homeEnv.isEmpty() ? homeEnv : System.getProperty("user.home"));
        final File dataRoot = new File(xdg("XDG_DATA_HOME", new File(home, ".local/share").getPath()), "palco");
        dataRoot.mkdirs();
        final File assets = findAssets();
        if (assets == null) {
            System.err.println("Não encontrei a interface (pasta web). Reinstale o Palco.");
            System.exit(1);
        }

        // já está aberto? só abre outra janela
        File portFile = new File(dataRoot, "porta");
        Integer running = runningPort(portFile);
        if (running != null) {
            System.out.println("O Palco já está rodando na porta " + running);
            if (!noWindow) openWindow(running, dataRoot, browserArg, false);
            return;
        }

        final File musicDir = userDir(home, "MUSIC", "Música", "Music");
        final File uploadDir = new File(musicDir != null ? musicDir : home, "Palco");
        uploadDir.mkdirs();

        PalcoServer server = new PalcoServer(new PalcoServer.Host() {
            public InputStream openAsset(String path) throws IOException {
                File f = new File(assets, path).getCanonicalFile();
                if (!f.getPath().startsWith(assets.getCanonicalPath())) throw new FileNotFoundException(path);
                return new FileInputStream(f);
            }
            public File dataDir() { return new File(dataRoot, "dados"); }
            public File uploadDir() { return uploadDir; }
            public List<File> scanRoots() { return roots(home); }
            public void log(String m) { System.out.println("[palco] " + m); }
        });
        final int p = server.start(port);
        Files.write(portFile.toPath(), String.valueOf(p).getBytes(StandardCharsets.UTF_8));
        portFile.deleteOnExit();
        List<String> ips = PalcoServer.localIps();
        System.out.println("Palco Karaokê rodando em http://127.0.0.1:" + p + "/?device=desktop");
        if (!ips.isEmpty()) System.out.println("Celulares no mesmo Wi-Fi: http://" + ips.get(0) + ":" + p + "/r");

        if (noWindow) {
            Thread.currentThread().join();
            return;
        }
        boolean waited = openWindow(p, dataRoot, browserArg, true);
        if (!waited) {
            // navegador comum (não dá para saber quando fechou): fica rodando
            System.out.println("Feche este terminal (ou Ctrl+C) para encerrar o Palco.");
            Thread.currentThread().join();
        }
        server.stop();
        System.exit(0);
    }

    // ------------------------------------------------------------------ janela

    /** Abre a interface. Retorna true se esperou a janela fechar. */
    static boolean openWindow(int port, File dataRoot, String browserArg, boolean wait) throws Exception {
        String url = "http://127.0.0.1:" + port + "/?device=desktop";
        String[] chromes = {"chromium", "chromium-browser", "google-chrome-stable", "google-chrome", "brave", "brave-browser",
                "microsoft-edge-stable", "microsoft-edge", "vivaldi-stable", "vivaldi", "thorium-browser"};
        String browser = browserArg;
        if (browser == null) for (String c : chromes) { browser = which(c); if (browser != null) break; }
        boolean firefox = false;
        if (browser == null) {
            for (String c : new String[]{"firefox", "librewolf", "floorp", "zen-browser"}) {
                browser = which(c);
                if (browser != null) { firefox = true; break; }
            }
        } else if (browser.contains("firefox") || browser.contains("librewolf") || browser.contains("floorp") || browser.contains("zen")) {
            firefox = true;
        }
        List<String> cmd = new ArrayList<String>();
        if (browser != null && !firefox) {
            File profile = new File(dataRoot, "janela-chromium");
            cmd.addAll(Arrays.asList(browser, "--app=" + url, "--user-data-dir=" + profile.getAbsolutePath(),
                    "--autoplay-policy=no-user-gesture-required", "--no-first-run", "--no-default-browser-check",
                    "--disable-features=Translate,MediaRouter", "--start-maximized", "--class=palco-karaoke",
                    "--disable-background-networking", "--disable-component-update", "--disable-sync"));
            // No Wayland (GNOME) o Chromium ignora --class e a dock mostra um ícone genérico.
            // Pelo XWayland o nome da janela vira "palco-karaoke" e casa com o atalho.
            if (System.getenv("WAYLAND_DISPLAY") != null && System.getenv("DISPLAY") != null
                    && !"wayland".equals(System.getenv("PALCO_OZONE"))) {
                cmd.add("--ozone-platform=x11");
            }
        } else if (browser != null) {
            File profile = new File(dataRoot, "janela-firefox");
            profile.mkdirs();
            String prefs = "user_pref(\"media.autoplay.default\", 0);\n"
                    + "user_pref(\"media.autoplay.blocking_policy\", 0);\n"
                    + "user_pref(\"browser.shell.checkDefaultBrowser\", false);\n"
                    + "user_pref(\"browser.aboutwelcome.enabled\", false);\n"
                    + "user_pref(\"datareporting.policy.dataSubmissionEnabled\", false);\n"
                    + "user_pref(\"toolkit.telemetry.reportingpolicy.firstRun\", false);\n"
                    + "user_pref(\"dom.disable_window_close\", false);\n"
                    + "user_pref(\"dom.allow_scripts_to_close_windows\", true);\n";
            Files.write(new File(profile, "user.js").toPath(), prefs.getBytes(StandardCharsets.UTF_8));
            cmd.addAll(Arrays.asList(browser, "--new-instance", "--name", "palco-karaoke", "--class", "palco-karaoke",
                    "--profile", profile.getAbsolutePath(), "--kiosk", url));
        } else {
            String xdg = which("xdg-open");
            if (xdg == null) {
                System.out.println("Abra no navegador: " + url);
                return false;
            }
            System.out.println("Nenhum Chromium/Firefox encontrado; abrindo no navegador padrão.");
            new ProcessBuilder(xdg, url).inheritIO().start();
            return false;
        }
        ProcessBuilder pb = new ProcessBuilder(cmd);
        pb.redirectErrorStream(true);
        pb.redirectOutput(new File(dataRoot, "navegador.log"));
        Process proc = pb.start();
        if (!wait) return false;
        long t0 = System.currentTimeMillis();
        int code = proc.waitFor();
        // saiu rápido demais: o navegador repassou para uma janela já aberta
        if (System.currentTimeMillis() - t0 < 3000) {
            System.out.println("O navegador abriu em outra janela (código " + code + ").");
            return false;
        }
        return true;
    }

    // ------------------------------------------------------------------ pastas

    static List<File> roots(File home) {
        LinkedHashSet<File> set = new LinkedHashSet<File>();
        File music = userDir(home, "MUSIC", "Música", "Music");
        File videos = userDir(home, "VIDEOS", "Vídeos", "Videos");
        File down = userDir(home, "DOWNLOAD", "Downloads", "Transferências");
        for (File f : new File[]{music, videos, down, new File(home, "Karaoke"), new File(home, "Karaokê")}) {
            if (f != null && f.isDirectory()) set.add(f);
        }
        // pendrives e HDs externos
        String user = System.getProperty("user.name");
        for (String base : new String[]{"/run/media/" + user, "/media/" + user, "/media", "/mnt"}) {
            File[] kids = new File(base).listFiles();
            if (kids == null) continue;
            for (File k : kids) if (k.isDirectory() && k.canRead() && !k.getName().equals(user)) set.add(k);
        }
        return new ArrayList<File>(set);
    }

    /** Pasta do usuário (xdg-user-dir) ou um dos nomes comuns. */
    static File userDir(File home, String xdgName, String... names) {
        try {
            File cfg = new File(xdg("XDG_CONFIG_HOME", new File(home, ".config").getPath()), "user-dirs.dirs");
            if (cfg.exists()) {
                for (String line : Files.readAllLines(cfg.toPath(), StandardCharsets.UTF_8)) {
                    line = line.trim();
                    if (line.startsWith("XDG_" + xdgName + "_DIR=")) {
                        String v = line.substring(line.indexOf('=') + 1).replace("\"", "").replace("$HOME", home.getPath());
                        File f = new File(v);
                        if (f.isDirectory() && !f.equals(home)) return f;
                    }
                }
            }
        } catch (IOException ignored) {}
        for (String n : names) {
            File f = new File(home, n);
            if (f.isDirectory()) return f;
        }
        return null;
    }

    static File findAssets() {
        List<String> candidates = new ArrayList<String>();
        String env = System.getenv("PALCO_WEB");
        if (env != null) candidates.add(env);
        try {
            File jar = new File(LinuxMain.class.getProtectionDomain().getCodeSource().getLocation().toURI());
            candidates.add(new File(jar.getParentFile(), "assets").getPath());
        } catch (Exception ignored) {}
        candidates.add("/usr/share/palco-karaoke/assets");
        candidates.add((System.getenv("HOME") != null ? System.getenv("HOME") : System.getProperty("user.home")) + "/.local/share/palco-karaoke/assets");
        for (String c : candidates) {
            File f = new File(c);
            if (new File(f, "web/index.html").exists()) return f;
        }
        return null;
    }

    static String xdg(String var, String def) {
        String v = System.getenv(var);
        return v == null || v.isEmpty() ? def : v;
    }

    static String which(String name) {
        String path = System.getenv("PATH");
        if (path == null) return null;
        for (String dir : path.split(":")) {
            File f = new File(dir, name);
            if (f.isFile() && f.canExecute()) return f.getAbsolutePath();
        }
        return null;
    }

    static Integer runningPort(File portFile) {
        try {
            if (!portFile.exists()) return null;
            int p = Integer.parseInt(new String(Files.readAllBytes(portFile.toPath()), StandardCharsets.UTF_8).trim());
            HttpURLConnection c = (HttpURLConnection) new URL("http://127.0.0.1:" + p + "/api/info").openConnection();
            c.setConnectTimeout(800);
            c.setReadTimeout(800);
            if (c.getResponseCode() == 200) return p;
        } catch (Exception ignored) {}
        return null;
    }
}
