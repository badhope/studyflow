package cn.badhope.studyflow;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * 学习不通 Android 1.6.1：系统重启或应用覆盖升级后，AlarmManager 定时器会被清空，
 * 由本接收器重新创建通知渠道并恢复 15 分钟通知轮询。
 */
public class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        NativeNotify.ensureChannel(context);
        NativeNotify.schedule(context);
    }
}
