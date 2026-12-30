package app.socialinv;

import android.app.Notification;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.PixelFormat;
import android.graphics.Typeface;
import android.os.Build;
import android.os.IBinder;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.WindowManager;
import android.widget.TextView;

/** Burbuja flotante de chat: se arrastra, se pega al borde, abre el chat al tocarla y se quita soltándola abajo. */
public class BubbleService extends Service {
    private static Notification notice;
    private static int noticeId, count;
    private static Bitmap face;
    private static String name, link;
    private static boolean clearing;   // al abrir la app la notificación se va junto con la burbuja

    private WindowManager windows;
    private View bubble;
    private TextView target;

    static boolean show(Context c, Notification n, int id, Bitmap picture, String title, String chat, int unread) {
        notice = n;
        noticeId = id;
        face = picture;
        name = title;
        link = chat;
        count = unread;
        clearing = false;
        try {
            Intent i = new Intent(c, BubbleService.class);
            if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i);
            else c.startService(i);
            return true;
        } catch (RuntimeException e) {
            return false;   // el sistema no dejó arrancar en segundo plano: queda la notificación normal
        }
    }

    static void dismiss(Context c) {
        clearing = true;
        c.stopService(new Intent(c, BubbleService.class));
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (notice == null) { stopSelf(); return START_NOT_STICKY; }
        if (Build.VERSION.SDK_INT >= 34) startForeground(noticeId, notice, 1 << 30);   // tipo specialUse
        else startForeground(noticeId, notice);
        if (!Notifier.canBubble(this)) { stopSelf(); return START_NOT_STICKY; }
        draw();
        return START_NOT_STICKY;
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onDestroy() {
        remove(bubble);
        remove(target);
        // Si la persona quitó la burbuja, la notificación se queda
        if (Build.VERSION.SDK_INT >= 24) stopForeground(clearing ? STOP_FOREGROUND_REMOVE : STOP_FOREGROUND_DETACH);
        super.onDestroy();
    }

    private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }

    private void remove(View v) {
        if (v != null && v.isAttachedToWindow()) windows.removeView(v);
    }

    @SuppressWarnings("deprecation")
    private WindowManager.LayoutParams params(int width, int height) {
        int type = Build.VERSION.SDK_INT >= 26 ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                : WindowManager.LayoutParams.TYPE_PHONE;
        return new WindowManager.LayoutParams(width, height, type,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE, PixelFormat.TRANSLUCENT);
    }

    private void draw() {
        windows = (WindowManager) getSystemService(WINDOW_SERVICE);
        WindowManager.LayoutParams at = params(dp(64), dp(64));
        at.gravity = Gravity.TOP | Gravity.LEFT;
        at.x = 0;
        at.y = dp(120);
        if (bubble != null) {
            WindowManager.LayoutParams old = (WindowManager.LayoutParams) bubble.getLayoutParams();
            at.x = old.x;
            at.y = old.y;
            remove(bubble);
        }
        bubble = new Face(this);
        bubble.setOnTouchListener(new Drag(at));
        windows.addView(bubble, at);
    }

    private void showTarget(boolean visible) {
        if (!visible) { remove(target); return; }
        if (target == null) {
            target = new TextView(this);
            target.setText("✕  Soltar para quitar");
            target.setTextColor(Color.WHITE);
            target.setGravity(Gravity.CENTER);
            target.setBackgroundColor(0xB0000000);
        }
        WindowManager.LayoutParams p = params(-1, dp(96));
        p.gravity = Gravity.BOTTOM;
        if (!target.isAttachedToWindow()) windows.addView(target, p);
    }

    private void openChat() {
        try {
            Notifier.open(this, link, noticeId).send();
        } catch (PendingIntent.CanceledException e) {
            return;
        }
        Notifier.clearChats(this);
    }

    private final class Drag implements View.OnTouchListener {
        private final WindowManager.LayoutParams at;
        private float downX, downY;
        private int startX, startY;
        private boolean moved;

        Drag(WindowManager.LayoutParams at) { this.at = at; }

        @Override
        public boolean onTouch(View v, MotionEvent e) {
            int screenW = getResources().getDisplayMetrics().widthPixels, screenH = getResources().getDisplayMetrics().heightPixels;
            switch (e.getAction()) {
                case MotionEvent.ACTION_DOWN:
                    downX = e.getRawX(); downY = e.getRawY(); startX = at.x; startY = at.y; moved = false;
                    return true;
                case MotionEvent.ACTION_MOVE:
                    float dx = e.getRawX() - downX, dy = e.getRawY() - downY;
                    if (!moved && Math.hypot(dx, dy) < ViewConfiguration.get(v.getContext()).getScaledTouchSlop()) return true;
                    if (!moved) { moved = true; showTarget(true); }
                    at.x = startX + Math.round(dx);
                    at.y = startY + Math.round(dy);
                    windows.updateViewLayout(v, at);
                    return true;
                case MotionEvent.ACTION_UP:
                case MotionEvent.ACTION_CANCEL:
                    showTarget(false);
                    if (!moved) {
                        if (e.getAction() == MotionEvent.ACTION_UP) openChat();
                    } else if (e.getRawY() > screenH - dp(120)) {
                        stopSelf();
                    } else {
                        at.x = e.getRawX() < screenW / 2f ? 0 : screenW - v.getWidth();
                        windows.updateViewLayout(v, at);
                    }
                    return true;
                default:
                    return false;
            }
        }
    }

    /** La foto (o la inicial) con el número de mensajes sin leer. */
    private static final class Face extends View {
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);

        Face(Context c) {
            super(c);
            setContentDescription("Chat con " + name);
        }

        @Override
        protected void onDraw(Canvas canvas) {
            float w = getWidth(), pad = w * 0.06f;
            paint.setShader(null);
            paint.setColor(0xFF151515);
            canvas.drawCircle(w / 2, w / 2, w / 2 - pad / 2, paint);
            paint.setTextAlign(Paint.Align.CENTER);
            paint.setTypeface(Typeface.DEFAULT_BOLD);
            if (face != null) {
                canvas.drawBitmap(face, null, new android.graphics.RectF(pad, pad, w - pad, w - pad), paint);
            } else {
                paint.setColor(Color.WHITE);
                paint.setTextSize(w * 0.4f);
                canvas.drawText(name.isEmpty() ? "?" : name.substring(0, name.offsetByCodePoints(0, 1)).toUpperCase(), w / 2, w * 0.64f, paint);
            }
            paint.setColor(0xFFFF3B5C);
            canvas.drawCircle(w * 0.8f, w * 0.2f, w * 0.17f, paint);
            paint.setColor(Color.WHITE);
            paint.setTextSize(w * 0.2f);
            canvas.drawText(count > 5 ? "5+" : String.valueOf(count), w * 0.8f, w * 0.27f, paint);
        }
    }
}
