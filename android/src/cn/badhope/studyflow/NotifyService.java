package cn.badhope.studyflow;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;

/**
 * 学习不通 Android 1.7.0 近实时通知前台服务：
 * - App 打开且已登录时启动，每 20 秒调用 NativeNotify.poll() 拉取 /api/notifications 并提醒新未读
 * - 前台常驻低优先级通知，不响铃不震动；退出登录/服务端 401 后自动停止
 * - 保留 NativeNotify 的 15 分钟 AlarmManager 兜底；Android 15 dataSync 前台服务累计 6 小时后由系统停止，之后自动退回 15 分钟轮询
 * - 不使用 FCM/厂商推送（无需 google-services.json 等外部凭据），也不承诺进程被彻底杀死后的实时送达
 */
public class NotifyService extends Service {
    private static final String SYNC_CHANNEL_ID = "studyflow_sync";
    private static final int SYNC_NOTIFICATION_ID = 1701;
    private static final long POLL_MS = 20 * 1000L;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private boolean ticking = false;

    private final Runnable tick = new Runnable() {
        @Override
        public void run() {
            if (!ticking) return;
            if (!NativeNotify.hasSession(NotifyService.this)) {
                stopSelf();
                return;
            }
            new Thread(new Runnable() {
                @Override
                public void run() {
                    try { NativeNotify.poll(NotifyService.this); } catch (Exception ignore) { }
                }
            }).start();
            handler.postDelayed(this, POLL_MS);
        }
    };

    public static void start(Context ctx) {
        if (!NativeNotify.hasSession(ctx)) return;
        try {
            Intent i = new Intent(ctx, NotifyService.class);
            if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i);
            else ctx.startService(i);
        } catch (Exception ignore) {
            // 后台启动前台服务受限时静默降级，仍有 15 分钟 AlarmManager 兜底
        }
    }

    public static void stop(Context ctx) {
        try { ctx.stopService(new Intent(ctx, NotifyService.class)); } catch (Exception ignore) { }
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        ensureSyncChannel();
        Notification n = buildSyncNotification();
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(SYNC_NOTIFICATION_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        } else {
            startForeground(SYNC_NOTIFICATION_ID, n);
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (!NativeNotify.hasSession(this)) {
            stopSelf();
            return START_NOT_STICKY;
        }
        if (!ticking) {
            ticking = true;
            handler.post(tick);
        }
        return START_STICKY;
    }

    /** Android 15 对 dataSync 前台服务累计 6 小时超时回调：主动停止，退回 15 分钟闹钟轮询 */
    public void onTimeout(int startId, int fgsType) {
        stopSelf();
    }

    public void onTimeout(int startId) {
        stopSelf();
    }

    @Override
    public void onDestroy() {
        ticking = false;
        handler.removeCallbacks(tick);
        super.onDestroy();
    }

    private void ensureSyncChannel() {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            NotificationChannel ch = new NotificationChannel(SYNC_CHANNEL_ID, "后台通知同步", NotificationManager.IMPORTANCE_LOW);
            ch.setDescription("保持学习不通在前台时近实时接收作业、考试与公告提醒");
            ch.setShowBadge(false);
            ch.setSound(null, null);
            nm.createNotificationChannel(ch);
        }
    }

    @SuppressWarnings("deprecation")
    private Notification buildSyncNotification() {
        Intent open = new Intent(this, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 23) piFlags |= PendingIntent.FLAG_IMMUTABLE;
        PendingIntent pi = PendingIntent.getActivity(this, 1701, open, piFlags);
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= 26) b = new Notification.Builder(this, SYNC_CHANNEL_ID);
        else b = new Notification.Builder(this);
        return b.setSmallIcon(android.R.drawable.stat_notify_sync)
            .setContentTitle("学习不通")
            .setContentText("正在同步学习通知")
            .setOngoing(true)
            .setShowWhen(false)
            .setContentIntent(pi)
            .build();
    }
}
