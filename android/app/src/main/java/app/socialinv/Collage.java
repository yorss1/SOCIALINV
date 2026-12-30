package app.socialinv;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.Shader;
import android.view.View;

import java.io.IOException;
import java.io.InputStream;

/** Mosaico inclinado de la portada de entrada, con los dibujos propios de la app, que se funde con el fondo. */
final class Collage extends View {
    private static final String[] ART = { "peek", "loaf", "curious", "box", "sleep", "face", "loaf-b", "peek-b" };
    private static final int[] COLORS = { 0xFF8E3CF7, 0xFFFF2D55, 0xFFFFC400, 0xFFFF8124, 0xFF2D46F5, 0xFF1F1F24, 0xFFFF5C7A, 0xFF7A2BE0 };
    private final Bitmap[] art = new Bitmap[ART.length];
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
    private final Paint fade = new Paint();
    private final int background;

    Collage(Context c, int background) {
        super(c);
        this.background = background;
        BitmapFactory.Options small = new BitmapFactory.Options();
        small.inSampleSize = 2;   // 210 px bastan y ahorran memoria
        for (int i = 0; i < ART.length; i++) {
            try (InputStream in = c.getAssets().open("www/source/imgs/duke/" + ART[i] + ".webp")) {
                art[i] = BitmapFactory.decodeStream(in, null, small);
            } catch (IOException ignored) { }
        }
    }

    @Override
    protected void onSizeChanged(int w, int h, int oldW, int oldH) {
        fade.setShader(new LinearGradient(0, h * 0.35f, 0, h,
                new int[] { background & 0x00FFFFFF, (background & 0x00FFFFFF) | 0xB0000000, background },
                new float[] { 0f, 0.55f, 1f }, Shader.TileMode.CLAMP));
    }

    @Override
    protected void onDraw(Canvas canvas) {
        float w = getWidth(), tile = w / 3.1f, gap = tile * 0.09f, step = tile + gap, radius = tile * 0.18f;
        canvas.save();
        canvas.rotate(-8, w / 2, getHeight() / 2f);
        RectF box = new RectF();
        for (int column = -1; column < 5; column++) {
            float x = column * step - tile * 0.35f, y = -step + (column % 2 == 0 ? 0 : -step * 0.45f);
            for (int row = 0; y < getHeight() + step; row++, y += step) {
                int i = Math.floorMod(column * 3 + row, ART.length);
                box.set(x, y, x + tile, y + tile);
                paint.setColor(COLORS[i]);
                canvas.drawRoundRect(box, radius, radius, paint);
                Bitmap b = art[i];
                if (b == null) continue;
                box.inset(tile * 0.02f, tile * 0.02f);
                canvas.drawBitmap(b, new Rect(0, 0, b.getWidth(), b.getHeight()), box, paint);
            }
        }
        canvas.restore();
        canvas.drawRect(0, 0, w, getHeight(), fade);
    }
}
