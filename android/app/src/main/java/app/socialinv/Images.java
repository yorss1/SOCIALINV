package app.socialinv;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.Handler;
import android.os.Looper;
import android.util.LruCache;
import android.widget.ImageView;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Fotos: en memoria (1/8 de la disponible), en disco (hasta 80 MB) y reducidas al tamaño en que se muestran. */
final class Images {
    private static final long DISK_LIMIT = 80L * 1024 * 1024;
    private final File dir;
    private final ExecutorService pool = Executors.newFixedThreadPool(3);
    private final Handler main = new Handler(Looper.getMainLooper());
    private final LruCache<String, Bitmap> memory = new LruCache<String, Bitmap>((int) (Runtime.getRuntime().maxMemory() / 8)) {
        @Override
        protected int sizeOf(String k, Bitmap b) { return b.getByteCount(); }
    };

    Images(Context c) {
        dir = new File(c.getCacheDir(), "fotos");
        dir.mkdirs();
        pool.execute(this::trim);
    }

    void show(ImageView view, String url, int width) {
        view.setTag(url);
        Bitmap hit = url == null ? null : memory.get(url);
        view.setImageBitmap(hit);
        if (hit != null || url == null || !url.startsWith("https://")) return;
        pool.execute(() -> {
            if (!url.equals(view.getTag())) return;   // la fila ya se reutilizó: no se gastan datos
            Bitmap b = load(url, width);
            if (b == null) return;
            memory.put(url, b);
            main.post(() -> { if (url.equals(view.getTag())) view.setImageBitmap(b); });
        });
    }

    private Bitmap load(String url, int width) {
        try {
            File f = new File(dir, hash(url.split("\\?")[0]));
            if (!f.exists()) download(url, f);
            BitmapFactory.Options o = new BitmapFactory.Options();
            o.inJustDecodeBounds = true;
            BitmapFactory.decodeFile(f.getPath(), o);
            o.inSampleSize = 1;
            while (o.outWidth / (o.inSampleSize * 2) >= width) o.inSampleSize *= 2;
            o.inJustDecodeBounds = false;
            return BitmapFactory.decodeFile(f.getPath(), o);
        } catch (Exception | OutOfMemoryError e) {
            return null;
        }
    }

    private void download(String url, File target) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(12000);
        c.setReadTimeout(30000);
        File part = File.createTempFile("parte", null, dir);
        try {
            if (c.getResponseCode() != 200) throw new IOException("HTTP " + c.getResponseCode());
            try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(part)) {
                byte[] buffer = new byte[16384];
                for (int n; (n = in.read(buffer)) > 0; ) out.write(buffer, 0, n);
            }
            if (!part.renameTo(target)) throw new IOException("sin espacio");
        } finally {
            part.delete();
            c.disconnect();
        }
    }

    private void trim() {
        File[] files = dir.listFiles();
        if (files == null) return;
        long total = 0;
        for (File f : files) total += f.length();
        Arrays.sort(files, (a, b) -> Long.compare(a.lastModified(), b.lastModified()));
        for (int i = 0; i < files.length && total > DISK_LIMIT; i++) {
            total -= files[i].length();
            files[i].delete();
        }
    }

    private static String hash(String s) throws Exception {
        StringBuilder out = new StringBuilder();
        for (byte b : MessageDigest.getInstance("SHA-1").digest(s.getBytes("UTF-8"))) out.append(String.format("%02x", b));
        return out.toString();
    }
}
