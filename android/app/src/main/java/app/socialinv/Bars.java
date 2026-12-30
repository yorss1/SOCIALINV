package app.socialinv;

import android.graphics.Color;
import android.graphics.Insets;
import android.os.Build;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;

/** Barra de estado y de navegación SIEMPRE transparentes: la app dibuja por debajo y aparta solo lo que se toca. */
final class Bars {
    interface Listener {
        /** Medidas en píxeles. keyboard es 0 cuando el teclado está cerrado. */
        void onInsets(int left, int top, int right, int bottom, int keyboard);
    }

    private Bars() { }

    @SuppressWarnings("deprecation")
    static void transparent(Window w, View root, Listener listener) {
        w.setStatusBarColor(Color.TRANSPARENT);
        // Antes de Android 8 los botones no pueden ser oscuros: se deja un velo para que se vean sobre fondos claros
        w.setNavigationBarColor(Build.VERSION.SDK_INT >= 26 ? Color.TRANSPARENT : 0x40000000);
        if (Build.VERSION.SDK_INT >= 29) {
            w.setStatusBarContrastEnforced(false);
            w.setNavigationBarContrastEnforced(false);   // sin el velo gris que añade el sistema
        }
        if (Build.VERSION.SDK_INT >= 30) {
            w.setDecorFitsSystemWindows(false);
        } else {
            w.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                    | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        }
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                Insets s = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                Insets k = insets.getInsets(WindowInsets.Type.ime());
                listener.onInsets(s.left, s.top, s.right, s.bottom, k.bottom);
                return WindowInsets.CONSUMED;
            }
            int bottom = insets.getSystemWindowInsetBottom(), stable = insets.getStableInsetBottom();
            listener.onInsets(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                    insets.getSystemWindowInsetRight(), stable, bottom > stable ? bottom : 0);
            return insets.consumeSystemWindowInsets();
        });
    }

    /** Iconos oscuros sobre fondo claro y claros sobre fondo oscuro. */
    @SuppressWarnings("deprecation")
    static void icons(Window w, boolean lightBackground) {
        View d = w.getDecorView();
        int mask = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | (Build.VERSION.SDK_INT >= 26 ? View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR : 0);
        int flags = d.getSystemUiVisibility();
        d.setSystemUiVisibility(lightBackground ? flags | mask : flags & ~mask);
    }
}
