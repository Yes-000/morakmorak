package com.morakmorak.overlay

import android.app.AppOpsManager
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Process
import android.provider.Settings

/**
 * 사용정보 접근(UsageStats) Android 접점.
 *
 * 권한은 시스템 설정에서 사용자가 직접 켜야 하며(런타임 권한 팝업 없음),
 * 켜져 있을 때만 포그라운드 앱을 읽을 수 있다. 앱 라벨은 매니페스트
 * <queries>(런처 앱)에 걸린 패키지까지 조회할 수 있어, 설치된 앱
 * 이름 그대로 보여준다. QUERY_ALL_PACKAGES는 선언하지 않는다.
 */
object UsageAccess {
    /** 사용정보 접근이 허용됐는지. */
    fun hasAccess(context: Context): Boolean {
        val appOps = context.getSystemService(Context.APP_OPS_SERVICE) as AppOpsManager
        val mode = if (Build.VERSION.SDK_INT >= 29) {
            appOps.unsafeCheckOpNoThrow(
                AppOpsManager.OPSTR_GET_USAGE_STATS,
                Process.myUid(),
                context.packageName,
            )
        } else {
            @Suppress("DEPRECATION")
            appOps.checkOpNoThrow(
                AppOpsManager.OPSTR_GET_USAGE_STATS,
                Process.myUid(),
                context.packageName,
            )
        }
        return mode == AppOpsManager.MODE_ALLOWED
    }

    /** 시스템 사용정보 접근 설정 화면으로 가는 인텐트. */
    fun settingsIntent(): Intent =
        Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

    /**
     * [fromMs, toMs] 구간의 사용 이벤트 중 현재 앱 판정에 필요한 것만
     * 추려 돌려준다. 권한이 없으면 빈 목록이다.
     */
    fun foregroundEvents(
        context: Context,
        fromMs: Long,
        toMs: Long,
    ): List<AutoActivityLogic.UsageEventLite> {
        if (toMs <= fromMs) return emptyList()
        return runCatching {
            val usm = context.getSystemService(Context.USAGE_STATS_SERVICE)
                as UsageStatsManager
            val events = usm.queryEvents(fromMs, toMs)
            val event = UsageEvents.Event()
            val out = ArrayList<AutoActivityLogic.UsageEventLite>()
            while (events.hasNextEvent()) {
                events.getNextEvent(event)
                when (event.eventType) {
                    UsageEvents.Event.ACTIVITY_RESUMED,
                    UsageEvents.Event.SCREEN_NON_INTERACTIVE,
                    UsageEvents.Event.KEYGUARD_SHOWN,
                    -> out.add(
                        AutoActivityLogic.UsageEventLite(
                            packageName = event.packageName ?: "",
                            eventType = event.eventType,
                            timeMs = event.timeStamp,
                        ),
                    )
                }
            }
            out
        }.getOrDefault(emptyList())
    }

    /** 홈 런처로 등록된 패키지들(활동 표시에서 제외할 대상). */
    fun launcherPackages(context: Context): Set<String> = runCatching {
        val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
        context.packageManager.queryIntentActivities(intent, 0)
            .mapNotNull { it.activityInfo?.packageName }
            .toSet()
    }.getOrDefault(emptySet())

    /**
     * 설치된 앱 라벨 그대로. 패키지 가시성에 막혀 라벨을 못 읽는
     * 앱(런처 항목이 없는 일부 시스템 앱 등)은 패키지 이름을 돌려준다.
     */
    fun appLabel(context: Context, packageName: String): String = runCatching {
        val info = context.packageManager.getApplicationInfo(packageName, 0)
        context.packageManager.getApplicationLabel(info).toString()
    }.getOrDefault(packageName)
}
