package app.socialinv;

import android.Manifest;
import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Context;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.util.Size;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.LinkedHashSet;
import java.util.Set;

/** Fotos y vídeos del teléfono para «Agregar historia». Solo lee, y solo con el permiso que diste. */
final class Gallery {
    private Gallery() { }

    private static boolean has(Context c, String permission) {
        return c.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED;
    }

    /** "full", "partial" (Android 14: solo las fotos que elegiste) o "none". */
    static String state(Context c) {
        if (Build.VERSION.SDK_INT >= 33) {
            if (has(c, "android.permission.READ_MEDIA_IMAGES") || has(c, "android.permission.READ_MEDIA_VIDEO")) return "full";
            if (Build.VERSION.SDK_INT >= 34 && has(c, "android.permission.READ_MEDIA_VISUAL_USER_SELECTED")) return "partial";
            return "none";
        }
        return has(c, Manifest.permission.READ_EXTERNAL_STORAGE) ? "full" : "none";
    }

    static void request(Activity a, int code) {
        String[] p;
        if (Build.VERSION.SDK_INT >= 34) p = new String[]{"android.permission.READ_MEDIA_IMAGES", "android.permission.READ_MEDIA_VIDEO", "android.permission.READ_MEDIA_VISUAL_USER_SELECTED"};
        else if (Build.VERSION.SDK_INT >= 33) p = new String[]{"android.permission.READ_MEDIA_IMAGES", "android.permission.READ_MEDIA_VIDEO"};
        else p = new String[]{Manifest.permission.READ_EXTERNAL_STORAGE};
        a.requestPermissions(p, code);
    }

    /** Lista por fecha (lo más nuevo primero). album vacío = todo. */
    static String list(Context c, int offset, int limit, String album) {
        JSONArray out = new JSONArray();
        if ("none".equals(state(c))) return out.toString();
        boolean modern = Build.VERSION.SDK_INT >= 29;
        String[] columns = modern
                ? new String[]{"_id", "media_type", "width", "height", "bucket_display_name", "duration", "_size"}
                : new String[]{"_id", "media_type", "width", "height", "bucket_display_name", "_data", "_size"};
        String where = "media_type IN (1,3)";
        String[] args = null;
        if (album != null && !album.isEmpty()) {
            where += " AND bucket_display_name = ?";
            args = new String[]{album};
        }
        try (Cursor k = c.getContentResolver().query(MediaStore.Files.getContentUri("external"), columns, where, args, "date_added DESC")) {
            if (k == null || !k.moveToPosition(Math.max(0, offset))) return out.toString();
            do {
                boolean video = k.getInt(1) == 3;
                out.put(new JSONObject().put("id", k.getLong(0)).put("v", video)
                        .put("w", k.getInt(2)).put("h", k.getInt(3))
                        .put("d", video && modern ? k.getLong(5) / 1000 : 0).put("s", k.getLong(6)));
            } while (out.length() < Math.min(limit, 60) && k.moveToNext());
        } catch (Exception e) {
            return out.toString();   // teléfonos con una galería rara: lista vacía
        }
        return out.toString();
    }

    static String albums(Context c) {
        Set<String> names = new LinkedHashSet<>();
        if (!"none".equals(state(c))) {
            try (Cursor k = c.getContentResolver().query(MediaStore.Files.getContentUri("external"),
                    new String[]{"bucket_display_name"}, "media_type IN (1,3)", null, "date_added DESC")) {
                while (k != null && k.moveToNext() && names.size() < 20) if (k.getString(0) != null) names.add(k.getString(0));
            } catch (Exception ignored) { }
        }
        return new JSONArray(names).toString();
    }

    private static Uri uri(boolean video, long id) {
        return ContentUris.withAppendedId(video ? MediaStore.Video.Media.EXTERNAL_CONTENT_URI : MediaStore.Images.Media.EXTERNAL_CONTENT_URI, id);
    }

    /** Miniatura JPEG pequeña, para que la cuadrícula cargue rápido. */
    @SuppressWarnings("deprecation")
    static InputStream thumb(Context c, boolean video, long id) throws IOException {
        ContentResolver r = c.getContentResolver();
        Bitmap b;
        if (Build.VERSION.SDK_INT >= 29) b = r.loadThumbnail(uri(video, id), new Size(360, 480), null);
        else if (video) b = MediaStore.Video.Thumbnails.getThumbnail(r, id, MediaStore.Video.Thumbnails.MINI_KIND, null);
        else b = MediaStore.Images.Thumbnails.getThumbnail(r, id, MediaStore.Images.Thumbnails.MINI_KIND, null);
        if (b == null) throw new IOException("sin miniatura");
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        b.compress(Bitmap.CompressFormat.JPEG, 78, o);
        b.recycle();
        return new ByteArrayInputStream(o.toByteArray());
    }

    static InputStream file(Context c, boolean video, long id) throws IOException {
        return c.getContentResolver().openInputStream(uri(video, id));
    }

    static String mime(Context c, boolean video, long id) {
        String m = c.getContentResolver().getType(uri(video, id));
        return m != null ? m : video ? "video/mp4" : "image/jpeg";
    }
}
