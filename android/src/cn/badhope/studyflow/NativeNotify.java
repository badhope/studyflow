package cn.badhope.studyflow;

import android.Manifest;
import android.app.Activity;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.PowerManager;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * 学习不通 Android 1.6.0 原生通知轮询（非 FCM/厂商推送）：
 * - 每 15 分钟用已保存的登录 Cookie 请求 /api/notifications
 * - 有新未读通知时发系统通知，点击打开 App
 * - 登录后由前端 StudyFlowAndroid.syncSession() 刷新 Cookie
 */
public class NativeNotify extends BroadcastReceiver {
    public static final String PREFS = "studyflow_native";
    public static final String KEY_COOKIE = "session_cookie";
    public static final String KEY_LAST_KEY = "last_notified_key";
    private static final String CHANNEL_ID = "studyflow_notifications";
    private static final String API_URL = "https://study.badhope.top/api/notifications";
    private static final int REQUEST_CODE = 1600;
    private static final long INTERVAL_MS = 15 * 60 * 1000L;

    public static void saveCookie(Context ctx, String cookie) {
        SharedPreferences sp = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        sp.edit().putString(KEY_COOKIE, cookie == null ? "" : cookie).apply();
    }

    public static void ensureChannel(Context ctx) {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            NotificationChannel ch = new NotificationChannel(CHANNEL_ID, "学习通知", NotificationManager.IMPORTANCE_DEFAULT);
            ch.setDescription("作业、考试、公告与私信提醒");
            nm.createNotificationChannel(ch);
        }
    }

    public static void askPermission(Activity activity) {
        if (Build.VERSION.SDK_INT >= 33) {
            if (activity.checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) {
                activity.requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 1003);
            }
        }
    }

    public static void schedule(Context ctx) {
        try {
            AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
            if (am == null) return;
            Intent intent = new Intent(ctx, NativeNotify.class);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= 23) flags |= PendingIntent.FLAG_IMMUTABLE;
            PendingIntent pi = PendingIntent.getBroadcast(ctx, REQUEST_CODE, intent, flags);
            long first = System.currentTimeMillis() + 60 * 1000L;
            am.setInexactRepeating(AlarmManager.RTC, first, INTERVAL_MS, pi);
        } catch (Exception e) {
            // 某些 ROM 限制后台定时；不阻塞主流程
        }
    }

    @Override
    public void onReceive(final Context context, Intent intent) {
        final PendingResult pending = goAsync();
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    poll(context);
                } catch (Exception e) {
                    // 静默失败，下个周期再试
                } finally {
                    try { pending.finish(); } catch (Exception ignore) { }
                }
            }
        }).start();
    }

    private static String trimBody(String s, int max) {
        if (s == null) return "";
        String clean = s.replaceAll("\\s+", " ").trim();
        return clean.length() > max ? clean.substring(0, max) + "…" : clean;
    }

    private static void poll(Context ctx) {
        SharedPreferences sp = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String cookie = sp.getString(KEY_COOKIE, "");
        if (cookie == null || cookie.trim().isEmpty()) return;
        HttpURLConnection conn = null;
        try {
            URL u = new URL(API_URL);
            conn = (HttpURLConnection) u.openConnection();
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(8000);
            conn.setRequestMethod("GET");
            conn.setRequestProperty("Accept", "application/json");
            conn.setRequestProperty("Cookie", cookie);
            conn.setRequestProperty("User-Agent", "StudyFlowAndroid/1.6.0");
            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) return;
            InputStream is = conn.getInputStream();
            BufferedReader br = new BufferedReader(new InputStreamReader(is, "UTF-8"));
            StringBuilder sb = new StringBuilder();
            String line;
            while ((line = br.readLine()) != null) sb.append(line);
            br.close();
            JSONObject data = new JSONObject(sb.toString());
            int unread = data.optInt("unread", 0);
            if (unread <= 0) return;
            JSONArray items = data.optJSONArray("items");
            if (items == null || items.length() == 0) return;
            String title = "学习不通 · 你有 " + unread + " 条新通知";
            String body = "点开查看学习工作台";
            String key = "";
            for (int i = 0; i < items.length(); i++) {
                JSONObject it = items.optJSONObject(i);
                if (it == null || it.optBoolean("read", false)) continue;
                String type = it.optString("type", "");
                String t = it.optString("title", "");
                String b = it.optString("body", "");
                key = type + "|" + t + "|" + b;
                body = (type.isEmpty() ? "" : "[" + type + "] ") + t + (b.isEmpty() ? "" : "：" + b);
                break;
            }
            if (key.isEmpty() || key.equals(sp.getString(KEY_LAST_KEY, ""))) return;
            showNotification(ctx, title, trimBody(body, 120));
            sp.edit().putString(KEY_LAST_KEY, key).apply();
        } catch (Exception e) {
            // 网络/解析失败：静默重试
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static void showNotification(Context ctx, String title, String body) {
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        ensureChannel(ctx);
        Intent open = new Intent(ctx, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 23) piFlags |= PendingIntent.FLAG_IMMUTABLE;
        PendingIntent pi = PendingIntent.getActivity(ctx, REQUEST_CODE, open, piFlags);
        Notification.Builder builder;
        if (Build.VERSION.SDK_INT >= 26) builder = new Notification.Builder(ctx, CHANNEL_ID);
        else builder = new Notification.Builder(ctx);
        builder.setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new Notification.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .setContentIntent(pi);
        try {
            nm.notify(REQUEST_CODE, builder.build());
        } catch (SecurityException e) {
            // Android 13+ 用户未授予通知权限
        }
    }
}
