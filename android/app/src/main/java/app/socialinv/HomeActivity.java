package app.socialinv;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.Dialog;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.text.format.DateUtils;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.AbsListView;
import android.widget.BaseAdapter;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ListView;
import android.widget.ScrollView;
import android.widget.MediaController;
import android.widget.TextView;
import android.widget.Toast;
import android.widget.VideoView;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.text.ParseException;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TimeZone;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Pantalla de inicio nativa: entrar y ver el feed. El resto de secciones se abren en WebActivity. */
public class HomeActivity extends Activity {
    private final ExecutorService network = Executors.newSingleThreadExecutor();
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Map<String, JSONObject> followed = new LinkedHashMap<>(), explore = new LinkedHashMap<>();
    private final List<JSONObject> shown = new ArrayList<>();
    private final Set<String> liked = new HashSet<>();

    private Api api;
    private Images images;
    private FrameLayout root;
    private TextView status, tabAll, tabFollowing;
    private Feed adapter;
    private String showingUser;           // null = pantalla de entrada
    private boolean onlyFollowing, loading, noMore, onForm;
    private View loginPadding;
    private int insetLeft, insetTop, insetRight, insetBottom;
    private int ink, paper, soft, width;
    private long loadedAt;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        api = Api.get(this);
        images = new Images(this);
        boolean dark = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        paper = Color.parseColor(dark ? "#0f0f0f" : "#f7f7f7");
        ink = Color.parseColor(dark ? "#f5f5f5" : "#111111");
        soft = Color.parseColor(dark ? "#9a9a9a" : "#6b6b6b");
        width = getResources().getDisplayMetrics().widthPixels;
        root = new FrameLayout(this);
        root.setBackgroundColor(paper);
        setContentView(root);
        Bars.transparent(getWindow(), root, (l, t, r, b, keyboard) -> {
            insetLeft = l;
            insetTop = t;
            insetRight = r;
            insetBottom = Math.max(b, keyboard);
            applyInsets();
        });
        render();
        forward(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        forward(intent);
    }

    /** Enlaces socialinv:// (compartidos o recuperar contraseña): los atiende la parte web. */
    private void forward(Intent i) {
        if (i == null || i.getData() == null) return;
        startActivity(new Intent(this, WebActivity.class).setData(i.getData()).addFlags(Intent.FLAG_ACTIVITY_REORDER_TO_FRONT));
        i.setData(null);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (!api.userId().equals(showingUser == null ? "" : showingUser)) render();
        else if (showingUser != null && System.currentTimeMillis() - loadedAt > 300000) refresh();
    }

    @Override
    protected void onDestroy() {
        network.shutdownNow();
        super.onDestroy();
    }

    private void open(String section) {
        startActivity(new Intent(this, WebActivity.class).putExtra("open", section).addFlags(Intent.FLAG_ACTIVITY_REORDER_TO_FRONT));
    }

    private void render() {
        root.removeAllViews();
        followed.clear();
        explore.clear();
        shown.clear();
        liked.clear();
        loading = noMore = false;
        String user = api.userId();
        showingUser = user.isEmpty() ? null : user;
        loginPadding = null;
        if (showingUser == null) {
            new File(getCacheDir(), "feed.json").delete();
            onForm = false;
            showWelcome();
        } else {
            root.setBackgroundColor(paper);
            Bars.icons(getWindow(), Color.red(paper) > 140);
            applyInsets();
            showFeed();
        }
    }

    /* ---------- Entrar ---------- */

    private static final int NIGHT = 0xFF150C0C;

    /** Portada: mosaico, «Un mundo por explorar» y el botón Comenzar. */
    private void showWelcome() {
        LinearLayout content = loginScreen();
        TextView title = text("Un mundo\npor explorar", 40, Color.WHITE);
        title.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        title.setLineSpacing(0, 0.98f);
        TextView sub = text("Fotos, historias, reels y mensajes en un solo lugar.", 15, 0xCCFFFFFF);
        content.addView(title);
        content.addView(sub, spaced(12));
        content.addView(slider("Comenzar", v -> showLogin()), spaced(28));
        content.addView(link("Crear cuenta", v -> open("login")), spaced(6));
    }

    private void showLogin() {
        onForm = true;
        LinearLayout content = loginScreen();
        TextView title = text("Inicia sesión", 30, Color.WHITE);
        title.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        EditText email = darkField("Correo", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS);
        EditText password = darkField("Contraseña", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        final LinearLayout[] enter = new LinearLayout[1];
        enter[0] = slider("Entrar", v -> {
            String mail = email.getText().toString().trim(), pass = password.getText().toString();
            if (mail.isEmpty() || pass.isEmpty()) { toast("Escribe tu correo y contraseña"); return; }
            TextView label = (TextView) v;
            label.setEnabled(false);
            label.setText("Entrando…");
            network.execute(() -> {
                String problem = null;
                boolean needsWeb = false;
                try {
                    needsWeb = !api.login(mail, pass);
                } catch (Api.HttpError e) {
                    problem = e.getMessage().contains("not confirmed") ? "Confirma tu correo antes de entrar"
                            : e.code == 429 ? "Demasiados intentos, espera un momento" : "Correo o contraseña incorrectos";
                } catch (IOException | JSONException e) {
                    problem = "Sin conexión con el servidor";
                }
                String p = problem;
                boolean web = needsWeb;
                main.post(() -> {
                    label.setEnabled(true);
                    label.setText("Entrar");
                    if (p != null) toast(p);
                    else if (web) { toast("Tu cuenta usa verificación en dos pasos: entra aquí"); open("login"); }
                    else render();
                });
            });
        });
        content.addView(title);
        content.addView(email, spaced(18));
        content.addView(password, spaced(10));
        content.addView(enter[0], spaced(20));
        content.addView(link("Olvidé mi contraseña · Crear cuenta", v -> open("login")), spaced(6));
    }

    /** Fondo común de la entrada; devuelve la columna inferior donde va el contenido. */
    private LinearLayout loginScreen() {
        root.removeAllViews();
        root.setBackgroundColor(NIGHT);
        Bars.icons(getWindow(), false);
        root.addView(new Collage(this, NIGHT), new FrameLayout.LayoutParams(-1,
                getResources().getDisplayMetrics().heightPixels * (onForm ? 45 : 68) / 100, Gravity.TOP));
        ScrollView scroll = new ScrollView(this);   // con el teclado abierto se puede desplazar
        scroll.setFillViewport(true);
        LinearLayout content = column();
        content.setGravity(Gravity.BOTTOM);
        content.setPadding(dp(26), dp(24), dp(26), dp(18));
        scroll.addView(content);
        loginPadding = scroll;
        applyInsets();
        root.addView(scroll, new FrameLayout.LayoutParams(-1, -1));
        return content;
    }

    /** Píldora de la referencia: botón blanco dentro de un carril translúcido con flechas. */
    private LinearLayout slider(String label, View.OnClickListener click) {
        LinearLayout track = row();
        track.setBackground(pill(0x33FFFFFF));
        track.setPadding(dp(6), dp(6), dp(6), dp(6));
        TextView button = text(label, 15, 0xFF111111);
        button.setTypeface(Typeface.DEFAULT_BOLD);
        button.setGravity(Gravity.CENTER);
        button.setBackground(pill(Color.WHITE));
        button.setOnClickListener(click);
        track.addView(button, new LinearLayout.LayoutParams(dp(150), dp(52)));
        TextView arrows = text("›  ›  ›", 24, 0x99FFFFFF);
        arrows.setGravity(Gravity.RIGHT | Gravity.CENTER_VERTICAL);
        arrows.setPadding(0, 0, dp(18), 0);
        arrows.setOnClickListener(v -> button.performClick());
        track.addView(arrows, new LinearLayout.LayoutParams(0, dp(52), 1));
        return track;
    }

    private TextView link(String label, View.OnClickListener click) {
        TextView t = text(label, 14, 0xCCFFFFFF);
        t.setGravity(Gravity.CENTER);
        t.setPadding(0, dp(12), 0, dp(12));
        t.setOnClickListener(click);
        return t;
    }

    private EditText darkField(String hint, int type) {
        EditText e = field(hint, type);
        e.setTextColor(Color.WHITE);
        e.setHintTextColor(0x99FFFFFF);
        e.setBackground(pill(0x22FFFFFF));
        e.setPadding(dp(20), dp(15), dp(20), dp(15));
        return e;
    }

    /* ---------- Feed ---------- */

    private void showFeed() {
        LinearLayout page = column();

        LinearLayout header = row();
        TextView brand = text("SOCIALINV", 18, ink);
        brand.setTypeface(Typeface.DEFAULT_BOLD);
        brand.setPadding(dp(16), dp(14), 0, dp(14));
        header.addView(brand, new LinearLayout.LayoutParams(0, -2, 1));
        header.addView(button("Historias", v -> open("home")));
        header.addView(button("↻", v -> refresh()));
        header.addView(button("Perfil", v -> open("profile")));
        page.addView(header);

        LinearLayout tabs = row();
        tabAll = tab("Para ti", false);
        tabFollowing = tab("Siguiendo", true);
        tabs.addView(tabAll, new LinearLayout.LayoutParams(0, -2, 1));
        tabs.addView(tabFollowing, new LinearLayout.LayoutParams(0, -2, 1));
        page.addView(tabs);
        paintTabs();

        status = text("", 13, soft);
        status.setGravity(Gravity.CENTER);
        status.setPadding(dp(16), dp(6), dp(16), dp(6));
        page.addView(status);

        ListView list = new ListView(this);
        list.setDivider(null);
        adapter = new Feed();
        list.setAdapter(adapter);
        list.setOnScrollListener(new AbsListView.OnScrollListener() {
            @Override
            public void onScrollStateChanged(AbsListView v, int s) { }

            @Override
            public void onScroll(AbsListView v, int first, int visible, int total) {
                if (total > 0 && first + visible >= total - 2 && !noMore) load(true);
            }
        });
        page.addView(list, new LinearLayout.LayoutParams(-1, 0, 1));

        LinearLayout bar = row();
        String[][] sections = { { "Inicio", "" }, { "Descubrir", "search" }, { "＋", "create" }, { "Reels", "reels" }, { "Mensajes", "messages" } };
        for (String[] s : sections) {
            TextView t = text(s[0], 13, ink);
            t.setGravity(Gravity.CENTER);
            t.setPadding(0, dp(16), 0, dp(16));
            if (s[1].isEmpty()) t.setTypeface(Typeface.DEFAULT_BOLD);
            t.setOnClickListener(v -> { if (s[1].isEmpty()) list.setSelection(0); else open(s[1]); });
            bar.addView(t, new LinearLayout.LayoutParams(0, -2, 1));
        }
        page.addView(bar);
        root.addView(page, new FrameLayout.LayoutParams(-1, -1));

        readCache();
        refresh();
    }

    private TextView tab(String label, boolean following) {
        TextView t = text(label, 14, ink);
        t.setGravity(Gravity.CENTER);
        t.setPadding(0, dp(10), 0, dp(10));
        t.setOnClickListener(v -> { onlyFollowing = following; paintTabs(); publish(); });
        return t;
    }

    private void paintTabs() {
        tabAll.setTextColor(onlyFollowing ? soft : ink);
        tabFollowing.setTextColor(onlyFollowing ? ink : soft);
    }

    private void refresh() {
        noMore = false;
        load(false);
    }

    private void load(boolean older) {
        if (loading || showingUser == null) return;
        String beforeFeed = older ? oldest(followed) : null, beforeExplore = older ? oldest(explore) : null;
        if (older && beforeFeed == null && beforeExplore == null) return;
        loading = true;
        status.setText("Actualizando…");
        status.setVisibility(View.VISIBLE);
        String user = showingUser;
        network.execute(() -> {
            JSONArray a = null, b = null, mine = null;
            int failed = 0;
            try {
                a = !older || beforeFeed != null ? api.posts("get_feed", beforeFeed) : new JSONArray();
                b = !older || beforeExplore != null ? api.posts("get_explore", beforeExplore) : new JSONArray();
                StringBuilder ids = new StringBuilder();
                for (JSONArray list : new JSONArray[] { a, b })
                    for (int i = 0; i < list.length(); i++) ids.append(ids.length() > 0 ? "," : "").append(list.getJSONObject(i).getString("id"));
                if (ids.length() > 0) mine = api.myLikes(ids.toString());
            } catch (Api.HttpError e) {
                failed = e.code;
            } catch (IOException | JSONException e) {
                failed = -1;
            }
            JSONArray feed = a, others = b, likes = mine;
            int error = failed;
            main.post(() -> {
                loading = false;
                if (!user.equals(showingUser)) return;
                if (error == 401 && api.userId().isEmpty()) { render(); return; }
                if (error != 0) {
                    noMore = true;   // no se reintenta solo: se gastarían datos sin parar. ↻ lo vuelve a pedir
                    status.setText("Sin conexión. Toca ↻ para reintentar.");
                    return;
                }
                try {
                    if (!older) { followed.clear(); explore.clear(); liked.clear(); }
                    if (older && feed.length() == 0 && others.length() == 0) noMore = true;
                    add(followed, feed);
                    add(explore, others);
                    for (int i = 0; likes != null && i < likes.length(); i++) liked.add(likes.getJSONObject(i).getString("post_id"));
                    if (!older) { writeCache(feed, others); loadedAt = System.currentTimeMillis(); }
                } catch (JSONException e) {
                    toast("Respuesta no válida del servidor");
                }
                publish();
            });
        });
    }

    private static void add(Map<String, JSONObject> into, JSONArray posts) throws JSONException {
        for (int i = 0; i < posts.length(); i++) {
            JSONObject p = posts.getJSONObject(i);
            into.put(p.getString("id"), p);
        }
    }

    private static String oldest(Map<String, JSONObject> posts) {
        String min = null;
        for (JSONObject p : posts.values()) {
            String c = p.optString("created_at");
            if (min == null || c.compareTo(min) < 0) min = c;
        }
        return min;
    }

    private void publish() {
        Map<String, JSONObject> all = new LinkedHashMap<>(followed);
        if (!onlyFollowing) all.putAll(explore);
        shown.clear();
        for (JSONObject p : all.values())
            if (p.isNull("archived_at") && p.optJSONObject("author") != null) shown.add(p);
        Collections.sort(shown, (x, y) -> y.optString("created_at").compareTo(x.optString("created_at")));
        adapter.notifyDataSetChanged();
        status.setText(shown.isEmpty() ? "Aún no hay publicaciones" : "");
        status.setVisibility(shown.isEmpty() ? View.VISIBLE : View.GONE);
    }

    /* Lo último visto se guarda para abrir al instante y sin conexión. */
    private void writeCache(JSONArray feed, JSONArray others) throws JSONException {
        String json = new JSONObject().put("user", showingUser).put("feed", feed).put("explore", others).toString();
        try (FileOutputStream o = new FileOutputStream(new File(getCacheDir(), "feed.json"))) {
            o.write(json.getBytes(StandardCharsets.UTF_8));
        } catch (IOException ignored) { }
    }

    private void readCache() {
        File f = new File(getCacheDir(), "feed.json");
        try (FileInputStream in = new FileInputStream(f)) {
            byte[] bytes = new byte[(int) f.length()];
            int read = 0;
            while (read < bytes.length) {
                int n = in.read(bytes, read, bytes.length - read);
                if (n < 0) break;
                read += n;
            }
            JSONObject o = new JSONObject(new String(bytes, 0, read, StandardCharsets.UTF_8));
            if (!showingUser.equals(o.optString("user"))) return;
            add(followed, o.getJSONArray("feed"));
            add(explore, o.getJSONArray("explore"));
            publish();
        } catch (IOException | JSONException ignored) { }
    }

    /* ---------- Cada publicación ---------- */

    private final class Holder {
        ImageView avatar, photo;
        TextView name, time, badge, caption, like, comments, more;
        FrameLayout media;
        int page;
    }

    private final class Feed extends BaseAdapter {
        @Override
        public int getCount() { return shown.size(); }

        @Override
        public Object getItem(int i) { return shown.get(i); }

        @Override
        public long getItemId(int i) { return i; }

        @Override
        public View getView(int i, View reuse, ViewGroup parent) {
            Holder h;
            View view = reuse;
            if (view == null) {
                h = new Holder();
                view = build(h);
                view.setTag(h);
            } else {
                h = (Holder) view.getTag();
            }
            bind(h, shown.get(i));
            return view;
        }
    }

    private View build(Holder h) {
        LinearLayout card = column();
        card.setPadding(0, dp(8), 0, dp(14));

        LinearLayout head = row();
        head.setPadding(dp(14), 0, dp(6), dp(8));
        h.avatar = new ImageView(this);
        h.avatar.setScaleType(ImageView.ScaleType.CENTER_CROP);
        GradientDrawable round = new GradientDrawable();
        round.setShape(GradientDrawable.OVAL);
        round.setColor(soft);
        h.avatar.setBackground(round);
        h.avatar.setClipToOutline(true);
        head.addView(h.avatar, new LinearLayout.LayoutParams(dp(36), dp(36)));
        LinearLayout who = column();
        who.setPadding(dp(10), 0, 0, 0);
        h.name = text("", 14, ink);
        h.name.setTypeface(Typeface.DEFAULT_BOLD);
        h.time = text("", 12, soft);
        who.addView(h.name);
        who.addView(h.time);
        head.addView(who, new LinearLayout.LayoutParams(0, -2, 1));
        h.more = button("⋯", null);
        head.addView(h.more);
        card.addView(head);

        h.media = new FrameLayout(this);
        h.photo = new ImageView(this);
        h.photo.setScaleType(ImageView.ScaleType.CENTER_CROP);
        h.media.addView(h.photo, new FrameLayout.LayoutParams(-1, -1));
        h.badge = text("", 14, Color.WHITE);
        h.badge.setBackground(pill(Color.argb(170, 0, 0, 0)));
        h.badge.setPadding(dp(12), dp(6), dp(12), dp(6));
        h.media.addView(h.badge, new FrameLayout.LayoutParams(-2, -2, Gravity.CENTER));
        card.addView(h.media, new LinearLayout.LayoutParams(-1, width));

        LinearLayout actions = row();
        actions.setPadding(dp(6), 0, dp(6), 0);
        h.like = button("", null);
        h.comments = button("", null);
        actions.addView(h.like);
        actions.addView(h.comments);
        card.addView(actions);

        h.caption = text("", 14, ink);
        h.caption.setPadding(dp(14), 0, dp(14), 0);
        card.addView(h.caption);
        return card;
    }

    private void bind(Holder h, JSONObject p) {
        String id = p.optString("id");
        JSONObject author = p.optJSONObject("author");
        String username = author.optString("username");
        h.page = 0;
        h.name.setText(username);
        String visibility = p.optString("visibility");
        h.time.setText(ago(p.optString("created_at"))
                + ("followers".equals(visibility) ? " · Seguidores" : "private".equals(visibility) ? " · Solo yo" : ""));
        images.show(h.avatar, author.isNull("avatar_url") ? null : author.optString("avatar_url"), dp(36));

        String caption = p.isNull("caption") ? "" : p.optString("caption");
        h.caption.setText(caption);
        h.caption.setVisibility(caption.isEmpty() ? View.GONE : View.VISIBLE);

        JSONArray media = p.optJSONArray("media");
        boolean has = media != null && media.length() > 0;
        h.media.setVisibility(has ? View.VISIBLE : View.GONE);
        if (has) bindMedia(h, media);
        else images.show(h.photo, null, width);

        paintLike(h, p);
        h.like.setOnClickListener(v -> toggleLike(h, p));
        h.comments.setText("💬 " + p.optInt("comments_count"));
        h.comments.setOnClickListener(v -> open("post-" + id));
        h.more.setOnClickListener(v -> {
            boolean own = author.optString("id").equals(showingUser);
            String[] options = own ? new String[] { "Abrir", "Compartir", "Archivar" } : new String[] { "Abrir", "Compartir" };
            new AlertDialog.Builder(this).setItems(options, (d, which) -> {
                if (which == 0) open("post-" + id);
                else if (which == 1) share(id);
                else archive(id);
            }).show();
        });
    }

    private void share(String id) {
        Intent i = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, api.publicUrl + "#post-" + id);
        startActivity(Intent.createChooser(i, "Compartir"));
    }

    private void bindMedia(Holder h, JSONArray media) {
        JSONObject m = media.optJSONObject(h.page);
        if (m == null) return;
        String url = m.optString("url");
        boolean video = "video".equals(m.optString("type"));
        h.badge.setText(video ? "▶  Reproducir" : (h.page + 1) + " / " + media.length());
        h.badge.setVisibility(video || media.length() > 1 ? View.VISIBLE : View.GONE);
        images.show(h.photo, video ? null : url, width);
        h.media.setBackgroundColor(video ? Color.BLACK : Color.argb(30, 128, 128, 128));
        h.media.setOnClickListener(v -> {
            if (video) play(url);
            else if (media.length() > 1) { h.page = (h.page + 1) % media.length(); bindMedia(h, media); }
        });
    }

    /** El vídeo solo se descarga cuando se pide verlo. */
    private void play(String url) {
        Dialog d = new Dialog(this, android.R.style.Theme_Black_NoTitleBar_Fullscreen);
        FrameLayout box = new FrameLayout(this);
        VideoView video = new VideoView(this);
        MediaController controls = new MediaController(this);
        controls.setAnchorView(video);
        video.setMediaController(controls);
        video.setVideoURI(Uri.parse(url));
        video.setOnPreparedListener(p -> video.start());
        video.setOnErrorListener((p, a, b) -> { toast("No se pudo reproducir el vídeo"); d.dismiss(); return true; });
        box.addView(video, new FrameLayout.LayoutParams(-1, -2, Gravity.CENTER));
        d.setContentView(box);
        d.show();
    }

    private void paintLike(Holder h, JSONObject p) {
        boolean on = liked.contains(p.optString("id"));
        h.like.setText((on ? "♥ " : "♡ ") + p.optInt("likes_count"));
        h.like.setTextColor(on ? Color.parseColor("#ff3b5c") : ink);
    }

    private void toggleLike(Holder h, JSONObject p) {
        String id = p.optString("id");
        boolean on = !liked.contains(id);
        setLike(p, on);
        paintLike(h, p);
        network.execute(() -> {
            try {
                api.like(id, on);
            } catch (IOException | JSONException e) {
                main.post(() -> { setLike(p, !on); adapter.notifyDataSetChanged(); toast("No se pudo guardar el me gusta"); });
            }
        });
    }

    private void setLike(JSONObject p, boolean on) {
        String id = p.optString("id");
        if (on == liked.contains(id)) return;
        if (on) liked.add(id); else liked.remove(id);
        try { p.put("likes_count", Math.max(0, p.optInt("likes_count") + (on ? 1 : -1))); } catch (JSONException ignored) { }
    }

    private void archive(String id) {
        network.execute(() -> {
            String result;
            try {
                api.archive(id);
                result = null;
            } catch (IOException | JSONException e) {
                result = "No se pudo archivar";
            }
            String problem = result;
            main.post(() -> {
                if (problem != null) { toast(problem); return; }
                followed.remove(id);
                explore.remove(id);
                new File(getCacheDir(), "feed.json").delete();
                publish();
                toast("Pulso archivado");
            });
        });
    }

    private static String ago(String iso) {
        if (iso.length() < 19) return "";
        SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", Locale.US);
        f.setTimeZone(TimeZone.getTimeZone("UTC"));   // el servidor envía las fechas en UTC
        try {
            return DateUtils.getRelativeTimeSpanString(f.parse(iso.substring(0, 19)).getTime(), System.currentTimeMillis(), DateUtils.MINUTE_IN_MILLIS).toString();
        } catch (ParseException e) {
            return "";
        }
    }

    /* ---------- Piezas ---------- */

    private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }

    private LinearLayout column() {
        LinearLayout l = new LinearLayout(this);
        l.setOrientation(LinearLayout.VERTICAL);
        return l;
    }

    private LinearLayout row() {
        LinearLayout l = new LinearLayout(this);
        l.setGravity(Gravity.CENTER_VERTICAL);
        return l;
    }

    private TextView text(String s, int sp, int color) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(sp);
        t.setTextColor(color);
        return t;
    }

    private TextView button(String label, View.OnClickListener click) {
        TextView t = text(label, 15, ink);
        t.setPadding(dp(10), dp(12), dp(10), dp(12));
        t.setOnClickListener(click);
        return t;
    }

    private EditText field(String hint, int type) {
        EditText e = new EditText(this);
        e.setHint(hint);
        e.setInputType(type);
        e.setTextColor(ink);
        e.setHintTextColor(soft);
        return e;
    }

    private GradientDrawable pill(int color) {
        GradientDrawable g = new GradientDrawable();
        g.setColor(color);
        g.setCornerRadius(dp(100));
        return g;
    }

    private LinearLayout.LayoutParams spaced(int top) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, -2);
        p.topMargin = dp(top);
        return p;
    }

    private void toast(String s) { Toast.makeText(this, s, Toast.LENGTH_LONG).show(); }

    /** En la entrada el mosaico llega hasta arriba; en el feed todo se aparta de las barras (que se ven transparentes). */
    private void applyInsets() {
        if (loginPadding != null) {
            root.setPadding(insetLeft, 0, insetRight, 0);
            loginPadding.setPadding(0, insetTop, 0, insetBottom);
        } else {
            root.setPadding(insetLeft, insetTop, insetRight, insetBottom);
        }
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        if (showingUser == null && onForm) { onForm = false; showWelcome(); }
        else super.onBackPressed();
    }
}
