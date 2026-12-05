package app.koru.reader;

import android.service.notification.NotificationListenerService;

/**
 * Only here so Android lets Koru see which song is playing (MediaSessionManager.getActiveSessions needs a listener the
 * person switched on in the phone's settings). It doesn't read, keep or touch any notification: the methods that would
 * aren't overridden. Used by backend/Phone.java for the reader's song chip (web/js/songchip.js).
 */
public class KoruMediaListener extends NotificationListenerService {}
