package com.morakmorak.overlay

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.text.Layout
import android.view.Gravity
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/**
 * MainActivity에서 분리한 상태 없는 헬퍼 모음.
 * 액티비티 필드를 읽지 않는 순수 함수와 Context/Activity 확장만
 * 옮겼다(동작 변경 없음, 호출부는 그대로). dp()는 OverlayViews.kt의
 * Context.dp 확장을 쓴다(기존 멤버와 같은 식이라 멤버를 지웠다).
 */

internal fun Context.toast(msg: String) = Toast.makeText(this, msg, Toast.LENGTH_SHORT).show()

internal fun poseForPresence(presence: String): Pose = when (presence) {
    PresenceJudge.AWAY -> Pose.DOZE
    PresenceJudge.OFFLINE -> Pose.SLEEP
    else -> Pose.IDLE
}

internal fun Context.myVariantLabel(): String =
    Prefs.appliedCustom(this)?.art?.name
        ?: PixelData.variantLabels[Prefs.myVariant(this)]
        ?: Prefs.myVariant(this)

/** 고급/부가 섹션 접기: 제목을 누르면 펼친다(기본 접힘). */
internal fun Context.collapsible(
    root: LinearLayout,
    title: String,
    build: (LinearLayout) -> Unit,
) {
    val section = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        visibility = android.view.View.GONE
    }
    build(section)
    var open = false
    fun chevron(open: Boolean) = LineIconDrawable(
        if (open) LineIcon.CHEVRON_DOWN else LineIcon.CHEVRON_RIGHT,
        UiTheme.ACCENT, dp(18),
    )
    val header = TextView(this).apply {
        text = title
        setCompoundDrawablesWithIntrinsicBounds(chevron(false), null, null, null)
        compoundDrawablePadding = dp(6)
        textSize = 15f
        setTypeface(typeface, android.graphics.Typeface.BOLD)
        setTextColor(UiTheme.ACCENT)
        gravity = Gravity.START or Gravity.CENTER_VERTICAL
        minHeight = dp(48)
        setPadding(dp(4), dp(6), dp(4), dp(6))
        isClickable = true
        isFocusable = true
        setOnClickListener {
            open = !open
            section.visibility =
                if (open) android.view.View.VISIBLE else android.view.View.GONE
            setCompoundDrawablesWithIntrinsicBounds(chevron(open), null, null, null)
        }
    }
    root.addView(header)
    root.addView(section)
}

/**
 * 로그인 직후 서버 캐릭터 상태를 로컬에 맞춘다(백그라운드 스레드).
 * 서버에 적용 중인 자체 캐릭터가 있으면 그걸 쓰고, 없는데 로컬에만
 * 있으면 다시 적용을 시도한다(숨김·삭제됐으면 프리셋으로 돌아간다).
 * 둘 다 없으면 로컬 프리셋을 서버에 올린다. 프리셋을 무조건 올리면
 * 서버의 자체 캐릭터 적용이 지워지므로 순서가 중요하다.
 */
internal fun Context.adoptServerCharacter(user: Auth.User) {
    val server = user.customCharacter
    val local = Prefs.appliedCustom(this)
    when {
        server != null -> Prefs.setAppliedCustom(this, server)
        local != null -> {
            runCatching {
                Auth.applyCustomCharacter(this, local.source, local.id)
            }.onSuccess { Prefs.setAppliedCustom(this, it) }
                .onFailure {
                    Prefs.setAppliedCustom(this, null)
                    runCatching {
                        Auth.updateMyCharacter(
                            this, Prefs.myVariant(this), Prefs.myBodyColor(this),
                        )
                    }
                }
        }
        else -> runCatching {
            Auth.updateMyCharacter(
                this, Prefs.myVariant(this), Prefs.myBodyColor(this),
            )
        }
    }
}

internal fun timeText(ms: Long): String =
    Instant.ofEpochMilli(ms).atZone(ZoneId.systemDefault())
        .format(DateTimeFormatter.ofPattern("HH:mm"))

/** 오늘 기록 한 줄. 캠페인 OFF·가림 모드에서는 숫자를 내지 않는다. */
internal fun Context.todaySummaryText(): String {
    if (!Prefs.campaignOn(this)) {
        return "감연 캠페인이 꺼져 있어요"
    }
    if (Prefs.coverMode(this)) return "가림 모드라 숫자를 숨겼어요"
    val now = System.currentTimeMillis()
    val records = Prefs.quitRecords(this)
    val today = QuitDomain.todayCount(records, now, ZoneId.systemDefault())
        ?: return "오늘 아직 기록이 없어요"
    val last = QuitDomain.lastPlusToday(records, now, ZoneId.systemDefault())
    return "오늘 ${today}개비" +
        (last?.let { " · 마지막 ${timeText(it)}" } ?: "")
}

/**
 * 내 캐릭터 종류·색(프리셋)을 서버에 동기화한다(로그인 중일 때만, 실패는 조용히).
 * 자체 캐릭터 적용 중에는 프리셋을 보내지 않는다(서버 적용이 지워진다).
 * 프리셋으로 돌아갈 때는 호출 전에 적용을 먼저 지운다.
 */
internal fun Context.syncMyCharacter() {
    if (Auth.loadUser(this) == null) return
    if (Prefs.appliedCustom(this) != null) return
    Prefs.touchMyCharacterChanged(this)
    val variant = Prefs.myVariant(this)
    val color = Prefs.myBodyColor(this)
    Thread { runCatching { Auth.updateMyCharacter(this, variant, color) } }.start()
}

internal fun isPendingGroup(group: MorakGroup): Boolean =
    group.id.startsWith(PENDING_GROUP_PREFIX)

internal fun Context.myMemberSnapshot(me: Auth.User, role: String) = GroupMember(
    id = me.id,
    name = Prefs.myName(this),
    role = role,
    characterVariant = Prefs.myVariant(this),
    characterColor = Prefs.myBodyColor(this),
    presence = "online",
    activityShare = Prefs.shareActivity(this),
    customCharacter = Prefs.appliedCustom(this),
)

/** 긴 그룹명·닉네임이 다이얼로그 제목에서 …로 잘리지 않게 줄바꿈한다. */
internal fun wrapDialogTitle(dialog: android.app.AlertDialog) {
    dialog.findViewById<TextView>(android.R.id.title)?.apply {
        setSingleLine(false)
        ellipsize = null
        breakStrategy = Layout.BREAK_STRATEGY_SIMPLE
    }
    dialog.findViewById<TextView>(android.R.id.message)?.apply {
        setSingleLine(false)
        ellipsize = null
        breakStrategy = Layout.BREAK_STRATEGY_SIMPLE
    }
}

internal fun Context.confirmDialog(title: String, message: String, action: () -> Unit) {
    android.app.AlertDialog.Builder(this, UiTheme.dialogThemeRes())
        .setTitle(title)
        .setMessage(message)
        .setPositiveButton("확인") { _, _ -> action() }
        .setNegativeButton("취소", null)
        .show().also { wrapDialogTitle(it) }
}

/** 가입 직후 복구 코드를 보여준다. 복사해 보관하게 한다. */
internal fun Context.showRecoveryCodeDialog(code: String) {
    android.app.AlertDialog.Builder(this, UiTheme.dialogThemeRes())
        .setTitle("복구 코드를 보관해 주세요")
        .setMessage(
            "복구 코드: $code\n\n비밀번호를 잊었을 때 이 코드로 " +
                "재설정할 수 있어요. 안전한 곳에 보관해 주세요.",
        )
        .setPositiveButton("복사") { _, _ ->
            getSystemService(android.content.ClipboardManager::class.java)
                .setPrimaryClip(
                    android.content.ClipData.newPlainText("UnM 복구 코드", code),
                )
            toast("복구 코드를 복사했어요")
        }
        .setNegativeButton("닫기", null)
        .show().also { wrapDialogTitle(it) }
}

/** 생성 직후 그룹코드를 보여준다. 이후에는 카드 행에서 복사한다. */
internal fun Context.showInviteCode(groupName: String, code: String) {
    android.app.AlertDialog.Builder(this, UiTheme.dialogThemeRes())
        .setTitle("3단계 · 그룹코드를 친구에게 보내요")
        .setMessage(
            "\"$groupName\" 그룹코드\n$code\n\n" +
                "공유·복사해서 친구에게 보내 주세요. 친구가 로그인한 뒤 " +
                "그룹 화면의 \"그룹코드로 가입하기\"에 입력하면 옆자리에 앉아요.\n\n" +
                "그룹은 본인 포함 최대 ${GroupLogic.CAPACITY}명이라 " +
                "최대 ${GroupLogic.MAX_INVITEES}명까지 초대할 수 있어요. " +
                "코드는 바뀌지 않아 그룹 카드에서 언제든 다시 복사할 수 있어요.",
        )
        .setPositiveButton("공유") { _, _ ->
            val intent = Intent(Intent.ACTION_SEND).apply {
                type = "text/plain"
                putExtra(
                    Intent.EXTRA_TEXT,
                    "UnM에서 함께 앉아요! \"$groupName\" 그룹코드: $code\n" +
                        "앱 받기: https://morakmorak.pages.dev/download " +
                        "(Android·Windows·Mac·웹)\n" +
                        "로그인한 뒤 그룹 화면의 \"그룹코드로 가입하기\"에 " +
                        "이 코드를 입력해 주세요.",
                )
            }
            startActivity(Intent.createChooser(intent, "그룹코드 공유"))
        }
        .setNeutralButton("복사") { _, _ ->
            val clip = android.content.ClipData.newPlainText(
                "UnM 그룹코드",
                "UnM에서 함께 앉아요! \"$groupName\" 그룹코드: $code\n" +
                    "앱 받기: https://morakmorak.pages.dev/download " +
                    "(Android·Windows·Mac·웹)\n" +
                    "로그인한 뒤 그룹 화면의 \"그룹코드로 가입하기\"에 " +
                    "이 코드를 입력해 주세요.",
            )
            getSystemService(android.content.ClipboardManager::class.java)
                .setPrimaryClip(clip)
            toast("그룹코드와 안내 문구를 복사했어요")
        }
        .setNegativeButton("닫기", null)
        .show().also { wrapDialogTitle(it) }
}

/**
 * 패널에서 시작한 소셜 로그인이면 앱에 머물지 않고 패널 프로필로
 * 돌아간다. 딥링크 수신 자체는 액티비티만 할 수 있어 거치는 길이다.
 */
internal fun Activity.returnToPanelIfNeeded() {
    if (!OverlayService.socialLoginFromPanel) return
    OverlayService.socialLoginFromPanel = false
    if (!OverlayService.isRunning) return
    runCatching {
        startService(
            Intent(this, OverlayService::class.java)
                .setAction(OverlayService.ACTION_OPEN_SETTINGS)
                .putExtra(OverlayService.EXTRA_SETTINGS_TAB, "PROFILE"),
        )
    }
    finish()
}

/** 오버레이가 떠 있으면 이름·캐릭터·크기 변경을 바로 반영한다. */
internal fun Context.refreshOverlay() {
    if (!OverlayService.isRunning) return
    runCatching {
        startService(
            Intent(this, OverlayService::class.java)
                .setAction(OverlayService.ACTION_REFRESH),
        )
    }
}

internal fun Context.requestOverlayPermission() {
    if (Settings.canDrawOverlays(this)) {
        toast("이미 허용돼 있어요")
        return
    }
    val intent = Intent(
        Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
        Uri.parse("package:$packageName"),
    )
    startActivity(intent)
}

/** 앱 밖 알림을 켤 때 알림 권한을 요청한다(안드로이드 13+). */
internal fun Activity.requestNotificationPermission() {
    if (Build.VERSION.SDK_INT >= 33 &&
        checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) !=
        android.content.pm.PackageManager.PERMISSION_GRANTED
    ) {
        requestPermissions(
            arrayOf(android.Manifest.permission.POST_NOTIFICATIONS),
            REQUEST_NOTIFICATIONS,
        )
    }
}

/** 앱 밖 알림 권한 요청 코드. */
internal const val REQUEST_NOTIFICATIONS = 43
