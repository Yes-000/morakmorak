package com.morakmorak.overlay

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.PixelFormat
import android.os.Build
import android.os.PersistableBundle
import android.view.Gravity
import android.view.WindowManager
import android.widget.Toast
import java.time.ZoneId
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.sqrt

/**
 * OverlayService에서 분리한 상태 없는 헬퍼 모음.
 * 서비스 필드를 읽지 않는 순수 함수와 Context 확장만 옮겼다
 * (동작 변경 없음, 호출부는 그대로).
 */

internal fun overlayType(): Int =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O)
        WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
    else
        @Suppress("DEPRECATION") WindowManager.LayoutParams.TYPE_PHONE

internal fun baseParams(w: Int, h: Int, focusable: Boolean): WindowManager.LayoutParams {
    var flags = WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or
        WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS
    if (!focusable) flags = flags or WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
    return WindowManager.LayoutParams(w, h, overlayType(), flags, PixelFormat.TRANSLUCENT)
        .apply { gravity = Gravity.TOP or Gravity.START }
}

internal fun Service.startForegroundWithNotification() {
    val channelId = "morakmorak_overlay"
    val nm = getSystemService(NotificationManager::class.java)
    nm.createNotificationChannel(
        NotificationChannel(channelId, "UnM 오버레이", NotificationManager.IMPORTANCE_LOW)
    )
    val openIntent = PendingIntent.getActivity(
        this, 0, Intent(this, MainActivity::class.java),
        PendingIntent.FLAG_IMMUTABLE,
    )
    val stopIntent = PendingIntent.getService(
        this, 1, Intent(this, OverlayService::class.java).setAction(OverlayService.ACTION_STOP),
        PendingIntent.FLAG_IMMUTABLE,
    )
    val notification: Notification = Notification.Builder(this, channelId)
        .setContentTitle("UnM이 옆자리를 지키는 중")
        .setContentText(
            if (Prefs.quitMode(this) == QuitMode.MESSENGER) {
                "내 캐릭터를 누르면 한마디 패널이 열리고, 패널 안 오른쪽에 설정 버튼이 있어요"
            } else {
                "내 캐릭터를 누르면 오늘 기록·+1/-1 패널이 열리고, '오늘' 줄 오른쪽 끝에 설정 버튼이 있어요"
            },
        )
        .setSmallIcon(android.R.drawable.ic_dialog_info)
        .setContentIntent(openIntent)
        .addAction(Notification.Action.Builder(null, "끄기", stopIntent).build())
        .setOngoing(true)
        .build()
    if (Build.VERSION.SDK_INT >= 34) {
        startForeground(1, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
    } else {
        startForeground(1, notification)
    }
}

internal fun currentBand(): NowPackage.TimeBand =
    NowPackage.timeBand(java.time.LocalTime.now(zone()).hour)

internal fun residentOf(actor: Actor): NowPackage.Resident? =
    NowPackage.resident(actor.name)

internal fun isGroupActor(actor: Actor): Boolean =
    GroupLogic.isGroupActorKey(actor.name)

/** 캐릭터 픽셀 크기: 전체 크기 단계만 쓴다(내 캐릭터만 따로 조절 없음). */
internal fun Context.pixelFor(actorName: String): Int =
    Prefs.pixelForLevel(Prefs.sizeLevel(this))

/**
 * 첨부 열기(카카오톡식). 사진·영상은 앱 내 크게 보기(하단
 * 다운로드·복사·공유 메뉴)로 바로 열고, PDF·txt는
 * 열기·다운로드·공유 메뉴 다이얼로그를 띄운다.
 * 실제 다운로드·외부 앱 열기는 메뉴 액티비티가 맡는다.
 */
internal fun Context.openAttachment(meta: AttachmentMeta) {
    if (Auth.loadUser(this) == null) {
        toastLong("로그인해야 파일을 열 수 있어요")
        return
    }
    val intent = if (AttachmentLogic.hasPreview(meta.mimeType)) {
        AttachmentViewerActivity.intentFor(this, meta)
    } else {
        AttachmentMenuActivity.intentFor(this, meta)
    }
    runCatching { startActivity(intent) }.onFailure {
        toastLong(
            if (AttachmentLogic.hasPreview(meta.mimeType)) {
                "크게 보기를 열지 못했어요"
            } else {
                "파일 메뉴를 열지 못했어요"
            },
        )
    }
}

internal fun Context.toastLong(message: String) {
    Toast.makeText(this, message, Toast.LENGTH_LONG).show()
}

/** 움직임 줄이기: 앱 설정 또는 기기 애니메이션 끄기. */
internal fun Context.reduceMotionNow(): Boolean {
    val scale = runCatching {
        android.provider.Settings.Global.getFloat(
            contentResolver,
            android.provider.Settings.Global.ANIMATOR_DURATION_SCALE,
            1f,
        )
    }.getOrDefault(1f)
    return AccessibilityLogic.shouldReduceMotion(
        Prefs.reduceMotion(this), scale,
    )
}

internal fun statusColorFor(pose: Pose): Int = when (pose) {
    Pose.WALK, Pose.IDLE, Pose.SIT -> 0xFF3FB950.toInt()
    Pose.DOZE -> 0xFFE3B341.toInt()
    Pose.SLEEP -> 0xFF6F675E.toInt()
}

/**
 * 하단 가장자리에서 띄우는 거리(px). 평소에는 내비게이션 바 위(dp 48),
 * 탭바 있는 MainActivity가 보일 때는 탭바 높이만큼 더 올려
 * 캐릭터 이름표가 탭바와 겹치지 않게 한다.
 */
internal fun Context.bottomEdgeInsetPx(): Int =
    dp(48 + if (OverlayService.mainActivityVisible)
            OverlayService.MAIN_TAB_BAR_CLEARANCE_DP else 0)

/** 몸통 중심 좌표. 창 좌표를 주면 그 위치 기준, 안 주면 현재 위치 기준. */
internal fun bodyCenter(actor: Actor, wx: Float = actor.fx, wy: Float = actor.fy): Pair<Float, Float> =
    (wx + actor.view.bodyCenterX()) to (wy + actor.view.bodyCenterY())

/** 두 몸통 중심이 최소한 떨어져야 하는 가로·세로 거리(px). */
internal fun Context.minCenterDist(a: Actor, b: Actor): Pair<Float, Float> {
    val gap = dp(14).toFloat()
    return ((a.view.bodyWidth() + b.view.bodyWidth()) / 2f + gap) to
        ((a.view.bodyHeight() + b.view.bodyHeight()) / 2f + gap)
}

/** 타원 기준 정규화 거리. 1보다 작으면 몸통이 겹친 것이다. */
internal fun Context.ellipseNorm(a: Actor, b: Actor, dx: Float, dy: Float, margin: Float = 0f): Float {
    val (minDx, minDy) = minCenterDist(a, b)
    return hypot(dx / (minDx + margin), dy / (minDy + margin))
}

/** 세로/가로 축에서 필요한 최소 중심 간격. 축에 수직인 거리가 멀면 0. */
internal fun Context.requiredAxisSep(a: Actor, b: Actor, perpDelta: Float, vertical: Boolean): Float {
    val (minDx, minDy) = minCenterDist(a, b)
    val axisMin = if (vertical) minDy else minDx
    val perpMin = if (vertical) minDx else minDy
    val ratio = abs(perpDelta) / perpMin
    if (ratio >= 1f) return 0f
    return axisMin * sqrt(1f - ratio * ratio)
}

internal fun isEdgeWalker(actor: Actor): Boolean =
    !actor.pinned && !actor.freeMode && !actor.dragging && !actor.settling

/**
 * 겹침 해소 가중치. 고정·드래그·밀려나는 중은 안 움직이고,
 * 걷는 쪽이 쉬는 쪽(자는/쉬는/고정된 장애물)을 밀지 않는다.
 * 둘 다 쉬는 중이면(크기·가장자리 변경 등으로 겹친 경우) 나눠서 벌린다.
 * 드래그·밀려나는 캐릭터가 쉬는 캐릭터를 밀지도 않는다:
 * 겹침은 놓을 때 드래그한 쪽이 밀려나며 풀린다.
 */
internal fun pairWeights(a: Actor, b: Actor): Pair<Float, Float> {
    fun base(x: Actor): Float = when {
        x.pinned || x.dragging || x.settling || x.growing -> 0f
        x.view.pose == Pose.WALK -> 1f
        x.freeMode -> 0.35f
        else -> 0.2f
    }
    var wa = base(a)
    var wb = base(b)
    if (wa >= 1f && wb > 0f && wb < 1f) wb = 0f
    if (wb >= 1f && wa > 0f && wa < 1f) wa = 0f
    if ((a.dragging || a.settling) && wb < 1f) wb = 0f
    if ((b.dragging || b.settling) && wa < 1f) wa = 0f
    return wa to wb
}

/** 그룹 멤버 상태(활동중/자리비움/오프라인)를 자세·상태 점에 반영한다. */
internal fun applyGroupPresence(actor: Actor, presence: String) {
    if (actor.growing || actor.dragging) return
    val pose = when (presence) {
        "online" -> if (actor.pinned) Pose.SIT else Pose.WALK
        "away" -> Pose.DOZE
        else -> Pose.SLEEP
    }
    actor.view.pose = pose
    actor.view.statusColor = statusColorFor(pose)
    // 주민처럼 임의로 자세를 바꾸지 않는다. 다음 그룹 동기화가 상태를 정한다.
    actor.stateUntil = Long.MAX_VALUE / 2
    actor.view.invalidate()
}

internal fun wakeFriend(actor: Actor) {
    if (actor.view.pose == Pose.SLEEP || actor.view.pose == Pose.DOZE) {
        actor.view.pose = Pose.IDLE
        actor.view.statusColor = statusColorFor(Pose.IDLE)
        actor.stateUntil = System.currentTimeMillis() + 40_000L
        actor.view.invalidate()
    }
}

/** 상호작용을 숨은 친밀감에 쌓는다. 수치는 어디에도 표시하지 않는다. */
internal fun Context.noteInteractionWith(friend: Actor) {
    if (residentOf(friend) != null) Prefs.addIntimacy(this, friend.name)
}

internal fun isPendingOverlayGroup(group: MorakGroup): Boolean =
    group.id.startsWith(PENDING_GROUP_PREFIX)

/** 민감 플래그를 붙여 클립보드에 복사한다(미리보기·기록 노출 방지). */
internal fun Context.copySensitive(label: String, text: String) {
    val clip = ClipData.newPlainText(label, text)
    if (android.os.Build.VERSION.SDK_INT >= 33) {
        clip.description.extras = PersistableBundle().apply {
            putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true)
        }
    }
    getSystemService(ClipboardManager::class.java).setPrimaryClip(clip)
}

internal fun zone(): ZoneId = ZoneId.systemDefault()

/** 미니 패널에 개수 행을 보여줄지. 캠페인 OFF·가림 모드면 채팅만 뜬다. */
internal fun Context.quitPanelVisible(): Boolean =
    Prefs.quitMode(this) != QuitMode.MESSENGER && !Prefs.coverMode(this)

/**
 * "오늘 3개비 · 요즘 이쯤 4~6개비" 한 줄(사분위 범위).
 * 미기록 오늘은 "—"로 구분한다.
 */
internal fun Context.paceLineText(records: QuitRecords, now: Long): String {
    val today = QuitDomain.todayCount(records, now, zone())
    val todayText = if (today == null) "오늘 —" else "오늘 ${today}개비"
    val range = QuitDomain.paceRange(records, now, zone())
    val prefix = if (Prefs.quitMode(this) == QuitMode.QUIT) "끊는 중 · " else ""
    if (range == null) return prefix + todayText
    val lo = kotlin.math.floor(range.first).toInt()
    val hi = kotlin.math.ceil(range.second).toInt()
    val rangeText = if (lo >= hi) "${hi}개비" else "$lo~${hi}개비"
    return "$prefix$todayText · 요즘 이쯤 $rangeText"
}

internal fun Context.hasUsageAccess(): Boolean = UsageAccess.hasAccess(this)

/**
 * 앱 표시 이름(설치된 라벨 그대로). 패키지 가시성에 막힌 일부
 * 앱은 라벨을 못 읽어 패키지 이름이 그대로 나온다.
 */
internal fun Context.appLabel(pkg: String): String = UsageAccess.appLabel(this, pkg)
