package app.koru.reader.backend;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.LinkedBlockingDeque;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

/**
 * Chapter pages on disk, so the reader can fetch the next pages early, and so scrolling back never needs them kept
 * in memory. It lives in the app's cache folder (Android may empty it), keeps at most MAX bytes, and drops the ones
 * used longest ago first. Nothing is stored while incognito (the page asks without img=1 then).
 */
final class PageCache {
  private static final long MAX = 220L << 20, MAX_PAGE = 60L << 20;
  private static final String[][] TYPES = { {"image/jpeg", "jpg"}, {"image/png", "png"}, {"image/webp", "webp"}, {"image/avif", "avif"}, {"image/gif", "gif"} };

  static final class Page {
    final File file;
    final String type;
    Page(File file, String type) { this.file = file; this.type = type; }
  }

  private final File dir;
  private final Map<String, Object> busy = new LinkedHashMap<>();   // pages being downloaded, so two askers share one download
  private final LinkedBlockingDeque<Runnable> queue = new LinkedBlockingDeque<>();
  private final ExecutorService pool;
  private long size = -1;

  PageCache(File dir) {
    this.dir = dir;
    ThreadPoolExecutor p = new ThreadPoolExecutor(3, 3, 20, TimeUnit.SECONDS, queue, r -> {
      Thread t = new Thread(() -> { android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_BACKGROUND); r.run(); }, "koru-pages");
      t.setDaemon(true);
      return t;
    });
    p.allowCoreThreadTimeOut(true);
    pool = p;
  }

  private static String key(String u, String accept) throws IOException {
    try {
      byte[] d = MessageDigest.getInstance("SHA-1").digest((u + "\n" + accept).getBytes("UTF-8"));
      StringBuilder s = new StringBuilder(40);
      for (byte b : d) s.append(String.format(Locale.ROOT, "%02x", b));
      return s.toString();
    } catch (java.security.NoSuchAlgorithmException e) { throw new IOException(e); }
  }

  private Page find(String k) {
    for (String[] t : TYPES) {
      File f = new File(dir, k + "." + t[1]);
      if (f.isFile() && f.length() > 0) { f.setLastModified(System.currentTimeMillis()); return new Page(f, t[0]); }
    }
    return null;
  }

  /** The page from disk, or downloaded now (null: the site answered with something that isn't a picture; ask it the normal way). */
  Page get(String u, String accept) throws KError, IOException {
    String k = key(u, accept);
    Object mine = new Object();
    while (true) {
      Page p = find(k);
      if (p != null) return p;
      Object other;
      synchronized (busy) {
        other = busy.get(k);
        if (other == null) { busy.put(k, mine); break; }
      }
      synchronized (other) {
        synchronized (busy) { if (busy.get(k) != other) continue; }
        try { other.wait(1000); } catch (InterruptedException e) { Thread.currentThread().interrupt(); throw new IOException("Interrupted"); }
      }
    }
    try { return download(u, accept, k); }
    finally {
      synchronized (busy) { busy.remove(k); }
      synchronized (mine) { mine.notifyAll(); }
    }
  }

  private Page download(String u, String accept, String k) throws KError, IOException {
    try (SiteFetch.Resp r = SiteFetch.fetch(u, accept)) {
      String type = r.mime(), ext = null;
      for (String[] t : TYPES) if (t[0].equals(type)) ext = t[1];
      if (!r.ok() || ext == null) return null;
      if (!dir.isDirectory() && !dir.mkdirs()) return null;
      File tmp = new File(dir, k + "." + Thread.currentThread().getId() + ".part");
      long n;
      try {
        try (FileOutputStream o = new FileOutputStream(tmp)) { n = r.copyTo(o, MAX_PAGE, true); }
        if (n <= 0) throw new IOException("Empty answer");
        File f = new File(dir, k + "." + ext);
        if (!tmp.renameTo(f)) throw new IOException("Couldn't keep the page");
        added(n);
        return new Page(f, type);
      } finally { if (tmp.exists()) tmp.delete(); }
    }
  }

  /** The reader's next pages. A new list replaces the waiting part of the one before (you may have jumped). */
  void prefetch(List<String> urls, String accept) {
    queue.clear();
    for (String u : urls) {
      if (!SiteFetch.allowedUrl(u)) continue;
      pool.execute(() -> { try { get(u, accept); } catch (Throwable ignored) {} });
    }
  }

  /** About 110-220 px wide. JPEG and WebP decode straight to the small size, so this is many times quicker than the page. */
  byte[] preview(String u, String accept) throws KError, IOException {
    Page p = get(u, accept);
    if (p == null) return null;
    android.graphics.BitmapFactory.Options o = new android.graphics.BitmapFactory.Options();
    o.inJustDecodeBounds = true;
    android.graphics.BitmapFactory.decodeFile(p.file.getPath(), o);
    if (o.outWidth <= 0 || o.outHeight <= 0) return null;
    int k = 1;
    while (o.outWidth / (k * 2) >= 110 && k < 16) k *= 2;
    o.inJustDecodeBounds = false;
    o.inSampleSize = k;
    o.inPreferredConfig = android.graphics.Bitmap.Config.RGB_565;
    android.graphics.Bitmap b;
    try { b = android.graphics.BitmapFactory.decodeFile(p.file.getPath(), o); } catch (OutOfMemoryError e) { return null; }
    if (b == null) return null;
    java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream(24 * 1024);
    b.compress(android.graphics.Bitmap.CompressFormat.JPEG, 60, out);
    b.recycle();
    return out.toByteArray();
  }

  static FileInputStream open(Page p) throws IOException { return new FileInputStream(p.file); }

  private synchronized void added(long n) {
    File[] all = null;
    if (size < 0) { size = 0; all = dir.listFiles(); if (all != null) for (File f : all) size += f.length(); }
    else size += n;
    if (size <= MAX) return;
    if (all == null) all = dir.listFiles();
    if (all == null) return;
    long[] at = new long[all.length];
    Integer[] ix = new Integer[all.length];
    for (int i = 0; i < all.length; i++) { at[i] = all[i].lastModified(); ix[i] = i; }   // read once: they can change while sorting
    Arrays.sort(ix, Comparator.comparingLong(i -> at[i]));
    size = 0;
    for (File f : all) size += f.length();
    for (Integer i : ix) {
      if (size <= MAX * 3 / 4) break;
      if (all[i].getName().endsWith(".part") && System.currentTimeMillis() - at[i] < 600000) continue;
      long l = all[i].length();
      if (all[i].delete()) size -= l;
    }
  }
}
