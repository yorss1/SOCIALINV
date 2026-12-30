package app.socialinv;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.BitmapShader;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Shader;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** Convierte cada aviso del servidor en una notificación del teléfono (y, en los chats, en burbuja). */
final class Notifier {
    static final String[] KINDS = {"mensajes", "megusta", "comentarios", "seguidores", "llamadas"};
    private static final String[] NAMES = {"Mensajes", "Me gusta", "Comentarios y menciones", "Seguidores", "Llamadas"};
    private static final int MAX_LINES = 6;
    private static final Map<String, List<String>> LINES = new HashMap<>();   // últimos mensajes de cada chat
    private static final Set<Integer> CHATS = new HashSet<>();

    private Notifier() { }

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("avisos", Context.MODE_PRIVATE); }

    static void saveToken(Context c, String token) { prefs(c).edit().putString("token", token).apply(); }

    static boolean on(Context c, String key) { return prefs(c).getBoolean(key, !"burbujas".equals(key)); }

    static void set(Context c, String key, boolean value) { prefs(c).edit().putBoolean(key, value).apply(); }

    static boolean canBubble(Context c) { return Settings.canDrawOverlays(c); }

    static synchronized void show(Context c, Map<String, String> d) {
        String kind = d.get("kind"), title = d.get("title"), body = d.get("body"), link = d.get("link"), tag = d.get("tag");
        if (kind == null || title == null || body == null || tag == null || !on(c, kind)) return;
        // Solo para la cuenta que está dentro en este teléfono
        String me = Api.get(c).userId();
        if (me.isEmpty() || !me.equals(d.get("to"))) return;
        // Con la app abierta la propia app ya avisa (las llamadas sí se muestran)
        if (WebActivity.visible && !"llamadas".equals(kind)) return;

        int id = tag.hashCode();
        boolean chat = "mensajes".equals(kind);
        Bitmap face = avatar(c, d.get("avatar"));
        Notification.Builder b = builder(c, kind)
                .setSmallIcon(R.drawable.ic_aviso)
                .setContentTitle(title)
                .setContentText(body)
                .setAutoCancel(true)
                .setContentIntent(open(c, link, id))
                .setCategory(chat ? Notification.CATEGORY_MESSAGE : Notification.CATEGORY_SOCIAL);
        if (face != null) b.setLargeIcon(face);
        List<String> lines = null;
        if (chat) {
            CHATS.add(id);
            lines = LINES.get(tag);
            if (lines == null) LINES.put(tag, lines = new ArrayList<>());
            lines.add(body);
            if (lines.size() > MAX_LINES) lines.remove(0);
            Notification.InboxStyle style = new Notification.InboxStyle();
            for (String line : lines) style.addLine(line);
            b.setStyle(style);
        } else {
            b.setStyle(new Notification.BigTextStyle().bigText(body));
        }
        Notification n = b.build();
        if (chat && on(c, "burbujas") && canBubble(c) && BubbleService.show(c, n, id, face, title, link, lines.size())) return;
        manager(c).notify(id, n);
    }

    /** Al abrir la app, los avisos de chat y la burbuja ya no hacen falta. */
    static synchronized void clearChats(Context c) {
        BubbleService.dismiss(c);
        for (int id : CHATS) manager(c).cancel(id);
        CHATS.clear();
        LINES.clear();
    }

    static PendingIntent open(Context c, String link, int id) {
        Intent i = new Intent(c, HomeActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (link != null && !link.isEmpty()) i.setData(Uri.parse("socialinv://abrir#" + link));
        return PendingIntent.getActivity(c, id, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static NotificationManager manager(Context c) {
        return (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
    }

    @SuppressWarnings("deprecation")
    private static Notification.Builder builder(Context c, String kind) {
        if (Build.VERSION.SDK_INT < 26)
            return new Notification.Builder(c).setDefaults(Notification.DEFAULT_ALL).setPriority(Notification.PRIORITY_HIGH);
        for (int i = 0; i < KINDS.length; i++) {
            boolean loud = i == 0 || i == 4;   // mensajes y llamadas asoman en pantalla
            manager(c).createNotificationChannel(new NotificationChannel(KINDS[i], NAMES[i],
                    loud ? NotificationManager.IMPORTANCE_HIGH : NotificationManager.IMPORTANCE_DEFAULT));
        }
        return new Notification.Builder(c, kind);
    }

    /** Foto redonda de quien avisa; solo desde el propio servidor (https de Supabase). */
    private static Bitmap avatar(Context c, String address) {
        if (address == null || address.isEmpty()) return null;
        try {
            URL url = new URL(address);
            if (!"https".equals(url.getProtocol()) || !url.getHost().endsWith(".supabase.co")) return null;
            HttpURLConnection h = (HttpURLConnection) url.openConnection();
            h.setConnectTimeout(4000);
            h.setReadTimeout(4000);
            try (InputStream in = h.getInputStream()) {
                Bitmap src = BitmapFactory.decodeStream(in);
                if (src == null) return null;
                int side = Math.min(src.getWidth(), src.getHeight()), size = 144;
                Bitmap square = Bitmap.createBitmap(src, (src.getWidth() - side) / 2, (src.getHeight() - side) / 2, side, side);
                Bitmap small = Bitmap.createScaledBitmap(square, size, size, true);
                Bitmap round = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
                Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
                paint.setShader(new BitmapShader(small, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP));
                new Canvas(round).drawCircle(size / 2f, size / 2f, size / 2f, paint);
                return round;
            } finally {
                h.disconnect();
            }
        } catch (Exception e) {
            return null;   // sin foto: el aviso sale igual
        }
    }
}
