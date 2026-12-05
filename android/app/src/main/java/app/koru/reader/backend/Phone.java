package app.koru.reader.backend;

import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.MediaMetadata;
import android.media.session.MediaController;
import android.media.session.MediaSessionManager;
import android.media.session.PlaybackState;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import org.json.JSONObject;

import java.util.List;

/**
 * Two small things from the phone itself:
 *  - GET  /k/media          the song playing in any app (Spotify, YouTube Music, YouTube, Boomplay, Audiomack…):
 *                           {on, access, title, artist, app, playing}. Needs the person to let Koru see it once
 *                           (notification access, KoruMediaListener); only the song's name and artist are read.
 *  - GET  /k/media/access   {granted}; POST opens the phone's setting for it ({appInfo:true}: Koru's App info, where
 *                           Android 13+ asks to "Allow restricted settings" for apps installed from a file)
 *  - POST /k/notify         {title, body, go}: a phone notification for a chat message while you read; tapping it
 *                           opens Koru at `go` (only /chat/...). Asks for the notification permission the first time.
 */
final class Phone {
  private static final String CHANNEL = "messages";
  private static volatile boolean askedPermission = false;

  private Phone() {}

  private static ComponentName listener(Context ctx) { return new ComponentName(ctx.getPackageName(), "app.koru.reader.KoruMediaListener"); }

  static boolean access(Context ctx) {
    String s = Settings.Secure.getString(ctx.getContentResolver(), "enabled_notification_listeners");
    return s != null && s.contains(listener(ctx).flattenToString());
  }

  static JSONObject media(Context ctx) {
    if (!access(ctx)) return Js.obj("on", false, "access", false);
    List<MediaController> list;
    try {
      MediaSessionManager m = (MediaSessionManager) ctx.getSystemService(Context.MEDIA_SESSION_SERVICE);
      list = m.getActiveSessions(listener(ctx));
    } catch (SecurityException e) { return Js.obj("on", false, "access", false); }
    MediaController best = null; boolean playing = false;
    for (MediaController c : list) {
      if (ctx.getPackageName().equals(c.getPackageName()) || c.getMetadata() == null) continue;
      PlaybackState st = c.getPlaybackState();
      if (st != null && st.getState() == PlaybackState.STATE_PLAYING) { best = c; playing = true; break; }
      if (best == null) best = c;
    }
    if (best == null) return Js.obj("on", false, "access", true);
    MediaMetadata md = best.getMetadata();
    String title = first(md.getString(MediaMetadata.METADATA_KEY_TITLE), md.getString(MediaMetadata.METADATA_KEY_DISPLAY_TITLE));
    String artist = first(md.getString(MediaMetadata.METADATA_KEY_ARTIST), md.getString(MediaMetadata.METADATA_KEY_ALBUM_ARTIST),
      md.getString(MediaMetadata.METADATA_KEY_DISPLAY_SUBTITLE), md.getString(MediaMetadata.METADATA_KEY_AUTHOR));
    String app = best.getPackageName();
    try { PackageManager pm = ctx.getPackageManager(); app = String.valueOf(pm.getApplicationLabel(pm.getApplicationInfo(app, 0))); } catch (Exception ignored) {}
    return Js.obj("on", title != null, "access", true, "title", clip(title, 200), "artist", clip(artist, 200), "app", app, "playing", playing);
  }

  static JSONObject openAccess(Context ctx, boolean appInfo) {
    Intent i;
    if (appInfo) i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + ctx.getPackageName()));
    else if (Build.VERSION.SDK_INT >= 30) i = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS).putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, listener(ctx).flattenToString());
    else i = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    try { ctx.startActivity(i); }
    catch (Exception e) {
      try { ctx.startActivity(new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); }
      catch (Exception e2) { return Js.obj("ok", false); }
    }
    return Js.obj("ok", true);
  }

  static JSONObject notify(Context ctx, JSONObject b) {
    if (Build.VERSION.SDK_INT >= 33 && ctx.checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) {
      if (!askedPermission && ctx instanceof Activity) {
        askedPermission = true;
        Activity a = (Activity) ctx;
        a.runOnUiThread(() -> a.requestPermissions(new String[] { "android.permission.POST_NOTIFICATIONS" }, 77));
      }
      return Js.obj("ok", false, "permission", false);
    }
    NotificationManager nm = ctx.getSystemService(NotificationManager.class);
    if (nm == null) return Js.obj("ok", false);
    if (nm.getNotificationChannel(CHANNEL) == null) {
      NotificationChannel ch = new NotificationChannel(CHANNEL, "Messages", NotificationManager.IMPORTANCE_HIGH);
      ch.setDescription("Messages from friends while you read");
      nm.createNotificationChannel(ch);
    }
    String title = clip(b.optString("title", "Koru"), 80), body = clip(b.optString("body", ""), 300), go = b.optString("go", "/chat");
    if (!go.matches("^/chat(/[A-Za-z0-9_-]{1,64})?$")) go = "/chat";
    Intent i = new Intent().setClassName(ctx.getPackageName(), "app.koru.reader.KoruActivity")
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP).putExtra("koru_go", go);
    int id = go.hashCode();
    PendingIntent pi = PendingIntent.getActivity(ctx, id, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    int icon = ctx.getResources().getIdentifier("ic_launcher_monochrome", "drawable", ctx.getPackageName());
    Notification n = new Notification.Builder(ctx, CHANNEL)
      .setSmallIcon(icon != 0 ? icon : android.R.drawable.stat_notify_chat)
      .setContentTitle(title).setContentText(body).setStyle(new Notification.BigTextStyle().bigText(body))
      .setCategory(Notification.CATEGORY_MESSAGE).setAutoCancel(true).setContentIntent(pi)
      .setWhen(System.currentTimeMillis()).setShowWhen(true).build();
    nm.notify("koru-msg", id, n);
    return Js.obj("ok", true);
  }

  private static String first(String... xs) { for (String x : xs) if (x != null && !x.trim().isEmpty()) return x.trim(); return null; }
  private static String clip(String s, int n) { return s == null ? null : s.length() > n ? s.substring(0, n) : s; }
}
