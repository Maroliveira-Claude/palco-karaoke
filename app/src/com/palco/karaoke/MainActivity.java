package com.palco.karaoke;

import android.Manifest;
import android.app.Activity;
import android.app.UiModeManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.database.Cursor;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.OpenableColumns;
import android.util.Log;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

public class MainActivity extends Activity {

    private static final String TAG = "Palco";
    private static final int REQ_STORAGE = 1;
    private static final int REQ_MIC = 2;
    private static final int REQ_PICK = 3;

    private WebView web;
    private PalcoServer server;
    private int port;
    private PermissionRequest pendingWebPermission;
    private boolean pageLoaded;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
                | WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED);
        hideSystemUi();

        startServer();

        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#07060f"));
        web.setFocusable(true);
        web.setFocusableInTouchMode(true);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setTextZoom(100);
        WebView.setWebContentsDebuggingEnabled(true);
        web.addJavascriptInterface(new Bridge(), "PalcoNative");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return !url.startsWith("http://127.0.0.1:" + port);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                pageLoaded = true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(new Runnable() {
                    public void run() {
                        if (hasPerm(Manifest.permission.RECORD_AUDIO)) {
                            request.grant(request.getResources());
                        } else if (Build.VERSION.SDK_INT >= 23) {
                            pendingWebPermission = request;
                            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQ_MIC);
                        } else {
                            request.deny();
                        }
                    }
                });
            }
        });
        setContentView(web);
        web.requestFocus();

        String device = isTv() ? "tv" : "mobile";
        web.loadUrl("http://127.0.0.1:" + port + "/?device=" + device + "&v=" + BuildInfo.VERSION);

        if (Build.VERSION.SDK_INT >= 23 && !hasPerm(Manifest.permission.READ_EXTERNAL_STORAGE)) {
            requestPermissions(new String[]{
                    Manifest.permission.READ_EXTERNAL_STORAGE,
                    Manifest.permission.WRITE_EXTERNAL_STORAGE}, REQ_STORAGE);
        }
    }

    private void startServer() {
        server = new PalcoServer(new PalcoServer.Host() {
            public InputStream openAsset(String path) throws IOException {
                return getAssets().open(path);
            }

            public File dataDir() {
                return new File(getFilesDir(), "dados");
            }

            public File uploadDir() {
                File pub = new File(Environment.getExternalStorageDirectory(), "Palco");
                if ((pub.isDirectory() || pub.mkdirs()) && pub.canWrite()) return pub;
                File own = getExternalFilesDir(null);
                if (own == null) own = getFilesDir();
                File d = new File(own, "Palco");
                d.mkdirs();
                return d;
            }

            public List<File> removableRoots() {
                return storageRoots(false);
            }

            public List<File> browseRoots() {
                return storageRoots(true);
            }

            public void log(String msg) {
                Log.i(TAG, msg);
            }
        });
        try {
            port = server.start(8320);
        } catch (IOException e) {
            Log.e(TAG, "Falha ao iniciar servidor", e);
        }
    }

    /** Pendrives e cartões de memória; com includeInternal, também o armazenamento interno. */
    private List<File> storageRoots(boolean includeInternal) {
        Set<String> paths = new LinkedHashSet<String>();
        File ext = Environment.getExternalStorageDirectory();
        String internal = ext == null ? "" : ext.getAbsolutePath();
        if (includeInternal && ext != null) paths.add(internal);
        File storage = new File("/storage");
        File[] kids = storage.listFiles();
        if (kids != null) {
            for (File k : kids) {
                String n = k.getName();
                if (n.equals("emulated") || n.equals("self") || n.equals("sdcard0")) continue;
                if (k.isDirectory() && k.canRead()) paths.add(k.getAbsolutePath());
            }
        }
        if (Build.VERSION.SDK_INT >= 19) {
            File[] dirs = getExternalFilesDirs(null);
            if (dirs != null) {
                for (File d : dirs) {
                    if (d == null) continue;
                    String p = d.getAbsolutePath();
                    int i = p.indexOf("/Android/");
                    if (i > 0) {
                        File root = new File(p.substring(0, i));
                        if (root.canRead() && !root.getAbsolutePath().equals(internal)) paths.add(root.getAbsolutePath());
                    }
                }
            }
        }
        File[] mnt = new File("/mnt/usb").listFiles();
        if (mnt != null) for (File m : mnt) if (m.canRead()) paths.add(m.getAbsolutePath());
        List<File> out = new ArrayList<File>();
        for (String p : paths) out.add(new File(p));
        return out;
    }

    private boolean isTv() {
        UiModeManager ui = (UiModeManager) getSystemService(Context.UI_MODE_SERVICE);
        if (ui != null && ui.getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION) return true;
        PackageManager pm = getPackageManager();
        return pm.hasSystemFeature("amazon.hardware.fire_tv")
                || pm.hasSystemFeature("android.software.leanback")
                || !pm.hasSystemFeature("android.hardware.touchscreen");
    }

    private boolean hasPerm(String p) {
        return Build.VERSION.SDK_INT < 23 || checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED;
    }

    private void hideSystemUi() {
        View d = getWindow().getDecorView();
        d.setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_FULLSCREEN
                | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemUi();
    }

    private void js(final String code) {
        runOnUiThread(new Runnable() {
            public void run() {
                if (web != null) web.evaluateJavascript(code, null);
            }
        });
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        int k = e.getKeyCode();
        if (k == KeyEvent.KEYCODE_BACK || k == KeyEvent.KEYCODE_ESCAPE) {
            if (e.getAction() == KeyEvent.ACTION_UP) {
                if (!pageLoaded) { finish(); return true; }
                web.evaluateJavascript("(window.palco && palco.onBack()) ? 'ok' : 'exit'", new ValueCallback<String>() {
                    public void onReceiveValue(String v) {
                        if (v == null || !v.contains("ok")) finish();
                    }
                });
            }
            return true;
        }
        String name = null;
        switch (k) {
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE: case KeyEvent.KEYCODE_HEADSETHOOK: name = "playpause"; break;
            case KeyEvent.KEYCODE_MEDIA_PLAY: name = "play"; break;
            case KeyEvent.KEYCODE_MEDIA_PAUSE: name = "pause"; break;
            case KeyEvent.KEYCODE_MEDIA_NEXT: name = "next"; break;
            case KeyEvent.KEYCODE_MEDIA_PREVIOUS: name = "prev"; break;
            case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD: name = "ff"; break;
            case KeyEvent.KEYCODE_MEDIA_REWIND: name = "rew"; break;
            case KeyEvent.KEYCODE_MENU: name = "menu"; break;
            case KeyEvent.KEYCODE_MEDIA_STOP: name = "stop"; break;
        }
        if (name != null) {
            if (e.getAction() == KeyEvent.ACTION_DOWN && e.getRepeatCount() == 0) {
                js("window.palco && palco.onKey('" + name + "')");
            }
            return true;
        }
        return super.dispatchKeyEvent(e);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        boolean ok = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
        if (requestCode == REQ_STORAGE) {
            js("window.palco && palco.onStoragePermission(" + ok + ")");
        } else if (requestCode == REQ_MIC) {
            if (pendingWebPermission != null) {
                if (ok) pendingWebPermission.grant(pendingWebPermission.getResources());
                else pendingWebPermission.deny();
                pendingWebPermission = null;
            }
            js("window.palco && palco.onMicPermission(" + ok + ")");
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, final Intent data) {
        if (requestCode != REQ_PICK) return;
        if (resultCode != RESULT_OK || data == null) { js("window.palco && palco.onImportDone(0)"); return; }
        final List<Uri> uris = new ArrayList<Uri>();
        if (data.getClipData() != null) {
            for (int i = 0; i < data.getClipData().getItemCount(); i++) uris.add(data.getClipData().getItemAt(i).getUri());
        } else if (data.getData() != null) {
            uris.add(data.getData());
        }
        new Thread(new Runnable() {
            public void run() { importUris(uris); }
        }).start();
    }

    private void importUris(List<Uri> uris) {
        int done = 0;
        File dir = new File(Environment.getExternalStorageDirectory(), "Palco");
        if (!(dir.isDirectory() || dir.mkdirs()) || !dir.canWrite()) {
            File own = getExternalFilesDir(null);
            dir = new File(own == null ? getFilesDir() : own, "Palco");
            dir.mkdirs();
        }
        for (int i = 0; i < uris.size(); i++) {
            Uri u = uris.get(i);
            String name = displayName(u);
            String clean = PalcoServer.sanitizeName(name);
            if (clean == null) continue;
            js("window.palco && palco.onImportProgress(" + PalcoServer.q(clean) + "," + (i + 1) + "," + uris.size() + ")");
            File dest = PalcoServer.uniqueFile(dir, clean);
            InputStream in = null;
            OutputStream out = null;
            try {
                in = getContentResolver().openInputStream(u);
                out = new FileOutputStream(dest);
                byte[] buf = new byte[65536];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                done++;
            } catch (Exception e) {
                Log.e(TAG, "Falha ao importar", e);
                dest.delete();
            } finally {
                try { if (in != null) in.close(); } catch (IOException ignored) {}
                try { if (out != null) out.close(); } catch (IOException ignored) {}
            }
        }
        js("window.palco && palco.onImportDone(" + done + ")");
    }

    private String displayName(Uri u) {
        String name = null;
        Cursor c = null;
        try {
            c = getContentResolver().query(u, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null);
            if (c != null && c.moveToFirst()) name = c.getString(0);
        } catch (Exception ignored) {
        } finally {
            if (c != null) c.close();
        }
        if (name == null) name = u.getLastPathSegment();
        if (name == null) name = "musica.mp4";
        return name;
    }

    @Override
    protected void onPause() {
        super.onPause();
        js("window.palco && palco.onAppPause()");
    }

    @Override
    protected void onDestroy() {
        if (server != null) server.stop();
        if (web != null) web.destroy();
        super.onDestroy();
    }

    /** Funções que a interface (JavaScript) pode chamar. */
    class Bridge {
        @JavascriptInterface
        public void exit() {
            runOnUiThread(new Runnable() { public void run() { finish(); } });
        }

        @JavascriptInterface
        public boolean canPickFiles() {
            Intent i = new Intent(Intent.ACTION_GET_CONTENT);
            i.setType("*/*");
            return i.resolveActivity(getPackageManager()) != null;
        }

        @JavascriptInterface
        public void pickFiles() {
            runOnUiThread(new Runnable() {
                public void run() {
                    Intent i = new Intent(Intent.ACTION_GET_CONTENT);
                    i.setType("*/*");
                    i.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"video/*", "audio/*"});
                    i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                    i.addCategory(Intent.CATEGORY_OPENABLE);
                    try {
                        startActivityForResult(Intent.createChooser(i, "Escolha músicas ou vídeos"), REQ_PICK);
                    } catch (Exception e) {
                        js("window.palco && palco.onImportDone(-1)");
                    }
                }
            });
        }

        @JavascriptInterface
        public boolean hasStoragePermission() {
            return hasPerm(Manifest.permission.READ_EXTERNAL_STORAGE);
        }

        @JavascriptInterface
        public void requestStoragePermission() {
            if (Build.VERSION.SDK_INT >= 23) runOnUiThread(new Runnable() {
                public void run() {
                    requestPermissions(new String[]{
                            Manifest.permission.READ_EXTERNAL_STORAGE,
                            Manifest.permission.WRITE_EXTERNAL_STORAGE}, REQ_STORAGE);
                }
            });
        }

        @JavascriptInterface
        public boolean hasMicPermission() {
            return hasPerm(Manifest.permission.RECORD_AUDIO);
        }

        @JavascriptInterface
        public boolean hasMicHardware() {
            return getPackageManager().hasSystemFeature(PackageManager.FEATURE_MICROPHONE);
        }

        @JavascriptInterface
        public void requestMicPermission() {
            if (Build.VERSION.SDK_INT >= 23) runOnUiThread(new Runnable() {
                public void run() {
                    requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQ_MIC);
                }
            });
        }

        @JavascriptInterface
        public void showKeyboard() {
            runOnUiThread(new Runnable() {
                public void run() {
                    android.view.inputmethod.InputMethodManager imm =
                            (android.view.inputmethod.InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
                    if (imm != null) imm.showSoftInput(web, android.view.inputmethod.InputMethodManager.SHOW_IMPLICIT);
                }
            });
        }

        @JavascriptInterface
        public String deviceInfo() {
            return "{\"model\":" + PalcoServer.q(Build.MANUFACTURER + " " + Build.MODEL)
                    + ",\"sdk\":" + Build.VERSION.SDK_INT
                    + ",\"tv\":" + isTv()
                    + ",\"version\":" + PalcoServer.q(BuildInfo.VERSION) + "}";
        }
    }
}
