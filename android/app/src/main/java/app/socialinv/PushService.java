package app.socialinv;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

/** Recibe los avisos de Firebase, también con la app cerrada. */
public class PushService extends FirebaseMessagingService {
    @Override
    public void onNewToken(String token) {
        Notifier.saveToken(this, token);   // la web lo registra en el servidor la próxima vez que se abra
    }

    @Override
    public void onMessageReceived(RemoteMessage message) {
        Notifier.show(this, message.getData());
    }
}
