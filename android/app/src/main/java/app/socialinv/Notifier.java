package app.socialinv;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.RemoteInput;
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
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/** Convierte cada aviso del servidor en una notificación del teléfono (y, en los chats, en burbuja). */
final class Notifier {
    static final String[] KINDS = {"mensajes", "megusta", "comentarios", "seguidores", "llamadas"};
    private static final String[] NAMES = {"Mensajes", "Me gusta", "Comentarios y menciones", "Seguidores", "Llamadas"};
    private static final int MAX_LINES = 6;
    private static final Map<String, Chat> OPEN = new HashMap<>();   // conversación visible en cada aviso
    static final String REPLY = "respuesta", SEND = "app.socialinv.ENVIAR", LIKE = "app.socialinv.GUSTA", READ = "app.socialinv.LEIDO";

    private static final class Message {
        final String from, text;   // from == null: lo escribiste tú
        final long time = System.currentTimeMillis();
        Message(String from, String text) { this.from = from; this.text = text; }
    }

    private static final class Chat {
        String title = "", link = "";
        Bitmap face;
        final List<Message> messages = new ArrayList<>();
        void add(String from, String text) {
            messages.add(new Message(from, text));
            if (messages.size() > MAX_LINES) messages.remove(0);
        }
    }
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
        Bitmap face = avatar(c, d.get("avatar"));
        if (!"mensajes".equals(kind)) {
            Notification.Builder one = base(c, kind, id, title, link, face).setContentText(body)
                    .setCategory(Notification.CATEGORY_SOCIAL)
                    .setStyle(new Notification.BigTextStyle().bigText(body));
            manager(c).notify(id, one.build());
            return;
        }
        CHATS.add(id);
        Chat chat = OPEN.get(tag);
        if (chat == null) OPEN.put(tag, chat = new Chat());
        chat.title = title;
        chat.link = link;
        if (face != null) chat.face = face;
        // En grupos y comunidades el texto llega como «Nombre: mensaje»
        int cut = "mensajes".equals(link) ? body.indexOf(": ") : -1;
        chat.add(cut > 0 ? body.substring(0, cut) : title, cut > 0 ? body.substring(cut + 2) : body);
        Notification n = chatNotice(c, tag, chat, false);
        if (on(c, "burbujas") && canBubble(c) && BubbleService.show(c, n, id, face, title, link, chat.messages.size())) return;
        manager(c).notify(id, n);
    }

    private static Notification.Builder base(Context c, String kind, int id, String title, String link, Bitmap face) {
        Notification.Builder b = builder(c, kind)
                .setSmallIcon(R.drawable.ic_aviso)
                .setContentTitle(title)
                .setAutoCancel(true)
                .setShowWhen(true)
                .setContentIntent(open(c, link, id));
        if (face != null) b.setLargeIcon(face);
        return b;
    }

    /** Aviso de chat como en las apps de mensajería: conversación visible, responder, ❤️ y marcar leído. */
    @SuppressWarnings("deprecation")
    private static Notification chatNotice(Context c, String tag, Chat chat, boolean quiet) {
        int id = tag.hashCode();
        Message last = chat.messages.get(chat.messages.size() - 1);
        Notification.Builder b = base(c, "mensajes", id, chat.title, chat.link, chat.face)
                .setContentText(last.text)
                .setCategory(Notification.CATEGORY_MESSAGE)
                .setOnlyAlertOnce(quiet);
        if (Build.VERSION.SDK_INT >= 24) {
            Notification.MessagingStyle style = new Notification.MessagingStyle("Tú");
            if ("mensajes".equals(chat.link)) style.setConversationTitle(chat.title);
            for (Message m : chat.messages) style.addMessage(m.text, m.time, m.from);
            b.setStyle(style);
        } else {
            Notification.InboxStyle style = new Notification.InboxStyle();
            for (Message m : chat.messages) style.addLine((m.from == null ? "Tú: " : "") + m.text);
            b.setStyle(style);
        }
        boolean direct = tag.startsWith("chat-");
        if ((direct || tag.startsWith("comunidad-")) && !prefs(c).getString("replyKey", "").isEmpty()) {
            RemoteInput input = new RemoteInput.Builder(REPLY).setLabel("Escribe un mensaje…").build();
            // La respuesta necesita un PendingIntent modificable: Android escribe en él el texto
            int mutable = Build.VERSION.SDK_INT >= 31 ? 1 << 25 : 0;
            b.addAction(new Notification.Action.Builder(R.drawable.ic_aviso, "Responder",
                    action(c, SEND, tag, chat, mutable)).addRemoteInput(input).build());
            b.addAction(new Notification.Action.Builder(R.drawable.ic_aviso, "❤️ Me gusta",
                    action(c, LIKE, tag, chat, PendingIntent.FLAG_IMMUTABLE)).build());
            if (direct) b.addAction(new Notification.Action.Builder(R.drawable.ic_aviso, "Leído",
                    action(c, READ, tag, chat, PendingIntent.FLAG_IMMUTABLE)).build());
        }
        return b.build();
    }

    private static PendingIntent action(Context c, String what, String tag, Chat chat, int flag) {
        Intent i = new Intent(c, NoticeReceiver.class).setAction(what)
                .putExtra("tag", tag).putExtra("title", chat.title).putExtra("link", chat.link);
        return PendingIntent.getBroadcast(c, (what + tag).hashCode(), i, PendingIntent.FLAG_UPDATE_CURRENT | flag);
    }

    /** Actualiza el aviso después de responder (o si no se pudo enviar). */
    static synchronized void answered(Context c, String tag, String title, String link, String text, boolean sent) {
        Chat chat = OPEN.get(tag);
        if (chat == null) {   // Android había cerrado la app: se rehace con lo que hay
            OPEN.put(tag, chat = new Chat());
            chat.title = title;
            chat.link = link;
        }
        chat.add(null, sent ? text : "⚠️ No se envió: " + text);
        CHATS.add(tag.hashCode());
        manager(c).notify(tag.hashCode(), chatNotice(c, tag, chat, true));
    }

    static synchronized void dismiss(Context c, String tag) {
        OPEN.remove(tag);
        CHATS.remove(tag.hashCode());
        BubbleService.dismiss(c);
        manager(c).cancel(tag.hashCode());
    }

    /** Clave secreta de este teléfono para poder contestar desde la notificación. */
    static synchronized String deviceKey(Context c) {
        String key = prefs(c).getString("replyKey", "");
        if (key.isEmpty()) {
            byte[] random = new byte[32];
            new SecureRandom().nextBytes(random);
            StringBuilder hex = new StringBuilder();
            for (byte x : random) hex.append(String.format(Locale.ROOT, "%02x", x & 0xff));
            prefs(c).edit().putString("replyKey", key = hex.toString()).apply();
        }
        return key;
    }

    /** Al abrir la app, los avisos de chat y la burbuja ya no hacen falta. */
    static synchronized void clearChats(Context c) {
        BubbleService.dismiss(c);
        for (int id : CHATS) manager(c).cancel(id);
        CHATS.clear();
        OPEN.clear();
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
