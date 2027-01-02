package cn.badhope.studyflow;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * 学习不通 Android 1.7.0：系统重启或应用覆盖升级后，AlarmManager 定时器会被清空，
 * 由本接收器重新创建通知渠道、恢复 15 分钟兜底轮询，并在系统允许时启动前台同步服务。
 */
public class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        NativeNotify.ensureChannel(context);
        NativeNotify.schedule(context);
        NotifyService.start(context);
    }
}
