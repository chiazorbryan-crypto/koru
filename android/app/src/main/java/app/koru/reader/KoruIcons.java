package app.koru.reader;

import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;

// The app icon in your theme's colours. Android can only switch between launcher entries built into the app, so there is
// one per Koru look (activity-aliases in AndroidManifest.xml, icons made by scripts/make-android-icons.mjs). The page
// picks the closest look (android.js); the switch happens when Koru leaves the screen.
final class KoruIcons {
    private KoruIcons() {}
    // "liquidglass" is Koru's own icon, on the ".MainActivity" entry
    static final String[] LOOKS = { "liquidglass", "aurora", "sakura", "oceandepth", "ember", "monofrost", "daylightglass", "neonnight" };

    private static String alias(String look) { return "liquidglass".equals(look) ? "app.koru.reader.MainActivity" : "app.koru.reader.Look_" + look; }
    private static boolean known(String look) { for (String l : LOOKS) if (l.equals(look)) return true; return false; }

    static void want(Context c, String look) {
        if (look == null || !known(look)) return;
        c.getSharedPreferences("koru", Context.MODE_PRIVATE).edit().putString("icon", look).apply();
    }

    static void apply(Context c) {
        try {
            SharedPreferences p = c.getSharedPreferences("koru", Context.MODE_PRIVATE);
            String look = p.getString("icon", "liquidglass");
            if (!known(look)) look = "liquidglass";
            PackageManager pm = c.getPackageManager();
            ComponentName on = new ComponentName(c.getPackageName(), alias(look));
            if (isOn(pm, on, "liquidglass".equals(look))) {
                // already showing: just make sure no other entry is on too
                for (String l : LOOKS) if (!l.equals(look)) set(pm, new ComponentName(c.getPackageName(), alias(l)), false, "liquidglass".equals(l));
                return;
            }
            set(pm, on, true, "liquidglass".equals(look));   // the new one first, so there's never no icon at all
            for (String l : LOOKS) if (!l.equals(look)) set(pm, new ComponentName(c.getPackageName(), alias(l)), false, "liquidglass".equals(l));
        } catch (Exception ignored) {}
    }

    // the manifest has ".MainActivity" on and the looks off
    private static boolean isOn(PackageManager pm, ComponentName n, boolean onByDefault) {
        int s = pm.getComponentEnabledSetting(n);
        return s == PackageManager.COMPONENT_ENABLED_STATE_ENABLED || (s == PackageManager.COMPONENT_ENABLED_STATE_DEFAULT && onByDefault);
    }
    private static void set(PackageManager pm, ComponentName n, boolean on, boolean onByDefault) {
        if (isOn(pm, n, onByDefault) == on) return;
        pm.setComponentEnabledSetting(n, on ? PackageManager.COMPONENT_ENABLED_STATE_ENABLED : PackageManager.COMPONENT_ENABLED_STATE_DISABLED, PackageManager.DONT_KILL_APP);
    }
}
