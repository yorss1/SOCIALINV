package app.socialinv;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Acceso a Supabase para las pantallas nativas. La sesión es la misma que usa la parte web. */
final class Api {
    static final class HttpError extends IOException {
        final int code;
        HttpError(int code, String message) { super(message); this.code = code; }
    }

    private static Api instance;
    private final SharedPreferences prefs;
    private String url = "", key = "";

    static synchronized Api get(Context c) {
        if (instance == null) instance = new Api(c.getApplicationContext());
        return instance;
    }

    /** La dirección y la clave pública se leen de source/js/config.js: un solo sitio donde cambiarlas. */
    private Api(Context c) {
        prefs = c.getSharedPreferences("sesion", Context.MODE_PRIVATE);
        try (InputStream in = c.getAssets().open("www/source/js/config.js")) {
            String js = read(in);
            url = find(js, "supabaseUrl:\\s*'([^']*)'");
            key = find(js, "supabaseAnonKey:\\s*'([^']*)'");
        } catch (IOException ignored) { }
    }

    private static String find(String text, String regex) {
        Matcher m = Pattern.compile(regex).matcher(text);
        return m.find() ? m.group(1) : "";
    }

    /* ---------- Sesión ---------- */

    String session() { return prefs.getString("session", ""); }

    void saveSession(String json) { prefs.edit().putString("session", json == null ? "" : json).apply(); }

    /** Nombre de la entrada de localStorage donde supabase-js guarda la sesión. */
    String storageKey() {
        String host = Uri.parse(url).getHost();
        return host == null ? "" : "sb-" + host.split("\\.")[0] + "-auth-token";
    }

    String userId() {
        try { return new JSONObject(session()).getJSONObject("user").getString("id"); }
        catch (JSONException e) { return ""; }
    }

    /** Devuelve false si la cuenta usa verificación en dos pasos: entonces se entra por la parte web. */
    boolean login(String email, String password) throws IOException, JSONException {
        JSONObject body = new JSONObject().put("email", email).put("password", password);
        JSONObject s = new JSONObject(send("/auth/v1/token?grant_type=password", body.toString()));
        JSONArray factors = s.getJSONObject("user").optJSONArray("factors");
        for (int i = 0; factors != null && i < factors.length(); i++)
            if ("verified".equals(factors.getJSONObject(i).optString("status"))) return false;
        saveSession(s.toString());
        return true;
    }

    /* ---------- HTTP ---------- */

    /** Función pública del servidor (la protege su propia comprobación). */
    void rpc(String name, JSONObject body) throws IOException { send("/rest/v1/rpc/" + name, body.toString()); }

    private String send(String path, String body) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url + path).openConnection();
        c.setConnectTimeout(12000);
        c.setReadTimeout(20000);
        c.setRequestMethod("POST");
        c.setRequestProperty("apikey", key);
        try {
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json");
            try (OutputStream o = c.getOutputStream()) { o.write(body.getBytes(StandardCharsets.UTF_8)); }
            int code = c.getResponseCode();
            InputStream in = code < 400 ? c.getInputStream() : c.getErrorStream();
            String text = in == null ? "" : read(in);
            if (code >= 400) throw new HttpError(code, text);
            return text;
        } finally {
            c.disconnect();
        }
    }

    private static String read(InputStream in) throws IOException {
        StringBuilder out = new StringBuilder();
        try (BufferedReader r = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8))) {
            char[] buffer = new char[8192];
            for (int n; (n = r.read(buffer)) > 0; ) out.append(buffer, 0, n);
        }
        return out.toString();
    }
}
