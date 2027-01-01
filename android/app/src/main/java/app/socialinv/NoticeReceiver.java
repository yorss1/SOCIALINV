package app.socialinv;

import android.app.RemoteInput;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;

import org.json.JSONObject;

/** Botones de la notificación de un chat: responder, ❤️ y marcar leído, sin abrir la app. */
public class NoticeReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        final Context c = context.getApplicationContext();
        final String what = intent.getAction(), tag = intent.getStringExtra("tag");
        final String title = intent.getStringExtra("title"), link = intent.getStringExtra("link");
        if (what == null || tag == null) return;
        Bundle typed = RemoteInput.getResultsFromIntent(intent);
        CharSequence written = typed == null ? null : typed.getCharSequence(Notifier.REPLY);
        final boolean read = Notifier.READ.equals(what);
        final String text = Notifier.LIKE.equals(what) ? "❤️" : written == null ? "" : written.toString().trim();
        if (!read && text.isEmpty()) return;
        final PendingResult pending = goAsync();
        new Thread(() -> {
            boolean sent = false;
            try {
                int dash = tag.indexOf('-');
                JSONObject body = new JSONObject()
                        .put("p_key", Notifier.deviceKey(c))
                        .put("p_kind", tag.substring(0, dash))
                        .put("p_id", tag.substring(dash + 1))
                        .put("p_action", read ? "read" : "send");
                if (!read) body.put("p_body", text);
                Api.get(c).rpc("quick_action", body);
                sent = true;
            } catch (Exception e) {
                sent = false;   // sin internet o ya no tienes permiso
            }
            try {
                if (!read) Notifier.answered(c, tag, title, link, text, sent);
                else if (sent) Notifier.dismiss(c, tag);
            } finally {
                pending.finish();
            }
        }).start();
    }
}
