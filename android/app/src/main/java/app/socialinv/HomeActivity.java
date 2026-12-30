package app.socialinv;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;
import org.json.JSONException;

import java.io.IOException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Puerta de entrada: bienvenida e inicio de sesión nativos. Con sesión abre directo la app (WebActivity). */
public class HomeActivity extends Activity {
    private final ExecutorService network = Executors.newSingleThreadExecutor();
    private final Handler main = new Handler(Looper.getMainLooper());

    private Api api;
    private FrameLayout root;
    private boolean onForm;
    private View loginPadding;
    private int insetLeft, insetTop, insetRight, insetBottom;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        api = Api.get(this);
        if (!api.session().isEmpty()) {
            enter(getIntent().getData());
            return;
        }
        root = new FrameLayout(this);
        setContentView(root);
        Bars.transparent(getWindow(), root, (l, t, r, b, keyboard) -> {
            insetLeft = l;
            insetTop = t;
            insetRight = r;
            insetBottom = Math.max(b, keyboard);
            applyInsets();
        });
        showWelcome();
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
        startActivity(web().setData(i.getData()));
        i.setData(null);
    }

    private Intent web() {
        return new Intent(this, WebActivity.class).addFlags(Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
    }

    /** Con sesión iniciada no hay pantalla intermedia: se abre la app y esta se cierra. */
    @SuppressWarnings("deprecation")
    private void enter(Uri link) {
        startActivity(web().setData(link));
        finish();
        overridePendingTransition(0, 0);
    }

    @Override
    protected void onDestroy() {
        network.shutdownNow();
        super.onDestroy();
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
        content.addView(link("Crear cuenta", v -> startActivity(web())), spaced(6));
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
                    else if (web) { toast("Tu cuenta usa verificación en dos pasos: entra aquí"); startActivity(web()); }
                    else enter(null);
                });
            });
        });
        content.addView(title);
        content.addView(email, spaced(18));
        content.addView(password, spaced(10));
        content.addView(enter[0], spaced(20));
        content.addView(link("Olvidé mi contraseña · Crear cuenta", v -> startActivity(web())), spaced(6));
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

    private EditText field(String hint, int type) {
        EditText e = new EditText(this);
        e.setHint(hint);
        e.setInputType(type);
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

    /** El mosaico llega hasta arriba; el contenido se aparta de las barras (que se ven transparentes). */
    private void applyInsets() {
        if (loginPadding == null) return;
        root.setPadding(insetLeft, 0, insetRight, 0);
        loginPadding.setPadding(0, insetTop, 0, insetBottom);
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        if (onForm) { onForm = false; showWelcome(); }
        else moveTaskToBack(true);   // salir; debajo puede quedar la web sin sesión
    }
}
