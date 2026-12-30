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

    private static final String SELECT = "*,author:profiles!posts_author_id_fkey(id,username,display_name,avatar_url)";
    private static Api instance;
    private final SharedPreferences prefs;
    private String url = "", key = "";
    String publicUrl = "";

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
            publicUrl = find(js, "publicUrl:\\s*'([^']*)'");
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
        JSONObject s = new JSONObject(send("POST", "/auth/v1/token?grant_type=password", body.toString(), null));
        JSONArray factors = s.getJSONObject("user").optJSONArray("factors");
        for (int i = 0; factors != null && i < factors.length(); i++)
            if ("verified".equals(factors.getJSONObject(i).optString("status"))) return false;
        saveSession(s.toString());
        return true;
    }

    private synchronized String token() throws IOException, JSONException {
        String raw = session();
        if (raw.isEmpty()) throw new HttpError(401, "Sin sesión");
        JSONObject s = new JSONObject(raw);
        if (s.optLong("expires_at") > System.currentTimeMillis() / 1000 + 60) return s.getString("access_token");
        try {
            JSONObject body = new JSONObject().put("refresh_token", s.getString("refresh_token"));
            JSONObject fresh = new JSONObject(send("POST", "/auth/v1/token?grant_type=refresh_token", body.toString(), null));
            saveSession(fresh.toString());
            return fresh.getString("access_token");
        } catch (HttpError e) {
            if (e.code == 400 || e.code == 401 || e.code == 403) {
                if (raw.equals(session())) saveSession("");
                throw new HttpError(401, "La sesión caducó");
            }
            throw e;
        }
    }

    /* ---------- Feed ---------- */

    JSONArray posts(String rpc, String before) throws IOException, JSONException {
        JSONObject body = new JSONObject().put("p_limit", 10);
        if (before != null) body.put("p_before", before);
        return new JSONArray(send("POST", "/rest/v1/rpc/" + rpc + "?select=" + Uri.encode(SELECT), body.toString(), token()));
    }

    /** Ids (separados por comas) de los pulsos a los que ya di me gusta. */
    JSONArray myLikes(String ids) throws IOException, JSONException {
        return new JSONArray(send("GET", "/rest/v1/likes?select=post_id&user_id=eq." + userId() + "&post_id=in.(" + ids + ")", null, token()));
    }

    void like(String postId, boolean on) throws IOException, JSONException {
        if (on) send("POST", "/rest/v1/likes", new JSONObject().put("user_id", userId()).put("post_id", postId).toString(), token());
        else send("DELETE", "/rest/v1/likes?user_id=eq." + userId() + "&post_id=eq." + Uri.encode(postId), null, token());
    }

    void archive(String postId) throws IOException, JSONException {
        String now = new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ssZ", java.util.Locale.US).format(new java.util.Date());
        send("PATCH", "/rest/v1/posts?id=eq." + Uri.encode(postId), new JSONObject().put("archived_at", now).toString(), token());
    }

    /* ---------- HTTP ---------- */

    private String send(String method, String path, String body, String token) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url + path).openConnection();
        c.setConnectTimeout(12000);
        c.setReadTimeout(20000);
        c.setRequestMethod(method);   // en Android también admite PATCH
        c.setRequestProperty("apikey", key);
        if (token != null) c.setRequestProperty("Authorization", "Bearer " + token);
        try {
            if (body != null) {
                c.setDoOutput(true);
                c.setRequestProperty("Content-Type", "application/json");
                try (OutputStream o = c.getOutputStream()) { o.write(body.getBytes(StandardCharsets.UTF_8)); }
            }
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
