package app.socialinv;

import com.google.firebase.messaging.FirebaseMessaging;
import com.google.firebase.FirebaseApp;
import android.provider.Settings;
import android.content.ActivityNotFoundException;
import android.Manifest;
import android.app.Activity;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ServiceWorkerClient;
import android.webkit.ServiceWorkerController;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

/** Las secciones que aún no son nativas: muestra la app web empaquetada y le da acceso a cámara, archivos, compartir y descargas. */
public class WebActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String HOME = "https://" + HOST + "/index.html";
    private static final int PICK = 1, PERMS = 2, MEDIA = 8, PLACE = 9;
    private static final Pattern MEDIA_PATH = Pattern.compile("/media/(thumb|file)/([iv])/([0-9]{1,18})");
    private static final Pattern SHARE_LINK = Pattern.compile("[A-Za-z0-9@._-]{1,200}");
    private static final Pattern RECOVERY_LINK = Pattern.compile("[A-Za-z0-9._=&%+-]{1,6000}");

    private FrameLayout root, fullscreen;
    private WebView web;
    private boolean loaded;
    static volatile boolean visible;   // con la app a la vista no se duplican avisos
    private static final int ASK_NOTICES = 7;
    private ValueCallback<Uri[]> fileCallback;
    private PermissionRequest pendingPermission;
    private WebChromeClient.CustomViewCallback fullscreenCallback;
    private String csp = "";

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        csp = readCsp();
        root = new FrameLayout(this);
        web = new WebView(this);
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);
        drawBehindSystemBars();

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);   // fotos y vídeos elegidos en el selector
        s.setTextZoom(100);
        web.addJavascriptInterface(new Bridge(), "AndroidApp");

        if (Build.VERSION.SDK_INT >= 24) {
            ServiceWorkerController.getInstance().setServiceWorkerClient(new ServiceWorkerClient() {
                @Override
                public WebResourceResponse shouldInterceptRequest(WebResourceRequest r) {
                    return serve(r.getUrl());
                }
            });
        }
        web.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView v, String url) {
                loaded = true;
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                return serve(r.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if (HOST.equals(u.getHost())) return false;
                String scheme = u.getScheme();
                if ("https".equals(scheme) || "mailto".equals(scheme) || "sms".equals(scheme) || "tel".equals(scheme)) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, u)); }
                    catch (Exception e) { toast("No hay una app para abrir este enlace"); }
                }
                return true;
            }
        });
        web.setWebChromeClient(new Chrome());

        if (state == null || web.restoreState(state) == null) web.loadUrl(startUrl(getIntent()));
    }

    /* ---------- Archivos de la app ---------- */

    private WebResourceResponse serve(Uri url) {
        if (!HOST.equals(url.getHost())) return null;
        String path = url.getPath();
        if (path == null || path.equals("/")) path = "/index.html";
        if (path.startsWith("/media/")) return media(path);
        try {
            if (path.contains("..")) throw new IOException("ruta no válida");
            InputStream in = getAssets().open("www" + path);
            Map<String, String> headers = new HashMap<>();
            headers.put("Cache-Control", "no-cache");
            headers.put("X-Content-Type-Options", "nosniff");
            if (path.endsWith(".html") && !csp.isEmpty()) headers.put("Content-Security-Policy", csp);
            String mime = mimeOf(path);
            String charset = mime.startsWith("text/") || mime.endsWith("json") ? "UTF-8" : null;
            return new WebResourceResponse(mime, charset, 200, "OK", headers, in);
        } catch (IOException e) {
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", new HashMap<>(),
                    new ByteArrayInputStream(new byte[0]));
        }
    }

    /** Fotos y vídeos de la galería: /media/thumb|file/i|v/<número>. */
    private WebResourceResponse media(String path) {
        java.util.regex.Matcher m = MEDIA_PATH.matcher(path);
        try {
            if (!m.matches() || "none".equals(Gallery.state(this))) throw new IOException("no disponible");
            boolean thumb = "thumb".equals(m.group(1)), video = "v".equals(m.group(2));
            long id = Long.parseLong(m.group(3));
            InputStream in = thumb ? Gallery.thumb(this, video, id) : Gallery.file(this, video, id);
            Map<String, String> headers = new HashMap<>();
            headers.put("X-Content-Type-Options", "nosniff");
            headers.put("Cache-Control", thumb ? "max-age=3600" : "no-store");
            return new WebResourceResponse(thumb ? "image/jpeg" : Gallery.mime(this, video, id), null, 200, "OK", headers, in);
        } catch (Exception e) {
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", new HashMap<>(), new ByteArrayInputStream(new byte[0]));
        }
    }

    private static String mimeOf(String p) {
        String ext = p.substring(p.lastIndexOf('.') + 1).toLowerCase();
        switch (ext) {
            case "html": return "text/html";
            case "js": case "mjs": return "text/javascript";
            case "css": return "text/css";
            case "json": return "application/json";
            case "wasm": return "application/wasm";
            case "svg": return "image/svg+xml";
            case "png": return "image/png";
            case "webp": return "image/webp";
            case "jpg": case "jpeg": return "image/jpeg";
            case "ttf": return "font/ttf";
            default: return "application/octet-stream";
        }
    }

    /** La misma política de seguridad que la web (archivo _headers). */
    private String readCsp() {
        try (BufferedReader r = new BufferedReader(new InputStreamReader(getAssets().open("www/_headers"), StandardCharsets.UTF_8))) {
            String line;
            while ((line = r.readLine()) != null) {
                line = line.trim();
                if (line.startsWith("Content-Security-Policy:")) return line.substring(line.indexOf(':') + 1).trim();
            }
        } catch (IOException ignored) { }
        return "";
    }

    /* ---------- Enlaces socialinv://abrir#... ---------- */

    private String startUrl(Intent i) {
        Uri u = i == null ? null : i.getData();
        String f = u == null ? null : u.getEncodedFragment();
        if (f != null && "socialinv".equals(u.getScheme())) {
            boolean recovery = f.contains("type=recovery") && RECOVERY_LINK.matcher(f).matches();
            if (recovery || SHARE_LINK.matcher(f).matches()) return HOME + "?t=" + System.currentTimeMillis() + "#" + f;
        }
        return HOME;
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        Uri u = intent.getData();
        if (u == null) return;
        String f = u.getEncodedFragment();
        // Un aviso o enlace con la app ya cargada: se navega sin recargar todo
        if (loaded && f != null && SHARE_LINK.matcher(f).matches()) web.evaluateJavascript("location.hash='" + f + "'", null);
        else { loaded = false; web.loadUrl(startUrl(intent)); }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (loaded) web.evaluateJavascript("window.svSync&&svSync()", null);
    }

    @Override
    protected void onStart() {
        super.onStart();
        visible = true;
        Notifier.clearChats(this);
    }

    @Override
    protected void onStop() {
        visible = false;
        super.onStop();
    }

    /** Pide a Firebase la dirección de este teléfono. Sin google-services.json no hay Firebase y no pasa nada. */
    private void startNotices() {
        if (FirebaseApp.getApps(this).isEmpty()) return;
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED
                && !Notifier.prefs(this).getBoolean("asked", false)) {
            Notifier.set(this, "asked", true);
            requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, ASK_NOTICES);
        }
        FirebaseMessaging.getInstance().getToken().addOnSuccessListener(token -> {
            Notifier.saveToken(this, token);
            if (loaded) web.evaluateJavascript("window.svPushReady&&svPushReady()", null);
        });
    }

    private void goHome() {
        startActivity(new Intent(this, HomeActivity.class).addFlags(Intent.FLAG_ACTIVITY_REORDER_TO_FRONT));
    }

    /* ---------- Ciudad del pulso ---------- */

    private void sendPlace(String key, String value) {
        String json = "{\"" + key + "\":" + org.json.JSONObject.quote(value) + "}";
        runOnUiThread(() -> web.evaluateJavascript("window.svLocation&&svLocation(" + json + ")", null));
    }

    @SuppressWarnings({"MissingPermission", "deprecation"})
    private void findPlace() {
        android.location.LocationManager lm = (android.location.LocationManager) getSystemService(LOCATION_SERVICE);
        android.location.Location best = null;
        for (String p : lm.getProviders(true)) {
            try {
                android.location.Location l = lm.getLastKnownLocation(p);
                if (l != null && (best == null || l.getTime() > best.getTime())) best = l;
            } catch (SecurityException e) { /* este proveedor pide ubicación exacta */ }
        }
        if (best != null && System.currentTimeMillis() - best.getTime() < 30 * 60 * 1000) { nameOf(best); return; }
        String net = android.location.LocationManager.NETWORK_PROVIDER;
        final android.location.Location old = best;
        if (!lm.getProviders(true).contains(net)) { if (old != null) nameOf(old); else sendPlace("error", "off"); return; }
        final boolean[] done = {false};
        android.location.LocationListener one = new android.location.LocationListener() {
            public void onLocationChanged(android.location.Location l) { if (!done[0]) { done[0] = true; lm.removeUpdates(this); nameOf(l); } }
            public void onStatusChanged(String p, int s, android.os.Bundle b) { }
            public void onProviderEnabled(String p) { }
            public void onProviderDisabled(String p) { }
        };
        lm.requestSingleUpdate(net, one, android.os.Looper.getMainLooper());
        web.postDelayed(() -> {
            if (done[0]) return;
            done[0] = true;
            lm.removeUpdates(one);
            if (old != null) nameOf(old); else sendPlace("error", "none");
        }, 10000);
    }

    /** Traduce las coordenadas a «Ciudad, País»; las coordenadas no salen del teléfono hacia la web. */
    @SuppressWarnings("deprecation")
    private void nameOf(android.location.Location l) {
        new Thread(() -> {
            try {
                java.util.List<android.location.Address> found = new android.location.Geocoder(this, new java.util.Locale("es", "MX"))
                        .getFromLocation(l.getLatitude(), l.getLongitude(), 1);
                if (found != null && !found.isEmpty()) {
                    android.location.Address a = found.get(0);
                    String city = a.getLocality() != null ? a.getLocality() : a.getSubAdminArea() != null ? a.getSubAdminArea() : a.getAdminArea();
                    if (city != null) { sendPlace("place", a.getCountryName() == null ? city : city + ", " + a.getCountryName()); return; }
                }
            } catch (Exception e) { /* sin red o sin servicio de direcciones */ }
            sendPlace("error", "none");
        }).start();
    }

    /* ---------- Barras del sistema y teclado ---------- */

    private int safeTop, safeBottom;   // en píxeles CSS

    /** La web ocupa toda la pantalla; recibe las medidas para apartar solo cabeceras y menús. */
    private void drawBehindSystemBars() {
        root.setBackgroundColor(Color.parseColor("#f7f7f7"));
        Bars.transparent(getWindow(), root, (l, t, r, b, keyboard) -> {
            root.setPadding(l, 0, r, keyboard);
            float density = getResources().getDisplayMetrics().density;
            safeTop = Math.round(t / density);
            safeBottom = keyboard > 0 ? 0 : Math.round(b / density);
            web.evaluateJavascript("window.svInsets&&svInsets()", null);
        });
    }

    /** El color que la web declara solo decide si los iconos del sistema van claros u oscuros. */
    private void paintBars(int color) {
        root.setBackgroundColor(color);
        Bars.icons(getWindow(), (Color.red(color) * 299 + Color.green(color) * 587 + Color.blue(color) * 114) / 1000 > 140);
    }

    /* ---------- Cámara, micrófono, selector de archivos y pantalla completa ---------- */

    private class Chrome extends WebChromeClient {
        @Override
        public void onPermissionRequest(PermissionRequest request) {
            runOnUiThread(() -> {
                if (!HOST.equals(request.getOrigin().getHost())) { request.deny(); return; }
                List<String> missing = new ArrayList<>();
                for (String r : request.getResources()) {
                    String p = androidPermission(r);
                    if (p != null && checkSelfPermission(p) != PackageManager.PERMISSION_GRANTED) missing.add(p);
                }
                if (missing.isEmpty()) { grant(request); return; }
                if (pendingPermission != null) pendingPermission.deny();
                pendingPermission = request;
                requestPermissions(missing.toArray(new String[0]), PERMS);
            });
        }

        @Override
        public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (fileCallback != null) fileCallback.onReceiveValue(null);
            fileCallback = callback;
            List<String> types = new ArrayList<>();
            for (String a : params.getAcceptTypes())
                for (String t : a.split(",")) if (t.contains("/")) types.add(t.trim());
            Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE);
            i.setType(types.size() == 1 ? types.get(0) : "*/*");
            if (types.size() > 1) i.putExtra(Intent.EXTRA_MIME_TYPES, types.toArray(new String[0]));
            i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
            try { startActivityForResult(i, PICK); }
            catch (Exception e) { fileCallback = null; return false; }
            return true;
        }

        @Override
        public void onShowCustomView(View view, CustomViewCallback callback) {
            if (fullscreen != null) { callback.onCustomViewHidden(); return; }
            fullscreen = new FrameLayout(WebActivity.this);
            fullscreen.setBackgroundColor(Color.BLACK);
            fullscreen.addView(view);
            fullscreenCallback = callback;
            ((ViewGroup) getWindow().getDecorView()).addView(fullscreen, new ViewGroup.LayoutParams(-1, -1));
        }

        @Override
        public void onHideCustomView() { leaveFullscreen(); }
    }

    private static String androidPermission(String resource) {
        if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)) return Manifest.permission.CAMERA;
        if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) return Manifest.permission.RECORD_AUDIO;
        return null;
    }

    private void grant(PermissionRequest request) {
        List<String> ok = new ArrayList<>();
        for (String r : request.getResources()) {
            String p = androidPermission(r);
            if (p != null && checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED) ok.add(r);
        }
        if (ok.isEmpty()) request.deny(); else request.grant(ok.toArray(new String[0]));
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        if (code == PLACE) {
            if (checkSelfPermission("android.permission.ACCESS_COARSE_LOCATION") == PackageManager.PERMISSION_GRANTED) findPlace();
            else sendPlace("error", "denied");
            return;
        }
        if (code == MEDIA) {
            if (loaded) web.evaluateJavascript("window.svGalleryReady&&svGalleryReady()", null);
            return;
        }
        if (code != PERMS || pendingPermission == null) return;
        grant(pendingPermission);
        pendingPermission = null;
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        if (code != PICK || fileCallback == null) return;
        Uri[] uris = null;
        if (result == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                uris = new Uri[data.getClipData().getItemCount()];
                for (int i = 0; i < uris.length; i++) uris[i] = data.getClipData().getItemAt(i).getUri();
            } else if (data.getData() != null) {
                uris = new Uri[] { data.getData() };
            }
        }
        fileCallback.onReceiveValue(uris);
        fileCallback = null;
    }

    private void leaveFullscreen() {
        if (fullscreen == null) return;
        ((ViewGroup) getWindow().getDecorView()).removeView(fullscreen);
        fullscreen = null;
        fullscreenCallback.onCustomViewHidden();
    }

    /* ---------- Atrás, estado ---------- */

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        if (fullscreen != null) leaveFullscreen();
        else if (web.canGoBack()) web.goBack();
        else if (Api.get(this).session().isEmpty()) goHome();   // sin sesión: volver a la bienvenida
        else moveTaskToBack(true);
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onDestroy() {
        web.destroy();
        super.onDestroy();
    }

    private void toast(String text) { Toast.makeText(this, text, Toast.LENGTH_LONG).show(); }

    /* ---------- Puente con la app web (lib/android-bridge.js) ---------- */

    private class Bridge {
        @JavascriptInterface
        public String galleryState() { return Gallery.state(WebActivity.this); }

        @JavascriptInterface
        public void galleryRequest() { runOnUiThread(() -> Gallery.request(WebActivity.this, MEDIA)); }

        @JavascriptInterface
        public String galleryList(int offset, int limit, String album) { return Gallery.list(WebActivity.this, offset, limit, album); }

        @JavascriptInterface
        public String galleryAlbums() { return Gallery.albums(WebActivity.this); }

        @JavascriptInterface
        public String insets() { return safeTop + "," + safeBottom; }

        /** Ciudad actual para un pulso (permiso aproximado); contesta con svLocation(...). */
        @JavascriptInterface
        public void locate() {
            runOnUiThread(() -> {
                if (checkSelfPermission("android.permission.ACCESS_COARSE_LOCATION") == PackageManager.PERMISSION_GRANTED) findPlace();
                else requestPermissions(new String[]{"android.permission.ACCESS_COARSE_LOCATION"}, PLACE);
            });
        }

        /** Clave para contestar desde las notificaciones. */
        @JavascriptInterface
        public String deviceKey() { return Notifier.deviceKey(WebActivity.this); }

        @JavascriptInterface
        public String pushToken() {
            if (FirebaseApp.getApps(WebActivity.this).isEmpty()) return "";
            return Notifier.prefs(WebActivity.this).getString("token", "");
        }

        /** La web ya tiene sesión: se puede pedir permiso y registrar el teléfono. */
        @JavascriptInterface
        public void startNotifications() { runOnUiThread(WebActivity.this::startNotices); }

        /** "0" o "1" por cada interruptor de Ajustes; vacío si la app se compiló sin Firebase. */
        @JavascriptInterface
        public String noticeSettings() {
            if (FirebaseApp.getApps(WebActivity.this).isEmpty()) return "";
            StringBuilder out = new StringBuilder();
            for (String k : Notifier.KINDS) out.append(Notifier.on(WebActivity.this, k) ? '1' : '0');
            return out.append(Notifier.on(WebActivity.this, "burbujas") && Notifier.canBubble(WebActivity.this) ? '1' : '0').toString();
        }

        @JavascriptInterface
        public void setNotice(String key, boolean on) {
            boolean bubbles = "burbujas".equals(key);
            if (!bubbles && !java.util.Arrays.asList(Notifier.KINDS).contains(key)) return;
            Notifier.set(WebActivity.this, key, on);
            if (bubbles && on && !Notifier.canBubble(WebActivity.this)) runOnUiThread(() -> {
                toast("Activa «Mostrar sobre otras apps» para SocialInv");
                try {
                    startActivity(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + getPackageName())));
                } catch (ActivityNotFoundException e) {
                    toast("Este teléfono no permite burbujas");
                }
            });
        }

        @JavascriptInterface
        public String session() { return Api.get(WebActivity.this).session(); }

        @JavascriptInterface
        public String sessionKey() { return Api.get(WebActivity.this).storageKey(); }

        @JavascriptInterface
        public void saveSession(String json) {
            boolean had = !Api.get(WebActivity.this).session().isEmpty();
            boolean signedOut = json.isEmpty() && had;
            Api.get(WebActivity.this).saveSession(json);
            if (signedOut) runOnUiThread(() -> {
                // Los avisos y la burbuja de la cuenta que salió no deben quedarse en la pantalla
                BubbleService.dismiss(WebActivity.this);
                ((android.app.NotificationManager) getSystemService(NOTIFICATION_SERVICE)).cancelAll();
                web.clearHistory(); goHome(); finish();
            });
        }

        @JavascriptInterface
        public void share(String text) {
            Intent i = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text);
            runOnUiThread(() -> startActivity(Intent.createChooser(i, "Compartir")));
        }

        /** Tarjeta de un pulso (PNG) para historias: se comparte la imagen y el enlace queda copiado. */
        @JavascriptInterface
        public void shareImage(String base64, String link) {
            try {
                try (OutputStream o = new FileOutputStream(ShareProvider.file(WebActivity.this))) { o.write(Base64.decode(base64, Base64.DEFAULT)); }
            } catch (Exception e) {
                runOnUiThread(() -> toast("No se pudo preparar la imagen"));
                return;
            }
            runOnUiThread(() -> {
                android.content.ClipboardManager clip = (android.content.ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
                if (clip != null) clip.setPrimaryClip(android.content.ClipData.newPlainText("SocialInv", link));
                Intent i = new Intent(Intent.ACTION_SEND).setType("image/png").putExtra(Intent.EXTRA_STREAM, ShareProvider.CARD);
                i.setClipData(android.content.ClipData.newRawUri("", ShareProvider.CARD));
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                startActivity(Intent.createChooser(i, "Compartir tarjeta"));
                toast("Enlace copiado: pégalo en tu historia");
            });
        }

        @JavascriptInterface
        public void barColor(String css) {
            runOnUiThread(() -> {
                try { paintBars(Color.parseColor(css)); } catch (IllegalArgumentException ignored) { }
            });
        }

        @JavascriptInterface
        public void save(String base64, String name, String mime) {
            String safe = name.replaceAll("[^\\p{L}\\p{N} ._-]", "_");
            String message;
            try {
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentValues v = new ContentValues();
                    v.put(MediaStore.MediaColumns.DISPLAY_NAME, safe);
                    v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                    v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                    Uri target = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                    if (target == null) throw new IOException("sin destino");
                    try (OutputStream o = getContentResolver().openOutputStream(target)) { o.write(bytes); }
                    message = "Guardado en Descargas";
                } else {
                    File f = new File(getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), safe);
                    try (OutputStream o = new FileOutputStream(f)) { o.write(bytes); }
                    message = "Guardado en " + f.getAbsolutePath();
                }
            } catch (Exception e) {
                message = "No se pudo guardar el archivo";
            }
            String m = message;
            runOnUiThread(() -> toast(m));
        }
    }
}
