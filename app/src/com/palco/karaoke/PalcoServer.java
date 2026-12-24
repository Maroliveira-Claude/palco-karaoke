package com.palco.karaoke;

import java.io.*;
import java.net.*;
import java.nio.charset.Charset;
import java.util.*;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Servidor HTTP local do Palco. Java puro (sem APIs Android) para poder ser
 * testado no computador. Serve a interface, os arquivos de mídia (com Range),
 * guarda dados do app e faz a ponte entre os celulares (controle remoto) e a TV.
 *
 * Rotas marcadas como "local" só respondem para 127.0.0.1 (o próprio aparelho).
 */
public class PalcoServer {

    public interface Host {
        InputStream openAsset(String path) throws IOException;
        File dataDir();
        File uploadDir();
        /** Pendrives, cartões e HDs externos conectados agora. */
        List<File> removableRoots();
        /** Onde o seletor de pastas começa (pasta pessoal, armazenamento interno, pendrives). */
        List<File> browseRoots();
        void log(String msg);
    }

    static final Charset UTF8 = Charset.forName("UTF-8");
    static final String[] VIDEO_EXT = {"mp4", "m4v", "mkv", "webm", "mov", "3gp"};
    static final String[] AUDIO_EXT = {"mp3", "m4a", "aac", "ogg", "opus", "wav", "flac"};
    static final long MAX_UPLOAD = 6L * 1024 * 1024 * 1024;

    private final Host host;
    private ServerSocket serverSocket;
    private final ExecutorService pool = Executors.newCachedThreadPool();
    private volatile boolean running;
    private int port;

    // Biblioteca
    private final Object libLock = new Object();
    private final Map<String, File> idToFile = new HashMap<String, File>();
    private String libraryJson = null;

    // Ponte celular <-> TV
    private final Object evLock = new Object();
    private final ArrayList<long[]> evSeq = new ArrayList<long[]>();
    private final ArrayList<String> evData = new ArrayList<String>();
    private long seq = 0;
    private volatile String stateJson = "{}";
    private volatile String publicLibJson = "[]";

    public PalcoServer(Host host) {
        this.host = host;
    }

    public int start(int preferredPort) throws IOException {
        IOException last = null;
        for (int p = preferredPort; p < preferredPort + 20; p++) {
            try {
                ServerSocket ss = new ServerSocket();
                ss.setReuseAddress(true);
                ss.bind(new InetSocketAddress(p));
                serverSocket = ss;
                port = p;
                break;
            } catch (IOException e) {
                last = e;
            }
        }
        if (serverSocket == null) throw last != null ? last : new IOException("sem porta");
        running = true;
        Thread t = new Thread(new Runnable() {
            public void run() { acceptLoop(); }
        }, "palco-accept");
        t.setDaemon(true);
        t.start();
        host.log("Servidor na porta " + port);
        return port;
    }

    public int getPort() { return port; }

    public void stop() {
        running = false;
        try { if (serverSocket != null) serverSocket.close(); } catch (IOException ignored) {}
        pool.shutdownNow();
    }

    private void acceptLoop() {
        while (running) {
            try {
                final Socket s = serverSocket.accept();
                pool.execute(new Runnable() {
                    public void run() { handle(s); }
                });
            } catch (IOException e) {
                if (!running) return;
            }
        }
    }

    // ------------------------------------------------------------------ HTTP

    static class Req {
        String method, path, query = "";
        Map<String, String> headers = new HashMap<String, String>();
        Map<String, String> params = new HashMap<String, String>();
        InputStream body;
        long contentLength = -1;
        boolean local;
        String remoteIp;
    }

    private void handle(Socket s) {
        try {
            s.setSoTimeout(60000);
            s.setTcpNoDelay(true);
            InputStream in = new BufferedInputStream(s.getInputStream(), 16384);
            OutputStream out = new BufferedOutputStream(s.getOutputStream(), 65536);
            Req r = parse(in);
            if (r == null) { s.close(); return; }
            r.local = s.getInetAddress().isLoopbackAddress();
            r.remoteIp = s.getInetAddress().getHostAddress();
            try {
                route(r, out);
            } catch (SocketException e) {
                // cliente fechou a conexão (comum em streaming de vídeo)
            } catch (Exception e) {
                host.log("Erro em " + r.path + ": " + e);
                try { sendText(out, 500, "text/plain", "erro interno"); } catch (Exception ignored) {}
            }
            out.flush();
        } catch (Exception ignored) {
        } finally {
            try { s.close(); } catch (IOException ignored) {}
        }
    }

    private Req parse(InputStream in) throws IOException {
        ByteArrayOutputStream head = new ByteArrayOutputStream();
        int state = 0, b;
        while ((b = in.read()) != -1) {
            head.write(b);
            if (head.size() > 32768) return null;
            if (b == '\r' && (state == 0 || state == 2)) state++;
            else if (b == '\n' && (state == 1 || state == 3)) { state++; if (state == 4) break; }
            else state = 0;
        }
        if (state != 4) return null;
        String[] lines = new String(head.toByteArray(), UTF8).split("\r\n");
        String[] first = lines[0].split(" ");
        if (first.length < 2) return null;
        Req r = new Req();
        r.method = first[0].toUpperCase(Locale.ROOT);
        String target = first[1];
        int q = target.indexOf('?');
        if (q >= 0) { r.query = target.substring(q + 1); target = target.substring(0, q); }
        r.path = URLDecoder.decode(target.replace("+", "%2B"), "UTF-8");
        for (int i = 1; i < lines.length; i++) {
            int c = lines[i].indexOf(':');
            if (c > 0) r.headers.put(lines[i].substring(0, c).trim().toLowerCase(Locale.ROOT), lines[i].substring(c + 1).trim());
        }
        for (String kv : r.query.split("&")) {
            if (kv.isEmpty()) continue;
            int e = kv.indexOf('=');
            String k = e >= 0 ? kv.substring(0, e) : kv;
            String v = e >= 0 ? kv.substring(e + 1) : "";
            r.params.put(URLDecoder.decode(k, "UTF-8"), URLDecoder.decode(v, "UTF-8"));
        }
        String cl = r.headers.get("content-length");
        if (cl != null) try { r.contentLength = Long.parseLong(cl); } catch (NumberFormatException ignored) {}
        r.body = in;
        return r;
    }

    private void route(Req r, OutputStream out) throws IOException {
        String p = r.path;
        // ---------- interface
        if (p.equals("/") || p.equals("/index.html")) { sendAsset(out, "web/index.html"); return; }
        if (p.equals("/r") || p.equals("/remote")) { sendAsset(out, "web/remote.html"); return; }
        if (p.startsWith("/web/")) {
            String a = p.substring(1);
            if (a.contains("..")) { sendText(out, 400, "text/plain", "bad"); return; }
            sendAsset(out, a);
            return;
        }
        if (p.equals("/favicon.ico")) { sendText(out, 404, "text/plain", ""); return; }

        // ---------- rotas abertas para os celulares
        if (p.equals("/api/info")) { sendJson(out, infoJson()); return; }
        if (p.equals("/api/state")) {
            if (r.method.equals("POST")) {
                if (!r.local) { forbidden(out); return; }
                stateJson = readBodyString(r, 2 * 1024 * 1024);
                sendJson(out, "{\"ok\":true}");
            } else sendJson(out, stateJson);
            return;
        }
        if (p.equals("/api/remote/library")) { sendJson(out, publicLibJson); return; }
        if (p.equals("/api/remote/event") && r.method.equals("POST")) {
            String body = readBodyString(r, 64 * 1024);
            pushEvent(r.remoteIp, body);
            sendJson(out, "{\"ok\":true}");
            return;
        }
        if (p.equals("/api/remote/upload") && r.method.equals("POST")) { handleUpload(r, out); return; }

        // ---------- daqui para baixo, só o próprio aparelho
        if (!r.local) { forbidden(out); return; }

        if (p.equals("/api/library")) {
            boolean rescan = "1".equals(r.params.get("rescan"));
            sendJson(out, library(rescan));
            return;
        }
        if (p.equals("/api/publiclib") && r.method.equals("POST")) {
            publicLibJson = readBodyString(r, 8 * 1024 * 1024);
            sendJson(out, "{\"ok\":true}");
            return;
        }
        if (p.startsWith("/media/")) { sendMedia(r, out, p.substring(7)); return; }
        if (p.startsWith("/api/delete/") && r.method.equals("POST")) { handleDelete(out, p.substring(12)); return; }
        if (p.equals("/api/sources")) {
            if (r.method.equals("POST")) {
                saveSources(readBodyString(r, 256 * 1024));
                synchronized (libLock) { libraryJson = null; }
                sendJson(out, "{\"ok\":true}");
            } else sendJson(out, sourcesJson());
            return;
        }
        if (p.equals("/api/fs")) { sendJson(out, browse(r.params.get("path"))); return; }
        if (p.equals("/api/backgrounds")) { sendJson(out, backgroundsJson("intervalo".equals(r.params.get("kind")))); return; }
        if (p.startsWith("/bg/")) {
            String name = p.substring(4);
            File dir = "intervalo".equals(r.params.get("kind")) ? intervalDir() : backgroundsDir();
            File f = new File(dir, name);
            if (name.contains("/") || name.contains("..") || !f.isFile()) { sendText(out, 404, "text/plain", ""); return; }
            sendFile(r, out, f);
            return;
        }
        if (p.startsWith("/api/sidecar/")) {
            File f = fileForId(p.substring(13));
            File lrc = f == null ? null : sidecar(f);
            if (lrc == null) { sendText(out, 404, "text/plain", ""); return; }
            sendBytes(out, 200, "text/plain; charset=utf-8", readAll(new FileInputStream(lrc), 2 * 1024 * 1024), null);
            return;
        }
        if (p.startsWith("/api/data/")) { handleData(r, out, p.substring(10)); return; }
        if (p.equals("/api/events")) {
            long since = 0;
            try { since = Long.parseLong(r.params.get("since")); } catch (Exception ignored) {}
            sendJson(out, eventsSince(since));
            return;
        }
        if (p.equals("/api/lyrics")) { handleLyrics(r, out); return; }
        if (p.equals("/api/import") && r.method.equals("POST")) { handleUpload(r, out); return; }
        sendText(out, 404, "text/plain", "não encontrado");
    }

    private void forbidden(OutputStream out) throws IOException {
        sendText(out, 403, "text/plain", "proibido");
    }

    // ------------------------------------------------------------------ dados

    private void handleData(Req r, OutputStream out, String name) throws IOException {
        if (!name.matches("[A-Za-z0-9_\\-]{1,100}")) { sendText(out, 400, "text/plain", "nome inválido"); return; }
        File dir = host.dataDir();
        dir.mkdirs();
        File f = new File(dir, name + ".dat");
        if (r.method.equals("POST")) {
            byte[] body = readBody(r, 20 * 1024 * 1024);
            File tmp = new File(dir, name + ".tmp");
            FileOutputStream fo = new FileOutputStream(tmp);
            try { fo.write(body); fo.getFD().sync(); } finally { fo.close(); }
            if (!tmp.renameTo(f)) { f.delete(); tmp.renameTo(f); }
            sendJson(out, "{\"ok\":true}");
        } else if (r.method.equals("DELETE")) {
            f.delete();
            sendJson(out, "{\"ok\":true}");
        } else {
            if (!f.exists()) { sendBytes(out, 200, "text/plain; charset=utf-8", new byte[0], "X-Palco-Missing: 1\r\n"); return; }
            sendBytes(out, 200, "text/plain; charset=utf-8", readAll(new FileInputStream(f), 50 * 1024 * 1024), null);
        }
    }

    // ------------------------------------------------------------------ eventos

    private void pushEvent(String from, String raw) {
        synchronized (evLock) {
            seq++;
            evSeq.add(new long[]{seq, System.currentTimeMillis()});
            evData.add("{\"seq\":" + seq + ",\"from\":" + q(from) + ",\"data\":" + q(raw) + "}");
            while (evData.size() > 500) { evData.remove(0); evSeq.remove(0); }
        }
    }

    private String eventsSince(long since) {
        StringBuilder sb = new StringBuilder();
        synchronized (evLock) {
            sb.append("{\"seq\":").append(seq).append(",\"events\":[");
            boolean first = true;
            for (int i = 0; i < evData.size(); i++) {
                if (evSeq.get(i)[0] > since) {
                    if (!first) sb.append(',');
                    sb.append(evData.get(i));
                    first = false;
                }
            }
        }
        return sb.append("]}").toString();
    }

    // ------------------------------------------------------------------ upload

    private void handleUpload(Req r, OutputStream out) throws IOException {
        boolean fundo = "fundo".equals(r.params.get("kind"));
        boolean intervalo = "intervalo".equals(r.params.get("kind"));
        String name = fundo ? sanitizeBackgroundName(r.params.get("name")) : sanitizeName(r.params.get("name"));
        if (intervalo && name != null && ext(name).equals("lrc")) name = null;
        if (name == null) { sendText(out, 400, "application/json", "{\"error\":\"Tipo de arquivo não suportado\"}"); return; }
        if (r.contentLength <= 0 || r.contentLength > MAX_UPLOAD) { sendText(out, 400, "application/json", "{\"error\":\"Tamanho inválido\"}"); return; }
        File dir = fundo ? backgroundsDir() : intervalo ? intervalDir() : host.uploadDir();
        dir.mkdirs();
        File dest = uniqueFile(dir, name);
        File part = new File(dir, dest.getName() + ".part");
        long remaining = r.contentLength;
        byte[] buf = new byte[65536];
        FileOutputStream fo = new FileOutputStream(part);
        try {
            while (remaining > 0) {
                int n = r.body.read(buf, 0, (int) Math.min(buf.length, remaining));
                if (n < 0) break;
                fo.write(buf, 0, n);
                remaining -= n;
            }
        } finally {
            fo.close();
        }
        if (remaining > 0) {
            part.delete();
            sendText(out, 400, "application/json", "{\"error\":\"Envio incompleto\"}");
            return;
        }
        part.renameTo(dest);
        synchronized (libLock) { libraryJson = null; }
        // Arquivo .lrc enviado junto: não é música, mas é aceito (letra)
        pushEvent("server", "{\"type\":\"" + (fundo ? "bg_uploaded" : intervalo ? "bgm_uploaded" : "uploaded") + "\",\"file\":" + q(dest.getName()) + ",\"path\":" + q(dest.getAbsolutePath()) + "}");
        sendJson(out, "{\"ok\":true,\"file\":" + q(dest.getName()) + "}");
        host.log("Recebido: " + dest);
    }

    /** Apaga um arquivo, mas só se ele estiver dentro da pasta do Palco (para onde vão os envios). */
    private void handleDelete(OutputStream out, String id) throws IOException {
        File f = fileForId(id);
        File up = host.uploadDir();
        if (f == null || up == null) { sendText(out, 404, "application/json", "{\"error\":\"não encontrado\"}"); return; }
        String fc = f.getCanonicalPath(), uc = up.getCanonicalPath();
        if (!fc.startsWith(uc + File.separator)) { sendText(out, 403, "application/json", "{\"error\":\"só arquivos da pasta do Palco podem ser apagados\"}"); return; }
        File lrc = sidecar(f);
        boolean ok = f.delete();
        if (ok && lrc != null) lrc.delete();
        synchronized (libLock) { libraryJson = null; idToFile.remove(id); }
        sendJson(out, "{\"ok\":" + ok + "}");
    }

    static String sanitizeName(String n) {
        if (n == null) return null;
        n = n.replace('\\', '/');
        n = n.substring(n.lastIndexOf('/') + 1);
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < n.length(); i++) {
            char c = n.charAt(i);
            if (Character.isLetterOrDigit(c) || " ._-()[]&,'!".indexOf(c) >= 0) sb.append(c);
            else sb.append('_');
        }
        String s = sb.toString().trim();
        while (s.startsWith(".")) s = s.substring(1);
        if (s.length() > 150) {
            String ext = ext(s);
            s = s.substring(0, 140) + "." + ext;
        }
        String e = ext(s);
        if (!isMedia(e) && !e.equals("lrc")) return null;
        return s;
    }

    static final String[] IMAGE_EXT = {"jpg", "jpeg", "png", "webp", "gif"};
    static boolean isImage(String e) { return Arrays.asList(IMAGE_EXT).contains(e); }

    static String sanitizeBackgroundName(String n) {
        if (n == null) return null;
        String e = ext(n);
        if (!isImage(e) && !e.equals("mp4") && !e.equals("webm")) return null;
        // reaproveita a limpeza de nome das músicas trocando a extensão temporariamente
        String base = n.substring(0, n.length() - e.length()) + "mp4";
        String clean = sanitizeName(base);
        return clean == null ? null : clean.substring(0, clean.length() - 3) + e;
    }

    private File backgroundsDir() {
        File up = host.uploadDir();
        return new File(up == null ? host.dataDir() : up, "Fundos");
    }

    private File intervalDir() {
        File up = host.uploadDir();
        return new File(up == null ? host.dataDir() : up, "Intervalo");
    }

    private String backgroundsJson(boolean intervalo) {
        File dir = intervalo ? intervalDir() : backgroundsDir();
        StringBuilder sb = new StringBuilder("{\"dir\":").append(q(dir.getAbsolutePath())).append(",\"items\":[");
        File[] list = dir.listFiles();
        boolean first = true;
        if (list != null) {
            Arrays.sort(list);
            for (File f : list) {
                if (!f.isFile() || f.getName().startsWith(".")) continue;
                String e = ext(f.getName());
                String type = intervalo ? (isMedia(e) ? "audio" : null)
                        : isImage(e) ? "image" : (e.equals("mp4") || e.equals("webm")) ? "video" : null;
                if (type == null) continue;
                if (!first) sb.append(',');
                first = false;
                try {
                    sb.append("{\"name\":").append(q(f.getName())).append(",\"type\":").append(q(type))
                      .append(",\"url\":").append(q("/bg/" + URLEncoder.encode(f.getName(), "UTF-8").replace("+", "%20") + (intervalo ? "?kind=intervalo" : ""))).append('}');
                } catch (UnsupportedEncodingException ignored) {}
            }
        }
        return sb.append("]}").toString();
    }

    static File uniqueFile(File dir, String name) {
        File f = new File(dir, name);
        if (!f.exists()) return f;
        String base = name.substring(0, name.lastIndexOf('.'));
        String e = ext(name);
        for (int i = 2; i < 1000; i++) {
            f = new File(dir, base + " (" + i + ")." + e);
            if (!f.exists()) return f;
        }
        return new File(dir, base + " " + System.currentTimeMillis() + "." + e);
    }

    // ------------------------------------------------------------------ biblioteca

    static String ext(String name) {
        int d = name.lastIndexOf('.');
        return d < 0 ? "" : name.substring(d + 1).toLowerCase(Locale.ROOT);
    }

    static boolean isVideo(String e) { return Arrays.asList(VIDEO_EXT).contains(e); }
    static boolean isAudio(String e) { return Arrays.asList(AUDIO_EXT).contains(e); }
    static boolean isMedia(String e) { return isVideo(e) || isAudio(e); }

    static String idFor(String path) {
        long h = 0xcbf29ce484222325L;
        for (int i = 0; i < path.length(); i++) {
            h ^= path.charAt(i);
            h *= 0x100000001b3L;
        }
        return Long.toHexString(h);
    }

    private File fileForId(String id) {
        synchronized (libLock) {
            if (idToFile.isEmpty()) library(false);
            return idToFile.get(id);
        }
    }

    static File sidecar(File media) {
        String n = media.getName();
        int d = n.lastIndexOf('.');
        String base = d < 0 ? n : n.substring(0, d);
        File a = new File(media.getParentFile(), base + ".lrc");
        if (a.exists()) return a;
        File b = new File(media.getParentFile(), base + ".LRC");
        return b.exists() ? b : null;
    }

    public String library(boolean rescan) {
        synchronized (libLock) {
            if (libraryJson != null && !rescan) return libraryJson;
            idToFile.clear();
            Set<String> seen = new HashSet<String>();
            StringBuilder sb = new StringBuilder("[");
            int[] count = {0};
            Sources src = loadSources();
            List<File> roots = new ArrayList<File>();
            List<String> kinds = new ArrayList<String>();
            File up = host.uploadDir();
            if (up != null) { roots.add(up); kinds.add("palco"); }
            for (String f : src.folders) { roots.add(new File(f)); kinds.add("pasta"); }
            if (src.usb) for (File r : host.removableRoots()) { roots.add(r); kinds.add("usb"); }
            for (int i = 0; i < roots.size(); i++) {
                File root = roots.get(i);
                if (root == null || !root.isDirectory()) continue;
                String canon;
                try { canon = root.getCanonicalPath(); } catch (IOException e) { canon = root.getAbsolutePath(); }
                if (!seen.add(canon)) continue;
                walk(root, root, 0, sb, count, seen, kinds.get(i));
            }
            sb.append("]");
            libraryJson = sb.toString();
            host.log("Biblioteca: " + count[0] + " arquivos");
            return libraryJson;
        }
    }

    private void walk(File root, File dir, int depth, StringBuilder sb, int[] count, Set<String> seen, String kind) {
        if (depth > 8 || count[0] > 60000) return;
        File[] list = dir.listFiles();
        if (list == null) return;
        Arrays.sort(list);
        for (File f : list) {
            String n = f.getName();
            if (n.startsWith(".")) continue;
            if (f.isDirectory()) {
                if (depth == 0 && (n.equals("Android") || n.equals("LOST.DIR"))) continue;
                if (n.equalsIgnoreCase("Fundos") || n.equalsIgnoreCase("Intervalo")) continue; // fundos e música de intervalo não são músicas da biblioteca
                String canon;
                try { canon = f.getCanonicalPath(); } catch (IOException e) { continue; }
                if (!seen.add(canon)) continue;
                walk(root, f, depth + 1, sb, count, seen, kind);
            } else {
                String e = ext(n);
                if (!isMedia(e)) continue;
                long len = f.length();
                if (len < 50 * 1024) continue;
                String path = f.getAbsolutePath();
                String id = idFor(path);
                if (idToFile.containsKey(id)) continue;
                idToFile.put(id, f);
                File parent = f.getParentFile();
                String folder = parent == null || parent.equals(root) ? "" : parent.getName();
                if (count[0] > 0) sb.append(',');
                sb.append("{\"id\":").append(q(id))
                  .append(",\"file\":").append(q(n))
                  .append(",\"folder\":").append(q(folder))
                  .append(",\"path\":").append(q(path))
                  .append(",\"size\":").append(len)
                  .append(",\"mtime\":").append(f.lastModified())
                  .append(",\"type\":").append(q(isVideo(e) ? "video" : "audio"))
                  .append(",\"ext\":").append(q(e))
                  .append(",\"lrc\":").append(sidecar(f) != null)
                  .append(",\"src\":").append(q(kind))
                  .append('}');
                count[0]++;
            }
        }
    }

    // ------------------------------------------------------------------ fontes (pastas da biblioteca)

    static class Sources { boolean usb = true; List<String> folders = new ArrayList<String>(); }

    /** Arquivo simples: primeira linha "usb=1" ou "usb=0"; depois, uma pasta por linha. */
    private Sources loadSources() {
        Sources s = new Sources();
        File f = new File(host.dataDir(), "fontes.txt");
        if (!f.exists()) return s;
        try {
            String txt = new String(readAll(new FileInputStream(f), 256 * 1024), UTF8);
            for (String line : txt.split("\n")) {
                line = line.trim();
                if (line.isEmpty()) continue;
                if (line.startsWith("usb=")) s.usb = !line.equals("usb=0");
                else if (line.startsWith("/") && !s.folders.contains(line)) s.folders.add(line);
            }
        } catch (IOException ignored) {}
        return s;
    }

    private void saveSources(String body) throws IOException {
        File dir = host.dataDir();
        dir.mkdirs();
        StringBuilder clean = new StringBuilder();
        for (String line : body.split("\n")) {
            line = line.trim();
            if (line.startsWith("usb=") || (line.startsWith("/") && !line.contains("\u0000"))) clean.append(line).append('\n');
        }
        FileOutputStream fo = new FileOutputStream(new File(dir, "fontes.txt"));
        try { fo.write(clean.toString().getBytes(UTF8)); } finally { fo.close(); }
    }

    private String sourcesJson() {
        Sources s = loadSources();
        StringBuilder sb = new StringBuilder("{\"usb\":").append(s.usb).append(",\"palco\":");
        File up = host.uploadDir();
        sb.append(q(up == null ? "" : up.getAbsolutePath())).append(",\"folders\":[");
        for (int i = 0; i < s.folders.size(); i++) {
            if (i > 0) sb.append(',');
            File f = new File(s.folders.get(i));
            sb.append("{\"path\":").append(q(s.folders.get(i))).append(",\"ok\":").append(f.isDirectory() && f.canRead()).append('}');
        }
        sb.append("],\"removable\":[");
        List<File> rem = host.removableRoots();
        for (int i = 0; i < rem.size(); i++) { if (i > 0) sb.append(','); sb.append(q(rem.get(i).getAbsolutePath())); }
        return sb.append("]}").toString();
    }

    /** Lista as subpastas de uma pasta (para o seletor de pastas do app). */
    private String browse(String path) {
        StringBuilder sb = new StringBuilder("{");
        if (path == null || path.isEmpty()) {
            sb.append("\"path\":\"\",\"parent\":null,\"media\":0,\"dirs\":[");
            List<File> roots = host.browseRoots();
            boolean first = true;
            for (File r : roots) {
                if (!r.isDirectory()) continue;
                if (!first) sb.append(',');
                first = false;
                sb.append("{\"name\":").append(q(r.getAbsolutePath())).append(",\"path\":").append(q(r.getAbsolutePath())).append('}');
            }
            return sb.append("]}").toString();
        }
        File dir = new File(path);
        File parent = dir.getParentFile();
        sb.append("\"path\":").append(q(dir.getAbsolutePath())).append(",\"parent\":").append(parent == null ? "null" : q(parent.getAbsolutePath()));
        File[] list = dir.listFiles();
        int media = 0;
        List<File> dirs = new ArrayList<File>();
        if (list != null) {
            for (File f : list) {
                if (f.getName().startsWith(".")) continue;
                if (f.isDirectory()) dirs.add(f);
                else if (isMedia(ext(f.getName()))) media++;
            }
        }
        Collections.sort(dirs, new Comparator<File>() {
            public int compare(File a, File b) { return a.getName().compareToIgnoreCase(b.getName()); }
        });
        sb.append(",\"media\":").append(media).append(",\"dirs\":[");
        for (int i = 0; i < dirs.size() && i < 500; i++) {
            if (i > 0) sb.append(',');
            sb.append("{\"name\":").append(q(dirs.get(i).getName())).append(",\"path\":").append(q(dirs.get(i).getAbsolutePath())).append('}');
        }
        return sb.append("]}").toString();
    }

    // ------------------------------------------------------------------ mídia

    static String mimeFor(String e) {
        if (e.equals("mp4") || e.equals("m4v")) return "video/mp4";
        if (e.equals("mkv")) return "video/x-matroska";
        if (e.equals("webm")) return "video/webm";
        if (e.equals("mov")) return "video/quicktime";
        if (e.equals("3gp")) return "video/3gpp";
        if (e.equals("mp3")) return "audio/mpeg";
        if (e.equals("m4a") || e.equals("aac")) return "audio/mp4";
        if (e.equals("ogg") || e.equals("opus")) return "audio/ogg";
        if (e.equals("wav")) return "audio/wav";
        if (e.equals("flac")) return "audio/flac";
        if (e.equals("html")) return "text/html; charset=utf-8";
        if (e.equals("js")) return "application/javascript; charset=utf-8";
        if (e.equals("css")) return "text/css; charset=utf-8";
        if (e.equals("json")) return "application/json; charset=utf-8";
        if (e.equals("svg")) return "image/svg+xml";
        if (e.equals("png")) return "image/png";
        if (e.equals("webp")) return "image/webp";
        if (e.equals("gif")) return "image/gif";
        if (e.equals("jpg") || e.equals("jpeg")) return "image/jpeg";
        if (e.equals("woff2")) return "font/woff2";
        return "application/octet-stream";
    }

    private void sendMedia(Req r, OutputStream out, String id) throws IOException {
        File f = fileForId(id);
        if (f == null || !f.exists()) { sendText(out, 404, "text/plain", "mídia não encontrada"); return; }
        sendFile(r, out, f);
    }

    private void sendFile(Req r, OutputStream out, File f) throws IOException {
        long len = f.length();
        long start = 0, end = len - 1;
        boolean partial = false;
        String range = r.headers.get("range");
        if (range != null && range.startsWith("bytes=")) {
            String spec = range.substring(6);
            int comma = spec.indexOf(',');
            if (comma >= 0) spec = spec.substring(0, comma);
            int dash = spec.indexOf('-');
            try {
                String a = spec.substring(0, dash).trim(), b = spec.substring(dash + 1).trim();
                if (a.isEmpty()) { start = Math.max(0, len - Long.parseLong(b)); }
                else { start = Long.parseLong(a); if (!b.isEmpty()) end = Math.min(len - 1, Long.parseLong(b)); }
                partial = true;
            } catch (Exception ignored) {}
            if (start >= len || start > end) {
                writeHead(out, 416, "Range Not Satisfiable", "text/plain", 0, "Content-Range: bytes */" + len + "\r\n");
                return;
            }
        }
        long count = end - start + 1;
        String extra = "Accept-Ranges: bytes\r\n";
        if (partial) extra += "Content-Range: bytes " + start + "-" + end + "/" + len + "\r\n";
        writeHead(out, partial ? 206 : 200, partial ? "Partial Content" : "OK", mimeFor(ext(f.getName())), count, extra);
        if (r.method.equals("HEAD")) return;
        RandomAccessFile raf = new RandomAccessFile(f, "r");
        try {
            raf.seek(start);
            byte[] buf = new byte[65536];
            long rem = count;
            while (rem > 0) {
                int n = raf.read(buf, 0, (int) Math.min(buf.length, rem));
                if (n < 0) break;
                out.write(buf, 0, n);
                rem -= n;
            }
        } finally {
            raf.close();
        }
    }

    // ------------------------------------------------------------------ letras (LRCLIB)

    private void handleLyrics(Req r, OutputStream out) throws IOException {
        StringBuilder url = new StringBuilder("https://lrclib.net/api/search?");
        String track = r.params.get("track"), artist = r.params.get("artist"), qq = r.params.get("q");
        if (track != null && !track.isEmpty()) {
            url.append("track_name=").append(URLEncoder.encode(track, "UTF-8"));
            if (artist != null && !artist.isEmpty()) url.append("&artist_name=").append(URLEncoder.encode(artist, "UTF-8"));
        } else if (qq != null && !qq.isEmpty()) {
            url.append("q=").append(URLEncoder.encode(qq, "UTF-8"));
        } else { sendText(out, 400, "application/json", "{\"error\":\"busca vazia\"}"); return; }
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(url.toString()).openConnection();
            c.setConnectTimeout(8000);
            c.setReadTimeout(15000);
            c.setRequestProperty("User-Agent", "Palco Karaoke 1.0 (app pessoal)");
            c.setRequestProperty("Accept", "application/json");
            int code = c.getResponseCode();
            InputStream is = code >= 400 ? c.getErrorStream() : c.getInputStream();
            byte[] body = is == null ? new byte[0] : readAll(is, 8 * 1024 * 1024);
            if (code >= 400) { sendText(out, 502, "application/json", "{\"error\":\"O serviço de letras respondeu " + code + "\"}"); return; }
            sendBytes(out, 200, "application/json; charset=utf-8", body, null);
        } catch (IOException e) {
            sendText(out, 502, "application/json", "{\"error\":\"Sem conexão com a internet para buscar letras\"}");
        } finally {
            if (c != null) c.disconnect();
        }
    }

    // ------------------------------------------------------------------ info

    public static List<String> localIps() {
        List<String> ips = new ArrayList<String>();
        try {
            Enumeration<NetworkInterface> en = NetworkInterface.getNetworkInterfaces();
            while (en != null && en.hasMoreElements()) {
                NetworkInterface ni = en.nextElement();
                try { if (!ni.isUp() || ni.isLoopback()) continue; } catch (SocketException e) { continue; }
                String name = ni.getName().toLowerCase(Locale.ROOT);
                Enumeration<InetAddress> as = ni.getInetAddresses();
                while (as.hasMoreElements()) {
                    InetAddress a = as.nextElement();
                    if (a instanceof Inet4Address && !a.isLoopbackAddress()) {
                        String ip = a.getHostAddress();
                        if (name.startsWith("wlan") || name.startsWith("eth")) ips.add(0, ip); else ips.add(ip);
                    }
                }
            }
        } catch (Exception ignored) {}
        return ips;
    }

    private String infoJson() {
        List<String> ips = localIps();
        StringBuilder sb = new StringBuilder("{\"version\":").append(q(BuildInfo.VERSION)).append(",\"port\":").append(port).append(",\"ips\":[");
        for (int i = 0; i < ips.size(); i++) { if (i > 0) sb.append(','); sb.append(q(ips.get(i))); }
        sb.append("]");
        String ip = ips.isEmpty() ? null : ips.get(0);
        sb.append(",\"remote\":").append(ip == null ? "null" : q("http://" + ip + ":" + port + "/r"));
        File up = host.uploadDir();
        sb.append(",\"uploadDir\":").append(q(up == null ? "" : up.getAbsolutePath()));
        return sb.append("}").toString();
    }

    // ------------------------------------------------------------------ utilidades

    static String q(String s) {
        if (s == null) return "null";
        StringBuilder sb = new StringBuilder(s.length() + 16).append('"');
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '"': sb.append("\\\""); break;
                case '\\': sb.append("\\\\"); break;
                case '\n': sb.append("\\n"); break;
                case '\r': sb.append("\\r"); break;
                case '\t': sb.append("\\t"); break;
                default:
                    if (c < 0x20 || c == 0x2028 || c == 0x2029) sb.append(String.format("\\u%04x", (int) c));
                    else sb.append(c);
            }
        }
        return sb.append('"').toString();
    }

    private byte[] readBody(Req r, int max) throws IOException {
        if (r.contentLength < 0) return new byte[0];
        if (r.contentLength > max) throw new IOException("corpo grande demais");
        byte[] b = new byte[(int) r.contentLength];
        int off = 0;
        while (off < b.length) {
            int n = r.body.read(b, off, b.length - off);
            if (n < 0) break;
            off += n;
        }
        return off == b.length ? b : Arrays.copyOf(b, off);
    }

    private String readBodyString(Req r, int max) throws IOException {
        return new String(readBody(r, max), UTF8);
    }

    static byte[] readAll(InputStream is, int max) throws IOException {
        try {
            ByteArrayOutputStream bo = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int n;
            while ((n = is.read(buf)) > 0) {
                bo.write(buf, 0, n);
                if (bo.size() > max) throw new IOException("grande demais");
            }
            return bo.toByteArray();
        } finally {
            is.close();
        }
    }

    private void sendAsset(OutputStream out, String path) throws IOException {
        InputStream is;
        try { is = host.openAsset(path); } catch (IOException e) { is = null; }
        if (is == null) { sendText(out, 404, "text/plain", "não encontrado"); return; }
        byte[] b = readAll(is, 10 * 1024 * 1024);
        sendBytes(out, 200, mimeFor(ext(path)), b, "Cache-Control: no-cache\r\n");
    }

    private void sendJson(OutputStream out, String json) throws IOException {
        sendBytes(out, 200, "application/json; charset=utf-8", json.getBytes(UTF8), null);
    }

    private void sendText(OutputStream out, int code, String type, String text) throws IOException {
        sendBytes(out, code, type, text.getBytes(UTF8), null);
    }

    private void sendBytes(OutputStream out, int code, String type, byte[] body, String extra) throws IOException {
        writeHead(out, code, reason(code), type, body.length, (extra == null ? "" : extra) + (type.startsWith("application/json") ? "Cache-Control: no-store\r\n" : ""));
        out.write(body);
    }

    private void writeHead(OutputStream out, int code, String reason, String type, long len, String extra) throws IOException {
        String h = "HTTP/1.1 " + code + " " + reason + "\r\n"
                + "Content-Type: " + type + "\r\n"
                + "Content-Length: " + len + "\r\n"
                + "Connection: close\r\n"
                + extra + "\r\n";
        out.write(h.getBytes(UTF8));
    }

    static String reason(int code) {
        switch (code) {
            case 200: return "OK";
            case 206: return "Partial Content";
            case 400: return "Bad Request";
            case 403: return "Forbidden";
            case 404: return "Not Found";
            case 416: return "Range Not Satisfiable";
            case 502: return "Bad Gateway";
            default: return "Error";
        }
    }
}
