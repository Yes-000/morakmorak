package com.morakmorak.overlay

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.BroadcastReceiver
import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.media.AudioManager
import android.media.ToneGenerator
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PersistableBundle
import android.os.PowerManager
import android.provider.Settings
import android.text.Editable
import android.text.Layout
import android.text.TextWatcher
import android.util.DisplayMetrics
import android.view.Gravity
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.SeekBar
import android.widget.Switch
import android.widget.TextView
import android.widget.Toast
import java.text.SimpleDateFormat
import java.time.LocalDate
import java.time.ZoneId
import java.util.Date
import java.util.Locale
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt
import kotlin.random.Random

/** 바깥 터치(ACTION_OUTSIDE)를 받아 콜백으로 알리는 레이아웃. */
private class OutsideLayout(context: Context) : LinearLayout(context) {
    var onOutside: (() -> Unit)? = null

    /** 패널 안쪽을 누를 때마다 호출된다(자동 상태 판정의 상호작용 기록용). */
    var onAnyTouchDown: (() -> Unit)? = null

    override fun dispatchTouchEvent(event: MotionEvent): Boolean {
        if (event.actionMasked == MotionEvent.ACTION_DOWN) onAnyTouchDown?.invoke()
        return super.dispatchTouchEvent(event)
    }

    override fun onTouchEvent(event: MotionEvent): Boolean {
        if (event.action == MotionEvent.ACTION_OUTSIDE) {
            onOutside?.invoke()
            return true
        }
        return super.onTouchEvent(event)
    }
}

/** 픽셀 공: 던질 때만 잠깐 뜨는 작은 공 뷰. 터치는 받지 않는다. */
private class BallView(context: Context) : View(context) {
    // 웹/데스크톱과 같은 9x9 픽셀 맵 (o=외곽선 b=몸통 w=반짝임 s=음영)
    private val map = arrayOf(
        "..ooooo..",
        ".obbbbbo.",
        "obwwbbbbo",
        "obwbbbbso",
        "obbbbbbso",
        "obbbbbbso",
        "obbbbbsso",
        ".obbbsso.",
        "..ooooo..",
    )
    private val paints = mapOf(
        'o' to Paint().apply { color = 0xFF40322C.toInt() },
        'b' to Paint().apply { color = 0xFFE8836B.toInt() },
        'w' to Paint().apply { color = 0xFFFFFDF8.toInt() },
        's' to Paint().apply { color = 0xFFC96A52.toInt() },
    )
    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val cell = minOf(width, height) / 9f
        for ((y, row) in map.withIndex()) {
            for ((x, ch) in row.withIndex()) {
                val paint = paints[ch] ?: continue
                canvas.drawRect(x * cell, y * cell, (x + 1) * cell, (y + 1) * cell, paint)
            }
        }
    }
}

/**
 * 간격 발자국: 하루 시간축(0~24시) 위에 +1 시각을 점으로 찍는다.
 * 마지막 점부터 지금 위치까지는 옅은 선으로 이어져 간격이 벌어지는 게 보인다.
 * 미기록일은 축 자체를 그리지 않아 기록된 0(축만 있음)과 구분된다.
 */
private class FootprintView(context: Context) : View(context) {
    var times: List<Long> = emptyList()
    var dayStartMs: Long = 0L
    /** 지금 위치를 찍을 시각. 지난 날짜 줄에서는 그날 끝을 넣는다. */
    var nowMs: Long = 0L
    var recorded: Boolean = true
    /**
     * 그림자 발자국: 마지막 점에서 요즘 간격만큼 떨어진 흐릿한 발자국.
     * 미니 패널에서만 설정한다(기록 탭 줄에는 넣지 않는다).
     * 숫자·카운트다운·문구·판정 색은 없다.
     */
    var shadowGapMs: Long? = null
    private val axisPaint = Paint().apply {
        isAntiAlias = true; color = 0xFFE4DAD0.toInt(); strokeWidth = 3f
    }
    private val gapPaint = Paint().apply {
        isAntiAlias = true; color = 0xFFD8CCE8.toInt(); strokeWidth = 7f
        strokeCap = Paint.Cap.ROUND
    }
    private val dotPaint = Paint().apply {
        isAntiAlias = true; color = 0xFF8C6950.toInt()
    }
    private val nowPaint = Paint().apply {
        isAntiAlias = true; color = 0xFF6F675E.toInt(); strokeWidth = 3f
    }
    private val shadowPaint = Paint().apply {
        isAntiAlias = true; color = 0x668C6950.toInt()
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        if (!recorded) return
        val left = 10f
        val right = width - 10f
        val cy = height / 2f
        fun xOf(ms: Long): Float {
            val frac = ((ms - dayStartMs).toFloat() / 86_400_000f).coerceIn(0f, 1f)
            return left + (right - left) * frac
        }
        canvas.drawLine(left, cy, right, cy, axisPaint)
        val sorted = times.sorted()
        if (sorted.isNotEmpty() && nowMs > sorted.last()) {
            canvas.drawLine(xOf(sorted.last()), cy, xOf(nowMs), cy, gapPaint)
        }
        // 그림자 발자국: 마지막 점 + 요즘 간격 위치에 흐릿한 발자국 하나.
        // 지나쳤다고 색이 바뀌거나 축하가 뜨지 않는다.
        val gap = shadowGapMs
        if (gap != null && sorted.isNotEmpty()) {
            val sx = xOf(sorted.last() + gap).coerceIn(left + 8f, right - 8f)
            canvas.drawOval(sx - 7f, cy - 4f, sx + 7f, cy + 9f, shadowPaint)
            canvas.drawCircle(sx - 6f, cy - 8f, 2.6f, shadowPaint)
            canvas.drawCircle(sx, cy - 10f, 2.6f, shadowPaint)
            canvas.drawCircle(sx + 6f, cy - 8f, 2.6f, shadowPaint)
        }
        sorted.forEach { canvas.drawCircle(xOf(it), cy, 6f, dotPaint) }
        if (nowMs in dayStartMs..(dayStartMs + 86_400_000L)) {
            val nx = xOf(nowMs)
            canvas.drawLine(nx, cy - 9f, nx, cy + 9f, nowPaint)
        }
    }
}

/**
 * 개수 막대: 단색. 미기록일은 빈칸, 기록된 0은 바닥 점으로 구분한다.
 * 많은 날이 빨개지는 일은 없다.
 */
private class BarsView(context: Context) : View(context) {
    /** 날짜순 개수. null이면 미기록일. */
    var entries: List<Int?> = emptyList()
    var labels: List<String> = emptyList()
    private val barPaint = Paint().apply {
        isAntiAlias = true; color = 0xFFB7A6CC.toInt()
    }
    private val dotPaint = Paint().apply {
        isAntiAlias = true; color = 0xFF8C6950.toInt()
    }
    private val basePaint = Paint().apply {
        isAntiAlias = true; color = 0xFFE4DAD0.toInt(); strokeWidth = 3f
    }
    private val labelPaint = Paint().apply {
        isAntiAlias = true; color = 0xFF6F675E.toInt(); textSize = 24f
        textAlign = Paint.Align.CENTER
    }
    private val countPaint = Paint().apply {
        isAntiAlias = true; color = 0xFF6F675E.toInt(); textSize = 24f
        textAlign = Paint.Align.CENTER
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        if (entries.isEmpty()) return
        val labelH = 34f
        val countH = 32f
        val baseY = height - labelH
        val topY = countH + 6f
        val slotW = width.toFloat() / entries.size
        val barW = minOf(slotW * 0.62f, 44f)
        val maxCount = maxOf(1, entries.filterNotNull().maxOrNull() ?: 1)
        canvas.drawLine(4f, baseY, width - 4f, baseY, basePaint)
        entries.forEachIndexed { i, count ->
            val cx = slotW * i + slotW / 2f
            if (count != null) {
                if (count == 0) {
                    canvas.drawCircle(cx, baseY - 7f, 6f, dotPaint)
                } else {
                    val h = (baseY - topY) * count / maxCount
                    canvas.drawRoundRect(
                        cx - barW / 2f, baseY - h, cx + barW / 2f, baseY,
                        6f, 6f, barPaint,
                    )
                    if (entries.size <= 7) {
                        canvas.drawText("$count", cx, baseY - h - 8f, countPaint)
                    }
                }
            }
            val label = labels.getOrNull(i) ?: ""
            if (label.isNotEmpty()) {
                // 양끝 라벨은 중심을 글자 반너비만큼 안쪽으로 당겨
                // 뷰 경계에서 잘리지 않게 한다.
                val half = labelPaint.measureText(label) / 2f
                val labelCx = cx.coerceIn(
                    half + 2f,
                    maxOf(half + 2f, width - half - 2f),
                )
                canvas.drawText(label, labelCx, height - 8f, labelPaint)
            }
        }
    }
}

/**
 * 다른 앱 위에 캐릭터를 띄우는 포그라운드 서비스.
 * 캐릭터마다 작은 창을 따로 만들어 터치는 캐릭터 영역만 받고 나머지는
 * 아래 앱으로 통과한다. 배경은 완전 투명.
 *
 * 채팅 입력창은 평소 숨어 있다가 내 캐릭터를 누르면 뜨고, 전송하거나
 * 바깥을 누르면 숨는다. 입력창과 설정 아이콘은 드래그로 옮길 수 있다.
 *
 * 레이어 한계: 안드로이드 오버레이 창은 항상 다른 앱 창보다 위에 뜬다.
 * 특정 앱 창 아래로 끼워 넣는 것은 OS가 허용하지 않는다. 대신 캐릭터끼리
 * 앞뒤 순서를 바꾸거나, 특정 앱에서는 통째로 숨기는 방식을 제공한다.
 */
class OverlayService : Service() {
    private lateinit var wm: WindowManager
    private val handler = Handler(Looper.getMainLooper())
    private var running = false
    private var screenW = 1080
    private var screenH = 1920

    private class Actor(
        val name: String,
        val view: CharacterView,
        val params: WindowManager.LayoutParams,
        /** 가장자리를 따라가는 위치(가로 가장자리면 x, 세로면 y). */
        var pos: Float,
        var dir: Float,
        val speed: Float,
        var activity: String,
        var stateUntil: Long,
        /** 그 자리에 고정됨(길게 눌러 내 화면에서만 고정/해제). 움직이지 않는다. */
        var pinned: Boolean = false,
        /** 드래그로 가장자리에서 떨어진 곳에 놓여 그 근처를 맴도는 중. */
        var freeMode: Boolean = false,
        var anchorX: Float = 0f,
        var anchorY: Float = 0f,
        var targetX: Float = 0f,
        var targetY: Float = 0f,
        var freePauseUntil: Long = 0L,
        var dragging: Boolean = false,
        /** 창 왼쪽 위 좌표의 실수값. params.x/y(정수)는 여기서 반올림해 동기화한다.
         *  정수 좌표만 쓰면 작은 분리 이동이 잘려 떨림이 생긴다. */
        var fx: Float = 0f,
        var fy: Float = 0f,
        /** 자유 이동 속도(px/tick). 감쇠를 걸어 부드럽게 방향을 바꾼다. */
        var velX: Float = 0f,
        var velY: Float = 0f,
        /** 방향 전환 쿨다운: 이 시각 전에는 다시 방향을 바꾸지 않는다(왔다갔다 방지). */
        var turnCooldownUntil: Long = 0L,
        /** 겹치지 않는 자리로 부드럽게 밀려나는 중(드롭·고정 직후). */
        var settling: Boolean = false,
        var settleX: Float = 0f,
        var settleY: Float = 0f,
        /** 밀려나기가 끝난 뒤 취할 자세. */
        var settlePose: Pose = Pose.IDLE,
        /** 위치 버튼으로 가장자리까지 걸어가는 중(settle의 걷기 버전). */
        var relocating: Boolean = false,
        /** 자유 이동이 장애물에 막혀 제자리인 채로 있는 시작 시각. */
        var freeBlockedSince: Long = 0L,
        /** 커졌다 작아지기로 일시 확대 중. 이동·크기 반영을 잠시 멈춘다. */
        var growing: Boolean = false,
        /** 캐릭터 본체만 받는 투명 터치 창. 시각 창(말풍선·이름표 포함)은
         *  FLAG_NOT_TOUCHABLE이라 그 영역 터치는 아래 앱으로 통과한다. */
        var touchView: View? = null,
        var touchParams: WindowManager.LayoutParams? = null,
    )

    private val actors = mutableListOf<Actor>()

    /**
     * 단일 탭 확정 대기(더블탭 판정 창). 이름 -> 실행 예정 작업.
     * 내 캐릭터는 패널 열기, 상대는 공 던지기가 대기하고,
     * 창 안에 두 번째 탭이 오면 취소된다.
     */
    private val pendingTap = mutableMapOf<String, Runnable>()

    // 그룹: 표시 그룹 멤버(내부 키 -> 멤버·소속 그룹), 표시 그룹 id, 폴링 상태
    private val groupMembers = mutableMapOf<String, DisplayGroupMember>()
    @Volatile private var visibleGroupIds: List<String> = emptyList()
    private var groupPollScheduled = false
    @Volatile private var groupPollInFlight = false
    @Volatile private var groupFetchInFlight = false
    @Volatile private var lastSyncedCharacterKey: String? = null

    // 설정 패널 인라인 그룹 관리. 앱(MainActivity)으로 튕기지 않고 패널
    // 안에서 만들기·가입·목록·표시·삭제를 끝낸다. 목록은 캐시로 먼저
    // 보여주고, 변경은 낙관적으로 반영한 뒤 실패하면 되돌린다.
    private var overlayGroups: List<MorakGroup> = emptyList()
    private var groupPanelExpanded = false
    private var groupPanelBody: LinearLayout? = null
    private var groupPanelScroll: ScrollView? = null
    private var groupPanelChevron: LineIconView? = null
    /** 그룹 입력칸에 포커스가 있는 동안은 폴링 재렌더로 입력을 끊지 않는다. */
    private var groupPanelEditing = false
    private var groupPanelMessage: String? = null
    /** 생성·재발급 직후 인라인으로 보여주는 그룹코드(그룹명 to 코드). 저장하지 않는다. */
    private var groupCodeNotice: Pair<String, String>? = null
    private var overlayCreateDraft = ""
    private var overlayJoinDraft = ""
    private var overlayCreateInFlight = false
    private var overlayJoinInFlight = false
    private var overlayPendingCreateName: String? = null
    private var overlayPendingCreateRequestId: String? = null
    private val overlayPendingGroupIds = mutableSetOf<String>()
    /** 삭제·나가기 2단계 확인 중인 그룹 id. */
    private var overlayConfirmGroupId: String? = null
    private var tickCount = 0
    private var tickScheduled = false

    // tick이 매번 SharedPreferences를 조회하지 않게 1초 캐시한다.
    // 설정 변경 지점(applyAppearance 등)에서는 강제 갱신한다.
    private var prefsCacheAt = 0L
    private var cachedEdgeValue: Edge = Edge.BOTTOM
    private var cachedQuietValue = false
    private var cachedHideInAppsValue = false
    private var cachedPresenceModeValue = "auto"
    private var cachedManualPresenceValue = "online"
    private var cachedAwayMinutesValue = PresenceJudge.DEFAULT_AWAY_MINUTES

    private fun refreshPrefsCache(force: Boolean = false) {
        val now = System.currentTimeMillis()
        if (!force && now - prefsCacheAt < 1000L) return
        prefsCacheAt = now
        cachedEdgeValue = cachedEdge()
        cachedQuietValue = Prefs.quiet(this)
        cachedHideInAppsValue = Prefs.hideInApps(this)
        cachedPresenceModeValue = Prefs.presenceMode(this)
        cachedManualPresenceValue = Prefs.presence(this)
        cachedAwayMinutesValue = Prefs.awayMinutes(this)
    }

    private fun cachedEdge(): Edge { refreshPrefsCache(); return cachedEdgeValue }
    private fun cachedQuiet(): Boolean { refreshPrefsCache(); return cachedQuietValue }
    private fun cachedHideInApps(): Boolean {
        refreshPrefsCache(); return cachedHideInAppsValue
    }

    /** tick 예약(중복 예약 방지). 화면 꺼짐이면 예약하지 않는다. */
    private fun scheduleTick(delayMs: Long) {
        if (!running || tickScheduled || !screenOn) return
        tickScheduled = true
        handler.postDelayed(tick, delayMs)
    }

    /** 멈춘/느린 tick을 즉시 깨운다(화면 켜짐, 숨김 해제 등). */
    private fun wakeTick() {
        handler.removeCallbacks(tick)
        tickScheduled = false
        scheduleTick(0L)
    }

    // 채팅 입력 (평소 숨김)
    private var inputRow: OutsideLayout? = null
    private var inputParams: WindowManager.LayoutParams? = null
    private var editText: EditText? = null
    private var activityEyeButton: LineIconView? = null
    /** 내 캐릭터 탭 세부 눈 스위치(열려 있을 때만). 눈 버튼과 동기화한다. */
    private var activityDetailSwitch: Switch? = null
    private var inputShown = false

    // 설정 아이콘 + 패널
    private var gearView: LineIconView? = null
    private var gearParams: WindowManager.LayoutParams? = null
    private var settingsPanel: OutsideLayout? = null
    private var settingsParams: WindowManager.LayoutParams? = null

    // 앱 하단 탭과 같은 구조·순서: 홈/그룹/캐릭터/기록/프로필.
    enum class SettingsTab { HOME, GROUP, CHARACTER, RECORD, PROFILE }
    private var settingsTab: SettingsTab = SettingsTab.HOME
    private var settingsContent: LinearLayout? = null
    private var settingsScroll: ScrollView? = null
    private var settingsTabRow: LinearLayout? = null
    // 기록 탭 대화 고정 바: 스크롤 밖에 있어 삭제 버튼이 항상 보인다.
    private var settingsStickyBar: LinearLayout? = null
    private val tabButtons = mutableListOf<Pair<SettingsTab, LinearLayout>>()

    // 미니 패널 채팅 접기(감연 모드만): 접힌 한 줄 + 펼침 영역
    private var chatToggleRow: LinearLayout? = null
    private var chatBox: LinearLayout? = null
    private var chatExpanded = false

    // 첨부 메뉴(+ 버튼): 패널 안에서 사진/파일을 먼저 고른다.
    private var attachMenu: LinearLayout? = null

    // 말랑공 (던질 때만 잠깐 뜬다)
    private var ballView: BallView? = null
    private var ballParams: WindowManager.LayoutParams? = null
    private var ballFlying = false

    // 감연: 요즘의 나 페이스메이커 (actors에 넣지 않는다 — 충돌·순서·숨김 대상이 아님)
    private var pacemakerView: CharacterView? = null
    private var pacemakerParams: WindowManager.LayoutParams? = null
    /** 이름표만 탭 받는 투명 창. 몸통 창은 FLAG_NOT_TOUCHABLE이라 터치가 통과한다. */
    private var pacemakerTapView: View? = null
    private var pacemakerTapParams: WindowManager.LayoutParams? = null
    private var pacemakerFx = 0f
    private var pacemakerFy = 0f
    private var pacemakerAttached = false
    /** 방향이 바뀌어 내 뒤를 돌아갈 때 거치는 옆자리 지점. */
    private var pacemakerWaypoint: Pair<Float, Float>? = null
    private var lastPlusAt = 0L
    private var lastMinusAt = 0L
    private var cachedRetired: Boolean? = null
    private var cachedRetiredAt = 0L
    private var cachedPace: Double? = null
    private var cachedTodayCount: Int? = null
    private var cachedPaceAt = 0L
    private var lastDayKey: String? = null

    // 미니 패널 감연 행 (채팅 입력 컨테이너 안에 얹힌다)
    private var quitBox: LinearLayout? = null
    private var quitPaceText: TextView? = null
    private var quitFootprintRow: LinearLayout? = null
    private var quitFootprint: FootprintView? = null
    private var quitGapText: TextView? = null
    private var quitIntroText: TextView? = null
    private var quitPlusBtn: Button? = null
    private var quitMinusBtn: Button? = null

    // 기록 탭 제자리 갱신용 참조
    private var recordTodayText: TextView? = null
    private var recordPaceText: TextView? = null
    private var recordFootprints: LinearLayout? = null
    private var recordBars: BarsView? = null
    private var recordAvgText: TextView? = null
    private var recordBarsDays = 7
    private val recordFootprintViews = mutableListOf<FootprintView>()

    // 앱별 숨기기
    private var foregroundPkg: String? = null
    private var hiddenByApp = false

    // 활동 공유 자동 감지: 지금 쓰는 앱("○○ 하는 중"). 공유를 켠
    // 경우에만 감지하며, 끄면 즉시 비우고 서버에서도 지운다.
    private var autoActivityPkg: String? = null
    private var autoActivityText: String? = null
    /** 미디어 세션 세부(재생 중 곡·영상). 눈이 감기면 읽지 않고 비운다. */
    private var mediaDetail: MediaDetail.Current? = null
    /** 활동 말풍선이 떠 있는 동안 다시 누르면 열 세부 링크(액터 이름→링크·만료). */
    private val pendingActivityLinks = mutableMapOf<String, Pair<String, Long>>()
    /** 런처·시스템 UI·UnM으로 넘어간 시각(유예 판정용, 0이면 아님). */
    private var autoExcludedSinceAt = 0L
    private var lastForegroundPollAt = 0L
    /** 시작·공유 켤 때 긴 구간을 한 번 훑어 현재 앱을 찾았는지. */
    private var autoInitialScanDone = false
    private var launcherPkgs: Set<String> = emptySet()
    /** 설정 패널 활동 공유 영역을 제자리에서 다시 그리는 콜백. */
    private var activityUiRefresh: (() -> Unit)? = null

    // 상태 자동 판정 (기본 자동, 수동으로 바꾸면 유지)
    private var screenOn = true
    private var screenOffAt = 0L
    private var lastInteractionAt = 0L
    private var lastPersistedInteractionAt = 0L

    /** 마지막으로 자세·이름표에 반영한 유효 상태. 바뀌었을 때만 다시 반영한다. */
    private var appliedPresence: String? = null

    /** 캐릭터 탭이 열려 있을 때 상태 UI(모드·버튼·현재 상태)를 다시 그리는 콜백. */
    private var presenceUiRefresh: (() -> Unit)? = null

    private var screenReceiverRegistered = false
    private val screenReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            when (intent?.action) {
                Intent.ACTION_SCREEN_OFF -> {
                    screenOn = false
                    screenOffAt = System.currentTimeMillis()
                    Prefs.setScreenOffAt(this@OverlayService, screenOffAt)
                    refreshPresenceIfChanged()
                    // 화면이 꺼지면 "○○ 하는 중"은 더 이상 사실이 아니다.
                    // 자동 문구를 비워 서버에 반영한다(수동 문구는 유지).
                    clearAutoActivity(sync = true)
                    // 화면이 꺼져 있으면 tick을 완전히 멈춘다(배터리).
                    // 포그라운드 서비스가 Doze에서도 20fps로 깨지 않게 한다.
                    handler.removeCallbacks(tick)
                    tickScheduled = false
                    // 화면이 꺼져 있으면 이벤트 폴링도 멈춘다.
                    stopGroupPolling()
                }
                Intent.ACTION_SCREEN_ON, Intent.ACTION_USER_PRESENT -> {
                    // 화면을 켜거나 잠금을 푸는 것 자체가 상호작용이다.
                    screenOn = true
                    screenOffAt = 0L
                    Prefs.setScreenOffAt(this@OverlayService, 0L)
                    markInteraction()
                    wakeTick()
                    startGroupPolling()
                    // 잠금 해제 직후 앱 재개 이벤트가 조금 늦게 쌓일 수
                    // 있어 잠시 뒤 현재 앱을 다시 확인한다.
                    handler.postDelayed({
                        if (running && screenOn) {
                            pollForegroundApp(System.currentTimeMillis(), force = true)
                        }
                    }, 700L)
                }
            }
        }
    }

    // 주민 반응은 NowPackage.residents의 성격별 짧은 반응을 쓴다.
    // 사람인 척하는 긴 대화·실시간 흉내는 하지 않는다.
    private var lastSignatureAt = 0L
    private var lastResidentBubbleAt = 0L
    private var lastSitBesideAt = 0L
    private var lastBandKey = ""
    private var pacemakerPosture: QuitDomain.PacePosture? = null
    /** 설정 패널이 열려 있는 동안 마지막으로 본 캠페인 상태(탭 줄 갱신 판정). */
    private var lastCampaignOn: Boolean? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        // 탭바 화면이 보이거나 사라지면 하단 캐릭터 띠를 다시 앉힌다.
        mainActivityVisibilityListener = {
            handler.post { repositionForTabBar(); refreshVisibility() }
        }
        wm = getSystemService(WINDOW_SERVICE) as WindowManager
        val metrics = DisplayMetrics()
        @Suppress("DEPRECATION")
        wm.defaultDisplay.getRealMetrics(metrics)
        screenW = metrics.widthPixels
        screenH = metrics.heightPixels
        // 자동 판정 초기값: 저장된 상호작용/화면 꺼짐 시각을 이어받는다.
        // 기록이 없으면 지금부터 세어 처음에는 활동중으로 시작한다.
        val now = System.currentTimeMillis()
        refreshPrefsCache(force = true)
        screenOn = (getSystemService(POWER_SERVICE) as PowerManager).isInteractive
        lastInteractionAt = Prefs.lastInteractionAt(this).takeIf { it > 0L } ?: now
        lastPersistedInteractionAt = lastInteractionAt
        screenOffAt = if (screenOn) {
            0L
        } else {
            Prefs.screenOffAt(this).takeIf { it > 0L } ?: now
        }
        // 화면 on/off는 매니페스트가 아니라 서비스 생명주기에 맞춰 등록한다.
        // (ACTION_SCREEN_ON/OFF는 동적 등록만 동작하고, 권한은 필요 없다.)
        runCatching {
            val filter = IntentFilter().apply {
                addAction(Intent.ACTION_SCREEN_ON)
                addAction(Intent.ACTION_SCREEN_OFF)
                addAction(Intent.ACTION_USER_PRESENT)
            }
            if (Build.VERSION.SDK_INT >= 33) {
                registerReceiver(screenReceiver, filter, RECEIVER_NOT_EXPORTED)
            } else {
                registerReceiver(screenReceiver, filter)
            }
            screenReceiverRegistered = true
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopSelf()
            return START_NOT_STICKY
        }
        if (!Settings.canDrawOverlays(this)) {
            stopSelf()
            return START_NOT_STICKY
        }
        startForegroundWithNotification()
        // 사용자가 앱에서 직접 켜거나 설정을 바꾼 경우(intent 있음)는 상호작용으로 친다.
        // 시스템이 sticky로 되살린 경우(intent null)는 저장된 시각을 그대로 이어간다.
        if (intent != null) markInteraction()
        if (!running) {
            running = true
            isRunning = true
            createActors()
            createGear()
            scheduleTick(0L)
            if (intent?.action == ACTION_SEND_FILE) handlePickedFile(intent)
        } else if (intent?.action == ACTION_SEND_FILE) {
            handlePickedFile(intent)
        } else if (intent?.action == ACTION_REFRESH) {
            // MainActivity에서 이름·캐릭터·크기·감연 캠페인을 바꿨을 때 살아 있는 창에 반영
            refreshPrefsCache(force = true)
            syncGuestActor(announce = true)
            syncGroupActorsFromCache()
            fetchGroupsAsync()
            syncMyCharacterToServer()
            // 메인 화면에서 활동 공유를 바꿨을 수 있다. 현재 앱을 다시
            // 확인한 뒤 원하는 값을 서버에 맞춘다.
            pollForegroundApp(System.currentTimeMillis(), force = true)
            syncProfileAndActivityToServer(forceActivity = true)
            startGroupPolling()
            applyAppearance()
            refreshVisibility()
            syncQuitUi()
            wakeTick()
        }
        // 프로필 탭의 설정 진입: 방금 띄운 경우에도 캐릭터 생성 뒤에 연다.
        if (intent?.action == ACTION_OPEN_SETTINGS) openSettings()
        return START_STICKY
    }

    override fun onDestroy() {
        activityUiRefresh = null
        // 오버레이를 끄면 자동 감지도 멈춘다. 서버에 남은 "○○ 하는 중"이
        // 사실과 달라지지 않게 비워 보낸다(최선 노력, 수동 문구는 유지).
        clearAutoActivity(sync = true)
        running = false
        isRunning = false
        mainActivityVisibilityListener = null
        // tick만이 아니라 말풍선·롱프레스·던지기 등 모든 postDelayed를
        // 정리해 파괴된 서비스를 람다가 붙잡지 않게 한다.
        handler.removeCallbacksAndMessages(null)
        tickScheduled = false
        if (screenReceiverRegistered) {
            runCatching { unregisterReceiver(screenReceiver) }
            screenReceiverRegistered = false
        }
        presenceUiRefresh = null
        activityUiRefresh = null
        actors.forEach {
            runCatching { wm.removeView(it.view) }
            it.touchView?.let { v -> runCatching { wm.removeView(v) } }
        }
        actors.clear()
        pendingTap.values.forEach { handler.removeCallbacks(it) }
        pendingTap.clear()
        groupMembers.clear()
        visibleGroupIds = emptyList()
        groupPollScheduled = false
        hideInput()
        closeSettings()
        ballView?.let { runCatching { wm.removeView(it) } }
        ballView = null
        ballParams = null
        ballFlying = false
        gearView?.let { runCatching { wm.removeView(it) } }
        gearView = null
        pacemakerTapView?.let { runCatching { wm.removeView(it) } }
        pacemakerTapView = null
        pacemakerTapParams = null
        pacemakerView?.let { runCatching { wm.removeView(it) } }
        pacemakerView = null
        pacemakerParams = null
        pacemakerAttached = false
        super.onDestroy()
    }

    private fun startForegroundWithNotification() {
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
            this, 1, Intent(this, OverlayService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_IMMUTABLE,
        )
        val notification: Notification = Notification.Builder(this, channelId)
            .setContentTitle("UnM이 옆자리를 지키는 중")
            .setContentText(
                if (Prefs.quitMode(this) == QuitMode.MESSENGER) {
                    "내 캐릭터를 누르면 한마디, 설정 버튼을 누르면 설정이에요"
                } else {
                    "내 캐릭터를 누르면 오늘 기록과 +1/-1, 설정 버튼을 누르면 설정이에요"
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

    private fun overlayType(): Int =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O)
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        else
            @Suppress("DEPRECATION") WindowManager.LayoutParams.TYPE_PHONE

    private fun baseParams(w: Int, h: Int, focusable: Boolean): WindowManager.LayoutParams {
        var flags = WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or
            WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS
        if (!focusable) flags = flags or WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
        return WindowManager.LayoutParams(w, h, overlayType(), flags, PixelFormat.TRANSLUCENT)
            .apply { gravity = Gravity.TOP or Gravity.START }
    }

    // ---------- 캐릭터 ----------

    private data class Def(
        val name: String, val variant: String, val pose: Pose,
        val emoji: String = "", val statusMsg: String = "",
    )

    /**
     * 상주 주민: 원래 무대에 사는 캐릭터들이다. 실제 친구의 실시간
     * 모습이 아니며, 제품 UI 어디에도 그렇게 표시하지 않는다.
     * 이름·성격·일과는 NowPackage.residents가 정한다.
     */
    private val defs: List<Def>
        get() = listOf(Def("나", "cushion", Pose.WALK)) +
            NowPackage.residents.map { resident ->
                Def(
                    resident.name, resident.variant,
                    NowPackage.routinePose(currentBand(), resident),
                    resident.emoji, resident.personality,
                )
            }

    private fun currentBand(): NowPackage.TimeBand =
        NowPackage.timeBand(java.time.LocalTime.now(zone()).hour)

    private fun residentOf(actor: Actor): NowPackage.Resident? =
        NowPackage.resident(actor.name)

    private fun isGuest(actor: Actor): Boolean = actor.name == GUEST_KEY

    /** 내부 키("나" 등) → 화면에 보여줄 이름. */
    private fun displayNameFor(key: String): String = when {
        key == "나" -> Prefs.myName(this)
        key == GUEST_KEY -> Prefs.guestStay(this)?.card?.name ?: "손님"
        GroupLogic.isGroupActorKey(key) ->
            groupMembers[key]?.let { GroupLogic.nameplateText(it) } ?: "친구"
        else -> key
    }

    private fun me(): Actor? = actors.firstOrNull { it.name == "나" }

    /** 캐릭터 픽셀 크기: 전체 크기 단계만 쓴다(내 캐릭터만 따로 조절 없음). */
    private fun pixelFor(actorName: String): Int =
        Prefs.pixelForLevel(Prefs.sizeLevel(this))

    private fun createActors() {
        val edge = cachedEdge()
        defs.forEachIndexed { i, def ->
            val isMe = def.name == "나"
            val view = CharacterView(this).apply {
                variant = if (isMe) Prefs.myVariant(this@OverlayService) else def.variant
                displayName = displayNameFor(def.name)
                pose = def.pose
                pixel = pixelFor(def.name)
                showNameplate = Prefs.nameplate(this@OverlayService)
                flipVertical = edge == Edge.TOP
                alpha = Prefs.opacity(this@OverlayService) / 100f
                statusColor = statusColorFor(def.pose)
                bodyColor = if (isMe) Prefs.myBodyColor(this@OverlayService) else 0
                if (isMe) {
                    customArt = Prefs.appliedCustom(this@OverlayService)?.art
                }
                nameEmoji = if (isMe) Prefs.statusEmoji(this@OverlayService) else def.emoji
                bubbleSizePct = Prefs.bubbleSizePct(this@OverlayService)
                bubbleAlphaPct = Prefs.bubbleAlpha(this@OverlayService)
                seasonTint = NowPackage.seasonTintArgb(
                    java.time.LocalDate.now(zone()).monthValue,
                )
            }
            val params = baseParams(view.contentWidth(), view.contentHeight(), focusable = false).apply {
                // 말풍선·이름표 영역이 다른 앱 터치를 막지 않게 시각 창은 통과시키고,
                // 터치는 본체 크기 터치 창(attachActorTouch)이 받는다.
                flags = flags or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
            }
            val span = if (edge == Edge.LEFT || edge == Edge.RIGHT) screenH else screenW
            val actor = Actor(
                def.name, view, params,
                pos = span * (0.12f + i * 0.22f),
                dir = if (i % 2 == 0) 1f else -1f,
                speed = 1.2f + i * 0.25f,
                activity = NowPackage.resident(def.name)?.let {
                    NowPackage.routineActivity(it, currentBand())
                } ?: "집중하는 중",
                stateUntil = System.currentTimeMillis() + 45_000L + i * 20_000L,
            )
            val pin = Prefs.pins(this)[def.name]
            if (pin != null) {
                actor.pinned = true
                view.pinned = true
                view.pose = Pose.IDLE
                view.statusColor = statusColorFor(Pose.IDLE)
                params.x = pin.first.coerceIn(0, maxOf(0, screenW - params.width))
                params.y = pin.second.coerceIn(0, maxOf(0, screenH - params.height))
            } else {
                placeActor(actor)
            }
            actor.fx = params.x.toFloat()
            actor.fy = params.y.toFloat()
            attachActorTouch(actor)
            actors.add(actor)
        }
        // 예전 버전에서 겹쳐 고정됐거나 초기 배치가 겹치면 시작하자마자 벌려 놓는다
        refreshVisibility()
        resolveInitialOverlaps()
        // 앞뒤 순서대로 창을 붙인다(뒤에 붙인 창이 위에 온다)
        attachActorsInOrder()
        refreshVisibility()
        applyPresence()
        syncGuestActor()
        // 표시 그룹 멤버: 캐시로 먼저 띄우고 서버 상태로 맞춘 뒤 폴링 시작
        syncGroupActorsFromCache()
        fetchGroupsAsync()
        syncMyCharacterToServer()
        // 활동 공유가 켜져 있으면 지금 앱을 먼저 찾고 서버에 맞춘다.
        pollForegroundApp(System.currentTimeMillis(), force = true)
        syncProfileAndActivityToServer(forceActivity = Prefs.shareActivity(this))
        startGroupPolling()
        syncQuitUi()
    }


    /**
     * 손님 캐릭터 동기화: 카드로 초대된 손님은 도착 후 24시간 머물고
     * 던지기·커졌다 작아지기 대상이 된다. 시간이 지나면 조용히 떠나고,
     * 실시간으로 와 있는 척하지 않는다(도착 날짜 라벨로 구분).
     */
    private fun syncGuestActor(announce: Boolean = false) {
        val now = System.currentTimeMillis()
        val stay = Prefs.guestStay(this)
        val existing = actors.firstOrNull { isGuest(it) }
        if (stay == null || !NowPackage.guestActive(stay.arrivedAtMs, now)) {
            if (stay != null) Prefs.clearGuestStay(this)
            if (existing != null) {
                runCatching { wm.removeView(existing.view) }
                existing.touchView?.let { runCatching { wm.removeView(it) } }
                cancelPendingTap(existing)
                actors.remove(existing)
            }
            return
        }
        if (existing != null) {
            existing.view.variant = stay.card.variant
            existing.view.bodyColor = stay.card.colorArgb
            existing.view.displayName = stay.card.name
            existing.view.invalidate()
            return
        }
        val edge = cachedEdge()
        val view = CharacterView(this).apply {
            variant = stay.card.variant
            displayName = stay.card.name
            pose = Pose.IDLE
            pixel = pixelFor(GUEST_KEY)
            showNameplate = Prefs.nameplate(this@OverlayService)
            flipVertical = edge == Edge.TOP
            alpha = Prefs.opacity(this@OverlayService) / 100f
            statusColor = statusColorFor(Pose.IDLE)
            bodyColor = stay.card.colorArgb
            nameEmoji = "🧳"
            bubbleSizePct = Prefs.bubbleSizePct(this@OverlayService)
            bubbleAlphaPct = Prefs.bubbleAlpha(this@OverlayService)
            seasonTint = NowPackage.seasonTintArgb(
                java.time.LocalDate.now(zone()).monthValue,
            )
        }
        val params = baseParams(view.contentWidth(), view.contentHeight(), focusable = false).apply {
                // 말풍선·이름표 영역이 다른 앱 터치를 막지 않게 시각 창은 통과시키고,
                // 터치는 본체 크기 터치 창(attachActorTouch)이 받는다.
                flags = flags or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
            }
        val span = if (edge == Edge.LEFT || edge == Edge.RIGHT) screenH else screenW
        val actor = Actor(
            GUEST_KEY, view, params,
            pos = span * 0.82f,
            dir = -1f,
            speed = 1.35f,
            activity = NowPackage.guestArrivedLabel(
                java.time.Instant.ofEpochMilli(stay.arrivedAtMs)
                    .atZone(zone()).toLocalDate(),
            ),
            stateUntil = now + 45_000L,
        )
        val pin = Prefs.pins(this)[GUEST_KEY]
        if (pin != null) {
            actor.pinned = true
            view.pinned = true
            view.pose = Pose.SIT
            params.x = pin.first.coerceIn(0, maxOf(0, screenW - params.width))
            params.y = pin.second.coerceIn(0, maxOf(0, screenH - params.height))
        } else {
            placeActor(actor)
        }
        actor.fx = params.x.toFloat()
        actor.fy = params.y.toFloat()
        attachActorTouch(actor)
        actors.add(actor)
        attachActorsInOrder()
        refreshVisibility()
        relocateIfOverlapping(actor)
        if (announce && stay.card.line.isNotBlank()) {
            showBubble(actor, stay.card.line, 4500)
        }
    }


    // ---------- 그룹 멤버 캐릭터 ----------

    private fun isGroupActor(actor: Actor): Boolean =
        GroupLogic.isGroupActorKey(actor.name)

    private fun groupDisplayOf(actor: Actor): DisplayGroupMember? =
        groupMembers[actor.name]

    /** 캐시에 저장된 마지막 그룹 상태로 먼저 띄운다(오프라인·재시작). */
    private fun syncGroupActorsFromCache() {
        val me = Auth.loadUser(this)
        if (me == null) {
            syncGroupActors(emptyList(), null)
            return
        }
        syncGroupActors(Prefs.groupCache(this), me.id)
    }

    /**
     * 표시 그룹(최대 2개) 멤버를 실제 캐릭터로 동적 추가/제거한다.
     * 본인 제외, 두 그룹에 겹친 사람은 한 명으로 합친다(손님 sync 패턴).
     * 이름표에는 "이름 · 그룹명"으로 소속을 구분한다.
     */
    private fun syncGroupActors(
        groups: List<MorakGroup>,
        myId: String?,
        fromServer: Boolean = false,
    ) {
        // 생성 중 임시 그룹은 채팅 전송 대상이 아니다(서버 id가 아직 없음).
        visibleGroupIds = GroupLogic.visibleGroups(groups)
            .filterNot { it.id.startsWith(PENDING_GROUP_PREFIX) }
            .map { it.id }
        if (fromServer && myId != null) {
            // 서버가 내려준 내 닉네임·활동 공유를 로컬에 맞춘다.
            // 아직 못 보낸 로컬 변경(dirty)이 있으면 덮지 않는다.
            val meMember = groups.flatMap { it.members }
                .firstOrNull { it.id == myId }
            if (meMember != null) {
                if (!Prefs.profileSyncDirty(this)) {
                    NicknameLogic.validate(meMember.name).name?.let { serverName ->
                        if (serverName != Prefs.myName(this)) {
                            Prefs.setMyName(this, serverName)
                            Auth.updateSavedUserName(this, serverName)
                            me()?.view?.displayName = serverName
                            me()?.view?.invalidate()
                        }
                    }
                }
                if (!Prefs.activitySyncDirty(this)) {
                    val wasSharing = Prefs.shareActivity(this)
                    Prefs.setShareActivity(this, meMember.activityShare)
                    // 그룹 응답의 세부 허용은 실효값(상위+눈)이라 상위가
                    // 켜진 경우에만 눈 선호로 받아온다. 상위가 꺼졌다고
                    // 로컬 눈 선호까지 감은 것으로 덮지 않는다.
                    if (meMember.activityShare) {
                        Prefs.setShareActivityDetail(
                            this, meMember.activityDetailShare,
                        )
                        refreshActivityEyeButton()
                    }
                    // 서버 활동 문구는 자동 감지 결과일 수 있어 수동
                    // 문구로 받아오지 않는다(옛 앱 이름이 수동 문구로
                    // 굳어 되살아나는 것을 막는다). 공유 여부만 맞춘다.
                    if (wasSharing && !meMember.activityShare) {
                        clearAutoActivity(sync = false)
                    } else if (!wasSharing && meMember.activityShare) {
                        autoInitialScanDone = false
                        pollForegroundApp(System.currentTimeMillis(), force = true)
                    }
                    activityUiRefresh?.invoke()
                }
                // 적용 중인 자체 캐릭터를 서버 상태에 맞춘다. 다른 기기에서
                // 바꾸거나 공유 캐릭터가 숨김·삭제되면 여기로 반영된다.
                // 방금 로컬에서 바꾼 값은 폴링 응답이 옛 값일 수 있어
                // 잠시(10초) 덮지 않는다.
                val recentlyChanged =
                    System.currentTimeMillis() - Prefs.myCharacterChangedAt(this) <
                        10_000L
                if (!recentlyChanged) {
                    val serverCustom = meMember.customCharacter
                    val localCustom = Prefs.appliedCustom(this)
                    if (serverCustom?.source != localCustom?.source ||
                        serverCustom?.id != localCustom?.id ||
                        serverCustom?.art != localCustom?.art
                    ) {
                        Prefs.setAppliedCustom(this, serverCustom)
                        me()?.view?.customArt = serverCustom?.art
                        me()?.view?.invalidate()
                        applyPacemakerAppearance()
                    }
                }
            }
        }
        val desired = GroupLogic.displayMembers(groups, myId)
        val desiredByKey = desired.associateBy { GroupLogic.actorKey(it.member.id) }
        groupMembers.clear()
        groupMembers.putAll(desiredByKey)

        // 사라진 멤버 제거
        actors.filter { isGroupActor(it) && it.name !in desiredByKey }
            .forEach { actor ->
                runCatching { wm.removeView(actor.view) }
                actor.touchView?.let { runCatching { wm.removeView(it) } }
                cancelPendingTap(actor)
                actors.remove(actor)
            }

        var added = false
        desired.forEachIndexed { index, display ->
            val key = GroupLogic.actorKey(display.member.id)
            val existing = actors.firstOrNull { it.name == key }
            if (existing != null) {
                existing.view.variant = display.member.characterVariant
                existing.view.bodyColor = display.member.characterColor
                existing.view.customArt = display.member.customCharacter?.art
                existing.view.displayName = GroupLogic.nameplateText(display)
                existing.activity = AutoActivityLogic.memberActivityText(
                    display.member.activityShare, display.member.activity,
                    display.member.activityDetailShare,
                    display.member.activityDetail,
                ) ?: ""
                applyGroupPresence(existing, display.member.presence)
                existing.view.invalidate()
                return@forEachIndexed
            }
            val edge = cachedEdge()
            val view = CharacterView(this).apply {
                variant = display.member.characterVariant
                displayName = GroupLogic.nameplateText(display)
                pose = Pose.IDLE
                pixel = pixelFor(key)
                showNameplate = Prefs.nameplate(this@OverlayService)
                flipVertical = edge == Edge.TOP
                alpha = Prefs.opacity(this@OverlayService) / 100f
                statusColor = statusColorFor(Pose.IDLE)
                bodyColor = display.member.characterColor
                customArt = display.member.customCharacter?.art
                bubbleSizePct = Prefs.bubbleSizePct(this@OverlayService)
                bubbleAlphaPct = Prefs.bubbleAlpha(this@OverlayService)
                seasonTint = NowPackage.seasonTintArgb(
                    java.time.LocalDate.now(zone()).monthValue,
                )
            }
            val params = baseParams(
                view.contentWidth(), view.contentHeight(), focusable = false,
            ).apply {
                flags = flags or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
            }
            val span = if (edge == Edge.LEFT || edge == Edge.RIGHT) screenH else screenW
            val actor = Actor(
                key, view, params,
                pos = span * (0.18f + index * 0.16f),
                dir = if (index % 2 == 0) -1f else 1f,
                speed = 1.25f + index * 0.15f,
                activity = AutoActivityLogic.memberActivityText(
                    display.member.activityShare, display.member.activity,
                    display.member.activityDetailShare,
                    display.member.activityDetail,
                ) ?: "",
                stateUntil = Long.MAX_VALUE / 2,
            )
            val pin = Prefs.pins(this)[key]
            if (pin != null) {
                actor.pinned = true
                view.pinned = true
                view.pose = Pose.SIT
                params.x = pin.first.coerceIn(0, maxOf(0, screenW - params.width))
                params.y = pin.second.coerceIn(0, maxOf(0, screenH - params.height))
            } else {
                placeActor(actor)
            }
            actor.fx = params.x.toFloat()
            actor.fy = params.y.toFloat()
            attachActorTouch(actor)
            actors.add(actor)
            applyGroupPresence(actor, display.member.presence)
            added = true
        }
        if (added) {
            attachActorsInOrder()
            actors.filter { isGroupActor(it) }.forEach { relocateIfOverlapping(it) }
        }
        refreshVisibility()
    }

    /** 그룹 멤버 상태(활동중/자리비움/오프라인)를 자세·상태 점에 반영한다. */
    private fun applyGroupPresence(actor: Actor, presence: String) {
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

    /**
     * 서버 그룹 목록을 로컬 상태에 합친다. 낙관적 업데이트가 진행 중인
     * 그룹은 로컬 변경을 유지하고(삭제 중이면 숨김, 생성 중 임시 그룹은
     * 실제 그룹이 올 때까지 유지), 캐시·캐릭터·열린 그룹 패널에 반영한다.
     */
    private fun adoptServerGroups(groups: List<MorakGroup>, myId: String?) {
        val local = overlayGroups
        val hadPanelMessage = groupPanelMessage != null
        val merged = groups.mapNotNull { server ->
            when {
                server.id in overlayPendingGroupIds &&
                    local.none { it.id == server.id } -> null
                server.id in overlayPendingGroupIds ->
                    local.first { it.id == server.id }
                else -> server
            }
        } + local.filter { temp ->
            temp.id.startsWith(PENDING_GROUP_PREFIX) && groups.none {
                it.name == temp.name && it.ownerId == temp.ownerId
            }
        }
        overlayGroups = merged
        groupPanelMessage = null
        Prefs.saveGroupCache(
            this,
            merged.filterNot { it.id.startsWith(PENDING_GROUP_PREFIX) },
        )
        syncGroupActors(merged, myId, fromServer = true)
        // 입력 중이거나 바뀐 게 없으면 다시 그리지 않는다(포커스·스크롤 유지).
        if (groupPanelExpanded && !groupPanelEditing &&
            (merged != local || hadPanelMessage)
        ) {
            renderGroupPanelBody()
        }
    }

    /** 서버에서 그룹 목록을 받아 캐시 저장 + 캐릭터 동기화. */
    private fun fetchGroupsAsync(forPanel: Boolean = false) {
        val me = Auth.loadUser(this) ?: run {
            overlayGroups = emptyList()
            syncGroupActors(emptyList(), null)
            if (groupPanelExpanded) renderGroupPanelBody()
            return
        }
        if (groupFetchInFlight) return
        groupFetchInFlight = true
        Thread {
            try {
                val groups = Auth.groups(this)
                handler.post {
                    groupFetchInFlight = false
                    if (running) {
                        if (forPanel) groupPanelMessage = null
                        adoptServerGroups(groups, me.id)
                    }
                }
            } catch (e: Exception) {
                // 오프라인이면 캐시로 띄운 마지막 상태를 그대로 둔다.
                handler.post {
                    groupFetchInFlight = false
                    if (running && forPanel && groupPanelExpanded) {
                        groupPanelMessage =
                            "최신 목록을 받지 못했어요. 마지막 상태를 보여줘요."
                        renderGroupPanelBody()
                    }
                }
            }
        }.start()
    }

    /**
     * 내 캐릭터를 서버에 동기화한다(바뀐 경우에만, 로그인 중일 때만).
     * 자체 캐릭터 적용 중이면 프리셋을 보내지 않고 적용 상태를 다시
     * 확인한다. 숨김·삭제돼 적용할 수 없으면 프리셋으로 돌아간다.
     */
    private fun syncMyCharacterToServer() {
        if (Auth.loadUser(this) == null) return
        val applied = Prefs.appliedCustom(this)
        val variant = Prefs.myVariant(this)
        val color = Prefs.myBodyColor(this)
        val key = if (applied != null) {
            "custom|${applied.source}|${applied.id}"
        } else {
            "$variant|$color"
        }
        if (key == lastSyncedCharacterKey) return
        Thread {
            if (applied != null) {
                runCatching {
                    Auth.applyCustomCharacter(this, applied.source, applied.id)
                }.onSuccess {
                    lastSyncedCharacterKey = key
                    if (it.art != applied.art) {
                        Prefs.setAppliedCustom(this, it)
                        handler.post { applyAppearance() }
                    }
                }.onFailure { e ->
                    if (e is Auth.ApiException && e.status == 404) {
                        // 숨김·삭제된 캐릭터: 프리셋으로 복귀해 서버와 맞춘다.
                        Prefs.setAppliedCustom(this, null)
                        runCatching { Auth.updateMyCharacter(this, variant, color) }
                            .onSuccess { lastSyncedCharacterKey = "$variant|$color" }
                        handler.post { applyAppearance() }
                    }
                }
            } else {
                runCatching { Auth.updateMyCharacter(this, variant, color) }
                    .onSuccess { lastSyncedCharacterKey = key }
            }
        }.start()
    }

    /** 지금 서버에 있어야 할 내 상위 활동 문구. 자동 감지가 기본, 수동은 대체. */
    private fun desiredActivityText(): String? = ActivityLogic.outgoingActivity(
        share = Prefs.shareActivity(this),
        autoText = autoActivityText,
        manualText = Prefs.activityText(this),
    )

    /**
     * 지금 서버에 있어야 할 세부 문구. 눈이 감겨 있으면 null이라
     * 곡명 같은 세부가 기기 밖으로 나가지 않는다.
     */
    private fun desiredActivityDetail(): String? {
        if (!Prefs.shareActivity(this) || !Prefs.shareActivityDetail(this)) {
            return null
        }
        // 미디어 세션(실제 재생 중)이 있으면 그게 세부 원천이다.
        mediaDetail?.let { return it.detailText }
        return AutoActivityLogic.outgoingDetail(
            share = true,
            detailShare = true,
            shareMusic = Prefs.shareMusic(this),
            musicText = Prefs.musicText(this),
        )
    }

    /** 세부 링크. 미디어 세션 주소가 있으면 그걸, 없으면 직접 적은 링크. */
    private fun desiredActivityDetailUrl(): String? {
        if (desiredActivityDetail() == null) return null
        return mediaDetail?.detailUrl
            ?: AutoActivityLogic.validDetailUrl(Prefs.musicUrl(this))
    }

    /**
     * 미디어 세션 세부를 새로 읽는다. 상위+눈이 모두 켜진 경우에만
     * 읽고, 바뀌면 서버 동기화를 요청한다. 눈이 감기면 즉시 비운다.
     */
    private fun refreshMediaDetail() {
        val next = if (
            Prefs.shareActivity(this) && Prefs.shareActivityDetail(this)
        ) {
            MediaDetail.current(this)
        } else {
            null
        }
        if (next != mediaDetail) {
            mediaDetail = next
            if (Prefs.shareActivity(this)) requestActivitySync()
            activityUiRefresh?.invoke()
        }
    }

    /**
     * 원하는 활동 상태를 서버에 맞춘다. 실제 전송은 ActivitySyncer가
     * 순서 보장·중복 제거·실패 시 dirty 유지를 맡는다.
     */
    private fun requestActivitySync(
        force: Boolean = false,
        notifyFailure: Boolean = false,
    ) {
        ActivitySyncer.request(
            context = this,
            share = Prefs.shareActivity(this),
            activity = desiredActivityText(),
            detailShare = Prefs.shareActivityDetail(this),
            detail = desiredActivityDetail(),
            detailUrl = desiredActivityDetailUrl(),
            force = force,
            onFailure = if (notifyFailure) {
                {
                    handler.post {
                        if (running) me()?.let {
                            showBubble(
                                it,
                                "서버 동기화에 실패했어요. 연결되면 다시 보낼게요",
                                3500,
                            )
                        }
                    }
                }
            } else {
                null
            },
        )
    }

    /** 자동 감지 문구를 비운다. 필요하면 서버에도 바로 반영한다. */
    private fun clearAutoActivity(sync: Boolean) {
        val had = autoActivityText != null || autoActivityPkg != null
        autoActivityPkg = null
        autoActivityText = null
        autoExcludedSinceAt = 0L
        if (sync && had) {
            requestActivitySync()
        }
        if (had) activityUiRefresh?.invoke()
    }

    /**
     * 닉네임·활동 공유를 서버에 동기화한다(로그인 중일 때만).
     * 활동은 자동 감지값이 바뀔 때와 명시적으로 바꿨을 때만 보낸다.
     * 실패하면 dirty를 남겨 다음 폴링에서 다시 보낸다.
     */
    private fun syncProfileAndActivityToServer(
        notifyFailure: Boolean = false,
        forceActivity: Boolean = false,
    ) {
        if (Auth.loadUser(this) == null) return
        val name = Prefs.myName(this)
        if (Prefs.profileSyncDirty(this)) {
            Thread {
                runCatching { Auth.updateMyProfile(this, name) }
                    .onSuccess { Prefs.setProfileSyncDirty(this, false) }
                    .onFailure {
                        if (notifyFailure) {
                            handler.post {
                                if (running) me()?.let {
                                    showBubble(
                                        it,
                                        "서버 동기화에 실패했어요. 연결되면 다시 보낼게요",
                                        3500,
                                    )
                                }
                            }
                        }
                    }
            }.start()
        }
        // 못 보낸 변경이 남아 있으면 현재 원하는 값으로 다시 보낸다.
        if (forceActivity || Prefs.activitySyncDirty(this)) {
            requestActivitySync(force = forceActivity, notifyFailure = notifyFailure)
        }
    }

    /**
     * 내 캐릭터 더블탭: 내 화면에서 내가 커지고, 표시 그룹에는
     * grow 이벤트를 보내 상대 화면에서도 내가 커진다.
     */
    private fun growSelf() {
        val me = me() ?: return
        wakeMe()
        Prefs.enqueueInteraction(
            this,
            InteractionEvent(
                InteractionType.GROW, "나",
                System.currentTimeMillis(), InteractionOrigin.GESTURE,
            ),
        )
        growActor(me)
        visibleGroupIds.forEach { groupId ->
            sendGroupEventAsync(groupId, "grow")
        }
    }

    /** 파일 선택 액티비티가 건넨 첨부를 표시 그룹 전부에 보낸다. */
    private fun handlePickedFile(intent: Intent) {
        val token = intent.getStringExtra(EXTRA_ATTACHMENT_TOKEN) ?: return
        val picked = PendingAttachment.take(this, token)
        if (picked == null) {
            toastLong("파일을 읽지 못했어요. 다시 선택해 주세요")
            return
        }
        val (fileName, mimeType, bytes) = picked
        val groupIds = visibleGroupIds
        if (Auth.loadUser(this) == null) {
            toastLong("로그인해야 파일을 보낼 수 있어요")
            return
        }
        if (groupIds.isEmpty()) {
            toastLong("표시 중인 그룹이 없어요. 그룹을 표시한 뒤 파일을 보내 주세요")
            me()?.let {
                showBubble(it, "표시 중인 그룹이 없어 파일을 보내지 못했어요", 3500)
            }
            return
        }
        toastLong("파일을 보내는 중…")
        Thread {
            var sent = 0
            var lastMeta: AttachmentMeta? = null
            var failure: String? = null
            groupIds.forEach { groupId ->
                try {
                    val meta = Auth.uploadAttachment(
                        this, groupId, null, fileName, mimeType, bytes,
                    )
                    Auth.sendGroupEvent(
                        this, groupId, "file", attachmentId = meta.id,
                    )
                    lastMeta = meta
                    sent++
                } catch (e: Auth.ApiException) {
                    failure = Auth.errorMessage(e.code)
                } catch (e: Exception) {
                    failure = "네트워크 문제로 파일을 보내지 못했어요"
                }
            }
            handler.post {
                if (!running) return@post
                val meta = lastMeta
                if (sent > 0 && meta != null) {
                    playSound(SoundKind.SEND)
                    // 원본을 캐시에 넣어 기록·말풍선 썸네일이 바로 뜬다.
                    AttachmentCache.storeBytes(this, meta, bytes)
                    me()?.let { showAttachmentBubble(it, meta) }
                    record(
                        displayNameFor("나"), true,
                        meta.fileName, "file", meta,
                    )
                    if (failure != null) {
                        toastLong("일부 그룹에만 보냈어요. $failure")
                    }
                } else {
                    val message = failure ?: "파일을 보내지 못했어요"
                    toastLong(message)
                    me()?.let { showBubble(it, message, 3500) }
                }
            }
        }.start()
    }

    private fun toastLong(message: String) {
        Toast.makeText(this, message, Toast.LENGTH_LONG).show()
    }

    /**
     * 첨부 열기(카카오톡식). 사진·영상은 앱 내 크게 보기(하단
     * 다운로드·복사·공유 메뉴)로 바로 열고, PDF·txt는
     * 열기·다운로드·공유 메뉴 다이얼로그를 띄운다.
     * 실제 다운로드·외부 앱 열기는 메뉴 액티비티가 맡는다.
     */
    private fun openAttachment(meta: AttachmentMeta) {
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

    /**
     * 그룹 이벤트 전송(백그라운드). 실패하면 내 캐릭터 말풍선으로만 알리고
     * 상대가 받은 척하는 가짜 반응은 만들지 않는다.
     */
    private fun sendGroupEventAsync(groupId: String, type: String, body: String? = null) {
        Thread {
            try {
                Auth.sendGroupEvent(this, groupId, type, body)
            } catch (e: Auth.ApiException) {
                handler.post {
                    if (running) me()?.let {
                        showBubble(it, Auth.errorMessage(e.code), 3000)
                    }
                }
            } catch (e: Exception) {
                handler.post {
                    if (running) me()?.let {
                        showBubble(it, "전송하지 못했어요. 네트워크를 확인해 주세요", 3000)
                    }
                }
            }
        }.start()
    }

    /** 표시 그룹 전부에 채팅을 보낸다. */
    private fun sendChatToVisibleGroups(text: String) {
        visibleGroupIds.forEach { groupId ->
            sendGroupEventAsync(groupId, "chat", text)
        }
    }

    // ---------- 이벤트 폴링 (15초, 화면 꺼짐 시 중단) ----------

    private val groupPoll = object : Runnable {
        override fun run() {
            groupPollScheduled = false
            if (!running || !screenOn) return
            pollGroupEvents()
            scheduleGroupPoll()
        }
    }

    private fun scheduleGroupPoll(delayMs: Long = GROUP_POLL_MS) {
        if (!running || !screenOn || groupPollScheduled) return
        groupPollScheduled = true
        handler.postDelayed(groupPoll, delayMs)
    }

    private fun startGroupPolling() {
        // 켜자마자 한 번 확인하고, 이후 15초 간격으로 이어간다.
        handler.removeCallbacks(groupPoll)
        groupPollScheduled = false
        scheduleGroupPoll(0L)
    }

    private fun stopGroupPolling() {
        handler.removeCallbacks(groupPoll)
        groupPollScheduled = false
    }

    private fun pollGroupEvents() {
        val me = Auth.loadUser(this) ?: return
        if (Prefs.profileSyncDirty(this) || Prefs.activitySyncDirty(this)) {
            syncProfileAndActivityToServer()
        }
        if (groupPollInFlight) return
        groupPollInFlight = true
        Thread {
            try {
                // 멤버 상태·종류·색·표시 변경도 같은 주기로 따라간다.
                runCatching {
                    val groups = Auth.groups(this)
                    handler.post {
                        if (running) adoptServerGroups(groups, me.id)
                    }
                }
                val cursor = Prefs.groupEventCursor(this)
                val events = Auth.eventsSince(this, if (cursor < 0L) 0L else cursor)
                val maxId = events.maxOfOrNull { it.id }
                if (maxId != null) Prefs.setGroupEventCursor(this, maxId)
                // 첫 폴링(커서 없음)은 과거 이벤트를 재생하지 않고 커서만 맞춘다.
                if (cursor >= 0L && events.isNotEmpty()) {
                    handler.post {
                        if (running) events.forEach { handleGroupEvent(it, me.id) }
                    }
                }
            } catch (e: Exception) {
                // 오프라인이면 다음 주기에 다시 시도한다.
            } finally {
                groupPollInFlight = false
            }
        }.start()
    }

    /** 수신 이벤트를 해당 캐릭터에 표시한다. 가짜 답장은 만들지 않는다. */
    private fun handleGroupEvent(event: GroupEvent, myId: String) {
        if (event.fromId.isBlank() || event.fromId == myId) return
        val actor = actors.firstOrNull {
            it.name == GroupLogic.actorKey(event.fromId)
        }
        val senderName = actor?.let { displayNameFor(it.name) }
            ?: event.fromName.ifBlank { "친구" }
        val groupSuffix = event.groupName?.takeIf { it.isNotBlank() }
            ?.let { " ($it)" } ?: ""
        val ageMs = if (event.createdAtMs > 0L) {
            System.currentTimeMillis() - event.createdAtMs
        } else 0L
        val fresh = ageMs in 0..GROUP_EVENT_FRESH_MS
        when (event.type) {
            "chat" -> {
                val text = event.body?.takeIf { it.isNotBlank() } ?: return
                if (actor != null && fresh && actor.view.visibility == View.VISIBLE) {
                    wakeFriend(actor)
                    showBubble(actor, text, 4500)
                    playSound(SoundKind.RECEIVE)
                }
                record(senderName + groupSuffix, false, text, "reply")
            }
            "ball" -> {
                // 공에 맞아도 말풍선·채팅 문구는 남기지 않는다.
                if (actor != null && fresh && actor.view.visibility == View.VISIBLE) {
                    // 실제 상대가 던진 공만 날아온다. 되던지기 같은 가짜 반응은 없다.
                    throwBall(actor, isReturn = true, forceHit = true)
                }
            }
            "file" -> {
                val meta = event.attachment
                if (meta != null) {
                    if (actor != null && fresh &&
                        actor.view.visibility == View.VISIBLE
                    ) {
                        wakeFriend(actor)
                        showAttachmentBubble(actor, meta)
                        playSound(SoundKind.RECEIVE)
                    }
                    record(
                        senderName + groupSuffix, false,
                        meta.fileName, "file", meta,
                    )
                }
            }
            "grow" -> {
                if (actor != null && fresh && actor.view.visibility == View.VISIBLE) {
                    wakeFriend(actor)
                    growActor(actor)
                }
                record(
                    senderName + groupSuffix, false,
                    "${event.fromName.ifBlank { "친구" }} 님이 커졌다 작아지기를 보냈어요",
                    "action",
                )
            }
        }
    }

    /**
     * 지금 유효한 내 상태. 수동 모드면 저장값을, 자동 모드(기본)면
     * 화면 on/off와 마지막 상호작용으로 판정한 값을 쓴다.
     * 자세·이름표 점·상태 라벨은 전부 이 값을 기준으로 한다.
     */
    private fun effectivePresence(now: Long = System.currentTimeMillis()): String {
        refreshPrefsCache()
        return if (cachedPresenceModeValue == "manual") {
            cachedManualPresenceValue
        } else {
            PresenceJudge.judge(
                screenOn = screenOn,
                lastInteractionAt = lastInteractionAt,
                screenOffAt = screenOffAt,
                now = now,
                awayMinutes = cachedAwayMinutesValue,
            )
        }
    }

    /**
     * 오버레이 안에서의 상호작용(캐릭터/패널 터치, 채팅 전송, 설정 조작 등)을
     * 기록하고 자동 판정을 즉시 다시 반영한다. 수동 모드에서는 저장된 상태를
     * 바꾸지 않는다(수동으로 정한 상태는 그대로 유지된다).
     */
    private fun markInteraction() {
        val now = System.currentTimeMillis()
        lastInteractionAt = now
        lastPersistedInteractionAt = now
        Prefs.setLastInteractionAt(this, now)
        val before = appliedPresence
        // 상태가 그대로여도(활동중) 졸던 자세는 깨운다.
        applyPresence()
        if (effectivePresence() != before) presenceUiRefresh?.invoke()
    }

    /** 유효 상태가 마지막 반영과 달라졌을 때만 자세·점 색·설정 UI를 갱신한다. */
    private fun refreshPresenceIfChanged() {
        if (effectivePresence() == appliedPresence) return
        applyPresence()
        // 커졌다 작아지기 중이라 반영을 미뤘으면 appliedPresence가 그대로이므로
        // 다음 틱에서 다시 시도한다. UI는 반영 여부와 무관하게 현재값으로 맞춘다.
        presenceUiRefresh?.invoke()
    }

    /** 내 상태(활동중/자리비움/오프라인)를 자세·상태 점에 반영한다. */
    private fun applyPresence() {
        val me = me() ?: return
        if (me.growing) return
        val presence = effectivePresence()
        if (me.pinned) {
            // 고정 중에는 자세를 바꾸지 않고 이름표 점 색으로만 상태를 보여준다.
            me.view.statusColor = when (presence) {
                PresenceJudge.AWAY -> statusColorFor(Pose.DOZE)
                PresenceJudge.OFFLINE -> statusColorFor(Pose.SLEEP)
                else -> statusColorFor(Pose.IDLE)
            }
            me.view.invalidate()
            appliedPresence = presence
            return
        }
        when (presence) {
            PresenceJudge.AWAY -> {
                me.view.pose = Pose.DOZE
                me.view.statusColor = statusColorFor(Pose.DOZE)
                me.stateUntil = Long.MAX_VALUE / 2
            }
            PresenceJudge.OFFLINE -> {
                me.view.pose = Pose.SLEEP
                me.view.statusColor = statusColorFor(Pose.SLEEP)
                me.stateUntil = Long.MAX_VALUE / 2
            }
            else -> {
                if (me.view.pose == Pose.SLEEP || me.view.pose == Pose.DOZE) {
                    me.view.pose = Pose.WALK
                    me.view.statusColor = statusColorFor(Pose.WALK)
                }
                if (me.stateUntil > System.currentTimeMillis() + 300_000L) {
                    me.stateUntil = System.currentTimeMillis() + 45_000L
                }
            }
        }
        me.view.invalidate()
        appliedPresence = presence
    }

    /**
     * 내가 말하거나 상호작용했을 때. 자동 모드에서는 활동중으로 돌아오고,
     * 수동 모드에서는 정해 둔 상태를 그대로 둔다.
     */
    private fun wakeMe() {
        markInteraction()
        if (effectivePresence() != PresenceJudge.ONLINE) return
        val me = me() ?: return
        if (!me.pinned && (me.view.pose == Pose.SLEEP || me.view.pose == Pose.DOZE)) {
            me.view.pose = Pose.IDLE
            me.view.statusColor = statusColorFor(Pose.IDLE)
            me.stateUntil = System.currentTimeMillis() + 45_000L
            me.view.invalidate()
        }
    }

    private fun statusColorFor(pose: Pose): Int = when (pose) {
        Pose.WALK, Pose.IDLE, Pose.SIT -> 0xFF3FB950.toInt()
        Pose.DOZE -> 0xFFE3B341.toInt()
        Pose.SLEEP -> 0xFF6F675E.toInt()
    }

    /**
     * 하단 가장자리에서 띄우는 거리(px). 평소에는 내비게이션 바 위(dp 48),
     * 탭바 있는 MainActivity가 보일 때는 탭바 높이만큼 더 올려
     * 캐릭터 이름표가 탭바와 겹치지 않게 한다.
     */
    private fun bottomEdgeInsetPx(): Int =
        dp(48 + if (mainActivityVisible) MAIN_TAB_BAR_CLEARANCE_DP else 0)

    /** MainActivity가 보이거나 사라질 때 하단 띠를 즉시 다시 앉힌다. */
    private fun repositionForTabBar() {
        if (!running || cachedEdge() != Edge.BOTTOM) return
        actors.forEach { actor ->
            if (actor.settling && !actor.pinned && !actor.freeMode) {
                actor.settleY =
                    (screenH - actor.params.height - bottomEdgeInsetPx()).toFloat()
            }
            placeActor(actor)
            updateActorWindow(actor)
        }
        syncPacemaker()
    }

    /** 가장자리 설정에 맞춰 캐릭터 창 좌표를 계산한다. */
    private fun placeActor(actor: Actor) {
        // 고정·자유 이동·드래그·밀려나는 중에는 창 좌표를 그대로 둔다.
        if (actor.pinned || actor.freeMode || actor.dragging || actor.settling ||
            actor.growing
        ) return
        val w = actor.params.width
        val h = actor.params.height
        when (cachedEdge()) {
            Edge.BOTTOM -> {
                actor.fx = actor.pos.coerceIn(0f, maxOf(0, screenW - w).toFloat())
                actor.fy = (screenH - h - bottomEdgeInsetPx()).toFloat()
            }
            Edge.TOP -> {
                actor.fx = actor.pos.coerceIn(0f, maxOf(0, screenW - w).toFloat())
                actor.fy = dp(32).toFloat()
            }
            Edge.LEFT -> {
                actor.fx = 0f
                actor.fy = actor.pos.coerceIn(0f, maxOf(0, screenH - h).toFloat())
            }
            Edge.RIGHT -> {
                actor.fx = (screenW - w).toFloat()
                actor.fy = actor.pos.coerceIn(0f, maxOf(0, screenH - h).toFloat())
            }
        }
        syncParams(actor)
    }

    /** 실수 좌표(fx, fy)를 창 파라미터(정수)에 반영한다. */
    private fun syncParams(actor: Actor) {
        actor.params.x = actor.fx.roundToInt()
        actor.params.y = actor.fy.roundToInt()
    }

    /**
     * 본체 터치 창을 캐릭터 몸통 위치·크기에 맞춘다.
     * 말풍선·이름표 영역은 시각 창(터치 통과)에만 있어 아래 앱으로 넘어간다.
     * 걷는 중 매 tick 불리므로 2px 미만 이동이면 레이아웃 갱신을 건너뛴다.
     */
    private fun syncTouchWindow(actor: Actor, updateLayout: Boolean) {
        val touchView = actor.touchView ?: return
        val touchParams = actor.touchParams ?: return
        val bounds = actor.view.bodyBounds(if (actor.growing) 1.55f else 1f)
        val w = bounds.width().roundToInt().coerceAtLeast(1)
        val h = bounds.height().roundToInt().coerceAtLeast(1)
        val x = (actor.fx + bounds.left).roundToInt()
        val y = (actor.fy + bounds.top).roundToInt()
        val changed = touchParams.width != w || touchParams.height != h ||
            kotlin.math.abs(touchParams.x - x) >= 2 ||
            kotlin.math.abs(touchParams.y - y) >= 2
        if (!changed && updateLayout) return
        touchParams.width = w
        touchParams.height = h
        touchParams.x = x
        touchParams.y = y
        if (updateLayout && touchView.isAttachedToWindow) {
            runCatching { wm.updateViewLayout(touchView, touchParams) }
        }
    }

    /** 시각 창과 본체 터치 창을 함께 갱신한다. */
    private fun updateActorWindow(actor: Actor) {
        if (actor.view.isAttachedToWindow) {
            runCatching { wm.updateViewLayout(actor.view, actor.params) }
        }
        syncTouchWindow(actor, updateLayout = true)
    }

    /** 창이 화면 밖으로 나가지 않게 실수 좌표를 자른다. */
    private fun clampWindow(actor: Actor) {
        actor.fx = OverlayLogic.clampWindowPos(actor.fx, screenW, actor.params.width)
        actor.fy = OverlayLogic.clampWindowPos(actor.fy, screenH, actor.params.height)
        syncParams(actor)
    }

    /** Prefs 순서(앞이 맨 앞)대로 창을 다시 붙여 앞뒤를 바꾼다. */
    private fun attachActorsInOrder() {
        val order = Prefs.order(this)
        val sorted = actors.sortedBy { order.indexOf(it.name).let { i -> if (i < 0) 99 else i } }
        actors.forEach {
            runCatching { wm.removeView(it.view) }
            it.touchView?.let { v -> runCatching { wm.removeView(v) } }
        }
        pacemakerView?.let { runCatching { wm.removeView(it) } }
        pacemakerTapView?.let { runCatching { wm.removeView(it) } }
        // 요즘의 나는 친구보다 아래 레이어에 먼저 붙인다
        if (pacemakerAttached) {
            pacemakerView?.let { v ->
                pacemakerParams?.let { p -> runCatching { wm.addView(v, p) } }
            }
        }
        // 맨 뒤 캐릭터부터 붙여야 맨 앞 캐릭터가 가장 위에 온다
        sorted.asReversed().forEach { actor ->
            runCatching { wm.addView(actor.view, actor.params) }
            syncTouchWindow(actor, updateLayout = false)
            actor.touchView?.let { v ->
                actor.touchParams?.let { tp -> runCatching { wm.addView(v, tp) } }
            }
        }
        if (pacemakerAttached) {
            pacemakerTapView?.let { v ->
                pacemakerTapParams?.let { p -> runCatching { wm.addView(v, p) } }
            }
        }
        // 설정 아이콘·입력창·패널은 항상 캐릭터보다 위에
        gearView?.let { v -> gearParams?.let { p -> runCatching { wm.removeView(v); wm.addView(v, p) } } }
        if (inputShown) inputRow?.let { v ->
            inputParams?.let { p -> runCatching { wm.removeView(v); wm.addView(v, p) } }
        }
        settingsPanel?.let { v ->
            settingsParams?.let { p -> runCatching { wm.removeView(v); wm.addView(v, p) } }
        }
        ballView?.let { v ->
            ballParams?.let { p -> runCatching { wm.removeView(v); wm.addView(v, p) } }
        }
    }

    private fun refreshVisibility() {
        val hidden = Prefs.hiddenChars(this)
        // 표시 켠 그룹의 실제 멤버가 보이면 테스트용 상주 주민은 숨긴다.
        val residentsHidden = groupMembers.isNotEmpty()
        actors.forEach { actor ->
            val vis =
                if (hiddenByApp || actor.name in hidden ||
                    (residentsHidden && residentOf(actor) != null)
                ) View.GONE else View.VISIBLE
            actor.view.visibility = vis
            actor.touchView?.visibility = vis
        }
        gearView?.visibility =
            if (hiddenByApp || mainActivityVisible) View.GONE else View.VISIBLE
        syncPacemaker()
    }

    /**
     * 위치 버튼: 모든 고정을 풀고(저장값 포함) 자유 이동 앵커도 해제해
     * 전원이 선택한 가장자리의 간격 둔 자리로 걸어간다.
     * 현재 축 좌표 순으로 자리를 배정해 서로 교차하지 않는다.
     */
    private fun moveAllToEdge(edge: Edge) {
        cachedEdgeValue = edge
        prefsCacheAt = System.currentTimeMillis()
        Prefs.clearAllPins(this)
        val vertical = edge == Edge.LEFT || edge == Edge.RIGHT
        val sorted = actors.sortedBy { if (vertical) it.fy else it.fx }
        val n = sorted.size
        sorted.forEachIndexed { i, actor ->
            actor.pinned = false
            actor.view.pinned = false
            actor.freeMode = false
            actor.anchorX = 0f
            actor.anchorY = 0f
            actor.velX = 0f; actor.velY = 0f
            val fraction = OverlayLogic.edgeSlotFraction(i, n)
            val slot = maxEdgePos(actor, vertical) * fraction
            actor.pos = slot
            val (tx, ty) = edgeWindowPos(actor, slot, vertical)
            if (actor.view.visibility == View.VISIBLE) {
                startSettle(actor, tx, ty, Pose.WALK, walk = true)
            } else {
                // 숨은 캐릭터는 보이지 않으니 바로 그 자리에 둔다
                actor.settling = false
                actor.relocating = false
                actor.fx = tx; actor.fy = ty
                clampWindow(actor)
                actor.view.pose = Pose.WALK
                actor.view.statusColor = statusColorFor(Pose.WALK)
                actor.stateUntil = System.currentTimeMillis() + 40_000L
            }
            actor.view.invalidate()
        }
    }

    /** 크기·이름표·투명도·가장자리·캐릭터·프로필 설정을 살아 있는 창에 반영한다. */
    private fun applyAppearance() {
        refreshPrefsCache(force = true)
        val edge = cachedEdge()
        actors.forEach { actor ->
            val isMe = actor.name == "나"
            if (isMe) {
                actor.view.variant = Prefs.myVariant(this)
                actor.view.bodyColor = Prefs.myBodyColor(this)
                actor.view.customArt = Prefs.appliedCustom(this)?.art
                actor.view.nameEmoji = Prefs.statusEmoji(this)
            }
            if (isGuest(actor)) {
                Prefs.guestStay(this)?.card?.let { card ->
                    actor.view.variant = card.variant
                    actor.view.bodyColor = card.colorArgb
                }
            }
            groupDisplayOf(actor)?.let { display ->
                actor.view.variant = display.member.characterVariant
                actor.view.bodyColor = display.member.characterColor
                actor.view.customArt = display.member.customCharacter?.art
            }
            actor.view.displayName = displayNameFor(actor.name)
            actor.view.seasonTint = NowPackage.seasonTintArgb(
                java.time.LocalDate.now(zone()).monthValue,
            )
            actor.view.pixel = pixelFor(actor.name)
            actor.view.showNameplate = Prefs.nameplate(this)
            actor.view.flipVertical = edge == Edge.TOP
            actor.view.alpha = Prefs.opacity(this) / 100f
            actor.view.bubbleSizePct = Prefs.bubbleSizePct(this)
            actor.view.bubbleAlphaPct = Prefs.bubbleAlpha(this)
            if (!actor.growing) {
                actor.params.width = actor.view.contentWidth()
                actor.params.height = actor.view.contentHeight()
                // 크기가 커져 겹치게 돼도 다음 틱의 겹침 해소가 부드럽게 벌려 놓는다
                clampWindow(actor)
                placeActor(actor)
                updateActorWindow(actor)
            }
            actor.view.invalidate()
        }
        applyPresence()
        refreshCountChip()
        applyPacemakerAppearance()
    }

    /** 내 캐릭터 단일 탭: 기록/채팅 패널 토글. */
    private fun onActorTap(actor: Actor) {
        if (inputShown) hideInput() else showInput()
    }

    /**
     * 단일 탭 확정 대기: 더블탭 판정 창(260ms) 뒤에 실행한다.
     * 내 캐릭터는 패널 열기, 상대는 공 던지기다. 창 안에 두 번째
     * 눌림이 오면 대기 작업이 취소되고 더블탭 동작으로 바뀐다.
     */
    /**
     * 상대 탭: 말랑공과 함께 활동 알약을 보여준다. 실제 그룹 멤버는
     * 공유를 켠 경우에만 서버 활동("카카오톡 하는 중" 등)이 뜨고,
     * 꺼져 있으면 비공개로 표시된다. 상시 표시는 하지 않는다.
     */
    private fun tapFriend(actor: Actor) {
        // 세부 링크 말풍선이 떠 있는 동안 다시 누르면 링크를 연다.
        val pending = pendingActivityLinks.remove(actor.name)
        if (pending != null && System.currentTimeMillis() < pending.second) {
            runCatching {
                startActivity(
                    android.content.Intent(
                        android.content.Intent.ACTION_VIEW,
                        android.net.Uri.parse(pending.first),
                    ).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK),
                )
            }.onFailure { toastLong("링크를 열지 못했어요") }
            return
        }
        throwBall(actor, origin = InteractionOrigin.GESTURE)
        showFriendActivity(actor)
        // 다음 탭이 더 최신 활동을 보여주도록 목록도 새로 받는다.
        if (isGroupActor(actor)) fetchGroupsAsync()
    }

    private fun scheduleSingleTap(actor: Actor) {
        cancelPendingTap(actor)
        val task = Runnable {
            pendingTap.remove(actor.name)
            if (!running) return@Runnable
            when (OverlayLogic.tapAction(actor.name == "나", secondTap = false)) {
                OverlayLogic.TapAction.OPEN_PANEL -> onActorTap(actor)
                OverlayLogic.TapAction.THROW_BALL -> tapFriend(actor)
                OverlayLogic.TapAction.GROW_SELF -> growSelf()
            }
        }
        pendingTap[actor.name] = task
        handler.postDelayed(task, OverlayLogic.DOUBLE_TAP_WINDOW_MS)
    }

    /** 대기 중인 단일 탭을 취소한다. 취소할 게 있었으면 true. */
    private fun cancelPendingTap(friend: Actor): Boolean {
        val task = pendingTap.remove(friend.name) ?: return false
        handler.removeCallbacks(task)
        return true
    }

    private fun showBubble(actor: Actor, text: String, durationMs: Long) {
        // 글자 말풍선이 사진 말풍선을 덮으면 창 크기도 함께 되돌린다.
        if (actor.view.bubbleImage != null) {
            actor.view.bubbleImage = null
            actor.view.bubbleImageVideo = false
            resizeActorWindow(actor)
        }
        actor.view.bubble = text
        // 긴 문구는 말풍선이 여러 줄로 늘어나므로 창 높이도 함께 키운다
        // (안 그러면 윗줄이 창 위로 잘린다).
        resizeActorWindow(actor)
        actor.view.invalidate()
        val scaled = durationMs * Prefs.bubbleDurationPct(this) / 100L
        handler.postDelayed({
            if (actor.view.bubble == text) {
                actor.view.bubble = null
                resizeActorWindow(actor)
                actor.view.invalidate()
            }
        }, scaled)
    }

    /**
     * 사진·영상 첨부 말풍선: 먼저 글자로 알리고, 썸네일이 준비되면
     * 말풍선 자리에 이미지를 바로 띄운다. 불러오지 못하면 글자만 남는다.
     */
    private fun showAttachmentBubble(actor: Actor, meta: AttachmentMeta) {
        showBubble(
            actor,
            "${AttachmentLogic.labelFor(meta.mimeType)} · ${meta.fileName}",
            4500,
        )
        if (!AttachmentLogic.hasPreview(meta.mimeType)) return
        val requestedAt = System.currentTimeMillis()
        AttachmentThumbnails.load(
            this, meta, AttachmentPreviewLogic.BUBBLE_MAX_DIM_PX,
        ) { bitmap ->
            if (!running || bitmap == null) return@load
            // 너무 늦게 도착했거나 캐릭터가 사라졌으면 띄우지 않는다.
            if (System.currentTimeMillis() - requestedAt > 12_000L) return@load
            if (actor.view.visibility != View.VISIBLE) return@load
            actor.view.bubble = null
            actor.view.bubbleImage = bitmap
            actor.view.bubbleImageVideo = AttachmentLogic.isVideo(meta.mimeType)
            resizeActorWindow(actor)
            actor.view.invalidate()
            val scaled = 6000L * Prefs.bubbleDurationPct(this) / 100L
            handler.postDelayed({
                if (actor.view.bubbleImage === bitmap) {
                    actor.view.bubbleImage = null
                    actor.view.bubbleImageVideo = false
                    resizeActorWindow(actor)
                    actor.view.invalidate()
                }
            }, scaled)
        }
    }

    /**
     * 말풍선 이미지 유무에 맞춰 캐릭터 창 크기를 다시 맞춘다.
     * 가장자리 캐릭터는 발끝이 가장자리에 붙은 채 위로만 커지고,
     * 고정·자유 이동 중에는 발끝 위치를 유지하며 크기만 바꾼다.
     */
    private fun resizeActorWindow(actor: Actor) {
        if (actor.growing) return
        val oldW = actor.params.width
        val oldH = actor.params.height
        val newW = actor.view.contentWidth()
        val newH = actor.view.contentHeight()
        if (newW == oldW && newH == oldH) return
        actor.params.width = newW
        actor.params.height = newH
        if (actor.pinned || actor.freeMode || actor.dragging || actor.settling) {
            actor.fx -= (newW - oldW) / 2f
            // 말풍선이 몸통 위에 있으면(상단 가장자리 반대) 발끝을 고정한다.
            if (!actor.view.flipVertical) actor.fy -= (newH - oldH).toFloat()
            clampWindow(actor)
        } else {
            placeActor(actor)
        }
        updateActorWindow(actor)
    }


    // ---------- 캐릭터 드래그·고정 ----------

    /**
     * 탭 / 더블탭 / 드래그 / 롱프레스를 분리해 판정한다. 터치는 본체 창만 받는다.
     * - 내 캐릭터 단일 탭: 기록/채팅 패널 토글.
     * - 내 캐릭터 빠른 더블탭: 내가 커지고 표시 그룹에도 grow를 보낸다.
     * - 상대 탭: 말랑공 던지기. 더블탭이어도 상대가 커지지 않고 공 한 번만 던진다.
     * - 모든 캐릭터 길게 누르기(600ms): 내 화면에서만 고정/해제.
     *   드래그하다 멈춰 꾹 누르면 놓은 자리에 고정된다.
     *   이미 고정된 캐릭터를 끌면 고정된 채 자리만 옮겨진다.
     * 고정/해제 때 문구 말풍선은 띄우지 않는다(이름표의 작은 점만 표시).
     */
    private fun attachActorTouch(actor: Actor) {
        val isMe = actor.name == "나"
        if (actor.touchView == null) {
            actor.touchView = View(this)
            actor.touchParams = baseParams(1, 1, focusable = false)
        }
        syncTouchWindow(actor, updateLayout = false)
        var downRawX = 0f
        var downRawY = 0f
        var startX = 0
        var startY = 0
        var moved = false
        var longFired = false
        var pinOnDrop = false
        var stillX = 0f
        var stillY = 0f
        // 두 번째 눌림이 판정 창 안에 들어와 대기 단일 탭을 취소했는지
        var downCancelledPendingTap = false
        val longPress = Runnable {
            longFired = true
            downCancelledPendingTap = false
            // 길게 누르기는 모든 캐릭터의 내 화면 고정/해제다(버튼 없음).
            actor.touchView?.performHapticFeedback(
                android.view.HapticFeedbackConstants.LONG_PRESS,
            )
            if (moved) {
                // 드래그 중 멈춰서 꾹 눌렀다: 놓으면 그 자리에 고정(문구 없음)
                pinOnDrop = OverlayLogic.pinAfterLongPress(actor.pinned)
            } else {
                togglePin(actor)
            }
        }
        actor.touchView!!.setOnTouchListener { _, event ->
            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    markInteraction()
                    downRawX = event.rawX; downRawY = event.rawY
                    stillX = event.rawX; stillY = event.rawY
                    startX = actor.params.x; startY = actor.params.y
                    moved = false; longFired = false; pinOnDrop = false
                    // 판정 창 안의 두 번째 눌림이면 대기 단일 탭을 취소해 둔다.
                    // 이 눌림이 탭으로 끝나면 더블탭 동작(내 커지기/공 한 번),
                    // 드래그/롱프레스로 끝나면 아무것도 하지 않는다.
                    downCancelledPendingTap = cancelPendingTap(actor)
                    // 밀려나는 중 잡으면 그 이동은 취소하고 손가락을 따른다
                    actor.settling = false
                    actor.velX = 0f; actor.velY = 0f
                    handler.postDelayed(longPress, OverlayLogic.LONG_PRESS_MS)
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = event.rawX - downRawX
                    val dy = event.rawY - downRawY
                    if (!moved && OverlayLogic.isDrag(dx, dy, dp(8).toFloat())) {
                        moved = true
                        downCancelledPendingTap = false
                        actor.dragging = true
                        handler.removeCallbacks(longPress)
                        // 드래그를 시작하면 고정 상태여도 일단 따라온다
                        stillX = event.rawX; stillY = event.rawY
                        handler.postDelayed(longPress, OverlayLogic.LONG_PRESS_MS)
                    }
                    if (moved) {
                        actor.fx = startX + dx
                        actor.fy = startY + dy
                        clampWindow(actor)
                        updateActorWindow(actor)
                        // 계속 움직이는 동안은 롱프레스 타이머를 미룬다
                        if (abs(event.rawX - stillX) + abs(event.rawY - stillY) > dp(10)) {
                            stillX = event.rawX; stillY = event.rawY
                            handler.removeCallbacks(longPress)
                            if (!longFired) {
                                handler.postDelayed(longPress, OverlayLogic.LONG_PRESS_MS)
                            }
                        }
                    }
                    true
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    handler.removeCallbacks(longPress)
                    val wasDragging = moved
                    val cancelled = event.actionMasked == MotionEvent.ACTION_CANCEL
                    actor.dragging = false
                    when {
                        // pinOnDrop은 드래그 중 꾹 누르기로만 켜진다.
                        // 이미 고정된 캐릭터를 옮긴 경우도 새 자리에서 고정을 유지한다.
                        OverlayLogic.pinOnDrop(wasDragging, pinOnDrop, actor.pinned) ->
                            pinAt(actor, actor.params.x, actor.params.y)
                        wasDragging -> dropActor(actor)
                        cancelled || longFired -> Unit
                        downCancelledPendingTap -> when (
                            OverlayLogic.tapAction(isMe, secondTap = true)
                        ) {
                            OverlayLogic.TapAction.GROW_SELF -> growSelf()
                            OverlayLogic.TapAction.THROW_BALL -> tapFriend(actor)
                            OverlayLogic.TapAction.OPEN_PANEL -> onActorTap(actor)
                        }
                        else -> scheduleSingleTap(actor)
                    }
                    downCancelledPendingTap = false
                    true
                }
                else -> false
            }
        }
    }

    private fun togglePin(actor: Actor) {
        if (actor.pinned) {
            actor.pinned = false
            actor.view.pinned = false
            actor.settling = false
            Prefs.clearPin(this, actor.name)
            // 해제하면 가장자리 이동으로 돌아간다
            actor.freeMode = false
            val vertical = cachedEdge() == Edge.LEFT || cachedEdge() == Edge.RIGHT
            actor.pos = if (vertical) actor.fy else actor.fx
            actor.view.pose = Pose.WALK
            actor.view.statusColor = statusColorFor(Pose.WALK)
            actor.stateUntil = System.currentTimeMillis() + 40_000L
            placeActor(actor)
            updateActorWindow(actor)
        } else {
            pinAt(actor, actor.params.x, actor.params.y)
        }
        // 그룹 멤버는 고정/해제 뒤 서버 상태(자세)를 다시 맞춘다.
        if (isGroupActor(actor)) fetchGroupsAsync()
        actor.view.invalidate()
    }

    private fun pinAt(actor: Actor, x: Int, y: Int) {
        actor.pinned = true
        actor.freeMode = false
        actor.view.pinned = true
        actor.view.pose = Pose.IDLE
        actor.view.statusColor = statusColorFor(Pose.IDLE)
        actor.velX = 0f; actor.velY = 0f
        // 다른 캐릭터 위에 고정하려 하면 겹치지 않는 가장 가까운 자리로
        // 부드럽게 밀려난 뒤 그 자리에 고정된다. 저장도 최종 자리로 한다.
        val (tx, ty) = nearestClearWindowPos(actor, x.toFloat(), y.toFloat())
        Prefs.setPin(this, actor.name, tx.roundToInt(), ty.roundToInt())
        startSettle(actor, tx, ty, Pose.IDLE)
        updateActorWindow(actor)
        actor.view.invalidate()
    }

    /**
     * 드래그로 놓았을 때: 가장자리 근처면 가장자리로, 멀면 그 근처를 맴돈다.
     * 다른 캐릭터 위에 놓으면 겹치지 않는 가장 가까운 자리로 부드럽게 밀려난다.
     */
    private fun dropActor(actor: Actor) {
        val edge = cachedEdge()
        val near = dp(72)
        val nearEdge = when (edge) {
            Edge.BOTTOM -> actor.fy + actor.params.height >= screenH - near - bottomEdgeInsetPx()
            Edge.TOP -> actor.fy <= near + dp(32)
            Edge.LEFT -> actor.fx <= near
            Edge.RIGHT -> actor.fx + actor.params.width >= screenW - near
        }
        actor.velX = 0f; actor.velY = 0f
        if (nearEdge) {
            actor.freeMode = false
            val vertical = edge == Edge.LEFT || edge == Edge.RIGHT
            // 가장자리 축 위에서 겹치지 않는 가장 가까운 위치를 찾는다
            val desired = if (vertical) actor.fy else actor.fx
            val clearPos = nearestClearEdgePos(actor, desired, vertical)
            val (tx, ty) = edgeWindowPos(actor, clearPos, vertical)
            actor.pos = clearPos
            startSettle(actor, tx, ty, Pose.WALK)
        } else {
            actor.freeMode = true
            val (tx, ty) = nearestClearWindowPos(actor, actor.fx, actor.fy)
            actor.anchorX = tx
            actor.anchorY = ty
            actor.targetX = tx
            actor.targetY = ty
            actor.freePauseUntil = System.currentTimeMillis() + 1500
            startSettle(actor, tx, ty, Pose.IDLE)
        }
        updateActorWindow(actor)
        actor.view.invalidate()
    }

    /**
     * 가장자리에서 떨어진 곳에 놓인 캐릭터가 앵커 근처를 천천히 맴돈다.
     * 목표 방향에 분리(separation) 힘을 더하고 속도에 감쇠를 걸어,
     * 다른 캐릭터를 만나면 옆으로 비켜 돌아간다. 막혀서 오래 못 가면
     * 다른 목표를 고른다.
     */
    private fun stepFree(actor: Actor, now: Long) {
        val view = actor.view
        if (now < actor.freePauseUntil) {
            // 쉬는 동안은 장애물로 취급된다. 속도는 서서히 0으로.
            actor.velX *= 0.7f; actor.velY *= 0.7f
            if (view.pose == Pose.WALK) {
                view.pose = Pose.IDLE
                view.statusColor = statusColorFor(Pose.IDLE)
            }
            return
        }
        val dx = actor.targetX - actor.fx
        val dy = actor.targetY - actor.fy
        val dist = hypot(dx, dy)
        if (dist < 6f) {
            pickFreeTarget(actor)
            actor.freePauseUntil = now + Random.nextLong(1500, 4000)
            actor.freeBlockedSince = 0L
            return
        }
        view.pose = Pose.WALK
        view.statusColor = statusColorFor(Pose.WALK)
        if (tickCount % 6 == 0) view.walkFrame++

        val cruise = actor.speed * 0.8f
        var wantX = dx / dist * cruise
        var wantY = dy / dist * cruise
        val (sepX, sepY) = separationForce(actor, wantX, wantY)
        wantX += sepX
        wantY += sepY
        // 감쇠: 원하는 속도에 한 번에 붙지 않고 서서히 따라간다(떨림 방지)
        actor.velX = actor.velX * 0.62f + wantX * 0.38f
        actor.velY = actor.velY * 0.62f + wantY * 0.38f
        val maxSpeed = actor.speed * 1.7f
        val speedNow = hypot(actor.velX, actor.velY)
        if (speedNow > maxSpeed) {
            actor.velX *= maxSpeed / speedNow
            actor.velY *= maxSpeed / speedNow
        }
        actor.fx += actor.velX
        actor.fy += actor.velY
        val beforeX = actor.fx; val beforeY = actor.fy
        clampWindow(actor)
        if (actor.fx != beforeX) actor.velX = 0f
        if (actor.fy != beforeY) actor.velY = 0f
        if (abs(actor.velX) > 0.15f) view.facingLeft = actor.velX < 0
        updateActorWindow(actor)

        // 장애물에 막혀 거의 못 움직이면 잠시 쉬었다가 다른 곳으로 간다
        if (dist > dp(24) && hypot(actor.velX, actor.velY) < 0.3f) {
            if (actor.freeBlockedSince == 0L) {
                actor.freeBlockedSince = now
            } else if (now - actor.freeBlockedSince > 2500) {
                pickFreeTarget(actor)
                actor.freePauseUntil = now + 900
                actor.freeBlockedSince = 0L
            }
        } else {
            actor.freeBlockedSince = 0L
        }
    }

    /** 앵커 근처에서 다른 캐릭터와 겹치지 않는 다음 목표를 고른다. */
    private fun pickFreeTarget(actor: Actor) {
        val radius = dp(70).toFloat()
        var bestX = actor.anchorX
        var bestY = actor.anchorY
        var bestClearance = -1f
        for (attempt in 0 until 10) {
            val cx = (actor.anchorX + Random.nextFloat() * radius * 2 - radius)
                .coerceIn(0f, maxOf(0, screenW - actor.params.width).toFloat())
            val cy = (actor.anchorY + Random.nextFloat() * radius * 2 - radius * 0.6f)
                .coerceIn(0f, maxOf(0, screenH - actor.params.height).toFloat())
            val clearance = minClearance(actor, cx, cy)
            if (clearance > bestClearance) {
                bestClearance = clearance; bestX = cx; bestY = cy
            }
            if (clearance >= 1.2f) break
        }
        actor.targetX = bestX
        actor.targetY = bestY
    }

    // ---------- 캐릭터끼리 겹침 방지 ----------
    //
    // 몸통 중심 사이의 거리를 타원 기준으로 잰다. 가로 최소 간격은
    // 두 몸통 너비 평균 + 여유, 세로는 두 몸통 높이 평균 + 여유다.
    // 말풍선·이름표까지 완전히 안 겹치게 하려면 간격이 너무 벌어져서,
    // 몸통은 절대 겹치지 않게 하고 그 바깥에서는 분리 힘으로 여유를 둔다.
    //
    // 세 겹으로 막는다.
    // 1) 조향: 걷다가 앞이 막히면 방향을 바꾸거나(쿨다운 있음) 멈춰서
    //    비켜간다. 고정·자는·쉬는 캐릭터는 장애물로 취급한다.
    // 2) 분리 힘: 자유 이동에서는 감쇠된 반발력 + 옆으로 돌아가는 힘.
    // 3) 겹침 해소(projection): 매 프레임 남은 겹침을 직접 벌리되
    //    한 프레임 이동량에 상한을 둬서 떨림 없이 안정적으로 유지한다.
    // 숨겨진 캐릭터는 모든 판정에서 제외한다.

    private fun visibleActors(): List<Actor> =
        actors.filter { it.view.visibility == View.VISIBLE }

    /** 몸통 중심 좌표. 창 좌표를 주면 그 위치 기준, 안 주면 현재 위치 기준. */
    private fun bodyCenter(actor: Actor, wx: Float = actor.fx, wy: Float = actor.fy): Pair<Float, Float> =
        (wx + actor.view.bodyCenterX()) to (wy + actor.view.bodyCenterY())

    /** 두 몸통 중심이 최소한 떨어져야 하는 가로·세로 거리(px). */
    private fun minCenterDist(a: Actor, b: Actor): Pair<Float, Float> {
        val gap = dp(14).toFloat()
        return ((a.view.bodyWidth() + b.view.bodyWidth()) / 2f + gap) to
            ((a.view.bodyHeight() + b.view.bodyHeight()) / 2f + gap)
    }

    /** 타원 기준 정규화 거리. 1보다 작으면 몸통이 겹친 것이다. */
    private fun ellipseNorm(a: Actor, b: Actor, dx: Float, dy: Float, margin: Float = 0f): Float {
        val (minDx, minDy) = minCenterDist(a, b)
        return hypot(dx / (minDx + margin), dy / (minDy + margin))
    }

    /** 이 창 위치에 있을 때 다른 보이는 캐릭터들과의 최소 정규화 거리. */
    private fun minClearance(actor: Actor, wx: Float, wy: Float): Float {
        val (cx, cy) = bodyCenter(actor, wx, wy)
        var best = Float.MAX_VALUE
        for (other in visibleActors()) {
            if (other === actor) continue
            val (ox, oy) = bodyCenter(other)
            val norm = ellipseNorm(actor, other, ox - cx, oy - cy)
            if (norm < best) best = norm
        }
        return best
    }

    private fun isClearPos(actor: Actor, wx: Float, wy: Float, margin: Float = 2f): Boolean {
        val (cx, cy) = bodyCenter(actor, wx, wy)
        return visibleActors().all { other ->
            if (other === actor) true
            else {
                val (ox, oy) = bodyCenter(other)
                ellipseNorm(actor, other, ox - cx, oy - cy, margin) >= 1f
            }
        }
    }

    /**
     * 원하는 창 위치에서 가장 가까운, 누구와도 겹치지 않는 창 위치.
     * 동심원 링을 넓혀 가며 찾고, 그래도 없으면 화면 전체에서
     * 겹침이 가장 적은 자리를 고른다.
     */
    private fun nearestClearWindowPos(actor: Actor, wantX: Float, wantY: Float): Pair<Float, Float> {
        val maxX = maxOf(0, screenW - actor.params.width).toFloat()
        val maxY = maxOf(0, screenH - actor.params.height).toFloat()
        val startX = wantX.coerceIn(0f, maxX)
        val startY = wantY.coerceIn(0f, maxY)
        if (isClearPos(actor, startX, startY)) return startX to startY
        var radius = 6f
        val maxRadius = maxOf(screenW, screenH).toFloat()
        while (radius <= maxRadius) {
            val steps = minOf(72, maxOf(16, (radius / 3f).toInt()))
            for (i in 0 until steps) {
                val angle = (2.0 * Math.PI * i / steps).toFloat()
                val cx = (startX + cos(angle) * radius).coerceIn(0f, maxX)
                val cy = (startY + sin(angle) * radius).coerceIn(0f, maxY)
                if (isClearPos(actor, cx, cy)) return cx to cy
            }
            radius += 6f
        }
        // 화면이 꽉 찬 경우: 겹침 벌점이 가장 적고 가까운 자리
        var bestX = startX; var bestY = startY; var bestScore = Float.MAX_VALUE
        var gx = 0f
        while (gx <= maxX) {
            var gy = 0f
            while (gy <= maxY) {
                val clearance = minClearance(actor, gx, gy)
                val score = maxOf(0f, 1f - clearance) * 10000f +
                    hypot(gx - startX, gy - startY)
                if (score < bestScore) { bestScore = score; bestX = gx; bestY = gy }
                gy += dp(8)
            }
            gx += dp(8)
        }
        return bestX to bestY
    }

    /** 가장자리 축 위치(pos)에 있을 때의 창 좌표. placeActor와 같은 규칙. */
    private fun edgeWindowPos(actor: Actor, pos: Float, vertical: Boolean): Pair<Float, Float> {
        val w = actor.params.width
        val h = actor.params.height
        val clamped = pos.coerceIn(0f, maxEdgePos(actor, vertical))
        return when (cachedEdge()) {
            Edge.BOTTOM -> clamped to (screenH - h - bottomEdgeInsetPx()).toFloat()
            Edge.TOP -> clamped to dp(32).toFloat()
            Edge.LEFT -> 0f to clamped
            Edge.RIGHT -> (screenW - w).toFloat() to clamped
        }
    }

    private fun maxEdgePos(actor: Actor, vertical: Boolean): Float =
        if (vertical) maxOf(0, screenH - actor.params.height - dp(24)).toFloat()
        else maxOf(0, screenW - actor.params.width).toFloat()

    /** 세로/가로 축에서 필요한 최소 중심 간격. 축에 수직인 거리가 멀면 0. */
    private fun requiredAxisSep(a: Actor, b: Actor, perpDelta: Float, vertical: Boolean): Float {
        val (minDx, minDy) = minCenterDist(a, b)
        val axisMin = if (vertical) minDy else minDx
        val perpMin = if (vertical) minDx else minDy
        val ratio = abs(perpDelta) / perpMin
        if (ratio >= 1f) return 0f
        return axisMin * sqrt(1f - ratio * ratio)
    }

    /** 가장자리 축 위에서 겹치지 않는, 원하는 위치와 가장 가까운 pos. */
    private fun nearestClearEdgePos(actor: Actor, wantPos: Float, vertical: Boolean): Float {
        val maxPos = maxEdgePos(actor, vertical)
        val desired = wantPos.coerceIn(0f, maxPos)
        val (wx, wy) = edgeWindowPos(actor, 0f, vertical)
        val (myCx, myCy) = bodyCenter(actor, wx, wy)
        val myAxisOffset = if (vertical) myCy else myCx // pos=0일 때의 중심 축 좌표
        val myPerp = if (vertical) myCx else myCy
        // 다른 캐릭터마다 축 위에서 들어갈 수 없는 구간
        val blocked = mutableListOf<Pair<Float, Float>>()
        for (other in visibleActors()) {
            if (other === actor) continue
            val (ox, oy) = bodyCenter(other)
            val otherAxis = if (vertical) oy else ox
            val otherPerp = if (vertical) ox else oy
            val req = requiredAxisSep(actor, other, otherPerp - myPerp, vertical)
            if (req <= 0f) continue
            val centerPos = otherAxis - myAxisOffset
            blocked.add((centerPos - req) to (centerPos + req))
        }
        fun feasible(p: Float): Boolean =
            p in 0f..maxPos && blocked.none { p > it.first + 0.5f && p < it.second - 0.5f }
        if (feasible(desired)) return desired
        val candidates = mutableListOf<Float>()
        for ((start, end) in blocked) {
            candidates.add((start - 1f).coerceIn(0f, maxPos))
            candidates.add((end + 1f).coerceIn(0f, maxPos))
        }
        candidates.filter { feasible(it) }
            .minByOrNull { abs(it - desired) }
            ?.let { return it }
        // 축 전체가 막힌 경우: 겹침이 가장 적고 가까운 자리
        var best = desired; var bestScore = Float.MAX_VALUE
        var p = 0f
        while (p <= maxPos) {
            var penalty = 0f
            for ((start, end) in blocked) {
                if (p > start && p < end) penalty += minOf(p - start, end - p)
            }
            val score = penalty * 100f + abs(p - desired)
            if (score < bestScore) { bestScore = score; best = p }
            p += 4f
        }
        return best
    }

    /** 겹치지 않는 자리로 부드럽게 밀려나기 시작한다(가까우면 바로 도착). */
    private fun startSettle(
        actor: Actor, tx: Float, ty: Float, resumePose: Pose, walk: Boolean = false,
    ) {
        actor.settleX = tx
        actor.settleY = ty
        actor.settlePose = resumePose
        actor.relocating = walk
        actor.velX = 0f; actor.velY = 0f
        if (hypot(tx - actor.fx, ty - actor.fy) < 2f) {
            actor.fx = tx; actor.fy = ty
            clampWindow(actor)
            actor.settling = false
            finishSettle(actor)
            return
        }
        actor.settling = true
        actor.view.pose = if (walk) Pose.WALK else Pose.IDLE
        actor.view.statusColor = statusColorFor(actor.view.pose)
        if (abs(tx - actor.fx) > 4f) actor.view.facingLeft = tx < actor.fx
    }

    private fun stepSettle(actor: Actor, now: Long) {
        val dx = actor.settleX - actor.fx
        val dy = actor.settleY - actor.fy
        val dist = hypot(dx, dy)
        if (dist < 1.5f) {
            actor.fx = actor.settleX; actor.fy = actor.settleY
            clampWindow(actor)
            finishSettle(actor)
            return
        }
        // 거리에 비례해 느려지는 감쇠 이동 + 속도 상한: 부드럽게 미끄러져 멈춘다.
        // 가장자리로 걸어갈 때는 걷는 속도로 일정하게 간다(순간이동·과속 방지).
        val step = if (actor.relocating) {
            if (tickCount % 6 == 0) actor.view.walkFrame++
            minOf(dist, maxOf(dp(3).toFloat(), dist * 0.045f).coerceAtMost(dp(9).toFloat()))
        } else {
            minOf(dist, maxOf(3f, dist * 0.22f).coerceAtMost(dp(16).toFloat()))
        }
        actor.fx += dx / dist * step
        actor.fy += dy / dist * step
        clampWindow(actor)
        if (abs(dx) > 4f) actor.view.facingLeft = dx < 0
        updateActorWindow(actor)
        if (step >= dist - 0.01f) finishSettle(actor)
    }

    private fun finishSettle(actor: Actor) {
        actor.settling = false
        actor.relocating = false
        actor.velX = 0f; actor.velY = 0f
        val now = System.currentTimeMillis()
        when {
            actor.pinned -> Prefs.setPin(
                this, actor.name, actor.fx.roundToInt(), actor.fy.roundToInt(),
            )
            actor.freeMode -> {
                actor.anchorX = actor.fx
                actor.anchorY = actor.fy
                actor.targetX = actor.fx
                actor.targetY = actor.fy
                if (actor.settlePose == Pose.IDLE) actor.freePauseUntil = now + 1200
            }
            else -> {
                val vertical = cachedEdge() == Edge.LEFT || cachedEdge() == Edge.RIGHT
                actor.pos = if (vertical) actor.fy else actor.fx
                placeActor(actor)
            }
        }
        actor.view.pose = actor.settlePose
        actor.view.statusColor = statusColorFor(actor.settlePose)
        if (actor.settlePose == Pose.WALK) actor.stateUntil = now + 40_000L
        syncParams(actor)
        updateActorWindow(actor)
        actor.view.invalidate()
    }

    /** 지금 이 캐릭터가 움직이는 속도(px/tick) 추정. 분리 힘의 예측에 쓴다. */
    private fun actorVelocity(actor: Actor): Pair<Float, Float> {
        val vertical = cachedEdge() == Edge.LEFT || cachedEdge() == Edge.RIGHT
        return when {
            actor.pinned || actor.dragging -> 0f to 0f
            actor.settling -> {
                val dx = actor.settleX - actor.fx
                val dy = actor.settleY - actor.fy
                val dist = hypot(dx, dy)
                if (dist < 1f) 0f to 0f
                else {
                    val step = minOf(dist, maxOf(3f, dist * 0.22f).coerceAtMost(dp(16).toFloat()))
                    (dx / dist * step) to (dy / dist * step)
                }
            }
            actor.freeMode -> actor.velX to actor.velY
            actor.view.pose == Pose.WALK ->
                if (vertical) 0f to actor.dir * actor.speed
                else actor.dir * actor.speed to 0f
            else -> 0f to 0f
        }
    }

    /**
     * 자유 이동용 분리 힘. 최소 간격의 1.6배 안으로 들어오면 거리에 따라
     * 세지는 반발력을 주고, 정면으로 막혔으면 옆으로 돌아가는 힘도 더한다.
     * 돌아가는 방향은 모두 같은 회전 방향이라 마주쳐도 서로 엇갈린다.
     */
    private fun separationForce(actor: Actor, wantX: Float, wantY: Float): Pair<Float, Float> {
        val (myCx, myCy) = bodyCenter(actor)
        val (myVx, myVy) = actorVelocity(actor)
        var forceX = 0f
        var forceY = 0f
        for (other in visibleActors()) {
            if (other === actor) continue
            val (ox, oy) = bodyCenter(other)
            val (ovx, ovy) = actorVelocity(other)
            // 6틱 뒤 위치로 예측해 미리 비킨다
            var dx = (myCx - ox) + (myVx - ovx) * 6f
            var dy = (myCy - oy) + (myVy - ovy) * 6f
            val (minDx, minDy) = minCenterDist(actor, other)
            var norm = hypot(dx / minDx, dy / minDy)
            if (norm < 0.001f) {
                // 정확히 겹친 경우: 이름 해시로 결정적인 방향을 정한다
                val angle = (actor.name.hashCode() % 628) / 100f
                dx = cos(angle) * minDx * 0.1f
                dy = sin(angle) * minDy * 0.1f
                norm = 0.1f
            }
            val influence = 1.6f
            if (norm >= influence) continue
            val t = (influence - norm) / influence
            val magnitude = t * t * actor.speed * 5f
            // 타원 경계에서 가장 빨리 멀어지는 방향(기울기)
            var gx = dx / (minDx * minDx)
            var gy = dy / (minDy * minDy)
            val glen = hypot(gx, gy)
            if (glen < 1e-6f) continue
            gx /= glen; gy /= glen
            forceX += gx * magnitude
            forceY += gy * magnitude
            // 가려는 방향이 장애물 쪽이면 옆으로 돌아간다
            if (wantX * gx + wantY * gy < 0f) {
                forceX += -gy * magnitude * 0.85f
                forceY += gx * magnitude * 0.85f
            }
        }
        return forceX to forceY
    }

    private fun isEdgeWalker(actor: Actor): Boolean =
        !actor.pinned && !actor.freeMode && !actor.dragging && !actor.settling

    /**
     * 가장자리를 걷는 한 틱. 앞이 막히면 방향을 바꾸고(쿨다운 동안은
     * 제자리 대기), 뒤도 막혀 있으면 앉아서 기다린다. 같은 방향으로
     * 걷는 앞사람은 간격을 유지하며 따라간다.
     */
    private fun stepEdge(actor: Actor, now: Long, vertical: Boolean) {
        val view = actor.view
        view.facingLeft = !vertical && actor.dir < 0
        val maxPos = maxEdgePos(actor, vertical)
        // 너무 멀리서 방향을 바꾸면 좁은 화면에서 전원이 제자리에 묶인다
        val lookahead = dp(12).toFloat()
        val (myCx, myCy) = bodyCenter(actor)
        var allowed = actor.speed
        var blocked = false
        for (other in visibleActors()) {
            if (other === actor) continue
            val (ox, oy) = bodyCenter(other)
            val axisDelta = if (vertical) oy - myCy else ox - myCx
            val perpDelta = if (vertical) ox - myCx else oy - myCy
            val ahead = axisDelta * actor.dir
            if (ahead <= 0f) continue
            val req = requiredAxisSep(actor, other, perpDelta, vertical)
            if (req <= 0f) continue
            val gap = ahead - req
            if (gap > lookahead) continue
            if (isEdgeWalker(other) && other.view.pose == Pose.WALK && other.dir == actor.dir) {
                // 앞사람 따라가기: 간격이 좁을수록 앞사람 속도에 맞춘다(감쇠)
                allowed = minOf(allowed, maxOf(0f, other.speed + gap * 0.06f))
            } else {
                blocked = true
            }
        }
        if (blocked) {
            if (roomBehind(actor, vertical, maxPos) < dp(8)) {
                // 앞뒤가 다 막혔다: 왔다갔다하지 말고 졸면서 기다린다.
                // 자세 순환(졸기→자기→걷기)을 타므로 영원히 묶이지는 않는다.
                view.pose = Pose.DOZE
                view.statusColor = statusColorFor(Pose.DOZE)
                actor.stateUntil = now + 15_000
                return
            }
            if (now >= actor.turnCooldownUntil) {
                actor.dir = -actor.dir
                actor.turnCooldownUntil = now + 1400
                view.facingLeft = !vertical && actor.dir < 0
            }
            // 방향을 바꾼 틱(또는 쿨다운 중)에는 한 박자 멈춘다
            return
        }
        actor.pos += actor.dir * allowed
        if (actor.pos <= 0f) {
            actor.pos = 0f; actor.dir = abs(actor.dir)
            actor.turnCooldownUntil = now + 700
        }
        if (actor.pos >= maxPos) {
            actor.pos = maxPos; actor.dir = -abs(actor.dir)
            actor.turnCooldownUntil = now + 700
        }
        view.facingLeft = !vertical && actor.dir < 0
        if (tickCount % 6 == 0) view.walkFrame++
        placeActor(actor)
        updateActorWindow(actor)
    }

    /** 지금 방향의 뒤쪽에 얼마나 여유 공간이 있는지(px). */
    private fun roomBehind(actor: Actor, vertical: Boolean, maxPos: Float): Float {
        var room = if (actor.dir > 0) actor.pos else maxPos - actor.pos
        val (myCx, myCy) = bodyCenter(actor)
        for (other in visibleActors()) {
            if (other === actor) continue
            val (ox, oy) = bodyCenter(other)
            val axisDelta = if (vertical) oy - myCy else ox - myCx
            val perpDelta = if (vertical) ox - myCx else oy - myCy
            val behind = -axisDelta * actor.dir
            if (behind <= 0f) continue
            val req = requiredAxisSep(actor, other, perpDelta, vertical)
            if (req <= 0f) continue
            room = minOf(room, behind - req)
        }
        return room
    }

    /**
     * 겹침 해소 가중치. 고정·드래그·밀려나는 중은 안 움직이고,
     * 걷는 쪽이 쉬는 쪽(자는/쉬는/고정된 장애물)을 밀지 않는다.
     * 둘 다 쉬는 중이면(크기·가장자리 변경 등으로 겹친 경우) 나눠서 벌린다.
     * 드래그·밀려나는 캐릭터가 쉬는 캐릭터를 밀지도 않는다:
     * 겹침은 놓을 때 드래그한 쪽이 밀려나며 풀린다.
     */
    private fun pairWeights(a: Actor, b: Actor): Pair<Float, Float> {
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

    /**
     * 매 프레임 남은 겹침을 직접 벌린다(projection). 한 프레임에 한 명이
     * 움직일 수 있는 양에 상한을 두고 몇 번 반복해, 좁은 곳에 몰려도
     * 떨림 없이 간격이 안정적으로 유지된다.
     *
     * 이동량은 한 반복 안에서 모두 계산한 뒤 한꺼번에 적용한다(Jacobi).
     * 쌍마다 바로 적용하면 좁은 곳에서 한 쌍만 심하게 겹친 채 고정되는
     * 지점이 생기는데, 동시 적용이면 간격이 고르게 나뉜다.
     */
    private fun resolveOverlaps() {
        val visible = visibleActors()
        if (visible.size < 2) return
        val cap = dp(5).toFloat()
        val movedTotal = FloatArray(visible.size)
        val touched = BooleanArray(visible.size)
        repeat(4) {
            val deltaX = FloatArray(visible.size)
            val deltaY = FloatArray(visible.size)
            for (i in visible.indices) {
                for (j in i + 1 until visible.size) {
                    val a = visible[i]
                    val b = visible[j]
                    val (ax, ay) = bodyCenter(a)
                    val (bx, by) = bodyCenter(b)
                    val dx = bx - ax
                    val dy = by - ay
                    val norm = ellipseNorm(a, b, dx, dy)
                    if (norm >= 0.998f) continue
                    val (wa, wb) = pairWeights(a, b)
                    if (wa + wb <= 0f) continue
                    var corrX: Float
                    var corrY: Float
                    if (norm < 0.001f) {
                        // 정확히 겹침: 쌍마다 다른 결정적 방향으로 벌린다
                        val angle = (i * 2.4f + j * 1.7f)
                        val (minDx, minDy) = minCenterDist(a, b)
                        corrX = cos(angle) * minDx
                        corrY = sin(angle) * minDy
                    } else {
                        // 타원 경계까지의 부족분을 살짝 감쇠해 적용한다
                        val scale = (1f / norm - 1f) * 0.9f
                        corrX = dx * scale
                        corrY = dy * scale
                    }
                    deltaX[i] -= corrX * wa / (wa + wb)
                    deltaY[i] -= corrY * wa / (wa + wb)
                    deltaX[j] += corrX * wb / (wa + wb)
                    deltaY[j] += corrY * wb / (wa + wb)
                }
            }
            for (k in visible.indices) {
                if (applySeparation(visible[k], deltaX[k], deltaY[k], cap - movedTotal[k])) {
                    touched[k] = true
                }
                movedTotal[k] += hypot(deltaX[k], deltaY[k]).coerceAtMost(
                    maxOf(0f, cap - movedTotal[k]),
                )
            }
        }
        visible.forEachIndexed { index, actor ->
            if (touched[index]) updateActorWindow(actor)
        }
    }

    /**
     * 겹침 해소 이동을 적용한다. 가장자리 캐릭터는 축 방향으로만 움직인다.
     * @return 실제로 움직였으면 true
     */
    private fun applySeparation(actor: Actor, dx: Float, dy: Float, remainingCap: Float): Boolean {
        if (remainingCap <= 0f) return false
        val vertical = cachedEdge() == Edge.LEFT || cachedEdge() == Edge.RIGHT
        var mx = dx
        var my = dy
        if (isEdgeWalker(actor)) {
            if (vertical) mx = 0f else my = 0f
        }
        val len = hypot(mx, my)
        if (len < 0.01f) return false
        if (len > remainingCap) {
            mx *= remainingCap / len
            my *= remainingCap / len
        }
        if (isEdgeWalker(actor)) {
            actor.pos = (actor.pos + if (vertical) my else mx)
                .coerceIn(0f, maxEdgePos(actor, vertical))
            placeActor(actor)
        } else {
            actor.fx += mx
            actor.fy += my
            clampWindow(actor)
        }
        return true
    }

    /** 시작할 때 이미 겹쳐 있으면(예전 고정 위치 등) 즉시 벌려 놓는다. */
    private fun resolveInitialOverlaps() {
        for (actor in actors) {
            if (actor.view.visibility != View.VISIBLE) continue
            if (minClearance(actor, actor.fx, actor.fy) >= 0.998f) continue
            relocateInstant(actor)
        }
    }

    /** 겹치지 않는 가장 가까운 자리로 즉시 옮긴다(시작 시점용). */
    private fun relocateInstant(actor: Actor) {
        val vertical = cachedEdge() == Edge.LEFT || cachedEdge() == Edge.RIGHT
        if (actor.pinned || actor.freeMode) {
            val (tx, ty) = nearestClearWindowPos(actor, actor.fx, actor.fy)
            actor.fx = tx; actor.fy = ty
            clampWindow(actor)
            if (actor.pinned) {
                Prefs.setPin(this, actor.name, tx.roundToInt(), ty.roundToInt())
            }
            if (actor.freeMode) {
                actor.anchorX = tx; actor.anchorY = ty
                actor.targetX = tx; actor.targetY = ty
            }
        } else {
            actor.pos = nearestClearEdgePos(actor, actor.pos, vertical)
            placeActor(actor)
        }
        syncParams(actor)
    }

    /** 다시 보이게 했는데 다른 캐릭터와 겹쳐 있으면 빈자리로 밀려난다. */
    private fun relocateIfOverlapping(actor: Actor) {
        if (actor.view.visibility != View.VISIBLE || actor.dragging) return
        if (minClearance(actor, actor.fx, actor.fy) >= 0.998f) return
        val vertical = cachedEdge() == Edge.LEFT || cachedEdge() == Edge.RIGHT
        val resumePose = actor.view.pose
        if (actor.pinned || actor.freeMode) {
            val (tx, ty) = nearestClearWindowPos(actor, actor.fx, actor.fy)
            if (actor.pinned) {
                Prefs.setPin(this, actor.name, tx.roundToInt(), ty.roundToInt())
            }
            startSettle(actor, tx, ty, resumePose)
        } else {
            val clearPos = nearestClearEdgePos(actor, actor.pos, vertical)
            actor.pos = clearPos
            val (tx, ty) = edgeWindowPos(actor, clearPos, vertical)
            startSettle(actor, tx, ty, resumePose)
        }
    }

    // ---------- 드래그 ----------

    /**
     * 뷰를 드래그로 옮길 수 있게 한다. 거의 안 움직이고 떼면 탭으로 본다.
     * @return 탭 판정은 onTap, 이동이 끝나면 onMoved(x, y)
     */
    private fun makeDraggable(
        view: View,
        params: WindowManager.LayoutParams,
        onTap: (() -> Unit)? = null,
        windowView: View = view,
        onMoved: (Int, Int) -> Unit,
    ) {
        var downRawX = 0f
        var downRawY = 0f
        var startX = 0
        var startY = 0
        var dragging = false
        view.setOnTouchListener { v, event ->
            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    markInteraction()
                    downRawX = event.rawX
                    downRawY = event.rawY
                    startX = params.x
                    startY = params.y
                    dragging = false
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = event.rawX - downRawX
                    val dy = event.rawY - downRawY
                    if (!dragging && abs(dx) + abs(dy) > dp(8)) dragging = true
                    if (dragging) {
                        params.x = (startX + dx).toInt()
                            .coerceIn(-dp(24), screenW - dp(24))
                        params.y = (startY + dy).toInt()
                            .coerceIn(0, screenH - dp(24))
                        runCatching { wm.updateViewLayout(windowView, params) }
                    }
                    true
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    if (dragging) onMoved(params.x, params.y) else onTap?.invoke()
                    true
                }
                else -> false
            }
        }
    }

    // ---------- 대화 기록 · 효과음 · 상호작용 ----------

    /** 대화 기록에 한 줄 남기고, 기록 탭이 열려 있으면 바로 갱신한다. */
    private fun record(
        name: String,
        mine: Boolean,
        text: String,
        kind: String,
        attachment: AttachmentMeta? = null,
    ) {
        Prefs.addChat(
            this,
            ChatEntry(
                System.currentTimeMillis(), name, mine, text, kind, attachment,
            ),
        )
        if (settingsPanel != null && settingsTab == SettingsTab.RECORD) {
            rebuildSettingsContent()
        }
    }

    private enum class SoundKind { SEND, RECEIVE, THROW, HIT }

    /** 짧은 사인파 비프(WebAudio식). 권한이 필요 없고 볼륨 설정을 따른다. */
    private fun playSound(kind: SoundKind) {
        if (!Prefs.soundOn(this)) return
        val volume = Prefs.soundVolume(this)
        if (volume <= 0) return
        val notes: List<Pair<Double, Int>> = when (kind) {
            SoundKind.SEND -> listOf(880.0 to 90, 1318.0 to 110)
            SoundKind.RECEIVE -> listOf(659.0 to 90, 880.0 to 120)
            SoundKind.THROW -> listOf(494.0 to 80, 740.0 to 80, 988.0 to 100)
            SoundKind.HIT -> listOf(196.0 to 140)
        }
        var delay = 0L
        notes.forEach { (freq, durMs) ->
            handler.postDelayed({ beep(freq, durMs, volume) }, delay)
            delay += durMs * 3 / 4
        }
    }

    private fun beep(freq: Double, durMs: Int, volume: Int) {
        runCatching {
            val sampleRate = 44100
            val count = sampleRate * durMs / 1000
            val buffer = ShortArray(count)
            val gain = volume / 100.0 * 0.45
            for (i in 0 until count) {
                val t = i.toDouble() / sampleRate
                // 앞뒤를 부드럽게 감쇠해 클릭 소리를 없앤다
                val envelope = kotlin.math.sin(Math.PI * i / count)
                buffer[i] = (kotlin.math.sin(2 * Math.PI * freq * t) *
                    envelope * gain * Short.MAX_VALUE).toInt().toShort()
            }
            val track = android.media.AudioTrack.Builder()
                .setAudioAttributes(
                    android.media.AudioAttributes.Builder()
                        .setUsage(android.media.AudioAttributes.USAGE_MEDIA)
                        .setContentType(android.media.AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build(),
                )
                .setAudioFormat(
                    android.media.AudioFormat.Builder()
                        .setEncoding(android.media.AudioFormat.ENCODING_PCM_16BIT)
                        .setSampleRate(sampleRate)
                        .setChannelMask(android.media.AudioFormat.CHANNEL_OUT_MONO)
                        .build(),
                )
                .setBufferSizeInBytes(count * 2)
                .setTransferMode(android.media.AudioTrack.MODE_STATIC)
                .build()
            track.write(buffer, 0, count)
            track.play()
            handler.postDelayed({ runCatching { track.release() } }, durMs + 120L)
        }
    }

    private fun wakeFriend(actor: Actor) {
        if (actor.view.pose == Pose.SLEEP || actor.view.pose == Pose.DOZE) {
            actor.view.pose = Pose.IDLE
            actor.view.statusColor = statusColorFor(Pose.IDLE)
            actor.stateUntil = System.currentTimeMillis() + 40_000L
            actor.view.invalidate()
        }
    }

    /** 상호작용을 숨은 친밀감에 쌓는다. 수치는 어디에도 표시하지 않는다. */
    private fun noteInteractionWith(friend: Actor) {
        if (residentOf(friend) != null) Prefs.addIntimacy(this, friend.name)
    }

    /**
     * 점프하면 주민이 늦게 따라 하기. 한 번에 한 명만, 조용히 모드에서는
     * 하지 않는다. 빈도 상한은 고유행동 타이머와 공유한다.
     */
    private fun jumpFollow(after: Actor? = null) {
        if (cachedQuiet()) return
        val now = System.currentTimeMillis()
        if (now - lastSignatureAt < 45_000L) return
        val follower = actors.filter {
            it.name != "나" && !isGroupActor(it) && it !== after &&
                it.view.visibility == View.VISIBLE &&
                it.view.pose != Pose.SLEEP && !it.pinned && !it.dragging
        }.randomOrNull() ?: return
        lastSignatureAt = now
        handler.postDelayed({
            if (running && !cachedQuiet()) {
                follower.view.playAction(BodyAction.JUMP, 650)
            }
        }, Random.nextLong(350, 750))
    }

    /** 캐릭터를 잠깐 크게 키웠다가 되돌린다(창도 함께 키워 잘리지 않게). */
    private fun growActor(actor: Actor) {
        if (actor.growing || actor.view.visibility != View.VISIBLE) return
        actor.growing = true
        val scale = 1.55f
        val oldW = actor.params.width
        val oldH = actor.params.height
        val newW = (actor.view.contentWidth() * scale).toInt()
        val newH = (actor.view.contentHeight() * scale).toInt()
        actor.params.width = newW
        actor.params.height = newH
        actor.fx -= (newW - oldW) / 2f
        actor.fy -= (newH - oldH) / 2f
        clampWindow(actor)
        updateActorWindow(actor)
        val start = System.currentTimeMillis()
        val duration = 850L
        val step = object : Runnable {
            override fun run() {
                if (!running) return
                val t = (System.currentTimeMillis() - start).toFloat() / duration
                if (t >= 1f) {
                    actor.view.growScale = 1f
                    actor.growing = false
                    actor.params.width = actor.view.contentWidth()
                    actor.params.height = actor.view.contentHeight()
                    actor.fx += (newW - actor.params.width) / 2f
                    actor.fy += (newH - actor.params.height) / 2f
                    clampWindow(actor)
                    placeActor(actor)
                    updateActorWindow(actor)
                    actor.view.invalidate()
                    return
                }
                actor.view.growScale =
                    1f + (scale - 1f) * kotlin.math.sin(Math.PI * t).toFloat()
                actor.view.invalidate()
                handler.postDelayed(this, 40)
            }
        }
        handler.post(step)
    }

    /**
     * 말랑공 던지기: 포물선으로 날아가 맞으면 흔들림만 있다.
     * 맞았을 때 말풍선·채팅 문구는 남기지 않는다.
     */
    private fun throwBall(
        to: Actor, isReturn: Boolean = false,
        missReturn: Boolean = false, forceHit: Boolean = false,
        origin: InteractionOrigin = InteractionOrigin.GESTURE,
    ) {
        val me = me() ?: return
        val from = if (isReturn) to else me
        val target = if (isReturn) me else to
        // 실제 그룹 멤버에게 던지는 경우: 서버 전송 + 내 공 애니메이션만.
        // 상대 반응·되던지기 같은 가짜 반응은 만들지 않는다.
        val groupTarget = if (!isReturn) groupDisplayOf(to) else null
        if (ballFlying) return
        if (target.view.visibility != View.VISIBLE) return
        if (!isReturn) wakeMe()
        playSound(SoundKind.THROW)
        if (!isReturn && groupTarget != null) {
            groupTarget.groupIds.firstOrNull()?.let { groupId ->
                sendGroupEventAsync(groupId, "ball")
            }
        } else if (!isReturn) {
            Prefs.enqueueInteraction(
                this,
                InteractionEvent(
                    InteractionType.BALL, to.name,
                    System.currentTimeMillis(), origin,
                ),
            )
            noteInteractionWith(to)
        }
        val size = dp(26)
        val ball = BallView(this)
        val params = baseParams(size, size, focusable = false).apply {
            flags = flags or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
        }
        ballView = ball
        ballParams = params
        ballFlying = true
        val (startX, startY) = bodyCenter(from)
        params.x = (startX - size / 2f).toInt()
        params.y = (startY - size / 2f).toInt()
        runCatching { wm.addView(ball, params) }
        val (endX0, endY0) = bodyCenter(target)
        val dist = hypot(endX0 - startX, endY0 - startY)
        val duration = (620 + dist * 0.28f).toLong().coerceIn(620, 980)
        val arc = dist * 0.32f + dp(46)
        val start = System.currentTimeMillis()
        val step = object : Runnable {
            override fun run() {
                if (!running) return
                val t = ((System.currentTimeMillis() - start).toFloat() / duration)
                    .coerceIn(0f, 1f)
                // 목표가 움직여도 따라가서 맞힌다. 되던지기를 놓칠 때는
                // 내 옆 바닥에 떨어진다.
                val (rawEndX, rawEndY) = bodyCenter(target)
                val endX = if (missReturn) rawEndX + dp(64) else rawEndX
                val endY = if (missReturn) rawEndY + dp(28) else rawEndY
                val cx = startX + (endX - startX) * t
                val cy = startY + (endY - startY) * t -
                    kotlin.math.sin(Math.PI * t).toFloat() * arc
                params.x = (cx - size / 2f).toInt()
                params.y = (cy - size / 2f).toInt()
                runCatching { wm.updateViewLayout(ball, params) }
                if (t < 1f) {
                    handler.postDelayed(this, 16)
                    return
                }
                // 명중
                runCatching { wm.removeView(ball) }
                if (ballView === ball) {
                    ballView = null
                    ballParams = null
                }
                ballFlying = false
                playSound(SoundKind.HIT)
                // 공에 맞아도 말풍선·채팅 문구는 없다. 흔들림과 깨기만 한다.
                if (!missReturn && groupTarget == null) target.view.shake()
                if (target.name == "나" && !missReturn) wakeMe()
                if (target.name != "나" && groupTarget == null) wakeFriend(target)
                if (groupTarget != null) {
                    // 실제 친구의 반응은 서버 이벤트로만 온다. 여기서 만들지 않는다.
                    if (!isReturn) jumpFollow(after = to)
                    return
                }
                if (missReturn) {
                    // 놓친 공을 주워 와서 다시 건넨다(친밀감이 쌓일수록
                    // 먼저 주워 오는 쪽으로 기운다).
                    handler.postDelayed({
                        if (running && !cachedQuiet() &&
                            to.view.visibility == View.VISIBLE
                        ) {
                            throwBall(to, isReturn = true, forceHit = true)
                        }
                    }, 1100)
                } else if (!isReturn && !Prefs.quiet(this@OverlayService)) {
                    // 주민 상호작용: 받아서 되던지기(가끔 놓친다).
                    // 조용히 모드에서는 완전히 멈춘다.
                    val chance = if (isGuest(to)) 0.5f else
                        NowPackage.ballReturnChance(
                            Prefs.intimacyCount(this@OverlayService, to.name),
                        )
                    if (Random.nextFloat() < chance) {
                        val miss = Random.nextFloat() < 0.2f
                        handler.postDelayed({
                            if (running && to.view.visibility == View.VISIBLE) {
                                throwBall(to, isReturn = true, missReturn = miss)
                            }
                        }, 1300)
                    }
                }
                if (!isReturn) jumpFollow(after = to)
            }
        }
        handler.post(step)
    }

    /**
     * 눈 버튼 표시를 세부 보이기 상태와 맞춘다. 눈은 세부(곡명·영상
     * 제목)만 정한다 — 상위 활동 온오프는 설정 탭 토글 몫이다.
     */
    private fun refreshActivityEyeButton() {
        val detailShare = Prefs.shareActivityDetail(this)
        val btn = activityEyeButton
        if (btn != null) {
        btn.icon = if (detailShare) LineIcon.EYE else LineIcon.EYE_OFF
        btn.iconColor = if (detailShare) 0xFF6D5A7E.toInt() else 0xFF6F675E.toInt()
        btn.contentDescription =
            if (detailShare) "세부 활동 숨기기" else "세부 활동 보이기"
        btn.background = GradientDrawable().apply {
            shape = GradientDrawable.OVAL
            setColor(if (detailShare) 0xFFEAE4F2.toInt() else 0xFFEFE7DD.toInt())
        }
        btn.invalidate()
        }
        // 설정 탭이 열려 있으면 눈 스위치 표시도 함께 맞춘다.
        activityDetailSwitch?.let { switch ->
            if (switch.isChecked != detailShare) {
                switch.setOnCheckedChangeListener(null)
                switch.isChecked = detailShare
                switch.setOnCheckedChangeListener { _, v ->
                    setActivityDetailShare(v)
                }
            }
        }
    }

    /**
     * 눈 버튼: 세부 활동만 보이고/숨긴다. 상위 활동은 그대로라
     * 앱 이름은 계속 보인다. 입력창은 닫지 않는다.
     */
    private fun toggleActivityDetailFromInput() {
        val next = !Prefs.shareActivityDetail(this)
        setActivityDetailShare(next)
        Toast.makeText(
            this,
            if (next) {
                "세부 활동을 보이게 했어요"
            } else {
                "세부만 숨겼어요. 앱 이름은 그대로 보여요"
            },
            Toast.LENGTH_SHORT,
        ).show()
    }

    /**
     * 내 활동을 내 캐릭터 말풍선으로 보여준다. 상대가 보는 문구와
     * 같게: 상위는 기본 표시, 세부는 눈을 뜬 경우에만 붙는다.
     */
    private fun showMyActivity() {
        val me = me() ?: return
        // 지금 앱을 한 번 더 확인하고, 상대에게 보이는 값을 그대로 보여준다.
        pollForegroundApp(System.currentTimeMillis(), force = true)
        val parts = mutableListOf<String>()
        val emoji = Prefs.statusEmoji(this)
        val msg = Prefs.statusMsg(this)
        if (msg.isNotBlank()) parts.add("$emoji $msg")
        if (Prefs.shareActivity(this)) {
            val composed = AutoActivityLogic.composeActivity(
                desiredActivityText(),
                desiredActivityDetail(),
            )
            parts.add(
                composed ?: if (!hasUsageAccess()) {
                    "사용정보 접근을 켜면 지금 쓰는 앱이 보여요"
                } else {
                    "활동 공유 중"
                },
            )
            if (!Prefs.shareActivityDetail(this) &&
                Prefs.shareMusic(this) && Prefs.musicText(this).isNotBlank()
            ) {
                parts.add("세부는 눈을 감아 숨기는 중")
            }
        }
        val text = if (parts.isEmpty()) {
            "활동 공유 꺼짐 (프로필 탭에서 켤 수 있어요)"
        } else parts.joinToString(" · ")
        showBubble(me, text, 4000)
    }

    /** 이모지/스티커 보내기: 말풍선 + 기록 + 가끔 친구 반응. */
    private fun sendEmoji(emoji: String) {
        wakeMe()
        // 보내도 입력창은 닫지 않는다. X를 눌렀을 때만 닫힌다.
        val me = me() ?: return
        playSound(SoundKind.SEND)
        showBubble(me, emoji, 3500)
        record(displayNameFor("나"), true, emoji, "chat")
        sendChatToVisibleGroups(emoji)
        if (!Prefs.quiet(this)) {
            handler.postDelayed({
                if (!running) return@postDelayed
                val awake = actors.filter { it.name != "나" && !isGroupActor(it) &&
                    it.view.pose != Pose.SLEEP &&
                    it.view.visibility == View.VISIBLE }
                val friend = awake.randomOrNull() ?: return@postDelayed
                noteInteractionWith(friend)
                val reaction = listOf("😊", "❤️", "ㅋㅋㅋ", "좋아!").random()
                showBubble(friend, reaction, 3000)
                playSound(SoundKind.RECEIVE)
                record(displayNameFor(friend.name), false, reaction, "reply")
            }, 1200)
        }
    }

    /**
     * 활동 표시는 탭했을 때만 말풍선으로 보여준다(상시 표시 없음).
     * 실제 그룹 멤버는 공유를 켠 경우에만 서버 활동 문구를 보여준다.
     */
    private fun showFriendActivity(friend: Actor) {
        if (isGroupActor(friend)) {
            val display = groupDisplayOf(friend)
            val member = display?.member
            // 세부 링크는 눈을 뜬 멤버만. 링크가 있으면 말풍선을
            // 다시 눌러 상대가 보던/듣던 것으로 이동할 수 있다.
            val link = member?.let {
                AutoActivityLogic.memberActivityLink(
                    it.activityShare, it.activityDetailShare,
                    it.activityDetail, it.activityDetailUrl,
                )
            }
            if (link != null) {
                pendingActivityLinks[friend.name] =
                    link to (System.currentTimeMillis() + 3_500L)
            } else {
                pendingActivityLinks.remove(friend.name)
            }
            val text = ActivityLogic.bubbleText(
                share = member?.activityShare == true,
                // 상위는 기본 표시, 세부는 상대가 눈을 뜬 경우에만.
                activity = member?.let {
                    AutoActivityLogic.memberActivityText(
                        it.activityShare, it.activity,
                        it.activityDetailShare, it.activityDetail,
                    )
                },
                presenceLabel = GroupLogic.presenceLabel(
                    member?.presence ?: "offline",
                ),
                groupNames = display?.groupNames ?: emptyList(),
            )
            showBubble(
                friend,
                if (link != null) "$text · 🔗 다시 눌러서 열기" else text,
                3500,
            )
        } else if (friend.view.pose == Pose.SLEEP) {
            wakeFriend(friend)
            showBubble(friend, "…깼어", 2500)
        } else if (isGuest(friend)) {
            showBubble(
                friend,
                Prefs.guestStay(this)?.card?.line
                    ?.takeIf { it.isNotBlank() } ?: friend.activity,
                3000,
            )
        } else {
            val activity = residentOf(friend)?.let {
                NowPackage.routineActivity(it, currentBand())
            } ?: friend.activity
            showBubble(friend, activity, 3000)
        }
    }

    // ---------- 설정 아이콘 ----------

    private fun createGear() {
        val size = dp(44)
        val gear = LineIconView(this, LineIcon.SETTINGS, 0xFF33302B.toInt()).apply {
            contentDescription = "설정"
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_YES
            setPadding(dp(11), dp(11), dp(11), dp(11))
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(0xD9FFFFFF.toInt())
            }
            alpha = 0.9f
        }
        val params = baseParams(size, size, focusable = false).apply {
            val gx = Prefs.gearX(this@OverlayService)
            val gy = Prefs.gearY(this@OverlayService)
            x = if (gx >= 0) gx else screenW - size - dp(12)
            y = if (gy >= 0) gy else screenH - size - dp(140)
        }
        gearView = gear
        gearParams = params
        makeDraggable(gear, params, onTap = {
            if (settingsPanel != null) closeSettings() else openSettings()
        }) { x, y -> Prefs.setGearPos(this, x, y) }
        wm.addView(gear, params)
        refreshVisibility()
    }

    // ---------- 채팅 입력 (평소 숨김) ----------

    private fun buildInput() {
        val container = OutsideLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            minimumWidth = minOf(dp(340), screenW - dp(16))
            setPadding(dp(6), dp(4), dp(6), dp(10))
            background = GradientDrawable().apply {
                cornerRadius = dp(24).toFloat()
                setColor(0xF7FFFCF7.toInt())
                setStroke(dp(1), UiTheme.CARD_BORDER)
            }
            elevation = dp(8).toFloat()
            onOutside = { hideInput() }
            onAnyTouchDown = { markInteraction() }
        }
        // 패널 이동 손잡이: 채팅 접힘 여부와 관계없이 항상 보이고,
        // 끌면 패널 전체가 따라오며 위치가 저장된다.
        val panelHandle = LineIconView(this, LineIcon.GRIP, 0xFF6F675E.toInt()).apply {
            contentDescription = "패널 위치 옮기기"
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_YES
            setPadding(0, dp(2), 0, dp(2))
        }
        container.addView(
            panelHandle,
            LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                dp(22),
            ),
        )

        // 감연 미니 패널 행: 페이스 한 줄 · 간격 발자국 · [-1][+1]
        // 메신저 전용/가림 모드에서는 통째로 숨겨 기존 채팅 입력과 같아진다.
        val qBox = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(10), dp(8), dp(10), dp(8))
        }
        val qPace = TextView(this).apply {
            textSize = 15f
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            setTextColor(0xFF33302B.toInt())
        }
        qBox.addView(qPace)
        val qIntro = TextView(this).apply {
            textSize = 13f
            setTextColor(0xFF6F675E.toInt())
            visibility = View.GONE
        }
        qBox.addView(qIntro)
        val qFootRow = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
        }
        val qFoot = FootprintView(this)
        qFootRow.addView(
            qFoot,
            LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(30),
            ),
        )
        val qGap = TextView(this).apply {
            textSize = 13f
            setTextColor(0xFF6F675E.toInt())
        }
        qFootRow.addView(qGap)
        qBox.addView(qFootRow)
        val qBtnRow = ChipFlowLayout(this)
        val qMinus = Button(this).apply {
            text = "-1"
            textSize = 14f
            minWidth = 0
            minimumWidth = 0
            minHeight = dp(38)
            minimumHeight = dp(38)
            setPadding(dp(18), dp(3), dp(18), dp(3))
            isFocusable = false
            with(UiTheme) { paintAction() }
            setOnClickListener { onMinus(this) }
        }
        val qPlus = Button(this).apply {
            text = "+1"
            textSize = 15f
            minWidth = 0
            minimumWidth = 0
            minHeight = dp(38)
            minimumHeight = dp(38)
            setPadding(dp(18), dp(3), dp(18), dp(3))
            isFocusable = false
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            background = with(UiTheme) {
                roundBg(UiTheme.PRIMARY, UiTheme.PRIMARY_BORDER, 14)
            }
            elevation = dp(3).toFloat()
            setTextColor(UiTheme.ON_SELECTED)
            setOnClickListener { onPlus(this) }
        }
        qBtnRow.addView(qMinus)
        qBtnRow.addView(qPlus)
        qBox.addView(qBtnRow)
        container.addView(qBox)
        quitBox = qBox
        quitPaceText = qPace
        quitIntroText = qIntro
        quitFootprintRow = qFootRow
        quitFootprint = qFoot
        quitGapText = qGap
        quitPlusBtn = qPlus
        quitMinusBtn = qMinus

        // 채팅 접기(감연 모드만): 개수 행이 패널의 본체이고, 채팅은
        // 접힌 한 줄을 눌러 펼친다. 메신저 전용·가림에서는 기존처럼 펼침.
        val toggleRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(10), dp(2), dp(4), dp(6))
            visibility = View.GONE
        }
        val toggleLabel = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            isClickable = true
            isFocusable = true
            setOnClickListener { expandChat() }
            addView(
                LineIconView(this@OverlayService, LineIcon.CHAT, 0xFF6F675E.toInt()),
                LinearLayout.LayoutParams(dp(20), dp(20)).apply {
                    setMargins(0, 0, dp(8), 0)
                },
            )
            addView(TextView(this@OverlayService).apply {
                text = "한마디 남기기"
                textSize = 14f
                setTextColor(0xFF6F675E.toInt())
                setPadding(0, dp(6), 0, dp(6))
            })
            addView(
                LineIconView(
                    this@OverlayService, LineIcon.CHEVRON_DOWN, 0xFF6F675E.toInt(),
                ),
                LinearLayout.LayoutParams(dp(18), dp(18)).apply {
                    setMargins(dp(4), 0, 0, 0)
                },
            )
        }
        toggleRow.addView(
            toggleLabel,
            LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
        )
        toggleRow.addView(closeIconButton { hideInput() })
        container.addView(toggleRow)
        chatToggleRow = toggleRow
        val chatArea = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
        }
        chatBox = chatArea

        // 이모지/스티커 + 기록 열기 + 내 활동 보기 줄.
        // 한 줄 고정 행이면 좁은 패널·큰 글씨에서 마지막 아이콘이
        // 패널 밖으로 밀리므로 흐름 레이아웃으로 다음 줄로 넘긴다.
        val emojiRow = ChipFlowLayout(this).apply {
            gapPx = dp(4)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            )
        }
        fun chip(text: String, action: () -> Unit) {
            emojiRow.addView(
                TextView(this).apply {
                    this.text = text
                    textSize = 18f
                    gravity = Gravity.CENTER
                    minHeight = dp(36)
                    setPadding(dp(4), dp(3), dp(4), dp(3))
                    setOnClickListener { action() }
                },
                LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ),
            )
        }
        fun iconChip(icon: LineIcon, desc: String, action: () -> Unit): LineIconView {
            val view = LineIconView(this, icon, 0xFF6F675E.toInt()).apply {
                contentDescription = desc
                importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_YES
                isClickable = true
                isFocusable = true
                setPadding(dp(7), dp(7), dp(7), dp(7))
                setOnClickListener { action() }
            }
            emojiRow.addView(
                view,
                LinearLayout.LayoutParams(dp(36), dp(36)),
            )
            return view
        }
        iconChip(LineIcon.CLOCK, "대화 기록") {
            hideInput(); openSettings(SettingsTab.RECORD)
        }
        // 스티커 이모지는 그대로 둔다.
        listOf("😊", "❤️", "👍", "🎉", "🌿", "☕").forEach { emoji ->
            chip(emoji) { sendEmoji(emoji) }
        }
        activityEyeButton = iconChip(
            if (Prefs.shareActivityDetail(this)) LineIcon.EYE else LineIcon.EYE_OFF,
            "세부 활동 보이기/숨기기",
        ) { toggleActivityDetailFromInput() }
        refreshActivityEyeButton()
        chatArea.addView(emojiRow)

        // 첨부 메뉴: + 버튼을 누르면 입력칸 위에 사진/영상/파일 행이 먼저 뜬다.
        // 고른 뒤에야 모드에 맞는 선택창(사진·영상=Photo Picker/갤러리,
        // 파일=문서 선택창)이 열린다.
        val menu = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            visibility = View.GONE
            setPadding(dp(6), dp(4), dp(6), dp(6))
        }
        fun attachOption(
            icon: LineIcon,
            label: String,
            hint: String,
            mode: AttachmentPickerLogic.Mode,
            last: Boolean,
        ) {
            val option = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                isClickable = true
                isFocusable = true
                contentDescription = "$label 첨부"
                setPadding(dp(12), dp(8), dp(12), dp(8))
                with(UiTheme) {
                    asCard(UiTheme.UNSELECTED, radiusDp = 14, elevationDp = 1f)
                }
                setOnClickListener {
                    hideAttachMenu()
                    openFilePicker(mode)
                }
                addView(
                    LineIconView(this@OverlayService, icon, 0xFF6D5A7E.toInt()),
                    LinearLayout.LayoutParams(dp(22), dp(22)).apply {
                        setMargins(0, 0, dp(10), 0)
                    },
                )
                addView(TextView(this@OverlayService).apply {
                    text = label
                    textSize = 15f
                    setTextColor(0xFF33302B.toInt())
                })
                addView(TextView(this@OverlayService).apply {
                    text = hint
                    textSize = 12.5f
                    setTextColor(0xFF6F675E.toInt())
                    setPadding(dp(8), 0, 0, 0)
                })
            }
            menu.addView(
                option,
                LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply {
                    if (!last) setMargins(0, 0, 0, dp(8))
                },
            )
        }
        attachOption(
            LineIcon.IMAGE, "사진", "갤러리에서 선택",
            AttachmentPickerLogic.Mode.PHOTO, last = false,
        )
        attachOption(
            LineIcon.VIDEO, "영상", "2MB까지",
            AttachmentPickerLogic.Mode.VIDEO, last = false,
        )
        attachOption(
            LineIcon.FILE, "파일", "PDF · txt",
            AttachmentPickerLogic.Mode.FILE, last = true,
        )
        chatArea.addView(menu)
        attachMenu = menu

        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        val edit = EditText(this).apply {
            hint = "한마디…"
            setSingleLine(true)
            imeOptions = EditorInfo.IME_ACTION_SEND
            background = null
            textSize = 15f
            setPadding(dp(8), dp(6), dp(6), dp(6))
        }
        val attach = LineIconView(this, LineIcon.PLUS, 0xFF6F675E.toInt()).apply {
            contentDescription = "사진·영상·파일 첨부"
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_YES
            isClickable = true
            isFocusable = true
            setPadding(dp(8), dp(8), dp(8), dp(8))
            layoutParams = LinearLayout.LayoutParams(dp(36), dp(36)).apply {
                setMargins(0, dp(4), dp(4), dp(4))
            }
            setOnClickListener { toggleAttachMenu() }
        }
        val send = Button(this).apply {
            text = "보내기"
            textSize = 14f
            isAllCaps = false
            stateListAnimator = null
            minWidth = 0
            minimumWidth = 0
            minHeight = dp(36)
            minimumHeight = dp(36)
            setPadding(dp(14), dp(3), dp(14), dp(3))
            with(UiTheme) { paintAction(primary = true) }
            setOnClickListener { sendChat() }
        }
        val close = closeIconButton { hideInput() }
        // 키보드가 올라와 패널을 가리면 발자국 행부터 접는다.
        edit.setOnFocusChangeListener { _, hasFocus ->
            quitFootprintRow?.visibility = if (hasFocus) View.GONE else View.VISIBLE
        }
        // 키보드로 치는 것도 상호작용이다(소프트 키보드는 키 이벤트가 안 올 수 있다).
        edit.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
            override fun afterTextChanged(s: Editable?) {
                if (!s.isNullOrEmpty()) markInteraction()
            }
        })
        edit.setOnEditorActionListener { _, actionId, event ->
            if (actionId == EditorInfo.IME_ACTION_SEND ||
                (event?.keyCode == KeyEvent.KEYCODE_ENTER && event.action == KeyEvent.ACTION_DOWN)
            ) {
                sendChat(); true
            } else false
        }
        row.addView(attach)
        row.addView(edit, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        row.addView(send, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT, dp(36),
        ).apply { setMargins(dp(8), dp(4), 0, dp(4)) })
        // X 닫기: 보내기 옆에 항상 또렷하게 보인다.
        close.background = GradientDrawable().apply {
            shape = GradientDrawable.OVAL
            setColor(UiTheme.UNSELECTED)
            setStroke(dp(1), UiTheme.UNSELECTED_BORDER)
        }
        close.elevation = dp(1).toFloat()
        close.layoutParams = LinearLayout.LayoutParams(dp(36), dp(36)).apply {
            setMargins(dp(8), dp(4), 0, dp(4))
        }
        row.addView(close)
        chatArea.addView(row)
        container.addView(chatArea)
        with(UiTheme) { container.allowShadowOverflow() }
        val params = baseParams(
            minOf(dp(340), screenW - dp(16)),
            WindowManager.LayoutParams.WRAP_CONTENT,
            focusable = true,
        ).apply {
            flags = flags or WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH
            softInputMode = WindowManager.LayoutParams.SOFT_INPUT_ADJUST_PAN or
                WindowManager.LayoutParams.SOFT_INPUT_STATE_VISIBLE
        }
        // 손잡이를 잡고 끌면 패널 전체가 따라오고 위치가 저장된다
        makeDraggable(panelHandle, params, windowView = container) { x, y ->
            Prefs.setInputPos(this, x, y)
        }
        editText = edit
        inputRow = container
        inputParams = params
    }

    /** + 버튼: 패널 안 첨부 메뉴(사진/파일)를 열고 닫는다. */
    private fun toggleAttachMenu() {
        val menu = attachMenu ?: return
        if (menu.visibility == View.VISIBLE) {
            menu.visibility = View.GONE
            return
        }
        menu.visibility = View.VISIBLE
        // 메뉴만큼 패널이 커져 화면 아래로 넘치면 위로 당긴다(저장 위치는 그대로).
        inputRow?.post {
            val row = inputRow ?: return@post
            val p = inputParams ?: return@post
            val maxY = maxOf(0, screenH - row.height - dp(8))
            if (inputShown && p.y > maxY) {
                p.y = maxY
                runCatching { wm.updateViewLayout(row, p) }
            }
        }
    }

    private fun hideAttachMenu() {
        attachMenu?.visibility = View.GONE
    }

    /**
     * 첨부: 사진/영상/PDF/txt, 2MB까지. 표시 중인 그룹 전부에 보낸다.
     * 로그인·표시 그룹이 없으면 선택창을 열기 전에 안내한다.
     * 고른 모드를 선택 액티비티에 건네 사진/파일 선택창을 나눈다.
     */
    private fun openFilePicker(mode: AttachmentPickerLogic.Mode) {
        val noun = when (mode) {
            AttachmentPickerLogic.Mode.PHOTO -> "사진"
            AttachmentPickerLogic.Mode.VIDEO -> "영상"
            AttachmentPickerLogic.Mode.FILE -> "파일"
        }
        if (Auth.loadUser(this) == null) {
            toastLong("로그인해야 ${noun}을 보낼 수 있어요")
            me()?.let { showBubble(it, "로그인해야 ${noun}을 보낼 수 있어요", 3000) }
            return
        }
        if (visibleGroupIds.isEmpty()) {
            toastLong("표시 중인 그룹이 없어요. 그룹을 표시한 뒤 ${noun}을 보내 주세요")
            me()?.let {
                showBubble(it, "표시 중인 그룹이 없어 ${noun}을 보내지 못했어요", 3500)
            }
            return
        }
        hideInput()
        runCatching {
            startActivity(
                Intent(this, FilePickerActivity::class.java)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    .putExtra(
                        FilePickerActivity.EXTRA_MODE,
                        AttachmentPickerLogic.extraValue(mode),
                    ),
            )
        }.onFailure {
            toastLong("${noun} 선택창을 열지 못했어요")
        }
    }

    /** 접힌 채팅 한 줄을 펼쳐 입력칸에 포커스를 준다(감연 모드 패널). */
    private fun expandChat() {
        chatExpanded = true
        applyChatCollapse()
        editText?.let { edit ->
            edit.requestFocus()
            val imm = getSystemService(InputMethodManager::class.java)
            imm.showSoftInput(edit, InputMethodManager.SHOW_IMPLICIT)
        }
        // 패널이 커져 화면 아래로 넘치거나 하단 캐릭터 띠와 겹치면 위로 당긴다.
        inputRow?.post {
            val row = inputRow ?: return@post
            val p = inputParams ?: return@post
            val maxY = maxOf(0, screenH - row.height - dp(8))
            var changed = false
            if (p.y > maxY) { p.y = maxY; changed = true }
            val bandTop = actors
                .filter { it.view.visibility == View.VISIBLE }
                .minOfOrNull { it.params.y }
            if (bandTop != null && bandTop > screenH / 2 &&
                p.y + row.height > bandTop - dp(8)
            ) {
                val lifted = maxOf(0, bandTop - dp(8) - row.height)
                if (lifted != p.y) { p.y = lifted; changed = true }
            }
            if (changed && inputShown) runCatching { wm.updateViewLayout(row, p) }
        }
    }

    /** 채팅 입력칸은 패널을 열자마자 바로 보인다(접힌 한 줄 없음). */
    private fun applyChatCollapse() {
        chatExpanded = true
        chatToggleRow?.visibility = View.GONE
        chatBox?.visibility = View.VISIBLE
    }

    private fun showInput() {
        if (inputRow == null) buildInput()
        // 패널을 새로 열 때마다 채팅 입력칸이 바로 보이게 시작한다.
        chatExpanded = true
        val row = inputRow ?: return
        val params = inputParams ?: return
        val savedX = Prefs.inputX(this)
        val savedY = Prefs.inputY(this)
        if (savedX >= 0 && savedY >= 0) {
            params.x = savedX.coerceIn(0, screenW - dp(80))
            params.y = savedY.coerceIn(0, screenH - dp(60))
        } else {
            // 처음에는 내 캐릭터 근처에 띄운다
            val me = actors.firstOrNull { it.name == "나" }
            params.x = ((me?.params?.x ?: screenW / 2) - dp(60)).coerceIn(0, screenW - dp(280))
            params.y = ((me?.params?.y ?: screenH / 2) - dp(70)).coerceIn(0, screenH - dp(80))
        }
        refreshQuitPanel()
        refreshActivityEyeButton()
        if (!inputShown) {
            runCatching { wm.addView(row, params) }
            inputShown = true
        }
        // 패널이 커져 화면 아래로 넘치면 위로 당긴다(저장 위치는 그대로).
        // 하단 캐릭터 띠와 겹치면 패널 아래쪽을 캐릭터 위로 올린다 —
        // 입력창/보내기 버튼이 캐릭터와 이름표를 가리던 문제 수정.
        row.post {
            val p = inputParams ?: return@post
            val maxY = maxOf(0, screenH - row.height - dp(8))
            val maxX = maxOf(0, screenW - row.width - dp(8))
            var changed = false
            if (p.y > maxY) { p.y = maxY; changed = true }
            if (p.x > maxX) { p.x = maxX; changed = true }
            val hasSavedPos = Prefs.inputX(this) >= 0 && Prefs.inputY(this) >= 0
            val bandTop = actors
                .filter { it.view.visibility == View.VISIBLE }
                .minOfOrNull { it.params.y }
            if (!hasSavedPos && bandTop != null && bandTop > screenH / 2 &&
                p.y + row.height > bandTop - dp(8)
            ) {
                val lifted = maxOf(0, bandTop - dp(8) - row.height)
                if (lifted != p.y) { p.y = lifted; changed = true }
            }
            if (changed && inputShown) runCatching { wm.updateViewLayout(row, p) }
        }
        if (quitPanelVisible()) {
            // 감연 모드: 키보드를 자동으로 올리지 않는다. 탭 -> +1 두 번으로 끝나야 하고,
            // 채팅은 입력칸을 눌렀을 때 키보드와 함께 발자국 행이 접힌다.
            editText?.clearFocus()
            quitFootprintRow?.visibility = View.VISIBLE
        } else {
            editText?.let { edit ->
                edit.requestFocus()
                val imm = getSystemService(InputMethodManager::class.java)
                imm.showSoftInput(edit, InputMethodManager.SHOW_IMPLICIT)
            }
        }
    }

    private fun hideInput() {
        hideAttachMenu()
        val row = inputRow ?: return
        editText?.let { edit ->
            val imm = getSystemService(InputMethodManager::class.java)
            imm.hideSoftInputFromWindow(edit.windowToken, 0)
            edit.clearFocus()
        }
        if (inputShown) {
            runCatching { wm.removeView(row) }
            inputShown = false
        }
    }

    private fun sendChat() {
        val edit = editText ?: return
        val text = edit.text.toString().trim()
        if (text.isEmpty()) return
        edit.text.clear()
        // 보내도 입력창은 닫지 않는다. X를 눌렀을 때만 닫힌다.
        edit.requestFocus()
        val me = me() ?: return
        wakeMe()
        playSound(SoundKind.SEND)
        showBubble(me, text, 4500)
        record(displayNameFor("나"), true, text, "chat")
        // 표시 중인 그룹 전부로 보낸다. 실제 답장은 이벤트 폴링으로만 온다.
        sendChatToVisibleGroups(text)
        if (!Prefs.quiet(this)) {
            handler.postDelayed({
                if (!running) return@postDelayed
                val awake = actors.filter { it.name != "나" && !isGroupActor(it) &&
                    it.view.pose != Pose.SLEEP &&
                    it.view.visibility == View.VISIBLE }
                val friend = awake.randomOrNull() ?: return@postDelayed
                wakeFriend(friend)
                noteInteractionWith(friend)
                // 채팅은 대화가 아니라 짧은 반응이다. 주민 성격별 한 줄,
                // 손님은 카드 한마디로 답한다(실시간인 척하지 않는다).
                val reply = when {
                    isGuest(friend) ->
                        Prefs.guestStay(this@OverlayService)?.card?.line
                            ?.takeIf { it.isNotBlank() } ?: "응, 여기 있어"
                    else -> residentOf(friend)?.replies?.random() ?: "응, 여기 있어"
                }
                showBubble(friend, reply, 4000)
                playSound(SoundKind.RECEIVE)
                record(displayNameFor(friend.name), false, reply, "reply")
            }, 1400)
        }
    }

    // ---------- 설정 패널 ----------

    private fun label(text: String, size: Float = 14f, bold: Boolean = false) = TextView(this).apply {
        this.text = text
        textSize = size
        setTextColor(0xFF33302B.toInt())
        if (bold) setTypeface(typeface, android.graphics.Typeface.BOLD)
        setPadding(0, dp(8), 0, dp(4))
    }

    /** 탭 제목. 앱 화면 페이지 제목(22sp)과 같은 크기다. */
    private fun tabHeading(text: String) = TextView(this).apply {
        this.text = text
        textSize = 22f
        tag = TAG_HEADING
        setTypeface(typeface, android.graphics.Typeface.BOLD)
        setTextColor(0xFF33302B.toInt())
        setPadding(0, dp(4), 0, dp(12))
    }

    /**
     * 설정 패널 표시 텍스트 전수 줄바꿈: 제목·설명·버튼·행 라벨·이름이
     * …로 잘리거나 요소 밖으로 나가지 않게 한다. 버튼 박스는 글씨
     * 내용+좌우 패딩 14dp 너비, 높이 36dp로 줄이고, 세로로 쌓인
     * 요소끼리 붙지 않게 위아래 마진을 최소 4dp씩 확보한다(간격 8dp).
     * 입력칸(EditText)은 한 줄 입력을 유지하되 행에서 눌리지 않게
     * 최소 너비만 푼다. 이름표·활동 알약 등 설정 밖 오버레이
     * 요소에는 적용하지 않는다.
     */
    private fun wrapSettingsText(view: View) {
        // 그림자는 중간 컨테이너에서 끊기지 않게 풀고, 스크롤
        // 뷰포트만 경계로 유지해 헤더·탭바·패널 밖 탈출을 막는다.
        with(UiTheme) { view.fixShadowClip() }
        // 쌓인 박스 요소 사이 간격 확보(흐름 레이아웃 안은 자체 간격).
        if ((view is Button || view is Switch || view is EditText) &&
            view.parent !is ChipFlowLayout
        ) {
            (view.layoutParams as? LinearLayout.LayoutParams)?.let { lp ->
                lp.topMargin = maxOf(lp.topMargin, dp(5))
                lp.bottomMargin = maxOf(lp.bottomMargin, dp(5))
            }
        }
        when (view) {
            is EditText -> view.minWidth = 0
            is Switch -> {
                view.setSingleLine(false)
                view.ellipsize = null
                view.breakStrategy = Layout.BREAK_STRATEGY_SIMPLE
                view.minHeight = dp(40)
                view.minimumHeight = dp(40)
                if (view.textSize > 13.5f * resources.displayMetrics.scaledDensity) view.textSize = 13.5f
                // 스위치 행 자체는 내용 너비만 차지하게 둔다.
                view.setPadding(view.paddingLeft, minOf(view.paddingTop, dp(2)), view.paddingRight, minOf(view.paddingBottom, dp(2)))
            }
            is Button -> {
                view.setSingleLine(false)
                view.ellipsize = null
                view.breakStrategy = Layout.BREAK_STRATEGY_SIMPLE
                view.isAllCaps = false
                view.stateListAnimator = null
                // 그림자(elevation)는 선택/위계 표시라 여기서 지우지 않는다.
                // 기본 Material 버튼의 거대한 최소 너비(88dp)·회색 알약
                // 배경이 패널 요소를 부풀리던 문제: 최소 크기를 풀고
                // 자체 배경이 없는 버튼은 옅은 크림 알약으로 바꾼다.
                if (view.text.isNotEmpty()) {
                    view.minWidth = 0
                    view.minimumWidth = 0
                } else {
                    view.minimumWidth = dp(36)
                }
                view.minimumHeight = dp(36)
                view.minHeight = dp(36)
                if (view.background !is GradientDrawable) {
                    val danger = view.currentTextColor == UiTheme.DANGER_TEXT
                    view.background = with(UiTheme) {
                        if (danger) {
                            pillBg(UiTheme.DANGER_BG, UiTheme.DANGER_BORDER)
                        } else {
                            pillBg(UiTheme.SECONDARY, UiTheme.SECONDARY_BORDER)
                        }
                    }
                    view.elevation = dp(2).toFloat()
                    if (!danger) {
                        view.setTextColor(UiTheme.ACCENT)
                    }
                }
                if (view.textSize > 13.5f * resources.displayMetrics.scaledDensity) {
                    view.textSize = 13.5f
                }
                view.includeFontPadding = false
                // 너비 = 글씨 + 좌우 패딩 14dp. 아이콘이 붙은 버튼도
                // 같은 패딩이라 박스가 글씨보다 훨씬 커지지 않는다.
                // 왼쪽 정렬 행 헤더(고급 설정 접기)는 패딩을 키우지 않는다.
                val sidePad = if (
                    view.gravity and Gravity.HORIZONTAL_GRAVITY_MASK ==
                    Gravity.START || view.gravity and
                    Gravity.HORIZONTAL_GRAVITY_MASK == Gravity.LEFT
                ) {
                    minOf(view.paddingLeft, dp(8))
                } else {
                    dp(14)
                }
                view.setPadding(
                    sidePad,
                    minOf(view.paddingTop, dp(3)),
                    sidePad,
                    minOf(view.paddingBottom, dp(3)),
                )
            }
            is TextView -> {
                view.setSingleLine(false)
                view.ellipsize = null
                view.breakStrategy = Layout.BREAK_STRATEGY_SIMPLE
                // 탭 제목·홈 헤드라인은 앱 화면과 같은 크기를 유지한다.
                if (view.tag != TAG_HEADING &&
                    view.textSize > 14f * resources.displayMetrics.scaledDensity
                ) {
                    view.textSize = 14f
                }
            }
        }
        if (view is android.view.ViewGroup) {
            for (i in 0 until view.childCount) wrapSettingsText(view.getChildAt(i))
        }
    }

    // ---------- 설정 패널 인라인 그룹 관리 ----------
    // 그룹 카드에서 앱(MainActivity)으로 튕기지 않는다. 만들기·가입·목록·
    // 표시 토글·삭제(나가기)·코드 재발급을 패널 안에서 끝내고, 변경은
    // 캐시 기반 낙관적 업데이트로 즉시 반영한 뒤 실패하면 되돌린다.
    // 앱에서 시작한 그룹 작업은 기존처럼 앱 안에서 완료된다.

    private fun isPendingOverlayGroup(group: MorakGroup): Boolean =
        group.id.startsWith(PENDING_GROUP_PREFIX)

    /** 로컬 그룹 목록을 캐시·캐릭터·패널에 반영한다. 임시 그룹은 캐시에 넣지 않는다. */
    private fun applyOverlayGroupsLocally(
        groups: List<MorakGroup>,
        syncActors: Boolean = true,
    ) {
        overlayGroups = groups
        Prefs.saveGroupCache(
            this,
            groups.filterNot { isPendingOverlayGroup(it) },
        )
        if (syncActors) {
            syncGroupActors(groups, Auth.loadUser(this)?.id)
        }
        renderGroupPanelBody()
    }

    private fun updateOverlayGroupLocally(
        groupId: String,
        transform: (MorakGroup) -> MorakGroup,
    ) {
        applyOverlayGroupsLocally(
            overlayGroups.map { if (it.id == groupId) transform(it) else it },
        )
    }

    private fun removeOverlayGroupLocally(groupId: String) {
        applyOverlayGroupsLocally(overlayGroups.filterNot { it.id == groupId })
    }

    private fun restoreOverlayGroupLocally(group: MorakGroup, index: Int) {
        if (overlayGroups.any { it.id == group.id }) return
        val restored = overlayGroups.toMutableList()
        restored.add(index.coerceIn(0, restored.size), group)
        applyOverlayGroupsLocally(restored)
    }

    private fun upsertOverlayGroupLocally(group: MorakGroup) {
        applyOverlayGroupsLocally(
            if (overlayGroups.any { it.id == group.id }) {
                overlayGroups.map { if (it.id == group.id) group else it }
            } else {
                overlayGroups + group
            },
        )
    }

    /** 패널 그룹 작업 공통 실행: 백그라운드 + 오류 토스트 + 롤백 콜백. */
    private fun <T> overlayGroupAsync(
        action: () -> T,
        onError: (() -> Unit)? = null,
        onDone: (T) -> Unit,
    ) {
        Thread {
            try {
                val result = action()
                handler.post { if (running) onDone(result) }
            } catch (e: Auth.ApiException) {
                handler.post {
                    if (running) {
                        toastLong(Auth.errorMessage(e.code))
                        onError?.invoke()
                        // 409(표시 제한 등)면 서버 상태로 목록을 다시 맞춘다.
                        if (e.status == 409) fetchGroupsAsync(forPanel = true)
                    }
                }
            } catch (e: Exception) {
                handler.post {
                    if (running) {
                        toastLong("네트워크 문제가 생겼어요")
                        onError?.invoke()
                    }
                }
            }
        }.start()
    }

    private fun overlayPillButton(
        text: String,
        primary: Boolean = false,
        danger: Boolean = false,
        enabled: Boolean = true,
        onClick: () -> Unit,
    ): Button = Button(this).apply {
        this.text = text
        textSize = 13f
        isAllCaps = false
        stateListAnimator = null
        minHeight = dp(36)
        minimumHeight = dp(36)
        minWidth = 0
        minimumWidth = 0
        setSingleLine(false)
        ellipsize = null
        breakStrategy = Layout.BREAK_STRATEGY_SIMPLE
        gravity = Gravity.CENTER
        includeFontPadding = false
        setPadding(dp(14), dp(3), dp(14), dp(3))
        with(UiTheme) { paintAction(primary = primary, danger = danger) }
        isEnabled = enabled
        alpha = if (enabled) 1f else 0.5f
        setOnClickListener { onClick() }
    }

    private fun overlayGroupInput(
        hint: String,
        draft: String,
        enabled: Boolean,
        onDraft: (String) -> Unit,
        onSubmit: () -> Unit,
    ): EditText = EditText(this).apply {
        this.hint = hint
        setText(draft)
        setSelection(text.length)
        setSingleLine(true)
        imeOptions = EditorInfo.IME_ACTION_DONE
        textSize = 13.5f
        minHeight = dp(36)
        setPadding(dp(12), dp(4), dp(12), dp(4))
        setHintTextColor(0xFFA79C8F.toInt())
        background = GradientDrawable().apply {
            cornerRadius = dp(14).toFloat()
            setColor(UiTheme.INPUT_BG)
            setStroke(dp(1), UiTheme.INPUT_BORDER)
        }
        elevation = dp(1).toFloat()
        isEnabled = enabled
        // 패널을 다시 그려도 입력 중이던 글자가 사라지지 않게 초안을 들고 있는다.
        addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(
                s: CharSequence?, start: Int, count: Int, after: Int,
            ) {}
            override fun onTextChanged(
                s: CharSequence?, start: Int, before: Int, count: Int,
            ) {
                onDraft(s?.toString() ?: "")
            }
            override fun afterTextChanged(s: Editable?) {}
        })
        setOnEditorActionListener { _, actionId, _ ->
            if (actionId == EditorInfo.IME_ACTION_DONE) {
                onSubmit(); true
            } else false
        }
        setOnFocusChangeListener { _, hasFocus ->
            groupPanelEditing = hasFocus
        }
    }

    /**
     * 그룹 진입 카드. 누르면 앱으로 이동하지 않고 카드 안에서 펼쳐진다.
     * 펼친 영역은 자체 스크롤(최대 높이 제한)이라 탭 내용을 밀어내지 않는다.
     */
    private fun groupEntryCard(): LinearLayout {
        val me = Auth.loadUser(this)
        overlayGroups = when {
            me == null -> emptyList()
            overlayGroups.isEmpty() -> Prefs.groupCache(this)
            else -> overlayGroups
        }
        val card = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(10), dp(3), dp(10), dp(3))
            clipChildren = true
            clipToPadding = true
            with(UiTheme) {
                asCard(UiTheme.CARD_LAVENDER, radiusDp = 16, elevationDp = 4f)
            }
        }
        val headerRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, dp(2), 0, dp(2))
            isClickable = true
            isFocusable = true
            contentDescription = "그룹 만들기·가입·표시"
        }
        headerRow.addView(
            LineIconView(this, LineIcon.USERS, 0xFF6D5A7E.toInt()),
            LinearLayout.LayoutParams(dp(22), dp(22)).apply {
                setMargins(0, 0, dp(10), 0)
            },
        )
        headerRow.addView(
            TextView(this).apply {
                text = "그룹 · 만들기/그룹코드/표시"
                textSize = 14f
                setTypeface(typeface, android.graphics.Typeface.BOLD)
                setTextColor(0xFF6D5A7E.toInt())
            },
            LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
        )
        val chevron = LineIconView(
            this,
            if (groupPanelExpanded) LineIcon.CHEVRON_DOWN else LineIcon.CHEVRON_RIGHT,
            0xFF6D5A7E.toInt(),
        ).apply {
            layoutParams = LinearLayout.LayoutParams(dp(22), dp(22)).apply {
                setMargins(dp(10), 0, dp(2), 0)
            }
        }
        headerRow.addView(chevron)
        card.addView(headerRow)

        val body = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(0, dp(6), 0, dp(8))
        }
        // 펼친 그룹 영역만 따로 스크롤한다. 낮은 화면에서도 탭이
        // 밀려나지 않게 화면 높이의 45%를 넘지 않는다.
        val bodyMaxH = minOf(
            dp(340),
            (screenH * 0.45f).toInt().coerceAtLeast(dp(180)),
        )
        val bodyScroll = object : ScrollView(this) {
            override fun onMeasure(widthSpec: Int, heightSpec: Int) {
                super.onMeasure(
                    widthSpec,
                    MeasureSpec.makeMeasureSpec(bodyMaxH, MeasureSpec.AT_MOST),
                )
            }
        }.apply {
            clipChildren = true
            clipToPadding = true
            isVerticalScrollBarEnabled = true
            scrollBarStyle = View.SCROLLBARS_INSIDE_OVERLAY
            overScrollMode = View.OVER_SCROLL_IF_CONTENT_SCROLLS
            visibility = if (groupPanelExpanded) View.VISIBLE else View.GONE
            addView(
                body,
                android.view.ViewGroup.LayoutParams(
                    android.view.ViewGroup.LayoutParams.MATCH_PARENT,
                    android.view.ViewGroup.LayoutParams.WRAP_CONTENT,
                ),
            )
        }
        card.addView(bodyScroll)
        groupPanelBody = body
        groupPanelScroll = bodyScroll
        groupPanelChevron = chevron
        headerRow.setOnClickListener {
            groupPanelExpanded = !groupPanelExpanded
            chevron.icon = if (groupPanelExpanded) LineIcon.CHEVRON_DOWN else LineIcon.CHEVRON_RIGHT
            bodyScroll.visibility =
                if (groupPanelExpanded) View.VISIBLE else View.GONE
            if (groupPanelExpanded) {
                // 캐시로 먼저 보여주고 최신 목록은 뒤에서 받아 합친다.
                renderGroupPanelBody()
                fetchGroupsAsync(forPanel = true)
            }
        }
        if (groupPanelExpanded) renderGroupPanelBody()
        card.layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT,
        ).apply { setMargins(dp(10), dp(4), dp(10), dp(8)) }
        return card
    }

    /**
     * 펼친 그룹 카드 본문을 현재 로컬 상태로 다시 그린다.
     * 스크롤 위치는 유지하고, 그룹코드를 새로 보여줄 때만 맨 위로 올린다.
     */
    private fun renderGroupPanelBody(scrollToTop: Boolean = false) {
        val body = groupPanelBody ?: return
        val savedScrollY = groupPanelScroll?.scrollY ?: 0
        groupPanelEditing = false
        body.removeAllViews()
        val me = Auth.loadUser(this)
        if (me == null) {
            body.addView(noteText(
                "로그인하면 그룹을 만들고 친구 캐릭터를 띄울 수 있어요. " +
                    "로그인은 앱 프로필 탭에서 해 주세요.",
            ))
            wrapSettingsText(body)
            return
        }
        // 상태 줄 + 새로고침
        val statusRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, dp(2), 0, dp(8))
        }
        val visible = GroupLogic.visibleCount(overlayGroups)
        statusRow.addView(
            TextView(this).apply {
                text = groupPanelMessage ?: if (overlayGroups.isEmpty()) {
                    "아직 그룹이 없어요. 만들거나 그룹코드로 가입해 보세요."
                } else {
                    "그룹 ${overlayGroups.size}개 · 표시 중 " +
                        "$visible/${GroupLogic.MAX_VISIBLE_GROUPS}개"
                }
                textSize = 13f
                setTextColor(0xFF6D5A7E.toInt())
                setLineSpacing(0f, 1.35f)
            },
            LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
        )
        statusRow.addView(
            overlayPillButton("새로고침") {
                groupPanelMessage = "그룹 목록을 불러오는 중"
                renderGroupPanelBody()
                fetchGroupsAsync(forPanel = true)
            },
            LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply { setMargins(dp(10), 0, 0, 0) },
        )
        body.addView(statusRow)

        // 생성·재발급 직후 그룹코드: 패널 안에서 보여주고 바로 복사한다.
        groupCodeNotice?.let { (groupName, code) ->
            val notice = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                setPadding(dp(12), dp(10), dp(12), dp(10))
                with(UiTheme) {
                    asCard(UiTheme.SELECTED_TINT, radiusDp = 14, elevationDp = 2f)
                }
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply { setMargins(0, 0, 0, dp(12)) }
            }
            notice.addView(TextView(this).apply {
                text = "\"$groupName\" 그룹코드"
                textSize = 13f
                setTypeface(typeface, android.graphics.Typeface.BOLD)
                setTextColor(0xFF6D5A7E.toInt())
            })
            notice.addView(TextView(this).apply {
                text = code
                textSize = 20f
                setTypeface(typeface, android.graphics.Typeface.BOLD)
                setTextColor(0xFF33302B.toInt())
                setTextIsSelectable(true)
                setPadding(0, dp(3), 0, dp(1))
            })
            notice.addView(TextView(this).apply {
                text = "최대 ${GroupLogic.MAX_INVITEES}명까지 초대할 수 있어요. 이 코드는 지금만 보여요."
                textSize = 12f
                setTextColor(0xFF6F675E.toInt())
                setPadding(0, 0, 0, dp(10))
            })
            val noticeRow = ChipFlowLayout(this)
            noticeRow.addView(
                overlayPillButton("코드 복사", primary = true) {
                    getSystemService(ClipboardManager::class.java)
                        .setPrimaryClip(
                            ClipData.newPlainText("UnM 그룹코드", code),
                        )
                    Toast.makeText(
                        this@OverlayService,
                        "그룹코드를 복사했어요",
                        Toast.LENGTH_SHORT,
                    ).show()
                },
            )
            noticeRow.addView(
                overlayPillButton("닫기") {
                    groupCodeNotice = null
                    renderGroupPanelBody()
                },
            )
            notice.addView(noticeRow)
            body.addView(notice)
        }

        overlayGroups.forEach { group ->
            body.addView(overlayGroupCard(group, me.id))
        }

        // 만들기
        body.addView(TextView(this).apply {
            text = "새 그룹 만들기"
            textSize = 14f
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            setTextColor(0xFF33302B.toInt())
            setPadding(0, dp(14), 0, dp(8))
        })
        val createRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        createRow.addView(
            overlayGroupInput(
                hint = "새 그룹 이름",
                draft = overlayCreateDraft,
                enabled = !overlayCreateInFlight,
                onDraft = { overlayCreateDraft = it },
                onSubmit = { createOverlayGroup() },
            ),
            LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                .apply { setMargins(0, 0, dp(10), 0) },
        )
        createRow.addView(
            overlayPillButton(
                if (overlayCreateInFlight) "만드는 중" else "그룹 만들기",
                primary = true,
                enabled = !overlayCreateInFlight,
            ) { createOverlayGroup() },
        )
        body.addView(createRow)

        // 그룹코드로 가입
        body.addView(TextView(this).apply {
            text = "그룹코드로 가입"
            textSize = 14f
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            setTextColor(0xFF33302B.toInt())
            setPadding(0, dp(16), 0, dp(8))
        })
        val joinRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        joinRow.addView(
            overlayGroupInput(
                hint = "그룹코드",
                draft = overlayJoinDraft,
                enabled = !overlayJoinInFlight,
                onDraft = { overlayJoinDraft = it },
                onSubmit = { joinOverlayGroup() },
            ),
            LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                .apply { setMargins(0, 0, dp(10), 0) },
        )
        joinRow.addView(
            overlayPillButton(
                if (overlayJoinInFlight) "가입 중" else "코드로 가입",
                enabled = !overlayJoinInFlight,
            ) { joinOverlayGroup() },
        )
        body.addView(joinRow)
        wrapSettingsText(body)
        groupPanelScroll?.post {
            groupPanelScroll?.scrollTo(0, if (scrollToTop) 0 else savedScrollY)
        }
    }

    /** 패널 안 그룹 카드 한 개: 표시 토글·코드 재발급·삭제/나가기까지 인라인. */
    private fun overlayGroupCard(group: MorakGroup, myId: String): LinearLayout {
        val isOwner = group.isOwner || group.ownerId == myId
        val pending = group.id in overlayPendingGroupIds
        val temp = isPendingOverlayGroup(group)
        val card = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(12), dp(10), dp(12), dp(10))
            with(UiTheme) { asCard(UiTheme.CARD, radiusDp = 16) }
            if (temp) alpha = 0.75f
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply { setMargins(0, 0, 0, dp(12)) }
        }
        card.addView(TextView(this).apply {
            text = group.name + if (isOwner) " (방장)" else ""
            textSize = 15f
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            setTextColor(0xFF33302B.toInt())
            setLineSpacing(0f, 1.3f)
        })
        card.addView(TextView(this).apply {
            val capacity =
                if (group.capacity > 0) group.capacity else GroupLogic.CAPACITY
            val expiry = GroupLogic.inviteExpiryLabel(group.inviteExpiresAt)
            text = if (temp) {
                "만드는 중"
            } else {
                "${group.memberCount}/${capacity}명" +
                    (expiry?.let { " · 그룹코드 $it" } ?: "")
            }
            textSize = 12.5f
            setTextColor(0xFF6F675E.toInt())
            setPadding(0, dp(4), 0, 0)
        })
        // 멤버 목록: 각 멤버의 픽셀 캐릭터+닉네임(나/방장)+상태를 행으로 보여준다.
        if (group.members.isNotEmpty()) {
            val memberBox = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                setPadding(0, dp(6), 0, dp(2))
            }
            group.members.forEach { member ->
                memberBox.addView(with(UiTheme) { memberRow(member, myId) })
            }
            card.addView(memberBox)
        }
        val visibleSwitch = Switch(this).apply {
            text = "오버레이에 표시 (최대 ${GroupLogic.MAX_VISIBLE_GROUPS}개)"
            textSize = 13.5f
            isChecked = group.visible
            isEnabled = !pending
            minHeight = dp(40)
            setPadding(0, dp(4), 0, dp(2))
        }
        visibleSwitch.setOnCheckedChangeListener { _, want ->
            if (want == group.visible) return@setOnCheckedChangeListener
            if (group.id in overlayPendingGroupIds) {
                visibleSwitch.isChecked = group.visible
                return@setOnCheckedChangeListener
            }
            if (want && !GroupLogic.canTurnOn(overlayGroups, group.id)) {
                visibleSwitch.isChecked = false
                toastLong(
                    "표시 그룹은 최대 ${GroupLogic.MAX_VISIBLE_GROUPS}개까지예요. " +
                        "다른 그룹 표시를 먼저 꺼 주세요.",
                )
                return@setOnCheckedChangeListener
            }
            overlayPendingGroupIds.add(group.id)
            updateOverlayGroupLocally(group.id) { it.copy(visible = want) }
            overlayGroupAsync(
                { Auth.setGroupVisibility(this@OverlayService, group.id, want) },
                onError = {
                    overlayPendingGroupIds.remove(group.id)
                    updateOverlayGroupLocally(group.id) {
                        if (it.visible == want) it.copy(visible = !want) else it
                    }
                },
            ) {
                overlayPendingGroupIds.remove(group.id)
                applyOverlayGroupsLocally(overlayGroups)
            }
        }
        card.addView(visibleSwitch)

        if (temp) return card
        // 액션 행: 방장은 코드 재발급·삭제, 멤버는 나가기. 삭제·나가기는
        // 다이얼로그 없이 패널 안에서 2단계로 확인한다.
        if (overlayConfirmGroupId == group.id) {
            card.addView(TextView(this).apply {
                text = if (isOwner) {
                    "정말 삭제할까요? 멤버 전원이 나가게 되고 되돌릴 수 없어요."
                } else {
                    "정말 나갈까요? 다시 들어오려면 그룹코드가 필요해요."
                }
                textSize = 13f
                setTextColor(0xFFB3261E.toInt())
                setPadding(0, dp(8), 0, dp(8))
                setLineSpacing(0f, 1.35f)
            })
            val confirmRow = ChipFlowLayout(this)
            confirmRow.addView(
                overlayPillButton(
                    if (isOwner) "삭제" else "나가기",
                    danger = true,
                    enabled = !pending,
                ) { deleteOrLeaveOverlayGroup(group, isOwner) },
            )
            confirmRow.addView(
                overlayPillButton("취소") {
                    overlayConfirmGroupId = null
                    renderGroupPanelBody()
                },
            )
            card.addView(confirmRow)
        } else {
            val actionRow = ChipFlowLayout(this)
            if (isOwner) {
                actionRow.addView(
                    overlayPillButton("그룹코드 재발급", enabled = !pending) {
                        rotateOverlayInvite(group)
                    },
                )
            }
            actionRow.addView(
                overlayPillButton(
                    if (isOwner) "그룹 삭제" else "그룹 나가기",
                    danger = true,
                    enabled = !pending,
                ) {
                    overlayConfirmGroupId = group.id
                    renderGroupPanelBody()
                },
            )
            card.addView(actionRow)
        }
        return card
    }

    private fun createOverlayGroup() {
        if (overlayCreateInFlight) return
        val me = Auth.loadUser(this)
        if (me == null) {
            toastLong("먼저 로그인해 주세요")
            return
        }
        val name = overlayCreateDraft.trim()
        if (name.isBlank()) {
            toastLong("그룹 이름을 입력해 주세요")
            return
        }
        overlayCreateInFlight = true
        // 같은 이름 재시도면 멱등키를 유지한다(서버 중복 생성 방지).
        val requestId = if (overlayPendingCreateName == name) {
            overlayPendingCreateRequestId
                ?: java.util.UUID.randomUUID().toString()
        } else {
            java.util.UUID.randomUUID().toString()
        }
        overlayPendingCreateName = name
        overlayPendingCreateRequestId = requestId
        val tempId = PENDING_GROUP_PREFIX + requestId
        val tempGroup = MorakGroup(
            id = tempId,
            name = name,
            ownerId = me.id,
            role = "owner",
            memberCount = 1,
            capacity = GroupLogic.CAPACITY,
            visible = GroupLogic.visibleCount(overlayGroups) <
                GroupLogic.MAX_VISIBLE_GROUPS,
            inviteExpiresAt = null,
            members = listOf(
                GroupMember(
                    id = me.id,
                    name = Prefs.myName(this),
                    role = "owner",
                    characterVariant = Prefs.myVariant(this),
                    characterColor = Prefs.myBodyColor(this),
                    presence = "online",
                    activityShare = Prefs.shareActivity(this),
                    customCharacter = Prefs.appliedCustom(this),
                ),
            ),
        )
        overlayPendingGroupIds.add(tempId)
        applyOverlayGroupsLocally(overlayGroups + tempGroup, syncActors = false)
        overlayGroupAsync(
            { Auth.createGroup(this@OverlayService, name, requestId) },
            onError = {
                overlayCreateInFlight = false
                overlayPendingGroupIds.remove(tempId)
                removeOverlayGroupLocally(tempId)
            },
        ) { (group, code) ->
            overlayCreateInFlight = false
            overlayPendingGroupIds.remove(tempId)
            overlayPendingCreateName = null
            overlayPendingCreateRequestId = null
            overlayCreateDraft = ""
            if (group != null) {
                applyOverlayGroupsLocally(
                    overlayGroups
                        .map { if (it.id == tempId) group else it }
                        .distinctBy { it.id },
                )
                if (overlayGroups.none { it.id == group.id }) {
                    upsertOverlayGroupLocally(group)
                }
            } else {
                removeOverlayGroupLocally(tempId)
                fetchGroupsAsync(forPanel = true)
            }
            if (code != null) {
                groupCodeNotice = (group?.name ?: name) to code
                renderGroupPanelBody(scrollToTop = true)
            }
            Toast.makeText(this, "그룹을 만들었어요", Toast.LENGTH_SHORT).show()
        }
    }

    private fun joinOverlayGroup() {
        if (overlayJoinInFlight) return
        if (Auth.loadUser(this) == null) {
            toastLong("먼저 로그인해 주세요")
            return
        }
        val code = overlayJoinDraft.trim()
        if (code.isBlank()) {
            toastLong("그룹코드를 입력해 주세요")
            return
        }
        overlayJoinInFlight = true
        renderGroupPanelBody()
        overlayGroupAsync(
            { Auth.joinGroup(this@OverlayService, code) },
            onError = {
                overlayJoinInFlight = false
                renderGroupPanelBody()
            },
        ) { group ->
            overlayJoinInFlight = false
            overlayJoinDraft = ""
            if (group != null) {
                upsertOverlayGroupLocally(group)
            } else {
                renderGroupPanelBody()
                fetchGroupsAsync(forPanel = true)
            }
            Toast.makeText(
                this,
                if (group != null) "\"${group.name}\" 그룹에 가입했어요"
                else "그룹에 가입했어요",
                Toast.LENGTH_SHORT,
            ).show()
        }
    }

    private fun rotateOverlayInvite(group: MorakGroup) {
        if (group.id in overlayPendingGroupIds) return
        overlayPendingGroupIds.add(group.id)
        renderGroupPanelBody()
        overlayGroupAsync(
            { Auth.rotateInvite(this@OverlayService, group.id) },
            onError = {
                overlayPendingGroupIds.remove(group.id)
                renderGroupPanelBody()
            },
        ) { code ->
            overlayPendingGroupIds.remove(group.id)
            if (code != null) {
                // 서버 코드 유효기간은 발급 후 7일이다.
                updateOverlayGroupLocally(group.id) {
                    it.copy(
                        inviteExpiresAt = (
                            System.currentTimeMillis() + 7L * 24 * 3600 * 1000
                            ).toString(),
                    )
                }
                groupCodeNotice = group.name to code
                renderGroupPanelBody(scrollToTop = true)
            } else {
                renderGroupPanelBody()
                toastLong("그룹코드를 받지 못했어요")
            }
        }
    }

    private fun deleteOrLeaveOverlayGroup(group: MorakGroup, isOwner: Boolean) {
        if (group.id in overlayPendingGroupIds) return
        overlayConfirmGroupId = null
        val index = overlayGroups.indexOfFirst { it.id == group.id }
        overlayPendingGroupIds.add(group.id)
        removeOverlayGroupLocally(group.id)
        overlayGroupAsync(
            {
                if (isOwner) Auth.deleteGroup(this@OverlayService, group.id)
                else Auth.leaveGroup(this@OverlayService, group.id)
            },
            onError = {
                overlayPendingGroupIds.remove(group.id)
                restoreOverlayGroupLocally(group, index)
            },
        ) {
            overlayPendingGroupIds.remove(group.id)
            if (groupCodeNotice?.first == group.name) groupCodeNotice = null
            applyOverlayGroupsLocally(overlayGroups)
            Toast.makeText(
                this,
                if (isOwner) "그룹을 삭제했어요" else "그룹에서 나갔어요",
                Toast.LENGTH_SHORT,
            ).show()
        }
    }

    /**
     * 설정을 연다. 앱과 같은 홈/그룹/캐릭터/기록/프로필 하단 탭으로
     * 구성하고, 탭을 지정하지 않으면 홈으로 연다.
     * 명시 지정(기록 칩 등)은 그 탭을 그대로 연다.
     */
    private fun openSettings(tab: SettingsTab? = null) {
        markInteraction()
        closeSettings()
        hideInput()
        // 활동 공유 상태·지금 앞에 있는 앱 표시를 최신으로 맞춘다.
        pollForegroundApp(
            System.currentTimeMillis(), force = true, forSettings = true,
        )
        settingsTab = tab ?: SettingsTab.valueOf(
            OverlayLogic.defaultSettingsTabKey(
                Prefs.quitMode(this) == QuitMode.MESSENGER,
            ),
        )
        val panel = OutsideLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = GradientDrawable().apply {
                cornerRadius = dp(20).toFloat()
                setColor(UiTheme.PANEL)
                setStroke(dp(1), UiTheme.CARD_BORDER)
            }
            elevation = dp(8).toFloat()
            // 내용이 둥근 모서리·패널 경계 밖으로 나가면 안 된다.
            clipChildren = true
            clipToPadding = true
            clipToOutline = true
            outlineProvider = object : android.view.ViewOutlineProvider() {
                override fun getOutline(
                    view: View,
                    outline: android.graphics.Outline,
                ) {
                    outline.setRoundRect(
                        0, 0, view.width, view.height, dp(20).toFloat(),
                    )
                }
            }
            onOutside = { closeSettings() }
            onAnyTouchDown = { markInteraction() }
        }
        // 제목 줄 (드래그로 패널 이동, 닫기 아이콘으로 닫기)
        val header = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(12), dp(2), dp(6), 0)
            // 고정 영역: 불투명 배경 + 스크롤 내용보다 위(z)로 둬
            // 스크롤 내용이 비치거나 겹쳐 보이지 않게 한다.
            setBackgroundColor(UiTheme.PANEL)
            elevation = dp(6).toFloat()
            // 닫기 버튼 그림자가 헤더 경계에서 끊기지 않게(패널이 최종 경계).
            clipChildren = false
            clipToPadding = false
        }
        val title = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, dp(6), 0, dp(2))
            addView(
                LineIconView(this@OverlayService, LineIcon.GRIP, 0xFF6F675E.toInt()),
                LinearLayout.LayoutParams(dp(20), dp(20)).apply {
                    setMargins(0, 0, dp(8), 0)
                },
            )
            addView(TextView(this@OverlayService).apply {
                text = "UnM"
                textSize = 16f
                setTypeface(typeface, android.graphics.Typeface.BOLD)
                setTextColor(0xFF33302B.toInt())
            })
        }
        val closeBtn = closeIconButton { closeSettings() }
        header.addView(title, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        header.addView(closeBtn)
        panel.addView(header)
        val stickyBar = LinearLayout(this).apply {
            // 라벨 행 + 버튼 행 2행 구성. 한 행에 라벨(weight)+버튼 3개를
            // 넣으면 좁은 패널에서 라벨이 한 글자씩 세로로 깨진다.
            orientation = LinearLayout.VERTICAL
            setPadding(dp(12), dp(2), dp(12), dp(8))
            visibility = View.GONE
            setBackgroundColor(UiTheme.PANEL)
            elevation = dp(6).toFloat()
            clipChildren = false
            clipToPadding = false
        }
        settingsStickyBar = stickyBar
        panel.addView(stickyBar)

        val content = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            // 아래 패딩은 마지막 버튼·카드 그림자가 잘리지 않을 만큼 둔다.
            setPadding(dp(12), dp(4), dp(12), dp(18))
            clipChildren = true
            clipToPadding = true
        }
        val scroll = ScrollView(this).apply {
            // 높이 0 + weight로 남은 공간만 차지해야 뷰포트가 패널 안에 들어간다.
            // MATCH_PARENT면 헤더·탭 높이만큼 아래로 밀려 내용 끝이 화면 밖으로 잘린다.
            // 뷰포트가 곧 클리핑 경계다: 헤더·탭바·패널 밖으로 내용 금지.
            clipChildren = true
            clipToPadding = true
            setBackgroundColor(UiTheme.PANEL)
            isFillViewport = true
            isVerticalScrollBarEnabled = true
            scrollBarStyle = View.SCROLLBARS_INSIDE_OVERLAY
            isScrollbarFadingEnabled = false
            overScrollMode = View.OVER_SCROLL_IF_CONTENT_SCROLLS
            addView(
                content,
                android.view.ViewGroup.LayoutParams(
                    android.view.ViewGroup.LayoutParams.MATCH_PARENT,
                    android.view.ViewGroup.LayoutParams.WRAP_CONTENT,
                ),
            )
        }
        panel.addView(
            scroll,
            LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                0,
                1f,
            ),
        )
        settingsContent = content
        settingsScroll = scroll
        // 하단 탭바: 앱과 같은 아이콘+라벨 5탭. 아래 패딩은 선택 탭
        // 그림자가 패널 경계에서 잘리지 않을 만큼 둔다.
        panel.addView(View(this).apply {
            setBackgroundColor(UiTheme.UNSELECTED_BORDER)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(1),
            )
        })
        val tabRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setBackgroundColor(0xFFFFFCF7.toInt())
            setPadding(dp(8), dp(6), dp(8), dp(12))
            elevation = dp(6).toFloat()
            clipChildren = true
            clipToPadding = true
        }
        settingsTabRow = tabRow
        panel.addView(tabRow)
        // 패널 전체 clip 유지(allowShadowOverflow 금지: 내용 탈출 원인).

        val panelW = minOf(dp(360), screenW - dp(16))
        val panelH = minOf(dp(640), (screenH * 0.88f).toInt())
        val params = baseParams(panelW, panelH, focusable = true).apply {
            flags = flags or WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH
            softInputMode = WindowManager.LayoutParams.SOFT_INPUT_ADJUST_PAN
            x = (screenW - panelW) / 2
            y = (screenH - panelH) / 2
        }
        makeDraggable(title, params, windowView = panel) { _, _ -> }
        settingsPanel = panel
        settingsParams = params
        runCatching { wm.addView(panel, params) }
        rebuildSettingsContent()
    }

    /** 앱 하단 탭바와 같은 모양으로 탭 줄을 다시 그린다. */
    private fun refreshTabRow() {
        val tabRow = settingsTabRow ?: return
        tabRow.removeAllViews()
        tabButtons.clear()
        val labels = listOf(
            SettingsTab.HOME to ("홈" to LineIcon.HOME),
            SettingsTab.GROUP to ("그룹" to LineIcon.USERS),
            SettingsTab.CHARACTER to ("캐릭터" to LineIcon.CHARACTER),
            SettingsTab.RECORD to ("기록" to LineIcon.NOTE),
            SettingsTab.PROFILE to ("프로필" to LineIcon.USER),
        )
        labels.forEach { (t, labelIcon) ->
            val (label, icon) = labelIcon
            val selected = t == settingsTab
            val color = if (selected) UiTheme.ON_SELECTED else UiTheme.MUTED
            val item = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                gravity = Gravity.CENTER
                // 라벨 아래 여백을 둬 글자 밑부분이 박스에 붙지 않는다.
                setPadding(dp(2), dp(5), dp(2), dp(5))
                isClickable = true
                isFocusable = true
                contentDescription = "$label 탭"
                background = with(UiTheme) {
                    if (selected) {
                        roundBg(UiTheme.SELECTED, UiTheme.SELECTED_BORDER, 14)
                    } else {
                        roundBg(UiTheme.UNSELECTED, UiTheme.UNSELECTED_BORDER, 14)
                    }
                }
                elevation = dp(if (selected) 3 else 1).toFloat()
                addView(
                    LineIconView(this@OverlayService, icon, color),
                    LinearLayout.LayoutParams(dp(22), dp(22)),
                )
                addView(TextView(this@OverlayService).apply {
                    text = label
                    textSize = 12f
                    gravity = Gravity.CENTER
                    setSingleLine(false)
                    ellipsize = null
                    breakStrategy = Layout.BREAK_STRATEGY_SIMPLE
                    setTextColor(color)
                    setTypeface(
                        typeface,
                        if (selected) android.graphics.Typeface.BOLD
                        else android.graphics.Typeface.NORMAL,
                    )
                })
                setOnClickListener {
                    if (settingsTab != t) {
                        settingsTab = t
                        rebuildSettingsContent()
                    }
                }
            }
            tabButtons.add(t to item)
            tabRow.addView(
                item,
                LinearLayout.LayoutParams(
                    0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f,
                ).apply { setMargins(dp(2), 0, dp(2), 0) },
            )
        }
        with(UiTheme) { tabRow.allowShadowOverflow() }
    }

    private fun rebuildSettingsContent() {
        val content = settingsContent ?: return
        lastCampaignOn = Prefs.campaignOn(this)
        refreshTabRow()
        presenceUiRefresh = null
        activityUiRefresh = null
        content.removeAllViews()
        content.addView(
            when (settingsTab) {
                SettingsTab.HOME -> buildHomeTab()
                SettingsTab.GROUP -> buildGroupTab()
                SettingsTab.CHARACTER -> buildCharacterTab()
                SettingsTab.RECORD -> buildRecordTab()
                SettingsTab.PROFILE -> buildProfileTab()
            },
        )
        wrapSettingsText(content)
        refreshHistoryStickyBar()
        if (settingsTab == SettingsTab.RECORD && !Prefs.campaignOn(this)) {
            // 캠페인 OFF 기록 탭은 대화 기록이 주인공이라 맨 아래로 연다.
            settingsScroll?.post {
                settingsScroll?.fullScroll(ScrollView.FOCUS_DOWN)
            }
        } else {
            settingsScroll?.post { settingsScroll?.scrollTo(0, 0) }
        }
    }


    private fun closeSettings() {
        presenceUiRefresh = null
        activityUiRefresh = null
        recordTodayText = null
        recordPaceText = null
        recordFootprints = null
        recordBars = null
        recordAvgText = null
        recordFootprintViews.clear()
        lastCampaignOn = null
        settingsPanel?.let { runCatching { wm.removeView(it) } }
        settingsPanel = null
        settingsParams = null
        settingsContent = null
        settingsScroll = null
        settingsTabRow = null
        settingsStickyBar = null
        tabButtons.clear()
        // 그룹 카드는 다음에 열 때 접힌 상태로 시작한다. 입력 초안과
        // 방금 발급한 그룹코드 안내는 남겨 다시 열어도 이어서 쓸 수 있다.
        groupPanelBody = null
        groupPanelScroll = null
        groupPanelChevron = null
        groupPanelEditing = false
        groupPanelExpanded = false
        overlayConfirmGroupId = null
    }

    // ---------- 설정 패널 공통 조각 ----------

    private fun sliderRow(
        title: String,
        min: Int,
        max: Int,
        value: Int,
        format: (Int) -> String,
        onChange: (Int) -> Unit,
    ): LinearLayout {
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val head = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        head.addView(
            label(title, bold = true),
            LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
        )
        val valueText = TextView(this).apply {
            text = format(value)
            textSize = 13f
            gravity = Gravity.END
            setTextColor(0xFF6F675E.toInt())
            setPadding(dp(8), dp(7), 0, dp(2))
        }
        head.addView(valueText)
        box.addView(head)
        box.addView(SeekBar(this).apply {
            this.max = max - min
            progress = value - min
            // 가로로 끌 때만 슬라이더가 잡고, 세로로 끌면 부모 스크롤이 가져간다.
            var downX = 0f
            var downY = 0f
            setOnTouchListener { v, event ->
                when (event.actionMasked) {
                    MotionEvent.ACTION_DOWN -> {
                        downX = event.x
                        downY = event.y
                        v.parent?.requestDisallowInterceptTouchEvent(true)
                    }
                    MotionEvent.ACTION_MOVE -> {
                        val dx = abs(event.x - downX)
                        val dy = abs(event.y - downY)
                        if (dy > dp(8) && dy > dx) {
                            v.parent?.requestDisallowInterceptTouchEvent(false)
                        }
                    }
                    MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL ->
                        v.parent?.requestDisallowInterceptTouchEvent(false)
                }
                false
            }
            setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                override fun onProgressChanged(sb: SeekBar?, p: Int, fromUser: Boolean) {
                    val v = p + min
                    valueText.text = format(v)
                    onChange(v)
                }
                override fun onStartTrackingTouch(sb: SeekBar?) {}
                override fun onStopTrackingTouch(sb: SeekBar?) {}
            })
        })
        return box
    }

    private fun textFieldRow(
        hint: String,
        value: String,
        buttonText: String,
        onApply: (String) -> Unit,
    ): LinearLayout {
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        val edit = EditText(this).apply {
            this.hint = hint
            setText(value)
            setSingleLine(true)
            imeOptions = EditorInfo.IME_ACTION_DONE
            textSize = 15f
        }
        row.addView(
            edit,
            LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
        )
        row.addView(
            Button(this).apply {
                text = buttonText
                isAllCaps = false
                minWidth = 0
                minimumWidth = 0
                minHeight = dp(36)
                minimumHeight = dp(36)
                setSingleLine(false)
                ellipsize = null
                breakStrategy = Layout.BREAK_STRATEGY_SIMPLE
                gravity = Gravity.CENTER
                setPadding(dp(14), dp(3), dp(14), dp(3))
                setOnClickListener { onApply(edit.text.toString()) }
            },
            LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply { setMargins(dp(8), 0, 0, 0) },
        )
        edit.setOnEditorActionListener { _, actionId, _ ->
            if (actionId == EditorInfo.IME_ACTION_DONE) {
                onApply(edit.text.toString()); true
            } else false
        }
        return row
    }

    private fun noteText(text: String) = TextView(this).apply {
        this.text = text
        textSize = 12.5f
        setTextColor(0xFF6F675E.toInt())
        setLineSpacing(0f, 1.3f)
        setPadding(0, dp(4), 0, dp(4))
    }

    // ---------- 탭: 대화 기록 ----------

    /**
     * 기록 탭 대화 고정 바. 스크롤 영역 밖에 있어 대화가 아무리 쌓여도
     * 삭제·맨 위/맨 아래 버튼이 항상 보인다(맨 위로 올라갈 필요 없음).
     */
    private fun refreshHistoryStickyBar() {
        val bar = settingsStickyBar ?: return
        bar.removeAllViews()
        if (settingsTab != SettingsTab.RECORD) {
            bar.visibility = View.GONE
            return
        }
        bar.visibility = View.VISIBLE
        val entries = Prefs.chatHistory(this)
        // 1행: 아이콘 + 개수 라벨. 라벨이 행 전체 너비를 써서
        // 좁은 패널(320dp)에서도 세로로 깨지지 않는다.
        val labelRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, dp(4), 0, dp(2))
        }
        labelRow.addView(
            LineIconView(this, LineIcon.CHAT, 0xFF33302B.toInt()),
            LinearLayout.LayoutParams(dp(20), dp(20)).apply {
                setMargins(0, 0, dp(8), 0)
            },
        )
        labelRow.addView(
            TextView(this).apply {
                text = "대화 ${entries.size}개"
                textSize = 14f
                setTypeface(typeface, android.graphics.Typeface.BOLD)
                setTextColor(0xFF33302B.toInt())
                setSingleLine(false)
                ellipsize = null
                breakStrategy = Layout.BREAK_STRATEGY_SIMPLE
            },
            LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
        )
        bar.addView(labelRow)
        // 2행: 버튼들은 흐름 레이아웃이라 좁으면 다음 줄로 넘어간다.
        // "정말 지울까요?"로 길어져도 라벨을 밀어내지 않는다.
        // 높이는 고정하지 않는다(두 줄이 되면 박스도 함께 늘어난다).
        val buttonRow = ChipFlowLayout(this)
        fun stickyButton(
            text: String,
            icon: LineIcon?,
            enabled: Boolean,
            onClick: (Button) -> Unit,
        ): Button = Button(this).apply {
            this.text = text
            textSize = 12.5f
            isAllCaps = false
            minWidth = 0
            minimumWidth = 0
            minHeight = dp(36)
            minimumHeight = dp(36)
            setSingleLine(false)
            ellipsize = null
            breakStrategy = Layout.BREAK_STRATEGY_SIMPLE
            gravity = Gravity.CENTER
            setPadding(dp(14), dp(3), dp(14), dp(3))
            if (icon != null) {
                setCompoundDrawablesWithIntrinsicBounds(
                    lineIconDrawable(icon, sizeDp = 15), null, null, null,
                )
                compoundDrawablePadding = dp(3)
            }
            isEnabled = enabled
            setOnClickListener { onClick(this) }
        }
        buttonRow.addView(stickyButton(
            "맨 위", LineIcon.ARROW_UP, entries.isNotEmpty(),
        ) { settingsScroll?.smoothScrollTo(0, 0) })
        buttonRow.addView(stickyButton(
            "맨 아래", LineIcon.ARROW_DOWN, entries.isNotEmpty(),
        ) { settingsScroll?.fullScroll(ScrollView.FOCUS_DOWN) })
        var confirmClear = false
        val clearBtn = stickyButton(
            "기록 지우기", null, entries.isNotEmpty(),
        ) { btn ->
            if (!confirmClear) {
                confirmClear = true
                btn.text = "정말 지울까요?"
            } else {
                Prefs.clearChat(this@OverlayService)
                rebuildSettingsContent()
            }
        }.apply { setTextColor(0xFFB3261E.toInt()) }
        buttonRow.addView(clearBtn)
        bar.addView(buttonRow)
        wrapSettingsText(bar)
    }

    /** 고급 설정 접기: 제목을 누르면 펼치고 접는다(기본 접힘). */
    private fun advancedSection(
        box: LinearLayout,
        title: String,
        build: (LinearLayout) -> Unit,
    ) {
        val section = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            visibility = View.GONE
        }
        build(section)
        var open = false
        fun chevron(open: Boolean) = lineIconDrawable(
            if (open) LineIcon.CHEVRON_DOWN else LineIcon.CHEVRON_RIGHT,
            0xFF33302B.toInt(), 16,
        )
        val header = Button(this).apply {
            text = title
            textSize = 14f
            isAllCaps = false
            minWidth = 0
            minimumWidth = 0
            minHeight = dp(40)
            minimumHeight = dp(40)
            setPadding(dp(4), dp(4), dp(8), dp(4))
            gravity = Gravity.START or Gravity.CENTER_VERTICAL
            setCompoundDrawablesWithIntrinsicBounds(chevron(false), null, null, null)
            compoundDrawablePadding = dp(6)
            setOnClickListener {
                open = !open
                section.visibility = if (open) View.VISIBLE else View.GONE
                setCompoundDrawablesWithIntrinsicBounds(chevron(open), null, null, null)
            }
        }
        box.addView(header)
        box.addView(section)
    }

    /**
     * 기록 탭 사진·영상 썸네일. 캐시/인증 다운로드로 불러오며,
     * 불러오는 동안과 실패했을 때는 선 아이콘 자리표시를 보여준다.
     * 누르면 앱 내 크게 보기(영상은 재생)로 연다.
     */
    private fun attachmentThumbView(meta: AttachmentMeta): FrameLayout {
        val thumbW = dp(180)
        val frame = FrameLayout(this).apply {
            isClickable = true
            isFocusable = true
            contentDescription =
                "${AttachmentLogic.labelFor(meta.mimeType)} ${meta.fileName} 크게 보기"
            background = GradientDrawable().apply {
                cornerRadius = dp(14).toFloat()
                setColor(0xFFEFE7DD.toInt())
                setStroke(dp(1), 0xFFE4DAD0.toInt())
            }
            clipToOutline = true
            outlineProvider = object : android.view.ViewOutlineProvider() {
                override fun getOutline(view: View, outline: android.graphics.Outline) {
                    outline.setRoundRect(0, 0, view.width, view.height, dp(14).toFloat())
                }
            }
            setOnClickListener { openAttachment(meta) }
        }
        val placeholder = LineIconView(
            this,
            if (AttachmentLogic.isVideo(meta.mimeType)) {
                LineIcon.VIDEO
            } else {
                LineIcon.IMAGE
            },
            0xFF6F675E.toInt(),
        )
        frame.addView(
            placeholder,
            FrameLayout.LayoutParams(dp(36), dp(36), Gravity.CENTER),
        )
        val image = ImageView(this).apply {
            scaleType = ImageView.ScaleType.CENTER_CROP
            visibility = View.GONE
        }
        frame.addView(
            image,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT,
            ),
        )
        if (AttachmentLogic.isVideo(meta.mimeType)) {
            // 영상 표시: 어두운 원 배지 + 흰 선 재생 아이콘(채우지 않는다).
            val badge = FrameLayout(this).apply {
                background = GradientDrawable().apply {
                    shape = GradientDrawable.OVAL
                    setColor(0x8C1E1A18.toInt())
                }
                addView(
                    LineIconView(this@OverlayService, LineIcon.PLAY, 0xFFFFFCF7.toInt()),
                    FrameLayout.LayoutParams(dp(22), dp(22), Gravity.CENTER),
                )
            }
            frame.addView(
                badge,
                FrameLayout.LayoutParams(dp(40), dp(40), Gravity.CENTER),
            )
        }
        frame.layoutParams = LinearLayout.LayoutParams(thumbW, dp(135))
        AttachmentThumbnails.load(
            this, meta, AttachmentPreviewLogic.THUMB_MAX_DIM_PX,
        ) { bitmap ->
            // 메모리 캐시 적중이면 붙기 전에 바로 올 수도 있어 붙음 여부는 보지 않는다.
            // 기록 탭이 다시 만들어져 버려진 뷰여도 공유 비트맵이라 해가 없다.
            if (!running || bitmap == null) return@load
            image.setImageBitmap(bitmap)
            image.visibility = View.VISIBLE
            placeholder.visibility = View.GONE
            val h = AttachmentPreviewLogic.thumbHeightFor(
                bitmap.width, bitmap.height, thumbW, dp(90), dp(220),
            )
            frame.layoutParams = LinearLayout.LayoutParams(thumbW, h)
        }
        return frame
    }

    private fun buildHistoryTab(): LinearLayout {
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        // 대화 기록 블록(기록 탭 맨 아래). 조용히 모드는 캐릭터 탭에 있다.
        box.addView(Button(this).apply {
            text = "채팅 입력 열기"
            setOnClickListener { closeSettings(); showInput() }
        })
        val entries = Prefs.chatHistory(this)
        if (entries.isEmpty()) {
            box.addView(TextView(this).apply {
                text = "아직 대화가 없어요.\n내 캐릭터를 눌러 한마디 보내보세요."
                textSize = 15f
                setTextColor(0xFF6F675E.toInt())
                gravity = Gravity.CENTER
                setPadding(0, dp(36), 0, dp(36))
            })
            return box
        }

        val todayFmt = SimpleDateFormat("HH:mm", Locale.KOREA)
        val dayFmt = SimpleDateFormat("M월 d일 HH:mm", Locale.KOREA)
        val today = SimpleDateFormat("yyyyMMdd", Locale.KOREA).format(Date())
        var lastDayKey = ""
        entries.forEach { entry ->
            val dayKey = SimpleDateFormat("yyyyMMdd", Locale.KOREA).format(Date(entry.time))
            if (dayKey != lastDayKey) {
                lastDayKey = dayKey
                val yesterday = SimpleDateFormat("yyyyMMdd", Locale.KOREA)
                    .format(Date(System.currentTimeMillis() - 86_400_000L))
                box.addView(TextView(this).apply {
                    text = when (dayKey) {
                        today -> "오늘"
                        yesterday -> "어제"
                        else -> SimpleDateFormat("M월 d일", Locale.KOREA).format(Date(entry.time))
                    }
                    textSize = 12f
                    setTypeface(typeface, android.graphics.Typeface.BOLD)
                    setTextColor(0xFF6F675E.toInt())
                    gravity = Gravity.CENTER
                    setPadding(0, dp(14), 0, dp(2))
                })
            }
            val timeText = if (
                SimpleDateFormat("yyyyMMdd", Locale.KOREA).format(Date(entry.time)) == today
            ) todayFmt.format(Date(entry.time)) else dayFmt.format(Date(entry.time))
            if (entry.kind == "action") {
                box.addView(TextView(this).apply {
                    text = "— ${entry.text} · $timeText —"
                    textSize = 12f
                    setTextColor(0xFF6F675E.toInt())
                    gravity = Gravity.CENTER
                    setPadding(0, dp(8), 0, dp(2))
                })
                return@forEach
            }
            val row = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = if (entry.mine) Gravity.END else Gravity.START
                setPadding(0, dp(6), 0, 0)
            }
            val column = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                gravity = if (entry.mine) Gravity.END else Gravity.START
            }
            column.addView(TextView(this).apply {
                text = "${entry.name} · $timeText"
                textSize = 12f
                setTextColor(0xFF6F675E.toInt())
            })
            val attachment = entry.attachment
            if (attachment != null && AttachmentLogic.hasPreview(attachment.mimeType)) {
                // 사진·영상: 기록에 썸네일을 바로 보여주고 누르면 크게 본다.
                column.addView(attachmentThumbView(attachment))
                column.addView(TextView(this).apply {
                    text = attachment.fileName +
                        (if (attachment.sizeBytes > 0L) {
                            " · ${AttachmentLogic.formatSize(attachment.sizeBytes)}"
                        } else "")
                    textSize = 12f
                    setTextColor(0xFF6F675E.toInt())
                    setPadding(dp(2), dp(3), dp(2), 0)
                })
            } else if (attachment != null) {
                // PDF·txt: 이름·크기를 보여주고 누르면 열기·다운로드·공유 메뉴를 띄운다.
                column.addView(Button(this).apply {
                    setCompoundDrawablesWithIntrinsicBounds(
                        lineIconDrawable(
                            when {
                                AttachmentLogic.isImage(attachment.mimeType) ->
                                    LineIcon.IMAGE
                                AttachmentLogic.normalizeMime(attachment.mimeType) == "application/pdf" ->
                                    LineIcon.FILE_TEXT
                                else -> LineIcon.FILE
                            },
                            0xFF33302B.toInt(), 18,
                        ),
                        null, null, null,
                    )
                    compoundDrawablePadding = dp(8)
                    text = attachment.fileName +
                        (if (attachment.sizeBytes > 0L) {
                            " · ${AttachmentLogic.formatSize(attachment.sizeBytes)}"
                        } else "") +
                        "\n열기·다운로드·공유"
                    textSize = 14f
                    gravity = Gravity.START
                    setOnClickListener { openAttachment(attachment) }
                })
            } else {
                column.addView(TextView(this).apply {
                    text = entry.text
                    textSize = 15f
                    setTextColor(0xFF33302B.toInt())
                    setPadding(dp(12), dp(7), dp(12), dp(7))
                    background = with(UiTheme) {
                        if (entry.mine) {
                            roundBg(UiTheme.SELECTED_TINT, UiTheme.CARD_LAVENDER_BORDER, 14)
                        } else {
                            roundBg(UiTheme.CARD, UiTheme.CARD_BORDER, 14)
                        }
                    }
                    elevation = dp(1).toFloat()
                })
            }
            row.addView(column)
            box.addView(row)
        }
        return box
    }

    /**
     * 닉네임 저장: 1~20자·금칙 검증 후 로컬 이름표/채팅에 바로 반영하고
     * 서버(PUT /me/profile)에 동기화한다. 실패하면 안내하고 dirty를 남긴다.
     */
    private fun saveNickname(raw: String): Boolean {
        val checked = NicknameLogic.validate(raw)
        if (!checked.ok) {
            toastLong(NicknameLogic.errorMessage(checked.error!!))
            return false
        }
        Prefs.setMyName(this, checked.name!!)
        Prefs.setProfileSyncDirty(this, true)
        applyAppearance()
        syncProfileAndActivityToServer(notifyFailure = true)
        toastLong("닉네임을 바꿨어요")
        return true
    }

    /**
     * 상위 활동 공유 토글(설정 탭): 기본 꺼짐. 켜면 지금 쓰는 앱을
     * 자동으로 감지해 "○○ 하는 중"으로 서버에 동기화하고, 끄면
     * 감지를 멈추고 서버 문구(상위·세부)도 즉시 지운다.
     * 눈 토글(세부)은 이 토글과 별개다.
     */
    private fun setActivityShare(share: Boolean) {
        Prefs.setShareActivity(this, share)
        Prefs.setActivitySyncDirty(this, true)
        if (share) {
            autoInitialScanDone = false
            if (!hasUsageAccess()) {
                toastLong(
                    "사용정보 접근을 켜야 지금 쓰는 앱이 자동으로 보여요. " +
                        "아래 버튼으로 켜 주세요",
                )
            }
            pollForegroundApp(System.currentTimeMillis(), force = true)
        } else {
            clearAutoActivity(sync = false)
        }
        syncProfileAndActivityToServer(notifyFailure = true, forceActivity = true)
        activityUiRefresh?.invoke()
        refreshActivityEyeButton()
    }

    /**
     * 세부 보이기 눈 토글: 기본 켜짐. 감으면 세부 문구를 서버에서도
     * 지우고, 상위 활동은 그대로 둔다. 상위가 꺼져 있으면 선호만
     * 저장하고 서버 전송은 하지 않는다(다른 기기 상위를 끄지 않기 위해).
     */
    private fun setActivityDetailShare(detailShare: Boolean) {
        Prefs.setShareActivityDetail(this, detailShare)
        if (!detailShare) mediaDetail = null else refreshMediaDetail()
        refreshActivityEyeButton()
        activityUiRefresh?.invoke()
        if (Prefs.shareActivity(this)) {
            Prefs.setActivitySyncDirty(this, true)
            syncProfileAndActivityToServer(notifyFailure = true, forceActivity = true)
        }
    }

    /**
     * 활동 공유 공통 설정 블록(내 캐릭터 탭 전용).
     * 자동 감지가 기본이고, 직접 적은 문구는 감지가 없을 때만 대신 쓴다.
     */
    private fun addActivityShareControls(box: LinearLayout, showManual: Boolean) {
        val shareSwitch = Switch(this).apply {
            text = "활동 공유 (기본 꺼짐)"
            isChecked = Prefs.shareActivity(this@OverlayService)
            setOnCheckedChangeListener { _, v -> setActivityShare(v) }
        }
        box.addView(shareSwitch)
        val statusNote = noteText("")
        box.addView(statusNote)
        val permissionButton = Button(this).apply {
            text = "사용정보 접근 켜기"
            setOnClickListener {
                runCatching { startActivity(UsageAccess.settingsIntent()) }
                    .onFailure { toastLong("설정 화면을 열지 못했어요") }
            }
        }
        box.addView(permissionButton)
        fun refreshActivityUi() {
            val share = Prefs.shareActivity(this@OverlayService)
            if (shareSwitch.isChecked != share) {
                // 리스너를 거치지 않고 표시만 맞춘다(서버 값 채택 등).
                shareSwitch.setOnCheckedChangeListener(null)
                shareSwitch.isChecked = share
                shareSwitch.setOnCheckedChangeListener { _, v -> setActivityShare(v) }
            }
            val granted = hasUsageAccess()
            permissionButton.visibility = if (granted) View.GONE else View.VISIBLE
            statusNote.text = when {
                !share ->
                    "켜면 지금 쓰는 앱이 \"카카오톡 하는 중\"처럼 자동으로 떠요. " +
                        "그룹 멤버가 내 캐릭터를 눌렀을 때만 보여요." +
                        if (granted) "" else " 자동 감지에는 사용정보 접근이 필요해요."
                !granted ->
                    "사용정보 접근이 꺼져 있어 지금 쓰는 앱을 알 수 없어요. " +
                        "켜면 모든 앱이 이름 그대로 자동으로 보여요."
                autoActivityText != null ->
                    "지금은 \"" +
                        (AutoActivityLogic.composeActivity(
                            autoActivityText, desiredActivityDetail(),
                        ) ?: autoActivityText) +
                        "\"으로 보여요. 상대가 내 캐릭터를 누를 때만 떠요." +
                        if (Prefs.shareActivityDetail(this@OverlayService)) ""
                        else " 곡명 같은 세부는 눈을 감아 숨기는 중이에요."
                else ->
                    "지금 쓰는 앱을 확인하고 있어요. 홈 화면에서는 " +
                        "앱 이름이 뜨지 않아요."
            }
        }
        activityUiRefresh = { refreshActivityUi() }
        refreshActivityUi()
        if (showManual) {
            box.addView(label("직접 적은 문구 (자동 감지가 없을 때만)"))
            box.addView(
                textFieldRow(
                    "예: 문서 작업 중",
                    Prefs.activityText(this),
                    "적용",
                ) { v ->
                    Prefs.setActivityText(this, v)
                    // 문구를 적는 것만으로 공유를 켜지 않는다.
                    if (Prefs.shareActivity(this)) {
                        Prefs.setActivitySyncDirty(this, true)
                        syncProfileAndActivityToServer(notifyFailure = true)
                    }
                    refreshActivityUi()
                },
            )
        }
    }

    // ---------- 탭: 캐릭터 ----------

    private fun buildCharacterTab(): LinearLayout {
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        box.addView(tabHeading("캐릭터"))

        // 미리보기
        val previewRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        val preview = CharacterView(this).apply {
            bare = true
            // 실제 화면 크기로 미리보기
            pixel = Prefs.pixelForLevel(Prefs.sizeLevel(this@OverlayService))
            pose = Pose.IDLE
        }
        val previewInfo = TextView(this).apply {
            textSize = 13.5f
            setTextColor(0xFF33302B.toInt())
            setPadding(dp(10), 0, 0, 0)
        }
        fun refreshPreview() {
            preview.pixel = Prefs.pixelForLevel(Prefs.sizeLevel(this@OverlayService))
            preview.alpha = Prefs.opacity(this@OverlayService) / 100f
            preview.variant = Prefs.myVariant(this@OverlayService)
            preview.bodyColor = Prefs.myBodyColor(this@OverlayService)
            val applied = Prefs.appliedCustom(this@OverlayService)
            preview.customArt = applied?.art
            preview.layoutParams = LinearLayout.LayoutParams(
                preview.spriteWidth(), preview.spriteHeight(),
            )
            preview.invalidate()
            val presenceLabel = PresenceJudge.label(effectivePresence())
            val msg = Prefs.statusMsg(this@OverlayService)
            val characterLabel = applied?.art?.name
                ?: PixelData.variantLabels[Prefs.myVariant(this@OverlayService)]
                ?: ""
            // 상대에게 보이는 내 활동 미리보기(상대 시점 그대로).
            val activityPreview = if (Prefs.shareActivity(this@OverlayService)) {
                AutoActivityLogic.composeActivity(
                    desiredActivityText(), desiredActivityDetail(),
                ) ?: "활동 공유 중"
            } else {
                "활동 비공개"
            }
            previewInfo.text = "${Prefs.statusEmoji(this@OverlayService)} " +
                "${Prefs.myName(this@OverlayService)} · $presenceLabel" +
                (if (msg.isNotBlank()) "\n$msg" else "") +
                "\n$characterLabel 캐릭터" +
                "\n상대에게: $activityPreview"
        }
        previewRow.addView(
            preview,
            LinearLayout.LayoutParams(preview.spriteWidth(), preview.spriteHeight()),
        )
        previewRow.addView(
            previewInfo,
            LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
        )
        box.addView(previewRow)

        // 내 캐릭터 표시/숨김: 맨 밑에 묻혀 있어 미리보기 바로 아래로 올렸다.
        box.addView(Switch(this).apply {
            text = "내 캐릭터 표시"
            isChecked = "나" !in Prefs.hiddenChars(this@OverlayService)
            setOnCheckedChangeListener { _, v ->
                val hidden = Prefs.hiddenChars(this@OverlayService).toMutableSet()
                if (v) hidden.remove("나") else hidden.add("나")
                Prefs.setHiddenChars(this@OverlayService, hidden)
                refreshVisibility()
                if (v) me()?.let { relocateIfOverlapping(it) }
            }
        })

        // 캐릭터 표시 설정(위치·크기·투명도·이름표)은 내 캐릭터 탭에만 둔다.
        box.addView(label("캐릭터 위치", bold = true))
        val edgeRow = ChipFlowLayout(this)
        val edgeButtons = mutableListOf<Pair<Edge, Button>>()
        fun paintEdgeButtons() {
            val cur = cachedEdge()
            edgeButtons.forEach { (edge, btn) ->
                with(UiTheme) { btn.paintChip(edge == cur) }
            }
        }
        listOf(Edge.BOTTOM to "하단", Edge.TOP to "상단", Edge.LEFT to "좌측", Edge.RIGHT to "우측")
            .forEach { (edge, name) ->
                val btn = Button(this).apply {
                    text = name
                    isAllCaps = false
                    minWidth = 0
                    minimumWidth = 0
                    minHeight = dp(36)
                    minimumHeight = dp(36)
                    setSingleLine(false)
                    ellipsize = null
                    breakStrategy = Layout.BREAK_STRATEGY_SIMPLE
                    gravity = Gravity.CENTER
                    setPadding(dp(14), dp(3), dp(14), dp(3))
                    setOnClickListener {
                        Prefs.setEdge(this@OverlayService, edge)
                        // 위치 버튼을 누르면 고정이 전부 풀리고 전원이
                        // 그 가장자리로 걸어간다(같은 위치를 다시 눌러도 마찬가지).
                        moveAllToEdge(edge)
                        applyAppearance()
                        paintEdgeButtons()
                    }
                }
                edgeButtons.add(edge to btn)
                edgeRow.addView(btn)
            }
        paintEdgeButtons()
        box.addView(edgeRow)
        box.addView(noteText("끌어서 이동 · 길게 누르면 내 화면에서만 고정"))

        // 크기 5단계 + 실제 크기 미리보기
        val sizeNames = listOf("아주 작게", "작게", "보통", "크게", "아주 크게")
        val sizePreviewRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, dp(2), 0, dp(2))
        }
        val sizePreview = CharacterView(this).apply {
            bare = true
            pose = Pose.IDLE
            variant = Prefs.myVariant(this@OverlayService)
            bodyColor = Prefs.myBodyColor(this@OverlayService)
            customArt = Prefs.appliedCustom(this@OverlayService)?.art
            pixel = Prefs.pixelForLevel(Prefs.sizeLevel(this@OverlayService))
            alpha = Prefs.opacity(this@OverlayService) / 100f
        }
        val sizePreviewLabel = TextView(this).apply {
            text = "실제 크기 미리보기"
            textSize = 12.5f
            setTextColor(0xFF6F675E.toInt())
            setPadding(dp(10), 0, 0, 0)
        }
        fun refreshSizePreview() {
            sizePreview.pixel =
                Prefs.pixelForLevel(Prefs.sizeLevel(this@OverlayService))
            sizePreview.alpha = Prefs.opacity(this@OverlayService) / 100f
            sizePreview.layoutParams = LinearLayout.LayoutParams(
                sizePreview.spriteWidth(), sizePreview.spriteHeight(),
            )
            sizePreview.invalidate()
        }
        sizePreviewRow.addView(
            sizePreview,
            LinearLayout.LayoutParams(
                sizePreview.spriteWidth(), sizePreview.spriteHeight(),
            ),
        )
        sizePreviewRow.addView(sizePreviewLabel)
        box.addView(
            sliderRow(
                "캐릭터 크기", 0, 4, Prefs.sizeLevel(this),
                { sizeNames[it] },
            ) { v ->
                Prefs.setSizeLevel(this, v)
                applyAppearance()
                refreshSizePreview()
                refreshPreview()
            },
        )
        box.addView(sizePreviewRow)

        // 투명도
        box.addView(
            sliderRow("캐릭터 투명도", 30, 100, Prefs.opacity(this), { "$it%" }) { v ->
                Prefs.setOpacity(this, v)
                applyAppearance()
                refreshSizePreview()
                refreshPreview()
            },
        )

        box.addView(Switch(this).apply {
            text = "이름표 표시"
            isChecked = Prefs.nameplate(this@OverlayService)
            setOnCheckedChangeListener { _, v ->
                Prefs.setNameplate(this@OverlayService, v)
                applyAppearance()
            }
        })

        // 캐릭터 종류·색상 선택 셀은 최소 높이를 통일하되, 큰 글씨에서
        // 라벨이 두 줄이 되면 셀도 함께 늘어난다(고정 높이로 자르지 않음).
        val selectionCellMinHeight = dp(54)
        // 캐릭터 종류 고르기
        box.addView(label("내 캐릭터 고르기", bold = true))
        // 종류가 8종이라 한 줄에 다 넣으면 미니 캐릭터가 잘린다. 4개씩 줄바꿈.
        val variantRows = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val variantCells = mutableListOf<Pair<String, LinearLayout>>()
        val variantMinis = mutableListOf<CharacterView>()
        fun paintVariantCells() {
            val cur = Prefs.myVariant(this@OverlayService)
            // 자체 캐릭터 적용 중이면 프리셋 선택 표시를 풀어 둔다.
            val customApplied = Prefs.appliedCustom(this@OverlayService) != null
            variantCells.forEach { (variant, cell) ->
                val selected = !customApplied && variant == cur
                cell.background = with(UiTheme) {
                    if (selected) {
                        roundBg(UiTheme.SELECTED_TINT, UiTheme.SELECTED, 14, 2)
                    } else {
                        roundBg(UiTheme.CARD, UiTheme.CARD_BORDER, 14, 1)
                    }
                }
                cell.elevation = dp(if (selected) 3 else 1).toFloat()
            }
        }
        PixelData.variantLabels.keys.chunked(4).forEach { chunk ->
            val variantRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
            chunk.forEach { variant ->
                val cell = LinearLayout(this).apply {
                    orientation = LinearLayout.VERTICAL
                    gravity = Gravity.CENTER_HORIZONTAL
                    minimumHeight = selectionCellMinHeight
                    setPadding(dp(4), dp(4), dp(4), dp(4))
                    setOnClickListener {
                        // 프리셋을 고르면 자체 캐릭터 적용은 해제된다.
                        Prefs.setMyVariant(this@OverlayService, variant)
                        Prefs.setAppliedCustom(this@OverlayService, null)
                        syncMyCharacterToServer()
                        applyAppearance()
                        paintVariantCells()
                        refreshPreview()
                    }
                }
                val mini = CharacterView(this).apply {
                    bare = true
                    pixel = 2
                    this.variant = variant
                    bodyColor = Prefs.myBodyColor(this@OverlayService)
                    pose = Pose.IDLE
                }
                variantMinis.add(mini)
                cell.addView(
                    mini,
                    LinearLayout.LayoutParams(mini.spriteWidth(), mini.spriteHeight()),
                )
                cell.addView(TextView(this).apply {
                    text = PixelData.variantLabels[variant] ?: variant
                    textSize = 13f
                    setTextColor(0xFF33302B.toInt())
                    gravity = Gravity.CENTER
                    layoutParams = LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.MATCH_PARENT,
                        LinearLayout.LayoutParams.WRAP_CONTENT,
                    )
                })
                variantCells.add(variant to cell)
                variantRow.addView(
                    cell,
                    LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                        .apply { setMargins(dp(4), dp(4), dp(4), dp(4)) },
                )
            }
            variantRows.addView(variantRow)
        }
        paintVariantCells()
        box.addView(variantRows)

        // 몸통 색 고르기: 위 캐릭터 종류 줄과 같은 셀 크기(4개씩, 같은 높이).
        box.addView(label("몸통 색", bold = true))
        val colorRows = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        val colorCircles = mutableListOf<Pair<Int, TextView>>()
        val colorCells = mutableListOf<Pair<Int, LinearLayout>>()
        fun paintColorCells() {
            val cur = Prefs.myBodyColor(this@OverlayService)
            colorCircles.forEach { (color, circle) ->
                circle.background = GradientDrawable().apply {
                    shape = GradientDrawable.OVAL
                    setColor(if (color == 0) 0xFFFFFCF7.toInt() else color)
                    setStroke(
                        if (color == cur) dp(3) else dp(1),
                        if (color == cur) 0xFF40322C.toInt() else 0xFFE4DAD0.toInt(),
                    )
                }
                circle.alpha = 1f
            }
            colorCells.forEach { (color, cell) ->
                cell.background = with(UiTheme) {
                    if (color == cur) {
                        roundBg(UiTheme.SELECTED_TINT, UiTheme.SELECTED, 14, 2)
                    } else {
                        roundBg(UiTheme.CARD, UiTheme.CARD_BORDER, 14, 1)
                    }
                }
                cell.elevation = dp(if (color == cur) 3 else 1).toFloat()
            }
        }
        fun addColorCell(row: LinearLayout, color: Int, text: String) {
            val cell = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                gravity = Gravity.CENTER_HORIZONTAL
                minimumHeight = selectionCellMinHeight
                setPadding(dp(4), dp(4), dp(4), dp(4))
                setOnClickListener {
                    // 몸통 색을 고르면 프리셋으로 돌아간다(자체 캐릭터 해제).
                    Prefs.setMyBodyColor(this@OverlayService, color)
                    Prefs.setAppliedCustom(this@OverlayService, null)
                    syncMyCharacterToServer()
                    applyAppearance()
                    paintColorCells()
                    paintVariantCells()
                    variantMinis.forEach {
                        it.bodyColor = color
                        it.invalidate()
                    }
                    refreshPreview()
                }
            }
            val circle = TextView(this).apply { gravity = Gravity.CENTER }
            colorCircles.add(color to circle)
            cell.addView(circle, LinearLayout.LayoutParams(dp(32), dp(32)))
            cell.addView(TextView(this).apply {
                this.text = text
                textSize = 13f
                setTextColor(0xFF33302B.toInt())
                gravity = Gravity.CENTER
            })
            colorCells.add(color to cell)
            row.addView(
                cell,
                LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                    .apply { setMargins(dp(4), dp(4), dp(4), dp(4)) },
            )
        }
        (listOf(0 to "기본") + PixelData.characterColors.map { it.second to it.first })
            .chunked(4).forEach { chunk ->
                val colorRow = LinearLayout(this).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                }
                chunk.forEach { (color, text) -> addColorCell(colorRow, color, text) }
                // 마지막 줄도 위 줄과 같은 셀 너비를 유지한다.
                repeat(4 - chunk.size) {
                    colorRow.addView(
                        View(this).apply { minimumHeight = selectionCellMinHeight },
                        LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                            .apply { setMargins(dp(4), dp(4), dp(4), dp(4)) },
                    )
                }
                colorRows.addView(colorRow)
            }
        paintColorCells()
        box.addView(colorRows)

        // 자체 캐릭터: 도트 에디터로 만들거나 공유 탭에서 골라 적용한다.
        box.addView(label("내 도트 캐릭터", bold = true))
        val appliedNow = Prefs.appliedCustom(this)
        box.addView(noteText(
            if (appliedNow != null) {
                "\"${appliedNow.art.name}\" 캐릭터를 쓰는 중이에요. " +
                    "위에서 프리셋 종류나 몸통 색을 고르면 프리셋으로 돌아가요."
            } else {
                "직접 그리거나 다른 사람이 공유한 캐릭터를 골라 적용할 수 있어요."
            },
        ))
        val customBtnRow = ChipFlowLayout(this)
        fun openCharacterScreen(intent: Intent) {
            closeSettings()
            startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
        listOf(
            "도트 만들기" to CharacterEditorActivity.newIntent(this),
            "공유 캐릭터" to CharacterShareActivity.intent(
                this, CharacterShareActivity.TAB_SHARE,
            ),
            "내 캐릭터" to CharacterShareActivity.intent(
                this, CharacterShareActivity.TAB_MY,
            ),
        ).forEach { (text, intent) ->
            customBtnRow.addView(
                Button(this).apply {
                    this.text = text
                    textSize = 13f
                    isAllCaps = false
                    minWidth = 0
                    minimumWidth = 0
                    minHeight = dp(36)
                    minimumHeight = dp(36)
                    setSingleLine(false)
                    ellipsize = null
                    breakStrategy = Layout.BREAK_STRATEGY_SIMPLE
                    gravity = Gravity.CENTER
                    setPadding(dp(14), dp(3), dp(14), dp(3))
                    setOnClickListener { openCharacterScreen(intent) }
                },
            )
        }
        box.addView(customBtnRow)

        // 상주 주민 목록: 표시/숨김만. 활동은 캐릭터를 눌렀을 때만 보인다. 공·커지기·고정은 제스처로만 한다.
        box.addView(label("상주 주민", bold = true))
        box.addView(noteText("주민은 실제 사람이 아니에요. 상대 탭=말랑공, 내 캐릭터 더블탭=커지기."))
        defs.filter { it.name != "나" }.forEach { def ->
            val headRow = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                setPadding(0, dp(6), 0, 0)
            }
            headRow.addView(
                TextView(this).apply {
                    val resident = NowPackage.resident(def.name)
                    // 활동 문구는 상시 표시하지 않는다(캐릭터를 눌렀을 때만).
                    text = "${def.emoji} ${def.name}" +
                        (resident?.let { "\n${it.personality}" } ?: "")
                    textSize = 14f
                    setTypeface(typeface, android.graphics.Typeface.BOLD)
                    setTextColor(0xFF33302B.toInt())
                },
                LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
            )
            headRow.addView(Switch(this).apply {
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply { setMargins(dp(8), dp(4), 0, dp(4)) }
                text = "표시"
                isChecked = def.name !in Prefs.hiddenChars(this@OverlayService)
                setOnCheckedChangeListener { _, v ->
                    val hidden = Prefs.hiddenChars(this@OverlayService).toMutableSet()
                    if (v) hidden.remove(def.name) else hidden.add(def.name)
                    Prefs.setHiddenChars(this@OverlayService, hidden)
                    refreshVisibility()
                    if (v) actors.firstOrNull { it.name == def.name }
                        ?.let { relocateIfOverlapping(it) }
                }
            })
            box.addView(headRow)
        }
        // 순서·앱별 숨기기·손님/스냅샷 카드는 캐릭터 관련이라
        // 내 캐릭터 탭 맨 아래 고급 구역에 둔다(위계 강등 유지).
        box.addView(Switch(this).apply {
            text = "조용히 모드 (자동 말풍선·답장 끄기)"
            isChecked = Prefs.quiet(this@OverlayService)
            setOnCheckedChangeListener { _, v ->
                Prefs.setQuiet(this@OverlayService, v)
                refreshPrefsCache(force = true)
            }
        })
        advancedSection(box, "고급 · 순서·숨기기·손님 카드") { section ->
        // 앞뒤 순서
        section.addView(label("앞뒤 순서 (위가 맨 앞)", bold = true))
        val orderBox = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        fun rebuildOrder() {
            orderBox.removeAllViews()
            val order = Prefs.order(this@OverlayService)
                .filter { name -> defs.any { it.name == name } } +
                defs.map { it.name }.filter { it !in Prefs.order(this@OverlayService) }
            order.forEachIndexed { index, name ->
                val row = LinearLayout(this@OverlayService).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                }
                row.addView(
                    TextView(this@OverlayService).apply {
                        text = "${index + 1}. ${displayNameFor(name)}"
                        textSize = 15f
                        setTextColor(0xFF33302B.toInt())
                    },
                    LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
                )
                row.addView(Button(this@OverlayService).apply {
                    text = "위"
                    textSize = 13f
                    contentDescription = "위로"
                    setCompoundDrawablesWithIntrinsicBounds(
                        lineIconDrawable(LineIcon.CHEVRON_UP, sizeDp = 18),
                        null, null, null,
                    )
                    minWidth = 0
                    minimumWidth = 0
                    minHeight = dp(36)
                    minimumHeight = dp(36)
                    setPadding(dp(14), dp(3), dp(14), dp(3))
                    compoundDrawablePadding = dp(2)
                    isEnabled = index > 0
                    setOnClickListener {
                        val next = order.toMutableList()
                        val tmp = next[index - 1]; next[index - 1] = next[index]; next[index] = tmp
                        Prefs.setOrder(this@OverlayService, next)
                        attachActorsInOrder()
                        refreshVisibility()
                        rebuildOrder()
                    }
                }, LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT, dp(36),
                ).apply {
                    setMargins(dp(8), dp(4), 0, dp(4))
                })
                row.addView(Button(this@OverlayService).apply {
                    text = "아래"
                    textSize = 13f
                    contentDescription = "아래로"
                    setCompoundDrawablesWithIntrinsicBounds(
                        lineIconDrawable(LineIcon.CHEVRON_DOWN, sizeDp = 18),
                        null, null, null,
                    )
                    minWidth = 0
                    minimumWidth = 0
                    minHeight = dp(36)
                    minimumHeight = dp(36)
                    setPadding(dp(14), dp(3), dp(14), dp(3))
                    compoundDrawablePadding = dp(2)
                    isEnabled = index < order.size - 1
                    setOnClickListener {
                        val next = order.toMutableList()
                        val tmp = next[index + 1]; next[index + 1] = next[index]; next[index] = tmp
                        Prefs.setOrder(this@OverlayService, next)
                        attachActorsInOrder()
                        refreshVisibility()
                        rebuildOrder()
                    }
                }, LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT, dp(36),
                ).apply {
                    setMargins(dp(8), dp(4), 0, dp(4))
                })
                orderBox.addView(row)
            }
            wrapSettingsText(orderBox)
        }
        rebuildOrder()
        section.addView(orderBox)

        // 레이어 한계 + 앱별 숨기기
        section.addView(label("레이어와 앱별 숨기기", bold = true))
        section.addView(noteText(
            "안드로이드 오버레이는 항상 다른 앱보다 위에 떠요. " +
                "특정 앱 창 아래로 넣는 건 OS가 막아서 안 돼요. " +
                "대신 위에서 캐릭터끼리 앞뒤를 바꾸거나, 아래처럼 특정 앱에서는 " +
                "캐릭터를 통째로 숨길 수 있어요.",
        ))
        val usageGranted = hasUsageAccess()
        section.addView(Switch(this).apply {
            text = "특정 앱에서 숨기기" + if (usageGranted) "" else " (사용정보 접근 필요)"
            isChecked = Prefs.hideInApps(this@OverlayService)
            setOnCheckedChangeListener { _, v ->
                Prefs.setHideInApps(this@OverlayService, v)
                refreshPrefsCache(force = true)
                if (!v && hiddenByApp) {
                    hiddenByApp = false
                    refreshVisibility()
                    wakeTick()
                }
            }
        })
        if (!usageGranted) {
            section.addView(Button(this).apply {
                text = "사용정보 접근 켜기"
                setOnClickListener {
                    runCatching { startActivity(UsageAccess.settingsIntent()) }
                }
            })
        }
        val currentPkg = foregroundPkg
        section.addView(TextView(this).apply {
            text = "지금 앞에 있는 앱: " + (currentPkg?.let { appLabel(it) } ?: "알 수 없음")
            textSize = 13f
            setTextColor(0xFF6F675E.toInt())
            setPadding(0, dp(8), 0, 0)
        })
        if (currentPkg != null && currentPkg != packageName) {
            val inList = currentPkg in Prefs.hiddenApps(this)
            section.addView(Button(this).apply {
                text = if (inList) "이 앱 숨김 목록에서 빼기" else "이 앱에서는 캐릭터 숨기기"
                setOnClickListener {
                    val apps = Prefs.hiddenApps(this@OverlayService).toMutableSet()
                    if (inList) apps.remove(currentPkg) else apps.add(currentPkg)
                    Prefs.setHiddenApps(this@OverlayService, apps)
                    Prefs.setHideInApps(this@OverlayService, true)
                    rebuildSettingsContent()
                }
            })
        }
        val hiddenApps = Prefs.hiddenApps(this)
        if (hiddenApps.isNotEmpty()) {
            section.addView(label("숨기는 앱 목록"))
            hiddenApps.forEach { pkg ->
                val row = LinearLayout(this).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                }
                row.addView(
                    TextView(this).apply {
                        text = appLabel(pkg)
                        textSize = 14f
                        setTextColor(0xFF33302B.toInt())
                    },
                    LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
                )
                row.addView(Button(this).apply {
                    layoutParams = LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.WRAP_CONTENT,
                        LinearLayout.LayoutParams.WRAP_CONTENT,
                    ).apply { setMargins(dp(8), dp(4), 0, dp(4)) }
                    text = "빼기"
                    setOnClickListener {
                        Prefs.setHiddenApps(
                            this@OverlayService,
                            Prefs.hiddenApps(this@OverlayService) - pkg,
                        )
                        rebuildSettingsContent()
                    }
                })
                section.addView(row)
            }
        }
        // 아래쪽 강등 구역: 손님·스냅샷 카드.
        addGuestCardBlock(section)
        addSnapshotBlock(section)
        }

        refreshPreview()
        return box
    }


    /**
     * 손님 캐릭터 카드: 내 종류·색·이름·한마디만 담은 MORAK-GUEST. 코드를
     * 만들어 복사하거나, 받은 코드를 붙여넣어 확인 후 초대한다.
     * 개수·시각·활동은 담지 않는다. 손님은 하루 머문다.
     */
    private fun addGuestCardBlock(box: LinearLayout) {
        box.addView(label("손님 캐릭터 카드", bold = true))
        box.addView(noteText(
            "내 캐릭터 카드 코드를 친구에게 보내면, 친구 무대에 " +
                "\"○월○일에 온 손님\"으로 하루 머물러요. " +
                "활동 정보는 카드에 들어가지 않아요.",
        ))
        val lineEdit = EditText(this).apply {
            hint = "한마디 (최대 ${NowPackage.GUEST_LINE_MAX}자)"
            setText(Prefs.statusMsg(this@OverlayService))
            minHeight = dp(40)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            )
            setSingleLine(true)
            textSize = 14f
        }
        box.addView(lineEdit)
        fun myCard(): NowPackage.GuestCard = NowPackage.guestCard(
            variant = Prefs.myVariant(this),
            colorArgb = Prefs.myBodyColor(this),
            name = Prefs.myName(this),
            line = lineEdit.text.toString(),
        )
        box.addView(Button(this).apply {
            text = "내 손님 카드 복사"
            setOnClickListener {
                val clip = ClipData.newPlainText(
                    "UnM 손님 카드", NowPackage.encodeGuest(myCard()),
                )
                getSystemService(ClipboardManager::class.java).setPrimaryClip(clip)
                Toast.makeText(
                    this@OverlayService, "손님 카드를 복사했어요", Toast.LENGTH_SHORT,
                ).show()
            }
        })

        val stay = Prefs.guestStay(this)
        if (stay != null &&
            NowPackage.guestActive(stay.arrivedAtMs, System.currentTimeMillis())
        ) {
            box.addView(noteText(
                "지금 머무는 손님: ${stay.card.name} · " +
                    NowPackage.guestArrivedLabel(
                        java.time.Instant.ofEpochMilli(stay.arrivedAtMs)
                            .atZone(zone()).toLocalDate(),
                    ),
            ))
            box.addView(Button(this).apply {
                text = "답장 카드 복사"
                setOnClickListener {
                    val reply = myCard().copy(
                        line = lineEdit.text.toString().ifBlank { "잘 머물다 가요" },
                    )
                    val clip = ClipData.newPlainText(
                        "UnM 손님 카드", NowPackage.encodeGuest(reply),
                    )
                    getSystemService(ClipboardManager::class.java)
                        .setPrimaryClip(clip)
                    Toast.makeText(
                        this@OverlayService, "답장 카드를 복사했어요",
                        Toast.LENGTH_SHORT,
                    ).show()
                }
            })
        }

        val importEdit = EditText(this).apply {
            hint = "MORAK-GUEST 코드 붙여넣기"
            minHeight = dp(40)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            )
            setSingleLine(true)
            textSize = 13f
        }
        box.addView(importEdit)
        val confirmBox = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            visibility = View.GONE
        }
        val feedback = TextView(this).apply {
            textSize = 13f
            setTextColor(0xFF6F675E.toInt())
            setPadding(0, dp(4), 0, dp(4))
        }
        box.addView(Button(this).apply {
            text = "손님 카드 확인"
            setOnClickListener {
                val card = NowPackage.decodeGuest(importEdit.text.toString())
                confirmBox.removeAllViews()
                if (card == null) {
                    confirmBox.visibility = View.GONE
                    feedback.text = "카드를 읽지 못했어요. MORAK-GUEST. 로 " +
                        "시작하는 코드 전체를 붙여넣어 주세요."
                    return@setOnClickListener
                }
                // 표시 전 확인: 이름·종류·한마디를 그대로 보여주고 초대받는다.
                feedback.text = ""
                val preview = CharacterView(this@OverlayService).apply {
                    bare = true; pixel = 3; pose = Pose.IDLE
                    variant = card.variant
                    bodyColor = card.colorArgb
                }
                confirmBox.addView(
                    preview,
                    LinearLayout.LayoutParams(
                        preview.spriteWidth(), preview.spriteHeight(),
                    ),
                )
                confirmBox.addView(noteText(
                    "${card.name} · " +
                        "${PixelData.variantLabels[card.variant] ?: card.variant}" +
                        (if (card.line.isNotBlank()) "\n\"${card.line}\"" else "") +
                        "\n초대하면 오늘 온 손님으로 하루 머물러요.",
                ))
                val row = ChipFlowLayout(this@OverlayService)
                row.addView(
                    Button(this@OverlayService).apply {
                        text = "무대에 초대"
                        setOnClickListener {
                            Prefs.setGuestStay(
                                this@OverlayService, card,
                                System.currentTimeMillis(),
                            )
                            syncGuestActor(announce = true)
                            Toast.makeText(
                                this@OverlayService,
                                "${card.name} 님이 손님으로 왔어요",
                                Toast.LENGTH_SHORT,
                            ).show()
                            rebuildSettingsContent()
                        }
                    },
                )
                row.addView(
                    Button(this@OverlayService).apply {
                        text = "취소"
                        setOnClickListener { confirmBox.visibility = View.GONE }
                    },
                )
                confirmBox.addView(row)
                wrapSettingsText(confirmBox)
                confirmBox.visibility = View.VISIBLE
            }
        })
        box.addView(confirmBox)
        box.addView(feedback)
    }

    /**
     * 스냅샷 카드: 장면을 이미지로 그려 공유한다.
     * 개수·페이스메이커는 기본 제외이고, 명시 선택했을 때만 포함한다.
     * 오버레이 화면을 그대로 캡처하는 게 아니라 장면을 다시 그리는
     * 방식이라 다른 앱 화면은 들어가지 않는다.
     */
    private fun addSnapshotBlock(box: LinearLayout) {
        box.addView(label("장면 스냅샷 카드", bold = true))
        // 개수·요즘의 나 포함 선택지는 감연 캠페인을 켰을 때만 보인다.
        val campaign = Prefs.campaignOn(this)
        box.addView(noteText(
            if (campaign) {
                "지금 무대 장면을 이미지로 만들어 공유해요. " +
                    "개수와 요즘의 나는 기본으로 빠지고, 아래를 켰을 때만 들어가요."
            } else {
                "지금 무대 장면을 이미지로 만들어 공유해요."
            },
        ))
        var includePace = false
        if (campaign) {
            box.addView(Switch(this).apply {
                text = "요즘의 나·개수 포함"
                isChecked = false
                setOnCheckedChangeListener { _, v -> includePace = v }
            })
        }
        box.addView(Button(this).apply {
            text = "장면 카드 공유"
            setOnClickListener { shareSnapshot(includePace) }
        })
    }

    private fun shareSnapshot(includePace: Boolean) {
        runCatching {
            val width = 1080
            val height = 1080
            val bitmap = android.graphics.Bitmap.createBitmap(
                width, height, android.graphics.Bitmap.Config.ARGB_8888,
            )
            val canvas = Canvas(bitmap)
            val month = java.time.LocalDate.now(zone()).monthValue
            val bg = Paint().apply {
                shader = android.graphics.LinearGradient(
                    0f, 0f, 0f, height.toFloat(),
                    0xFFF7F3EE.toInt(), NowPackage.seasonTintArgb(month),
                    android.graphics.Shader.TileMode.CLAMP,
                )
            }
            canvas.drawRect(0f, 0f, width.toFloat(), height.toFloat(), bg)
            val titlePaint = Paint().apply {
                isAntiAlias = true
                color = 0xFF33302B.toInt()
                textSize = 54f
                typeface = android.graphics.Typeface.DEFAULT_BOLD
                textAlign = Paint.Align.CENTER
            }
            canvas.drawText("UnM", width / 2f, 130f, titlePaint)
            val subPaint = Paint().apply {
                isAntiAlias = true
                color = 0xFF6F675E.toInt()
                textSize = 34f
                textAlign = Paint.Align.CENTER
            }
            canvas.drawText(
                NowPackage.seasonLine(month), width / 2f, 190f, subPaint,
            )
            val visible = actors.filter { it.view.visibility == View.VISIBLE }
            val records = Prefs.quitRecords(this)
            val now = System.currentTimeMillis()
            // 기록 3일 전에는 포함을 선택해도 요즘의 나를 그리지 않는다.
            val showPace = includePace &&
                Prefs.quitMode(this) != QuitMode.MESSENGER &&
                QuitDomain.pace(records, now, zone()) != null
            val cellW = width / maxOf(1, visible.size + if (showPace) 1 else 0)
            visible.forEachIndexed { i, actor ->
                drawSnapshotCharacter(
                    canvas, actor.view.variant, actor.view.bodyColor,
                    displayNameFor(actor.name),
                    cellW * i + cellW / 2f, height * 0.72f,
                    desaturate = false,
                    bubble = actor.view.bubble,
                    customArt = actor.view.customArt,
                    cellWidth = cellW.toFloat(),
                )
            }
            if (showPace) {
                drawSnapshotCharacter(
                    canvas, Prefs.myVariant(this), Prefs.myBodyColor(this),
                    "요즘의 나",
                    cellW * visible.size + cellW / 2f, height * 0.72f,
                    desaturate = true,
                    customArt = Prefs.appliedCustom(this)?.art,
                    cellWidth = cellW.toFloat(),
                )
                QuitDomain.paceRangeText(records, now, zone())?.let { paceText ->
                    canvas.drawText(paceText, width / 2f, height - 90f, subPaint)
                }
            }
            val dir = java.io.File(cacheDir, "snapshot").apply { mkdirs() }
            val file = java.io.File(dir, "scene.png")
            java.io.FileOutputStream(file).use { out ->
                bitmap.compress(android.graphics.Bitmap.CompressFormat.PNG, 100, out)
            }
            val uri = android.net.Uri.parse(
                "content://com.morakmorak.overlay.apkprovider/snapshot/scene.png",
            )
            val intent = Intent(Intent.ACTION_SEND).apply {
                type = "image/png"
                putExtra(Intent.EXTRA_STREAM, uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(
                Intent.createChooser(intent, "장면 카드 공유")
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            )
        }.onFailure {
            Toast.makeText(this, "장면 카드를 만들지 못했어요", Toast.LENGTH_SHORT)
                .show()
        }
    }

    private fun drawSnapshotCharacter(
        canvas: Canvas, variant: String, bodyColor: Int, name: String,
        centerX: Float, baseY: Float, desaturate: Boolean,
        bubble: String? = null,
        customArt: CustomCharacterArt? = null,
        cellWidth: Float = 360f,
    ) {
        val view = CharacterView(this).apply {
            bare = true
            pixel = 9
            pose = Pose.IDLE
            this.variant = variant
            this.bodyColor = bodyColor
            this.customArt = customArt
            this.desaturate = desaturate
            seasonTint = NowPackage.seasonTintArgb(
                java.time.LocalDate.now(zone()).monthValue,
            )
        }
        val w = view.spriteWidth()
        val h = view.spriteHeight()
        view.measure(
            View.MeasureSpec.makeMeasureSpec(w, View.MeasureSpec.EXACTLY),
            View.MeasureSpec.makeMeasureSpec(h, View.MeasureSpec.EXACTLY),
        )
        view.layout(0, 0, w, h)
        canvas.save()
        canvas.translate(centerX - w / 2f, baseY - h)
        view.draw(canvas)
        canvas.restore()
        val namePaint = Paint().apply {
            isAntiAlias = true
            color = 0xFF33302B.toInt()
            textSize = 36f
            textAlign = Paint.Align.CENTER
        }
        // 긴 닉네임이 옆 칸·이미지 밖으로 나가지 않게 칸 너비에 맞춰 줄인다.
        val nameW = namePaint.measureText(name)
        if (nameW > cellWidth - 16f && nameW > 0f) {
            namePaint.textSize =
                maxOf(18f, 36f * (cellWidth - 16f) / nameW)
        }
        canvas.drawText(name, centerX, baseY + 52f, namePaint)
        if (!bubble.isNullOrBlank()) {
            val bubblePaint = Paint().apply {
                isAntiAlias = true
                color = 0xFFFFFCF7.toInt()
            }
            val bubbleTextPaint = Paint().apply {
                isAntiAlias = true
                color = 0xFF33302B.toInt()
                textSize = 32f
                textAlign = Paint.Align.CENTER
            }
            var textW = bubbleTextPaint.measureText(bubble)
            val maxBoxW = canvas.width - 40f
            if (textW + 44f > maxBoxW && textW > 0f) {
                bubbleTextPaint.textSize =
                    maxOf(18f, 32f * (maxBoxW - 44f) / textW)
                textW = bubbleTextPaint.measureText(bubble)
            }
            val boxW = minOf(textW + 44f, maxBoxW)
            val boxH = 62f
            val left = (centerX - boxW / 2f)
                .coerceIn(20f, maxOf(20f, canvas.width - boxW - 20f))
            val top = baseY - h - boxH - 18f
            canvas.drawRoundRect(
                android.graphics.RectF(left, top, left + boxW, top + boxH),
                28f, 28f, bubblePaint,
            )
            canvas.drawText(bubble, left + boxW / 2f, top + 42f, bubbleTextPaint)
        }
    }

    /**
     * 활동·음악 공유 설정(내 캐릭터 탭). 상위 활동은 기본 꺼짐이고
     * 켜면 기본으로 보이며, 세부(곡명)는 눈 토글 기본 켜짐이다.
     * 그룹 멤버가 내 캐릭터를 눌렀을 때만 말풍선으로 보인다.
     */
    private fun addActivityMusicBlock(box: LinearLayout) {
        box.addView(label("활동 · 음악 공유", bold = true))
        addActivityShareControls(box, showManual = true)
        val detailSwitch = Switch(this).apply {
            text = "세부 활동 보이기 (눈 토글, 기본 켜짐)"
            isChecked = Prefs.shareActivityDetail(this@OverlayService)
            setOnCheckedChangeListener { _, v -> setActivityDetailShare(v) }
        }
        activityDetailSwitch = detailSwitch
        box.addView(detailSwitch)
        box.addView(noteText(
            "눈을 뜨면 곡명·영상 제목 같은 세부까지 함께 보여요. " +
                "감으면 세부만 숨고 앱 이름은 그대로 보여요. " +
                "채팅 입력 옆 눈 버튼으로도 바꿀 수 있어요.",
        ))
        fun syncDetailIfSharing() {
            // 곡명 변경은 세부 변경이다. 상위+눈이 켜진 경우에만 서버로.
            if (Prefs.shareActivity(this@OverlayService)) {
                Prefs.setActivitySyncDirty(this@OverlayService, true)
                syncProfileAndActivityToServer(notifyFailure = true)
            }
            activityUiRefresh?.invoke()
        }
        box.addView(Switch(this).apply {
            text = "음악 공유 (세부 곡명)"
            isChecked = Prefs.shareMusic(this@OverlayService)
            setOnCheckedChangeListener { _, v ->
                Prefs.setShareMusic(this@OverlayService, v)
                syncDetailIfSharing()
            }
        })
        box.addView(textFieldRow("예: 잔잔한 피아노", Prefs.musicText(this), "적용") { v ->
            Prefs.setMusicText(this, v)
            if (v.isNotBlank()) Prefs.setShareMusic(this, true)
            syncDetailIfSharing()
        })
        box.addView(noteText("곡 링크는 선택이에요. 비우면 이름 검색으로 열려요."))
        box.addView(textFieldRow(
            "곡 링크 (선택)",
            Prefs.musicUrl(this),
            "적용",
        ) { v ->
            Prefs.setMusicUrl(this, v)
            syncDetailIfSharing()
        })
        // 미디어 세션 연결(선택): 재생 중인 곡·영상 제목을 자동으로
        // 세부로 쓴다. 알림 내용은 읽지 않고, 눈이 감기면 읽지 않는다.
        val mediaNote = noteText("")
        box.addView(mediaNote)
        val mediaButton = Button(this).apply {
            text = "미디어 세션 연결하기 (선택)"
            setOnClickListener {
                runCatching { startActivity(MediaDetail.settingsIntent()) }
                    .onFailure { toastLong("설정 화면을 열지 못했어요") }
            }
        }
        box.addView(mediaButton)
        fun refreshMediaUi() {
            val granted = MediaDetail.hasAccess(this@OverlayService)
            mediaButton.visibility = if (granted) View.GONE else View.VISIBLE
            mediaNote.text = if (granted) {
                "미디어 세션 연결됨 · 재생 중인 곡·영상 제목이 세부로 " +
                    "자동으로 떠요(눈을 뜬 경우에만 읽어요)."
            } else {
                "연결하면 재생 중인 곡·영상 제목이 세부로 자동으로 떠요. " +
                    "알림 내용은 읽지 않아요."
            }
        }
        refreshMediaUi()
        box.addView(Button(this).apply {
            text = "내 세부 링크 확인하기"
            setOnClickListener {
                val link = AutoActivityLogic.detailLinkFor(
                    desiredActivityDetail(), desiredActivityDetailUrl(),
                )
                if (link == null) {
                    toastLong("보이는 세부가 없어요. 눈을 뜨고 곡을 적어 주세요")
                } else {
                    runCatching {
                        startActivity(
                            android.content.Intent(
                                android.content.Intent.ACTION_VIEW,
                                android.net.Uri.parse(link),
                            ).addFlags(
                                android.content.Intent.FLAG_ACTIVITY_NEW_TASK,
                            ),
                        )
                    }.onFailure { toastLong("링크를 열지 못했어요") }
                }
            }
        })
        box.addView(Button(this).apply {
            text = "내 활동 말풍선 보기"
            setOnClickListener { showMyActivity() }
        })

    }

    // ---------- 탭: 홈 (앱 홈과 같은 구성) ----------

    private fun summaryCard(
        title: String,
        icon: LineIcon,
        body: String,
        fill: Int = UiTheme.CARD,
        onClick: () -> Unit,
    ): LinearLayout {
        val card = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(14), dp(10), dp(14), dp(10))
            with(UiTheme) { asCard(fill, radiusDp = 18) }
            isClickable = true
            isFocusable = true
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply { setMargins(0, 0, 0, dp(12)) }
            setOnClickListener { onClick() }
        }
        val titleRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        titleRow.addView(
            LineIconView(this, icon, 0xFF6D5A7E.toInt()),
            LinearLayout.LayoutParams(dp(20), dp(20)).apply {
                setMargins(0, 0, dp(8), 0)
            },
        )
        titleRow.addView(
            TextView(this).apply {
                text = title
                textSize = 15f
                setTypeface(typeface, android.graphics.Typeface.BOLD)
                setTextColor(0xFF33302B.toInt())
            },
            LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
        )
        titleRow.addView(
            LineIconView(this, LineIcon.CHEVRON_RIGHT, UiTheme.MUTED),
            LinearLayout.LayoutParams(dp(22), dp(22)),
        )
        card.addView(titleRow)
        card.addView(TextView(this).apply {
            text = body
            textSize = 13.5f
            setTextColor(0xFF6F675E.toInt())
            setPadding(0, dp(6), 0, 0)
        })
        return card
    }

    private fun buildHomeTab(): LinearLayout {
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        box.addView(TextView(this).apply {
            text = "혼자가 아니라, 옆자리에서 함께"
            textSize = 22f
            tag = TAG_HEADING
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            setTextColor(0xFF33302B.toInt())
            setPadding(0, dp(4), 0, dp(6))
        })
        box.addView(noteText(
            "친구 캐릭터가 화면 가장자리에 떠서 채팅하고 응원해요. " +
                "내 캐릭터를 누르면 바로 한마디를 보낼 수 있어요.",
        ))
        // 업데이트 카드 (앱 홈과 같은 자리·모양)
        val updateCard = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(14), dp(12), dp(14), dp(12))
            with(UiTheme) { asCard(UiTheme.CARD_LAVENDER, radiusDp = 18) }
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply { setMargins(0, dp(8), 0, dp(12)) }
        }
        val updateText = TextView(this).apply {
            text = "현재 버전 ${Updater.currentVersionName(this@OverlayService)}"
            textSize = 14f
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            setTextColor(0xFF33302B.toInt())
        }
        updateCard.addView(updateText)
        var pendingUpdate: Updater.Info? = null
        val updateBtn = overlayPillButton("업데이트 확인", primary = true) {}
        fun startUpdate(info: Updater.Info) {
            updateBtn.isEnabled = false
            updateText.text = "새 버전 ${info.versionName} 다운로드 중 0%"
            Updater.downloadAndInstall(
                this@OverlayService, info,
                onProgress = { p -> updateText.text = "다운로드 중 $p%" },
                onError = { msg ->
                    updateText.text = msg
                    updateBtn.isEnabled = true
                    updateBtn.text = "업데이트 다시 시도"
                },
                onReady = {
                    updateText.text = "설치 확인 창에서 \"설치\"를 눌러 주세요"
                    updateBtn.isEnabled = true
                },
            )
        }
        fun checkUpdate(auto: Boolean) {
            updateBtn.isEnabled = false
            if (!auto) updateText.text = "새 버전이 있는지 확인 중"
            Updater.check(this@OverlayService) { info ->
                if (settingsPanel == null) return@check
                updateBtn.isEnabled = true
                pendingUpdate = info
                if (info == null) {
                    updateText.text = "현재 버전 " +
                        "${Updater.currentVersionName(this@OverlayService)} · 최신이에요"
                    updateBtn.text = "업데이트 확인"
                    if (!auto) toastLong("이미 최신 버전이에요")
                } else {
                    updateText.text = "새 버전 ${info.versionName}이 있어요" +
                        if (info.notes.isNotBlank()) "\n${info.notes}" else ""
                    updateBtn.text = "지금 업데이트"
                }
            }
        }
        updateBtn.setOnClickListener {
            val info = pendingUpdate
            if (info != null) startUpdate(info) else checkUpdate(auto = false)
        }
        updateCard.addView(updateBtn)
        box.addView(updateCard)
        checkUpdate(auto = true)

        val applied = Prefs.appliedCustom(this)
        val characterLabel = applied?.art?.name
            ?: PixelData.variantLabels[Prefs.myVariant(this)] ?: ""
        val statusMsg = Prefs.statusMsg(this)
        box.addView(summaryCard(
            Prefs.myName(this), LineIcon.USER,
            "${PresenceJudge.label(effectivePresence())} · $characterLabel 캐릭터" +
                if (statusMsg.isNotBlank()) "\n$statusMsg" else "",
        ) {
            settingsTab = SettingsTab.PROFILE
            rebuildSettingsContent()
        })
        val me = Auth.loadUser(this)
        val groups = if (me == null) {
            emptyList()
        } else {
            overlayGroups.ifEmpty { Prefs.groupCache(this) }
        }
        val groupBody = when {
            me == null -> "로그인하면 친구 캐릭터가 옆자리에 떠요"
            groups.isEmpty() ->
                "아직 그룹이 없어요. 그룹을 만들거나 그룹코드로 가입해 보세요"
            else -> {
                val members = GroupLogic.displayMembers(groups, me.id)
                if (members.isEmpty()) {
                    "표시 중인 친구가 없어요. 그룹 탭에서 표시를 켜 보세요"
                } else {
                    val online = members.count { it.member.presence == "online" }
                    "친구 ${members.size}명 · 활동중 ${online}명"
                }
            }
        }
        box.addView(summaryCard("옆자리 친구", LineIcon.USERS, groupBody) {
            settingsTab = SettingsTab.GROUP
            rebuildSettingsContent()
        })
        if (Prefs.campaignOn(this)) {
            val records = Prefs.quitRecords(this)
            val today = QuitDomain.todayCount(
                records, System.currentTimeMillis(), zone(),
            )
            box.addView(summaryCard(
                "오늘 기록", LineIcon.NOTE,
                if (Prefs.coverMode(this)) {
                    "가림 모드라 숫자를 숨겼어요"
                } else if (today == null) {
                    "오늘 아직 기록이 없어요"
                } else {
                    "오늘 ${today}개비"
                },
                fill = UiTheme.CARD_CREAM,
            ) {
                settingsTab = SettingsTab.RECORD
                rebuildSettingsContent()
            })
        }
        box.addView(label("앱 안 모드", bold = true))
        box.addView(noteText(
            "캐릭터가 화면 가장자리에 떠 있어요. 패널을 닫으면 바로 보여요.",
        ))
        val homeBtnRow = ChipFlowLayout(this)
        homeBtnRow.addView(overlayPillButton("캐릭터 보기", primary = true) {
            closeSettings()
        })
        homeBtnRow.addView(overlayPillButton("캐릭터 내리기") {
            closeSettings()
            stopSelf()
        })
        box.addView(homeBtnRow)
        return box
    }

    // ---------- 탭: 그룹 (앱 그룹 탭과 같은 구성) ----------

    private fun buildGroupTab(): LinearLayout {
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        box.addView(tabHeading("그룹"))
        box.addView(noteText(
            "그룹은 본인 포함 최대 ${GroupLogic.CAPACITY}명이에요" +
                "(초대는 최대 ${GroupLogic.MAX_INVITEES}명). " +
                "오버레이 표시는 최대 ${GroupLogic.MAX_VISIBLE_GROUPS}개 그룹까지예요.",
        ))
        // 그룹 탭에서는 펼친 상태로 시작한다. 만들기·가입·표시·삭제를
        // 패널 안에서 끝내고 앱으로 튕기지 않는다.
        groupPanelExpanded = true
        val card = groupEntryCard()
        (card.layoutParams as? LinearLayout.LayoutParams)?.setMargins(
            0, dp(8), 0, dp(12),
        )
        box.addView(card)
        if (Auth.loadUser(this) != null) fetchGroupsAsync(forPanel = true)
        return box
    }

    // ---------- 탭: 프로필 (앱 프로필 탭과 같은 구성·순서) ----------

    private fun buildProfileTab(): LinearLayout {
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        box.addView(tabHeading("프로필"))
        // 헤더 카드: 캐릭터·닉네임·상태·오늘 기록
        val headerCard = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(14), dp(10), dp(14), dp(10))
            with(UiTheme) { asCard(UiTheme.CARD, radiusDp = 18) }
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply { setMargins(0, 0, 0, dp(12)) }
        }
        val headerChar = CharacterView(this).apply {
            bare = true
            pixel = 4
            pose = Pose.IDLE
        }
        val headerCol = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(12), 0, 0, 0)
        }
        val headerName = TextView(this).apply {
            textSize = 17f
            tag = TAG_HEADING
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            setTextColor(0xFF33302B.toInt())
        }
        val headerSub = TextView(this).apply {
            textSize = 13.5f
            setTextColor(0xFF6F675E.toInt())
        }
        headerCol.addView(headerName)
        headerCol.addView(headerSub)
        headerCard.addView(
            headerChar,
            LinearLayout.LayoutParams(
                headerChar.spriteWidth(), headerChar.spriteHeight(),
            ),
        )
        headerCard.addView(
            headerCol,
            LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
        )
        box.addView(headerCard)
        fun profileRefresh() {
            val applied = Prefs.appliedCustom(this@OverlayService)
            headerChar.variant = Prefs.myVariant(this@OverlayService)
            headerChar.bodyColor = Prefs.myBodyColor(this@OverlayService)
            headerChar.customArt = applied?.art
            headerChar.invalidate()
            headerName.text = Prefs.myName(this@OverlayService)
            val manual = Prefs.presenceMode(this@OverlayService) == "manual"
            val msg = Prefs.statusMsg(this@OverlayService)
            val characterLabel = applied?.art?.name
                ?: PixelData.variantLabels[Prefs.myVariant(this@OverlayService)]
                ?: ""
            headerSub.text =
                "${PresenceJudge.label(effectivePresence())} " +
                "(${if (manual) "수동" else "자동"}) · $characterLabel 캐릭터" +
                (if (msg.isNotBlank()) "\n$msg" else "") +
                if (Prefs.campaignOn(this@OverlayService)) {
                    val today = QuitDomain.todayCount(
                        Prefs.quitRecords(this@OverlayService),
                        System.currentTimeMillis(), zone(),
                    )
                    "\n" + if (Prefs.coverMode(this@OverlayService)) {
                        "가림 모드라 숫자를 숨겼어요"
                    } else if (today == null) {
                        "오늘 아직 기록이 없어요"
                    } else {
                        "오늘 ${today}개비"
                    }
                } else {
                    ""
                }
        }
        box.addView(label("내 상태", bold = true))
        // 자동(기본)/수동 전환. 상태 버튼을 누르면 수동으로 전환되며 그 상태가
        // 적용되고, 자동 버튼을 누르면 자동 판정으로 돌아간다.
        val presenceStatus = TextView(this).apply {
            textSize = 14f
            setTextColor(0xFF6F675E.toInt())
            setPadding(0, dp(2), 0, dp(4))
        }
        val modeRow = ChipFlowLayout(this)
        val modeButtons = mutableListOf<Pair<String, Button>>()
        val presenceRow = ChipFlowLayout(this)
        val presenceButtons = mutableListOf<Pair<String, Button>>()
        val awayRow = ChipFlowLayout(this)
        val awayButtons = mutableListOf<Pair<Int, Button>>()
        fun paintPresenceUi() {
            val mode = Prefs.presenceMode(this@OverlayService)
            val cur = effectivePresence()
            modeButtons.forEach { (m, btn) ->
                with(UiTheme) { btn.paintChip(m == mode) }
            }
            // 자동 모드에서는 지금 판정된 상태를, 수동 모드에서는 고정된 상태를 표시한다.
            presenceButtons.forEach { (p, btn) ->
                with(UiTheme) { btn.paintChip(p == cur) }
            }
            val awayMin = Prefs.awayMinutes(this@OverlayService)
            awayButtons.forEach { (m, btn) ->
                with(UiTheme) { btn.paintChip(mode == "auto" && m == awayMin) }
                // 수동 모드에서는 자리비움 기준이 적용되지 않음을 흐리게만 알린다.
                btn.alpha = if (mode == "auto") 1f else 0.55f
            }
            presenceStatus.text = "지금: ${PresenceJudge.label(cur)}" +
                if (mode == "auto") " (자동 판정)" else " (수동)"
        }
        listOf("auto" to "자동", "manual" to "수동").forEach { (mode, name) ->
            val btn = Button(this).apply {
                text = name
                isAllCaps = false
                minWidth = 0
                minimumWidth = 0
                minHeight = dp(36)
                minimumHeight = dp(36)
                setSingleLine(false)
                ellipsize = null
                breakStrategy = Layout.BREAK_STRATEGY_SIMPLE
                gravity = Gravity.CENTER
                setPadding(dp(14), dp(3), dp(14), dp(3))
                setOnClickListener {
                    if (mode == "auto") {
                        Prefs.setPresenceMode(this@OverlayService, "auto")
                    } else {
                        // 수동으로 바꾸면 지금 상태를 그대로 고정한다.
                        Prefs.setManualPresence(this@OverlayService, effectivePresence())
                    }
                    refreshPrefsCache(force = true)
                    applyPresence()
                    paintPresenceUi()
                    profileRefresh()
                }
            }
            modeButtons.add(mode to btn)
            modeRow.addView(btn)
        }
        box.addView(modeRow)
        listOf(
            PresenceJudge.ONLINE to "활동중",
            PresenceJudge.AWAY to "자리비움",
            PresenceJudge.OFFLINE to "오프라인",
        ).forEach { (p, name) ->
            val btn = Button(this).apply {
                text = name
                isAllCaps = false
                minWidth = 0
                minimumWidth = 0
                minHeight = dp(36)
                minimumHeight = dp(36)
                setSingleLine(false)
                ellipsize = null
                breakStrategy = Layout.BREAK_STRATEGY_SIMPLE
                gravity = Gravity.CENTER
                setPadding(dp(14), dp(3), dp(14), dp(3))
                setOnClickListener {
                    Prefs.setManualPresence(this@OverlayService, p)
                    refreshPrefsCache(force = true)
                    applyPresence()
                    paintPresenceUi()
                    profileRefresh()
                }
            }
            presenceButtons.add(p to btn)
            presenceRow.addView(btn)
        }
        box.addView(presenceRow)
        box.addView(presenceStatus)
        box.addView(label("자리비움까지 (자동)", bold = true))
        listOf(0, 3, 5, 10, 30).forEach { minutes ->
            val btn = Button(this).apply {
                text = if (minutes == 0) "끔" else "${minutes}분"
                isAllCaps = false
                minWidth = 0
                minimumWidth = 0
                minHeight = dp(36)
                minimumHeight = dp(36)
                setSingleLine(false)
                ellipsize = null
                breakStrategy = Layout.BREAK_STRATEGY_SIMPLE
                gravity = Gravity.CENTER
                setPadding(dp(14), dp(3), dp(14), dp(3))
                setOnClickListener {
                    Prefs.setAwayMinutes(this@OverlayService, minutes)
                    refreshPrefsCache(force = true)
                    refreshPresenceIfChanged()
                    paintPresenceUi()
                    profileRefresh()
                }
            }
            awayButtons.add(minutes to btn)
            awayRow.addView(btn)
        }
        box.addView(awayRow)
        box.addView(
            noteText(
                "자동에서는 화면을 끄거나 정한 시간 동안 캐릭터·패널을 만지지 않으면 " +
                    "자리비움(졸기), 1시간이 지나면 오프라인(자기, Zzz)이 돼요. " +
                    "\"끔\"이면 만지지 않아도 자리비움으로 바뀌지 않아요(화면 꺼짐·" +
                    "1시간 오프라인은 그대로예요). " +
                    "수동으로 정한 상태는 자동 버튼을 누를 때까지 유지돼요.",
            ),
        )
        paintPresenceUi()
        // 자동 판정이 바뀌면 열려 있는 이 탭의 표시도 따라간다.
        presenceUiRefresh = {
            paintPresenceUi()
            profileRefresh()
        }
        // 계정: 로그인은 앱 프로필 탭에서 한다(패널에서는 상태만 보여준다).
        box.addView(label("계정", bold = true))
        val account = Auth.loadUser(this)
        box.addView(noteText(
            if (account != null) {
                "${account.name} 님으로 로그인 중이에요."
            } else {
                "로그인 없이도 쓸 수 있어요. 실제 친구 동기화만 로그인이 필요해요."
            },
        ))
        box.addView(Button(this).apply {
            text = "앱에서 계정 열기"
            setOnClickListener {
                closeSettings()
                startActivity(
                    Intent(this@OverlayService, MainActivity::class.java)
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                )
            }
        })
        // 프로필: 닉네임은 이름표·그룹·채팅에 반영되고 서버와 동기화된다.
        box.addView(label("닉네임", bold = true))
        box.addView(textFieldRow("닉네임 (1~20자)", Prefs.myName(this), "저장") { v ->
            if (saveNickname(v)) profileRefresh()
        })
        box.addView(label("상태 메시지", bold = true))
        box.addView(textFieldRow("예: 옆자리 지키는 중", Prefs.statusMsg(this), "적용") { v ->
            // 상태 메시지는 프로필 문구일 뿐 활동 공유 문구가 아니다.
            Prefs.setStatusMsg(this, v)
            profileRefresh()
        })
        box.addView(label("상태 이모지", bold = true))
        val emojiRow = ChipFlowLayout(this)
        val emojiCells = mutableListOf<Pair<String, TextView>>()
        fun paintEmojiCells() {
            val cur = Prefs.statusEmoji(this@OverlayService)
            emojiCells.forEach { (emoji, cell) ->
                cell.background = with(UiTheme) {
                    if (emoji == cur) {
                        roundBg(UiTheme.SELECTED_TINT, UiTheme.SELECTED, 12, 2)
                    } else {
                        roundBg(UiTheme.CARD, UiTheme.CARD_BORDER, 12, 1)
                    }
                }
                cell.elevation = dp(if (emoji == cur) 3 else 1).toFloat()
            }
        }
        listOf("🌿", "😊", "☕", "🎧", "📚", "💪", "🌙", "🔥").forEach { emoji ->
            val cell = TextView(this).apply {
                text = emoji
                textSize = 19f
                gravity = Gravity.CENTER
                minHeight = dp(36)
                setPadding(dp(6), dp(3), dp(6), dp(3))
                setOnClickListener {
                    Prefs.setStatusEmoji(this@OverlayService, emoji)
                    applyAppearance()
                    paintEmojiCells()
                    profileRefresh()
                }
            }
            emojiCells.add(emoji to cell)
            emojiRow.addView(cell)
        }
        paintEmojiCells()
        box.addView(emojiRow)
        addActivityMusicBlock(box)
        advancedSection(box, "고급 설정 · 말풍선·소리") { section ->
        // 말풍선
        section.addView(label("말풍선", bold = true))
        section.addView(
            sliderRow(
                "말풍선 표시 시간", 50, 200, Prefs.bubbleDurationPct(this),
                { if (it == 100) "보통" else "$it%" },
            ) { v -> Prefs.setBubbleDurationPct(this, v) },
        )
        section.addView(
            sliderRow("말풍선 글자 크기", 80, 140, Prefs.bubbleSizePct(this), { "$it%" }) { v ->
                Prefs.setBubbleSizePct(this, v)
                applyAppearance()
            },
        )
        section.addView(
            sliderRow("말풍선 투명도", 40, 100, Prefs.bubbleAlpha(this), { "$it%" }) { v ->
                Prefs.setBubbleAlpha(this, v)
                applyAppearance()
            },
        )
        section.addView(Button(this).apply {
            text = "말풍선 미리보기"
            setOnClickListener {
                me()?.let { showBubble(it, "이렇게 보여요 🌿", 3500) }
            }
        })

        // 효과음
        section.addView(label("효과음", bold = true))
        section.addView(Switch(this).apply {
            text = "보내기·받기·던지기 소리"
            isChecked = Prefs.soundOn(this@OverlayService)
            setOnCheckedChangeListener { _, v -> Prefs.setSoundOn(this@OverlayService, v) }
        })
        section.addView(
            sliderRow("효과음 볼륨", 0, 100, Prefs.soundVolume(this), { "$it" }) { v ->
                Prefs.setSoundVolume(this, v)
            },
        )
        section.addView(Button(this).apply {
            text = "소리 들어보기"
            setOnClickListener { playSound(SoundKind.SEND) }
        })

        }
        box.addView(summaryCard(
            "앱에서 열기", LineIcon.HOME,
            "홈·그룹·캐릭터·기록·프로필을 앱 화면에서 열어요",
        ) {
            closeSettings()
            startActivity(
                Intent(this@OverlayService, MainActivity::class.java)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            )
        })
        profileRefresh()
        return box
    }

    // ---------- 감연 (QUIT_PLAN.md) ----------
    //
    // 조작은 +1(피웠을 때)/-1(잘못 누른 수정)뿐이다. 목표 개수·알림·
    // 리마인드는 만들지 않는다. 평소 무대 숫자는 공유 칩을 켰을 때만 보인다.

    private fun zone(): ZoneId = ZoneId.systemDefault()

    /** 미니 패널에 개수 행을 보여줄지. 캠페인 OFF·가림 모드면 채팅만 뜬다. */
    private fun quitPanelVisible(): Boolean =
        Prefs.quitMode(this) != QuitMode.MESSENGER && !Prefs.coverMode(this)

    /**
     * "오늘 3개비 · 요즘 이쯤 4~6개비" 한 줄(사분위 범위).
     * 미기록 오늘은 "—"로 구분한다.
     */
    private fun paceLineText(records: QuitRecords, now: Long): String {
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

    /** 미니 패널 감연 행을 현재 기록으로 다시 그린다. */
    private fun refreshQuitPanel() {
        applyChatCollapse()
        val box = quitBox ?: return
        if (!quitPanelVisible()) {
            box.visibility = View.GONE
            return
        }
        box.visibility = View.VISIBLE
        val now = System.currentTimeMillis()
        val records = Prefs.quitRecords(this)
        quitPaceText?.text = paceLineText(records, now)
        val pace = QuitDomain.pace(records, now, zone())
        val intro = quitIntroText
        when {
            pace == null &&
                QuitDomain.recordedDaysInWindow(records, now, zone()) <
                QuitDomain.PACE_MIN_RECORDED_DAYS -> {
                val remain = QuitDomain.PACE_MIN_RECORDED_DAYS -
                    QuitDomain.recordedDaysInWindow(records, now, zone())
                intro?.text = "요즘의 나까지 기록 ${remain}일"
                intro?.visibility = View.VISIBLE
            }
            pace != null && inputShown && !Prefs.pacemakerIntroShown(this) &&
                pacemakerEligible(now) -> {
                // 페이스메이커가 처음 나타나는 날 한 줄만 설명한다.
                intro?.text = "요즘의 나가 같이 걸어요. 이름표를 누르면 페이스를 볼 수 있어요."
                intro?.visibility = View.VISIBLE
                Prefs.setPacemakerIntroShown(this)
            }
            else -> intro?.visibility = View.GONE
        }
        val today = LocalDate.now(zone())
        val times = QuitDomain.timesOn(records, today)
        quitFootprint?.apply {
            this.times = times ?: emptyList()
            dayStartMs = today.atStartOfDay(zone()).toInstant().toEpochMilli()
            nowMs = now
            recorded = times != null
            // 그림자 발자국은 미니 패널 안에서만 보인다.
            shadowGapMs = QuitDomain.shadowGapMs(records, now, zone())
            invalidate()
        }
        val last = QuitDomain.lastPlusToday(records, now, zone())
        quitGapText?.text = if (last == null) {
            "오늘 아직 기록이 없어요"
        } else {
            QuitDomain.sinceLastText(last, now)
        }
    }

    /** 연타 방지: 같은 버튼은 0.8초 동안 다시 눌리지 않는다. 길게 눌러도 연속 증가 없음. */
    private fun debounceQuit(btn: Button?, isPlus: Boolean): Boolean {
        val now = System.currentTimeMillis()
        val last = if (isPlus) lastPlusAt else lastMinusAt
        if (now - last < QuitDomain.DEBOUNCE_MS) return false
        if (isPlus) lastPlusAt = now else lastMinusAt = now
        btn?.let { b ->
            b.isEnabled = false
            b.alpha = 0.55f
            handler.postDelayed({
                b.isEnabled = true
                b.alpha = 1f
            }, QuitDomain.DEBOUNCE_MS)
        }
        return true
    }

    /** +1: 지금 시각으로 기록하고 패널은 열린 채 유지한다. 말풍선·실망 연출 없음. */
    private fun onPlus(btn: Button?) {
        if (Prefs.quitMode(this) == QuitMode.MESSENGER) return
        if (!debounceQuit(btn, isPlus = true)) return
        val now = System.currentTimeMillis()
        Prefs.setQuitRecords(
            this,
            QuitDomain.plus(Prefs.quitRecords(this), now, zone()),
        )
        markInteraction()
        me()?.view?.nod()
        // +1 직후 몇 초는 주민 말풍선을 비워 장면의 주인공 순간을 만든다.
        // 사용자가 직접 일으킨 반응은 막지 않고, 자율 말풍선만 멈춘다.
        actors.filter { it.name != "나" && !isGroupActor(it) }.forEach { actor ->
            if (actor.view.bubble != null) {
                actor.view.bubble = null
                resizeActorWindow(actor)
                actor.view.invalidate()
            }
        }
        syncQuitUi()
    }

    /** -1: 오늘 가장 최근 +1 시각을 지운다. 0·미기록이면 무반응. */
    private fun onMinus(btn: Button?) {
        if (Prefs.quitMode(this) == QuitMode.MESSENGER) return
        val now = System.currentTimeMillis()
        val records = Prefs.quitRecords(this)
        val today = QuitDomain.todayCount(records, now, zone())
        if (today == null || today == 0) return
        if (!debounceQuit(btn, isPlus = false)) return
        Prefs.setQuitRecords(this, QuitDomain.minus(records, now, zone()))
        markInteraction()
        me()?.view?.tilt()
        syncQuitUi()
    }

    /** 개수·캠페인·토글이 바뀐 뒤 칩·패널·기록 탭·페이스메이커를 한꺼번에 맞춘다. */
    private fun syncQuitUi() {
        cachedPaceAt = 0L
        cachedRetired = null
        cachedRetiredAt = 0L
        refreshCountChip()
        refreshQuitPanel()
        if (settingsPanel != null) {
            val on = Prefs.campaignOn(this)
            if (lastCampaignOn != null && lastCampaignOn != on) {
                // 캠페인 토글은 기록 탭 안에 있어, 바뀌면 그 탭 내용을
                // 다시 그린다(홈 오늘 기록 카드도 함께 맞는다).
                if (settingsTab == SettingsTab.RECORD ||
                    settingsTab == SettingsTab.HOME
                ) {
                    rebuildSettingsContent()
                } else {
                    refreshTabRow()
                }
            } else if (settingsTab == SettingsTab.RECORD &&
                Prefs.campaignOn(this)
            ) {
                updateRecordDynamic()
            }
            lastCampaignOn = on
        }
        syncPacemaker()
    }

    /** 공유를 켰을 때만 내 이름표 아래 작은 칩에 오늘 개수를 보여준다. */
    private fun refreshCountChip() {
        val me = me() ?: return
        val chip = if (
            Prefs.quitMode(this) != QuitMode.MESSENGER &&
            Prefs.shareCount(this) && !Prefs.coverMode(this)
        ) {
            val today = QuitDomain.todayCount(
                Prefs.quitRecords(this), System.currentTimeMillis(), zone(),
            )
            if (today == null) "오늘 —" else "오늘 ${today}개비"
        } else null
        if (me.view.countChip == chip) return
        me.view.countChip = chip
        if (!me.growing) {
            me.params.width = me.view.contentWidth()
            me.params.height = me.view.contentHeight()
            clampWindow(me)
            placeActor(me)
            updateActorWindow(me)
        }
        me.view.invalidate()
    }

    /**
     * 감연 캠페인 온/오프 블록. 켜기/끄기 진입은 기록 탭에만 두고,
     * 구분(줄이는 연습·끊는 중)은 기록 탭의 [campaignFlavorRow]에만 둔다.
     * 기본은 OFF(메신저 중심)이고 꺼도 기록은 지우지 않는다.
     */
    private fun campaignBlock(
        includeFlavor: Boolean = true,
        extraWhenOn: (LinearLayout) -> Unit = {},
    ): LinearLayout {
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        box.addView(label("감연 캠페인", bold = true))
        val sub = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        box.addView(Switch(this).apply {
            text = "감연 캠페인 켜기"
            isChecked = Prefs.campaignOn(this@OverlayService)
            setOnCheckedChangeListener { _, v ->
                if (v == Prefs.campaignOn(this@OverlayService)) {
                    return@setOnCheckedChangeListener
                }
                Prefs.setCampaignOn(this@OverlayService, v)
                sub.visibility = if (v) View.VISIBLE else View.GONE
                syncQuitUi()
                refreshTabRow()
            }
        })
        box.addView(noteText(
            "기본은 꺼짐이에요. 켜면 +1/-1 기록과 요즘의 나가 나타나고, " +
                "꺼도 기록은 그대로 남아 있어요.",
        ))
        if (includeFlavor) sub.addView(campaignFlavorRow())
        extraWhenOn(sub)
        sub.visibility =
            if (Prefs.campaignOn(this)) View.VISIBLE else View.GONE
        box.addView(sub)
        return box
    }

    /** 감연 구분 칩(기록 탭 전용). */
    private fun campaignFlavorRow(): ChipFlowLayout {
        val flavorRow = ChipFlowLayout(this)
        val buttons = mutableListOf<Pair<QuitMode, Button>>()
        fun paint() {
            val cur = Prefs.quitMode(this@OverlayService)
            buttons.forEach { (mode, btn) ->
                with(UiTheme) { btn.paintChip(mode == cur) }
            }
        }
        listOf(
            QuitMode.REDUCE to "줄이는 연습",
            QuitMode.QUIT to "끊는 중",
        ).forEach { (mode, name) ->
            val btn = Button(this).apply {
                text = name
                textSize = 13f
                setOnClickListener {
                    if (Prefs.quitMode(this@OverlayService) != mode) {
                        Prefs.setQuitMode(this@OverlayService, mode)
                        paint()
                        syncQuitUi()
                    }
                }
            }
            buttons.add(mode to btn)
            flavorRow.addView(btn)
        }
        paint()
        return flavorRow
    }

    /**
     * 기록 옮기기: 공통 스키마(MORAK2.) 내보내기/가져오기.
     * 내보내기 코드는 전체 +1 시각을 담은 민감 정보라 클립보드 민감
     * 플래그를 붙인다. 가져오기는 파싱에 성공했을 때만 적용하고,
     * 실패하면 아무것도 바꾸지 않은 채 실패로 표시한다.
     */
    private fun addTransferBlock(box: LinearLayout) {
        box.addView(label("기록 옮기기", bold = true))
        box.addView(noteText(
            "웹·데스크톱·다른 폰과 같은 MORAK2. 코드로 기록을 옮겨요. " +
                "코드에는 날짜별 +1 시각이 그대로 들어 있어요. " +
                "가져오면 날짜별로 기존 기록과 합쳐져 어느 쪽도 잃지 않아요.",
        ))
        box.addView(Button(this).apply {
            text = "내보내기 코드 복사"
            setOnClickListener {
                val code = QuitDomain.exportCode(
                    records = Prefs.quitRecords(this@OverlayService),
                    mode = Prefs.quitMode(this@OverlayService),
                    shareCount = Prefs.shareCount(this@OverlayService),
                    paceVisible = Prefs.pacemakerOn(this@OverlayService),
                    paceNameplateVisible = Prefs.pacemakerNameplate(this@OverlayService),
                    profileName = Prefs.myName(this@OverlayService),
                    profileVariant = Prefs.myVariant(this@OverlayService),
                )
                copySensitive("UnM 기록", code)
                Toast.makeText(
                    this@OverlayService, "내보내기 코드를 복사했어요", Toast.LENGTH_SHORT,
                ).show()
            }
        })
        val importEdit = EditText(this).apply {
            hint = "MORAK2 코드 붙여넣기"
            minHeight = dp(40)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            )
            setSingleLine(true)
            textSize = 13f
        }
        box.addView(importEdit)
        val feedback = TextView(this).apply {
            textSize = 13f
            setTextColor(0xFF6F675E.toInt())
            setPadding(0, dp(4), 0, dp(4))
        }
        box.addView(Button(this).apply {
            text = "코드 가져오기"
            setOnClickListener {
                val imported = QuitDomain.importCode(importEdit.text.toString())
                if (imported == null) {
                    // 실패 시 성공으로 표시하지 않고 기존 기록도 건드리지 않는다.
                    feedback.text = "코드를 읽지 못했어요. MORAK2. 로 시작하는 " +
                        "코드 전체를 붙여넣어 주세요. 기존 기록은 그대로예요."
                    Toast.makeText(
                        this@OverlayService, "가져오기에 실패했어요", Toast.LENGTH_SHORT,
                    ).show()
                    return@setOnClickListener
                }
                applyImported(imported)
                Toast.makeText(
                    this@OverlayService,
                    "기록 ${imported.records.size}일치를 가져왔어요",
                    Toast.LENGTH_SHORT,
                ).show()
                if (settingsPanel != null) rebuildSettingsContent()
            }
        })
        box.addView(feedback)
    }

    /** 민감 플래그를 붙여 클립보드에 복사한다(미리보기·기록 노출 방지). */
    private fun copySensitive(label: String, text: String) {
        val clip = ClipData.newPlainText(label, text)
        if (android.os.Build.VERSION.SDK_INT >= 33) {
            clip.description.extras = PersistableBundle().apply {
                putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true)
            }
        }
        getSystemService(ClipboardManager::class.java).setPrimaryClip(clip)
    }

    /** 파싱 성공한 가져오기만 적용한다. null 필드는 기존 설정을 유지한다. */
    private fun applyImported(imported: QuitDomain.ImportedData) {
        Prefs.setQuitRecords(
            this,
            QuitDomain.mergeRecords(Prefs.quitRecords(this), imported.records),
        )
        imported.mode?.let { Prefs.setQuitMode(this, it) }
        imported.shareCount?.let { Prefs.setShareCount(this, it) }
        imported.paceVisible?.let { Prefs.setPacemakerOn(this, it) }
        imported.paceNameplateVisible?.let { Prefs.setPacemakerNameplate(this, it) }
        imported.profileName?.let { Prefs.setMyName(this, it) }
        imported.profileVariant
            ?.takeIf { it in PixelData.maps }
            ?.let { Prefs.setMyVariant(this, it) }
        refreshPrefsCache(force = true)
        applyAppearance()
        syncQuitUi()
    }

    // ---------- 탭: 기록 (앱 기록 탭과 같은 구성) ----------

    private fun buildRecordTab(): LinearLayout {
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        recordTodayText = null
        recordPaceText = null
        recordFootprints = null
        recordBars = null
        recordAvgText = null
        recordFootprintViews.clear()

        box.addView(tabHeading("기록"))
        // 감연 캠페인 설정은 기록 탭에만 둔다(앱 기록 탭과 동일).
        box.addView(campaignBlock(includeFlavor = true) { sub ->
            sub.addView(noteText(QUIT_NOTICE))
        })
        if (!Prefs.campaignOn(this)) {
            box.addView(label("대화 기록", bold = true))
            box.addView(buildHistoryTab())
            return box
        }

        // 오늘 큰 숫자 + [-1][+1] (미니 패널과 같은 규칙)
        val todayRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, dp(10), 0, 0)
        }
        val todayText = TextView(this).apply {
            textSize = 34f
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            setTextColor(0xFF33302B.toInt())
        }
        recordTodayText = todayText
        todayRow.addView(
            todayText,
            LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f),
        )
        val minusBtn = Button(this).apply {
            text = "-1"
            textSize = 16f
            setOnClickListener { onMinus(this) }
        }
        val plusBtn = Button(this).apply {
            text = "+1"
            textSize = 18f
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            background = with(UiTheme) {
                roundBg(UiTheme.PRIMARY, UiTheme.PRIMARY_BORDER, 14)
            }
            elevation = dp(3).toFloat()
            setTextColor(UiTheme.ON_SELECTED)
            setOnClickListener { onPlus(this) }
        }
        minusBtn.minHeight = dp(44)
        minusBtn.minimumHeight = dp(44)
        todayRow.addView(minusBtn)
        plusBtn.minHeight = dp(44)
        plusBtn.minimumHeight = dp(44)
        plusBtn.setPadding(dp(16), dp(4), dp(16), dp(4))
        val plusLp = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT,
        )
        plusLp.setMargins(dp(8), 0, 0, 0)
        todayRow.addView(plusBtn, plusLp)
        box.addView(todayRow)

        val paceText = TextView(this).apply {
            textSize = 15f
            setTextColor(0xFF6F675E.toInt())
            setPadding(0, dp(2), 0, dp(4))
        }
        recordPaceText = paceText
        box.addView(paceText)
        // 간격 발자국 7일
        box.addView(label("간격 발자국 · 최근 7일", bold = true))
        val footprints = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
        }
        recordFootprints = footprints
        box.addView(footprints)

        // 가림·요즘의 나 설정. 캠페인 켜기/끄기·구분은 위 캠페인 블록에 있다.
        box.addView(Switch(this).apply {
            text = "가림 모드 (개수·발자국·칩 숨기기)"
            isChecked = Prefs.coverMode(this@OverlayService)
            setOnCheckedChangeListener { _, v ->
                Prefs.setCoverMode(this@OverlayService, v)
                syncQuitUi()
            }
        })
        box.addView(Switch(this).apply {
            text = "가림 중에도 요즘의 나 보이기"
            isChecked = Prefs.coverShowPacemaker(this@OverlayService)
            setOnCheckedChangeListener { _, v ->
                Prefs.setCoverShowPacemaker(this@OverlayService, v)
                syncQuitUi()
            }
        })
        box.addView(Switch(this).apply {
            text = "요즘의 나 같이 걷기"
            isChecked = Prefs.pacemakerOn(this@OverlayService)
            setOnCheckedChangeListener { _, v ->
                Prefs.setPacemakerOn(this@OverlayService, v)
                syncPacemaker()
            }
        })
        box.addView(Switch(this).apply {
            text = "요즘의 나 이름표 보이기"
            isChecked = Prefs.pacemakerNameplate(this@OverlayService)
            setOnCheckedChangeListener { _, v ->
                Prefs.setPacemakerNameplate(this@OverlayService, v)
                applyPacemakerAppearance()
                syncPacemaker()
            }
        })
        box.addView(noteText(
            "이름표만 따로 숨길 수 있어요. 숨기면 이름표를 눌러 페이스를 " +
                "보는 것도 함께 쉬어요.",
        ))
        box.addView(noteText(
            "요즘의 나는 최근 14일 기록으로 만든 과거의 나예요. 오늘 개수가 " +
                "요즘 페이스보다 적으면 그만큼 앞서 걷고, 같거나 많으면 옆에 나란히 걸어요. " +
                "목표 개수는 정하지 않아요.",
        ))


        // 개수 막대 7/30일
        box.addView(label("개수", bold = true))
        val barsToggleRow = ChipFlowLayout(this)
        val barsButtons = mutableListOf<Pair<Int, Button>>()
        fun paintBarsButtons() {
            barsButtons.forEach { (days, btn) ->
                with(UiTheme) { btn.paintChip(days == recordBarsDays) }
            }
        }
        listOf(7 to "7일", 30 to "30일").forEach { (days, name) ->
            val btn = Button(this).apply {
                text = name
                setOnClickListener {
                    recordBarsDays = days
                    paintBarsButtons()
                    updateRecordDynamic()
                }
            }
            barsButtons.add(days to btn)
            barsToggleRow.addView(btn)
        }
        paintBarsButtons()
        box.addView(barsToggleRow)
        val bars = BarsView(this)
        recordBars = bars
        box.addView(
            bars,
            LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(150),
            ),
        )
        box.addView(noteText("미기록일은 빈칸, 기록된 0개비는 바닥 점으로 보여요."))
        val avgText = TextView(this).apply {
            textSize = 15f
            setTextColor(0xFF33302B.toInt())
            setPadding(0, dp(8), 0, dp(4))
        }
        recordAvgText = avgText
        box.addView(avgText)

        addReplayBlock(box)

        // 공유 (기본 비공개)
        box.addView(Switch(this).apply {
            text = "친구에게 오늘 개수 보이기"
            isChecked = Prefs.shareCount(this@OverlayService)
            setOnCheckedChangeListener { _, v ->
                Prefs.setShareCount(this@OverlayService, v)
                refreshCountChip()
            }
        })
        box.addView(noteText(
            "기본은 비공개예요. 켜면 내 이름표 아래 작은 칩에 오늘 개수가 보여요. " +
                "친구 화면까지 동기화되지는 않아요. " +
                "시각과 간격은 어떤 경우에도 친구에게 보이지 않아요.",
        ))

        advancedSection(box, "고급 · 기록 옮기기·삭제") { section ->
        // 내보내기 / 가져오기 / 삭제
        addTransferBlock(section)
        var confirmDelete = false
        val deleteBtn = Button(this).apply { text = "기록 전체 삭제" }
        deleteBtn.setOnClickListener {
            if (!confirmDelete) {
                confirmDelete = true
                deleteBtn.text = "정말 전부 지울까요? (한 번 더 누르면 삭제)"
            } else {
                Prefs.clearQuitRecords(this@OverlayService)
                syncQuitUi()
                rebuildSettingsContent()
            }
        }
        section.addView(deleteBtn)
        section.addView(noteText(
            "캠페인을 끄는 건 삭제가 아니에요. 기록은 그대로 남아 있고 " +
                "다시 켜면 이어서 보여요. 기록은 이 기기에만 저장되고 백업에서 제외돼요.",
        ))
        }
        box.addView(noteText(QUIT_NOTICE))
        // 대화 기록은 캠페인 ON이어도 맨 아래에 항상 보인다(앱과 동일).
        box.addView(label("대화 기록", bold = true))
        box.addView(buildHistoryTab())
        updateRecordDynamic()
        return box
    }


    /**
     * 14일 재생: 슬라이더를 움직이면 그날 개수와 기준(요즘 이쯤)이
     * 어떻게 변해 왔는지 보인다. 기록이 부족하면 샘플 기록으로
     * 작동 방식을 보여주고 라벨을 붙인다. 심사 동선 가이드와
     * 고정 시계는 웹 전용이라 여기에는 없다.
     */
    private fun addReplayBlock(box: LinearLayout) {
        box.addView(label("14일 재생", bold = true))
        val today = LocalDate.now(zone())
        val realRecords = Prefs.quitRecords(this)
        val useSample = QuitDomain.recordedDaysInWindow(
            realRecords, System.currentTimeMillis(), zone(),
        ) < QuitDomain.PACE_MIN_RECORDED_DAYS
        val records = if (useSample) {
            NowPackage.sampleReplayRecords(today)
        } else {
            realRecords
        }
        box.addView(noteText(
            if (useSample) {
                "샘플 기록으로 본 작동 방식이에요. 기록이 쌓이면 내 기록으로 재생돼요. " +
                    "심사 동선 가이드와 고정 시계는 웹 전용이에요."
            } else {
                "내 기록 재생이에요. 슬라이더를 움직이면 기준이 내려가는 장면이 보여요. " +
                    "심사 동선 가이드와 고정 시계는 웹 전용이에요."
            },
        ))
        val frameText = TextView(this).apply {
            textSize = 15f
            setTextColor(0xFF33302B.toInt())
            setPadding(0, dp(6), 0, dp(2))
        }
        val distanceText = TextView(this).apply {
            textSize = 14f
            setTextColor(0xFF6F675E.toInt())
        }
        val foot = FootprintView(this)
        fun render(offset: Int) {
            // offset 0 = 13일 전, 13 = 오늘
            val date = today.minusDays((13 - offset).toLong())
            val frame = NowPackage.replayFrame(
                records, date, java.time.LocalTime.now(zone()).hour, zone(),
            )
            frameText.text = NowPackage.replayPaceText(frame)
            val widths = frame.distanceWidths
            val dots = (widths * 2).toInt().coerceIn(0, 8)
            distanceText.text = if (frame.pace == null) {
                "요즘의 나 · 기록이 쌓이는 중"
            } else {
                "나 ●" + "─".repeat(dots) + "○ 요즘의 나"
            }
            val times = QuitDomain.timesOn(records, date)
            foot.times = times ?: emptyList()
            foot.dayStartMs = date.atStartOfDay(zone()).toInstant().toEpochMilli()
            foot.nowMs = foot.dayStartMs + 86_400_000L
            foot.recorded = times != null
            foot.shadowGapMs = null
            foot.invalidate()
        }
        box.addView(frameText)
        box.addView(distanceText)
        box.addView(
            foot,
            LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(30),
            ),
        )
        box.addView(SeekBar(this).apply {
            max = 13
            progress = 13
            setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                override fun onProgressChanged(
                    sb: SeekBar?, progress: Int, fromUser: Boolean,
                ) {
                    render(progress)
                }
                override fun onStartTrackingTouch(sb: SeekBar?) {}
                override fun onStopTrackingTouch(sb: SeekBar?) {}
            })
        })
        box.addView(noteText("왼쪽이 13일 전, 오른쪽이 오늘이에요."))
        render(13)
    }

    /** 기록 탭의 숫자·발자국·막대를 제자리에서 다시 그린다(스크롤 위치 유지). */
    private fun updateRecordDynamic() {
        val now = System.currentTimeMillis()
        val records = Prefs.quitRecords(this)
        val today = LocalDate.now(zone())
        recordTodayText?.text =
            QuitDomain.todayCount(records, now, zone())?.let { "${it}개비" } ?: "—"
        val recordedDays = QuitDomain.recordedDaysInWindow(records, now, zone())
        recordPaceText?.text = paceLineText(records, now) +
            if (QuitDomain.pace(records, now, zone()) == null &&
                recordedDays < QuitDomain.PACE_MIN_RECORDED_DAYS
            ) {
                "\n요즘의 나까지 기록 " +
                    "${QuitDomain.PACE_MIN_RECORDED_DAYS - recordedDays}일"
            } else ""

        recordFootprints?.let { container ->
            container.removeAllViews()
            recordFootprintViews.clear()
            val dayNames = listOf("월", "화", "수", "목", "금", "토", "일")
            for (back in 6 downTo 0) {
                val date = today.minusDays(back.toLong())
                val times = QuitDomain.timesOn(records, date)
                val row = LinearLayout(this).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                }
                row.addView(
                    TextView(this).apply {
                        text = "${date.monthValue}/${date.dayOfMonth}" +
                            "(${dayNames[date.dayOfWeek.value - 1]})"
                        textSize = 12f
                        setTextColor(0xFF6F675E.toInt())
                    },
                    LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.WRAP_CONTENT,
                        LinearLayout.LayoutParams.WRAP_CONTENT,
                    ).apply { setMargins(0, 0, dp(8), 0) },
                )
                val foot = FootprintView(this).apply {
                    this.times = times ?: emptyList()
                    dayStartMs = date.atStartOfDay(zone()).toInstant().toEpochMilli()
                    nowMs = if (back == 0) now else dayStartMs + 86_400_000L
                    recorded = times != null
                }
                recordFootprintViews.add(foot)
                row.addView(
                    foot,
                    LinearLayout.LayoutParams(0, dp(26), 1f),
                )
                row.addView(
                    TextView(this).apply {
                        text = times?.let { "${it.size}개비" } ?: "—"
                        textSize = 12f
                        setTextColor(0xFF6F675E.toInt())
                        gravity = Gravity.END
                    },
                    LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.WRAP_CONTENT,
                        LinearLayout.LayoutParams.WRAP_CONTENT,
                    ).apply { setMargins(dp(8), 0, 0, 0) },
                )
                wrapSettingsText(row)
                container.addView(row)
            }
        }

        recordBars?.let { bars ->
            val days = recordBarsDays
            val dates = (days - 1 downTo 0).map { today.minusDays(it.toLong()) }
            bars.entries = dates.map { QuitDomain.countOn(records, it) }
            bars.labels = dates.mapIndexed { i, date ->
                when {
                    days <= 7 -> "${date.monthValue}/${date.dayOfMonth}"
                    i == dates.lastIndex || i % 5 == 0 ->
                        "${date.monthValue}/${date.dayOfMonth}"
                    else -> ""
                }
            }
            bars.invalidate()
        }
        recordAvgText?.text = QuitDomain.averageRecorded(records, now, zone())?.let {
            "기록한 날 평균 ${String.format(java.util.Locale.KOREA, "%.1f", it)}개비"
        } ?: "아직 기록한 날이 없어요"
    }

    // ---------- 요즘의 나 페이스메이커 ----------
    //
    // 독립 보행이 아니라 내 캐릭터에 결합된 그림자다. 같은 가장자리·같은 방향,
    // 개수 차만큼 진행 방향 앞에 서고, 방향이 바뀌면 내 뒤(화면 안쪽)를 돌아간다.
    // 충돌 회피 대상이 아니며 친구와 겹칠 수 있고 친구보다 아래 레이어에 그려진다.

    private data class PaceTarget(
        val tx: Float,
        val ty: Float,
        val pose: Pose,
        /** 목표가 내 반대편이라 내 옆을 돌아가야 하는지. */
        val detour: Boolean,
    )

    private fun pacemakerEligible(now: Long = System.currentTimeMillis()): Boolean {
        if (Prefs.quitMode(this) == QuitMode.MESSENGER) return false
        if (!Prefs.pacemakerOn(this)) return false
        if (hiddenByApp) return false
        if ("나" in Prefs.hiddenChars(this)) return false
        if (Prefs.coverMode(this) && !Prefs.coverShowPacemaker(this)) return false
        val records = Prefs.quitRecords(this)
        // 기록 3일 전에는 요즘의 나를 아예 표시하지 않는다.
        if (QuitDomain.pace(records, now, zone()) == null) return false
        // 퇴장 판정(7일분 페이스 계산)은 60초 캐시한다. 기록이 바뀌면
        // syncQuitUi가 캐시를 비운다.
        val retired = cachedRetired?.takeIf { now - cachedRetiredAt < 60_000L }
            ?: QuitDomain.pacemakerRetired(records, now, zone()).also {
                cachedRetired = it
                cachedRetiredAt = now
            }
        if (retired) return false
        return me() != null
    }

    private fun ensurePacemakerViews() {
        if (pacemakerView != null) return
        val view = CharacterView(this).apply {
            displayName = "요즘의 나"
            desaturate = true
            dashedPlate = true
            hideStatusDot = true
            hideSteam = true
            nameEmoji = ""
            pose = Pose.IDLE
        }
        pacemakerView = view
        pacemakerParams = baseParams(
            view.contentWidth(), view.contentHeight(), focusable = false,
        ).apply {
            // 몸통 터치는 아래 앱으로 통과시킨다. 이름표 탭은 별도 창이 받는다.
            flags = flags or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
        }
        val tap = View(this).apply {
            visibility = View.GONE
            setOnClickListener { showPacemakerBubble() }
        }
        pacemakerTapView = tap
        pacemakerTapParams = baseParams(dp(80), dp(24), focusable = false)
    }

    /** 크기·투명도·종류·색은 내 캐릭터 설정을 그대로 따른다. */
    private fun applyPacemakerAppearance() {
        val view = pacemakerView ?: return
        val params = pacemakerParams ?: return
        view.variant = Prefs.myVariant(this)
        view.bodyColor = Prefs.myBodyColor(this)
        view.customArt = Prefs.appliedCustom(this)?.art
        view.pixel = pixelFor("나")
        // 투명도는 사용자 설정을 그대로 따른다.
        // 구분은 채도 낮춤 + 점선 이름표로 한다.
        view.alpha = Prefs.opacity(this) / 100f
        view.displayName = "요즘의 나"
        view.flipVertical = cachedEdge() == Edge.TOP
        // 전역 이름표와 별도로 요즘의 나 이름표만 끌 수 있다.
        view.showNameplate = Prefs.nameplate(this) && Prefs.pacemakerNameplate(this)
        view.bubbleSizePct = Prefs.bubbleSizePct(this)
        view.bubbleAlphaPct = Prefs.bubbleAlpha(this)
        params.width = view.contentWidth()
        params.height = view.contentHeight()
        pacemakerFx = pacemakerFx.coerceIn(
            0f, maxOf(0, screenW - params.width).toFloat(),
        )
        pacemakerFy = pacemakerFy.coerceIn(
            0f, maxOf(0, screenH - params.height).toFloat(),
        )
        params.x = pacemakerFx.roundToInt()
        params.y = pacemakerFy.roundToInt()
        if (pacemakerAttached) {
            runCatching { wm.updateViewLayout(view, params) }
        }
        view.invalidate()
    }

    private fun syncPacemaker() {
        if (!pacemakerEligible()) {
            if (pacemakerAttached) {
                pacemakerView?.let { runCatching { wm.removeView(it) } }
                pacemakerTapView?.let { runCatching { wm.removeView(it) } }
                pacemakerAttached = false
                pacemakerWaypoint = null
            }
            return
        }
        ensurePacemakerViews()
        applyPacemakerAppearance()
        if (!pacemakerAttached) {
            // 처음 나타날 때는 내 옆에서 시작한다(화면 구석에서 날아오지 않게).
            val me = me()
            if (me != null) {
                pacemakerFx = me.fx
                pacemakerFy = me.fy
            }
            pacemakerAttached = true
            // 친구보다 아래 레이어로 다시 붙인다.
            attachActorsInOrder()
            applyPacemakerAppearance()
        }
        pacemakerView?.visibility = View.VISIBLE
    }

    private fun pacemakerTarget(now: Long): PaceTarget? {
        val me = me() ?: return null
        val params = pacemakerParams ?: return null
        // 틱마다 기록을 다시 파싱하지 않게 1초 캐시를 쓴다.
        if (now - cachedPaceAt >= 1000L) {
            val records = Prefs.quitRecords(this)
            cachedPace = QuitDomain.pace(records, now, zone())
            cachedTodayCount = QuitDomain.todayCount(records, now, zone())
            cachedPaceAt = now
        }
        val pace = cachedPace ?: return null
        // 오늘 미기록이면 아직 +1이 없는 것으로 보고 거리를 잰다.
        val todayCount = cachedTodayCount ?: 0
        val diff = QuitDomain.distanceWidths(pace, todayCount)
        val posture = QuitDomain.pacePosture(
            todayCount - pace, pacemakerPosture,
        )
        pacemakerPosture = posture
        val bodyW = me.view.bodyWidth().toFloat()
        val bodyH = me.view.bodyHeight().toFloat()
        val edge = cachedEdge()
        val vertical = edge == Edge.LEFT || edge == Edge.RIGHT
        // 화면 안쪽(가장자리 반대쪽) 옆자리 오프셋
        val (inX, inY) = when (edge) {
            Edge.BOTTOM -> 0f to -bodyH
            Edge.TOP -> 0f to bodyH
            Edge.LEFT -> bodyW to 0f
            Edge.RIGHT -> -bodyW to 0f
        }
        val sitting = posture == QuitDomain.PacePosture.BESIDE_SIT
        val restingPose = when {
            pace == 0.0 -> Pose.DOZE
            sitting -> Pose.SIT
            else -> Pose.SIT
        }
        val besidePose = when {
            pace == 0.0 -> Pose.DOZE
            sitting -> Pose.SIT
            else -> me.view.pose
        }
        val target = when {
            me.pinned || me.freeMode -> {
                // 바라보는 쪽 옆에 같은 거리로 앉는다. 동률·앞섬이면 한 너비 옆.
                val facing = if (me.view.facingLeft) -1f else 1f
                val widths = if (diff > 0.0) diff.toFloat() else 1f
                PaceTarget(
                    me.fx + facing * widths * bodyW, me.fy,
                    if (diff > 0.0 && pace != 0.0) Pose.IDLE else restingPose,
                    detour = true,
                )
            }
            me.view.pose == Pose.DOZE || me.view.pose == Pose.SLEEP -> {
                // 내가 졸거나 자면 옆에 앉는다.
                PaceTarget(me.fx + inX, me.fy + inY, restingPose, detour = false)
            }
            diff > 0.0 -> {
                // 진행 방향으로 개수 차만큼 앞. 가장자리 끝이면 아래 clamp로 압축된다.
                val along = me.dir * diff.toFloat() * bodyW
                if (vertical) {
                    PaceTarget(me.fx, me.fy + along, me.view.pose, detour = true)
                } else {
                    PaceTarget(me.fx + along, me.fy, me.view.pose, detour = true)
                }
            }
            else -> {
                // 오늘 내가 빠르거나 동률이면 뒤로 물러나지 않고 옆에 나란히.
                // 기준 중앙값이 0이면 옆에 앉아 졸고, 7일 이어지면 퇴장한다.
                PaceTarget(me.fx + inX, me.fy + inY, besidePose, detour = false)
            }
        }
        return target.copy(
            tx = target.tx.coerceIn(0f, maxOf(0, screenW - params.width).toFloat()),
            ty = target.ty.coerceIn(0f, maxOf(0, screenH - params.height).toFloat()),
        )
    }

    private fun stepPacemaker(now: Long) {
        val view = pacemakerView ?: return
        val params = pacemakerParams ?: return
        if (!pacemakerAttached) return
        val me = me() ?: return
        // 드래그 중에는 따라오지 않고, 내려놓은 뒤 걸어온다.
        if (me.dragging) return
        val target = pacemakerTarget(now) ?: return
        var dx = target.tx - pacemakerFx
        var dy = target.ty - pacemakerFy
        val dist = hypot(dx, dy)
        if (dist > 2f) {
            // 내 몸통을 통과하지 않게 화면 안쪽으로 돌아간다(순간이동 금지).
            val (meCx, meCy) = bodyCenter(me)
            val myCx = pacemakerFx + view.bodyCenterX()
            val myCy = pacemakerFy + view.bodyCenterY()
            val toMeX = meCx - myCx
            val toMeY = meCy - myCy
            val meDist = hypot(toMeX, toMeY)
            val bodyW = me.view.bodyWidth().toFloat()
            val vertical = cachedEdge() == Edge.LEFT || cachedEdge() == Edge.RIGHT
            val axisMe = if (vertical) meCy else meCx
            val axisMine = if (vertical) myCy else myCx
            val axisTarget = if (vertical) {
                target.ty + view.bodyCenterY()
            } else {
                target.tx + view.bodyCenterX()
            }
            val crossing = (axisTarget - axisMe) * (axisMine - axisMe) < 0f
            if (target.detour && crossing && meDist < bodyW * 1.3f) {
                val edge = cachedEdge()
                val (inX, inY) = when (edge) {
                    Edge.BOTTOM -> 0f to -1f
                    Edge.TOP -> 0f to 1f
                    Edge.LEFT -> 1f to 0f
                    Edge.RIGHT -> -1f to 0f
                }
                val push = (bodyW * 1.15f - meDist) * 0.35f
                dx += inX * push * 4f
                dy += inY * push * 4f
            }
            val len = hypot(dx, dy).coerceAtLeast(0.001f)
            val step = OverlayLogic.pacemakerStepPx(dist, dp(7).toFloat(), now, lastPlusAt)
            pacemakerFx += dx / len * step
            pacemakerFy += dy / len * step
            pacemakerFx = pacemakerFx.coerceIn(
                0f, maxOf(0, screenW - params.width).toFloat(),
            )
            pacemakerFy = pacemakerFy.coerceIn(
                0f, maxOf(0, screenH - params.height).toFloat(),
            )
            if (dist > 10f ||
                (dist > 3f && lastPlusAt > 0L &&
                    now - lastPlusAt < OverlayLogic.PACE_EASE_AFTER_PLUS_MS)
            ) {
                view.pose = Pose.WALK
                if (tickCount % 6 == 0) view.walkFrame++
            } else {
                view.pose = target.pose
            }
            if (abs(dx) > 4f) view.facingLeft = dx < 0
        } else {
            pacemakerFx = target.tx
            pacemakerFy = target.ty
            view.pose = target.pose
            view.facingLeft = me.view.facingLeft
        }
        // 말풍선이 여러 줄로 커진 동안에도 창이 화면 밖으로
        // 밀려나 이름표가 잘리지 않게 표시 위치만 가둔다.
        params.x = pacemakerFx.roundToInt()
            .coerceIn(0, maxOf(0, screenW - params.width))
        params.y = pacemakerFy.roundToInt()
            .coerceIn(0, maxOf(0, screenH - params.height))
        runCatching { wm.updateViewLayout(view, params) }
        // 이름표 탭 창을 이름표 위치에 맞춘다.
        val tapView = pacemakerTapView
        val tapParams = pacemakerTapParams
        val bounds = view.nameplateBounds()
        if (tapView != null && tapParams != null) {
            if (bounds == null) {
                tapView.visibility = View.GONE
            } else {
                tapView.visibility = View.VISIBLE
                tapParams.width = bounds.width().roundToInt().coerceAtLeast(1)
                tapParams.height = bounds.height().roundToInt().coerceAtLeast(1)
                tapParams.x = params.x + bounds.left.roundToInt()
                tapParams.y = params.y + bounds.top.roundToInt()
                runCatching { wm.updateViewLayout(tapView, tapParams) }
            }
        }
        view.invalidate()
    }

    /** 이름표 탭: 말풍선 한 줄만. 재촉·평가 문구는 없다. */
    private fun showPacemakerBubble() {
        val view = pacemakerView ?: return
        markInteraction()
        val now = System.currentTimeMillis()
        val records = Prefs.quitRecords(this)
        // 범위 말풍선: "요즘 이쯤 4~6개비였어요 · 오늘 3개비"
        val text = QuitDomain.paceRangeText(records, now, zone()) ?: return
        view.bubble = text
        // 범위 문구는 길어 여러 줄이 되므로 창 높이를 함께 키운다.
        applyPacemakerAppearance()
        view.invalidate()
        val scaled = 4000L * Prefs.bubbleDurationPct(this) / 100L
        handler.postDelayed({
            if (view.bubble == text) {
                view.bubble = null
                applyPacemakerAppearance()
                view.invalidate()
            }
        }, scaled)
    }

    // ---------- 현재 앱 감지 (UsageStats): 활동 공유·앱별 숨기기 ----------

    private fun hasUsageAccess(): Boolean = UsageAccess.hasAccess(this)

    /**
     * 사용정보 접근 권한이 이미 있을 때만, 다른 앱을 쓰기 시작한 흔적
     * (앱 전환·재개·사용자 상호작용)을 상호작용으로 간주한다. 권한이 없으면
     * 오버레이 안 상호작용과 화면 on/off만으로 판정한다. 새 권한은 요구하지 않는다.
     * 한 앱 안에서 오래 스크롤만 하면 이벤트가 없어 자리비움이 될 수 있다.
     */
    private fun pollUsageInteraction(now: Long) {
        if (!screenOn || cachedPresenceModeValue != "auto" || !hasUsageAccess()) return
        runCatching {
            val usm = getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager
            val from = maxOf(lastInteractionAt, now - 120_000L)
            val events = usm.queryEvents(from, now)
            val event = UsageEvents.Event()
            var latest = lastInteractionAt
            while (events.hasNextEvent()) {
                events.getNextEvent(event)
                if (event.packageName == packageName) continue
                val isInteraction = event.eventType == UsageEvents.Event.USER_INTERACTION ||
                    event.eventType == UsageEvents.Event.MOVE_TO_FOREGROUND ||
                    event.eventType == UsageEvents.Event.ACTIVITY_RESUMED
                if (isInteraction && event.timeStamp in (latest + 1)..now) {
                    latest = event.timeStamp
                }
            }
            if (latest > lastInteractionAt) {
                lastInteractionAt = latest
                // 저장은 1분에 한 번만 해도 서비스 재시작 시 오차가 작다.
                if (latest - lastPersistedInteractionAt >= 60_000L) {
                    lastPersistedInteractionAt = latest
                    Prefs.setLastInteractionAt(this, latest)
                }
            }
        }
    }

    /**
     * 포그라운드 앱 확인. 활동 공유가 켜졌을 때만 활동 감지에 쓰고,
     * 앱별 숨기기·설정 화면 표시와 같은 조회를 나눠 쓴다.
     * 공유만 켜진 경우 3초 간격, 숨기기 판정이 필요하면 1초 간격이다.
     * 화면이 꺼져 있으면 tick 자체가 멈춰 배터리 소모가 없다.
     */
    private fun pollForegroundApp(
        now: Long,
        force: Boolean = false,
        forSettings: Boolean = false,
    ) {
        val share = Prefs.shareActivity(this)
        // 세부 미디어 세션은 사용정보 접근과 별개 권한이라 먼저 갱신한다.
        if (share) refreshMediaDetail()
        val needHide = cachedHideInApps() || hiddenByApp ||
            settingsPanel != null || forSettings
        if (!share && !needHide) return
        if (!screenOn) return
        val interval = if (needHide) 1_000L else AutoActivityLogic.POLL_INTERVAL_MS
        if (!force && now - lastForegroundPollAt < interval) return
        if (!hasUsageAccess()) {
            lastForegroundPollAt = now
            // 권한이 없거나 회수되면 자동 문구를 더 이상 주장하지 않는다.
            if (share) clearAutoActivity(sync = true)
            if (settingsPanel != null || forSettings) activityUiRefresh?.invoke()
            return
        }
        val staleGap = lastForegroundPollAt > 0L &&
            now - lastForegroundPollAt > AutoActivityLogic.MAX_POLL_LOOKBACK_MS
        val initial = share && (!autoInitialScanDone || staleGap)
        val from = when {
            initial -> now - AutoActivityLogic.INITIAL_LOOKBACK_MS
            lastForegroundPollAt == 0L -> now - 60_000L
            else -> maxOf(
                lastForegroundPollAt - 5_000L,
                now - AutoActivityLogic.MAX_POLL_LOOKBACK_MS,
            )
        }
        lastForegroundPollAt = now
        if (initial || launcherPkgs.isEmpty()) {
            launcherPkgs = UsageAccess.launcherPackages(this)
        }
        val latest = AutoActivityLogic.latestForeground(
            UsageAccess.foregroundEvents(this, from, now),
        )
        if (initial) autoInitialScanDone = true
        if (latest != null) {
            foregroundPkg = latest.packageName
            applyHiddenByApp()
            if (share) applyAutoActivity(latest, now)
        } else if (share) {
            // 구간 안에 앱 전환이 없으면 현재 앱은 그대로다.
            // 제외 앱 유예가 지났는지만 확인한다.
            expireAutoActivityIfNeeded(now)
        }
        if (settingsPanel != null || forSettings) activityUiRefresh?.invoke()
    }

    /** 특정 앱에서 캐릭터 숨기기 판정 반영. */
    private fun applyHiddenByApp() {
        val shouldHide = cachedHideInApps() &&
            foregroundPkg != null &&
            foregroundPkg != packageName &&
            foregroundPkg in Prefs.hiddenApps(this)
        if (shouldHide != hiddenByApp) {
            hiddenByApp = shouldHide
            if (hiddenByApp) {
                hideInput()
                closeSettings()
            }
            refreshVisibility()
        }
    }

    /**
     * 감지된 포그라운드 앱을 활동 문구로 반영한다. 모든 앱이 설치된
     * 라벨 그대로 "○○ 하는 중"이 되고, UnM·런처·시스템 UI는
     * 유예 뒤 문구를 비운다. 문구가 바뀔 때만 서버에 동기화한다.
     */
    private fun applyAutoActivity(
        latest: AutoActivityLogic.UsageEventLite,
        now: Long,
    ) {
        if (AutoActivityLogic.isExcluded(latest.packageName, packageName, launcherPkgs)) {
            if (autoActivityText != null && autoExcludedSinceAt == 0L) {
                autoExcludedSinceAt = latest.timeMs.coerceAtMost(now)
            }
            expireAutoActivityIfNeeded(now)
            return
        }
        autoExcludedSinceAt = 0L
        if (latest.packageName == autoActivityPkg && autoActivityText != null) return
        val text = AutoActivityLogic.activityTextForLabel(
            appLabel(latest.packageName),
        )
        if (text == null) {
            clearAutoActivity(sync = true)
            return
        }
        autoActivityPkg = latest.packageName
        autoActivityText = text
        requestActivitySync()
        activityUiRefresh?.invoke()
    }

    /** 런처 등으로 넘어간 뒤 유예가 지나면 자동 문구를 비워 동기화한다. */
    private fun expireAutoActivityIfNeeded(now: Long) {
        if (AutoActivityLogic.excludedGraceExpired(autoExcludedSinceAt, now)) {
            clearAutoActivity(sync = true)
        }
    }

    /**
     * 앱 표시 이름(설치된 라벨 그대로). 패키지 가시성에 막힌 일부
     * 앱은 라벨을 못 읽어 패키지 이름이 그대로 나온다.
     */
    private fun appLabel(pkg: String): String = UsageAccess.appLabel(this, pkg)


    /**
     * 캐릭터 고유행동: 주민 4종 시그니처(엎드리기·한 바퀴·기지개·빼꼼).
     * 90초에 한 번까지만, 조용히 모드와 +1 직후 몇 초에는 나오지 않는다.
     */
    private fun maybeSignatureAction(now: Long) {
        if (!OverlayLogic.signatureAllowed(
                now, lastSignatureAt, lastPlusAt, cachedQuiet(),
            )
        ) return
        val candidates = actors.filter {
            it.name != "나" && !isGroupActor(it) &&
                it.view.visibility == View.VISIBLE &&
                it.view.pose != Pose.SLEEP && !it.pinned && !it.dragging &&
                !it.settling && !it.growing
        }
        val actor = candidates.randomOrNull() ?: return
        lastSignatureAt = now
        // 4종 시그니처: 주민 고유행동이 기본이고, 가끔 엎드리기,
        // 새벽에는 기지개가 나온다.
        val action = when {
            Random.nextFloat() < 0.22f -> BodyAction.FLOP
            currentBand() == NowPackage.TimeBand.DAWN -> BodyAction.STRETCH
            else -> when (residentOf(actor)?.signature) {
            NowPackage.SignatureAction.FLOP -> BodyAction.FLOP
            NowPackage.SignatureAction.SPIN -> BodyAction.SPIN
            NowPackage.SignatureAction.STRETCH -> BodyAction.STRETCH
                NowPackage.SignatureAction.PEEP -> BodyAction.PEEP
                null -> BodyAction.STRETCH // 손님은 기지개만
            }
        }
        actor.view.playAction(action, 1100)
        // 가끔 옆 주민이 늦게 따라 한다.
        if (Random.nextFloat() < 0.2f) {
            val follower = candidates.filter { it !== actor }.randomOrNull()
            if (follower != null) {
                handler.postDelayed({
                    if (running && !cachedQuiet()) {
                        follower.view.playAction(action, 1100)
                    }
                }, Random.nextLong(400, 800))
            }
        }
    }

    /**
     * 숨은 친밀감: 오래 함께한 주민이 가끔 내 옆에 와서 앉는다.
     * 수치 표시는 없고, 안 온다고 벌주는 연출도 없다.
     */
    private fun maybeSitBeside(now: Long) {
        if (OverlayLogic.inResidentQuietAfterPlus(now, lastPlusAt)) return
        if (now - lastSitBesideAt < 120_000L) return
        val me = me() ?: return
        if (me.pinned || me.freeMode || me.dragging) return
        val vertical = cachedEdge() == Edge.LEFT || cachedEdge() == Edge.RIGHT
        val candidates = actors.filter {
            residentOf(it) != null && it.view.visibility == View.VISIBLE &&
                it.view.pose == Pose.WALK && !it.pinned && !it.freeMode &&
                !it.dragging && !it.settling && !it.growing
        }
        val actor = candidates.randomOrNull() ?: return
        val chance = NowPackage.sitBesideChance(Prefs.intimacyCount(this, actor.name))
        if (Random.nextFloat() >= chance) return
        lastSitBesideAt = now
        val bodyW = me.view.bodyWidth().toFloat()
        val bodyH = me.view.bodyHeight().toFloat()
        val (tx, ty) = when (cachedEdge()) {
            Edge.BOTTOM -> (me.fx + bodyW) to me.fy
            Edge.TOP -> (me.fx + bodyW) to me.fy
            Edge.LEFT -> me.fx to (me.fy + bodyH)
            Edge.RIGHT -> me.fx to (me.fy + bodyH)
        }
        val (clearX, clearY) = nearestClearWindowPos(actor, tx, ty)
        startSettle(actor, clearX, clearY, Pose.SIT, walk = true)
        actor.stateUntil = now + 25_000L
        if (!vertical) actor.dir = me.dir
    }

    // ---------- 이동·상태 순환 ----------

    private val tick = object : Runnable {
        override fun run() {
            tickScheduled = false
            if (!running) return
            // 화면 꺼짐: 재예약하지 않고 멈춘다. 화면 켜짐 수신기가 깨운다.
            if (!screenOn) return
            tickCount++
            val now = System.currentTimeMillis()
            refreshPrefsCache()
            if (hiddenByApp) {
                // 앱별 숨김 중: 애니메이션·invalidate 없이 현재 앱 확인과
                // 상태 판정만 1초 간격으로 이어간다(숨김 해제·활동 감지 유지).
                pollForegroundApp(now)
                refreshPresenceIfChanged()
                OverlayLogic.tickDelayMs(screenOn, hiddenByApp)?.let { scheduleTick(it) }
                return
            }
            // 상태 자동 판정은 1초에 한 번 다시 평가해 자세·점 색·라벨에 반영한다.
            // 다른 앱 활동 확인(사용정보 접근이 있을 때만)은 5초에 한 번이면 충분하다.
            if (tickCount % 100 == 0) pollUsageInteraction(now)
            if (tickCount % 20 == 0) {
                refreshPresenceIfChanged()
                // 자정 리셋: 날짜가 바뀌면 오늘 개수·페이스·칩을 새로 계산한다.
                // 어제 기록은 날짜 키로 확정 저장돼 더 이상 수정되지 않는다.
                val dayKey = QuitDomain.todayKey(now, zone())
                if (lastDayKey != null && lastDayKey != dayKey) syncQuitUi()
                lastDayKey = dayKey
                syncPacemaker()
                if (inputShown) refreshQuitPanel()
                if (settingsPanel != null && settingsTab == SettingsTab.RECORD) {
                    recordFootprintViews.forEach { it.nowMs = now; it.invalidate() }
                    recordPaceText?.text = paceLineText(
                        Prefs.quitRecords(this@OverlayService), now,
                    )
                }
            }
            stepPacemaker(now)
            val edge = cachedEdge()
            val vertical = edge == Edge.LEFT || edge == Edge.RIGHT
            val myPresence = effectivePresence(now)
            for (actor in actors) {
                val view = actor.view
                val meResting = actor.name == "나" && myPresence != "online"
                if (!actor.pinned && !actor.dragging && !actor.settling && !meResting &&
                    !isGroupActor(actor) && now > actor.stateUntil
                ) {
                    val resident = residentOf(actor)
                    view.pose = if (resident != null && Random.nextFloat() < 0.65f) {
                        // 주민 일과: 아침 스트레칭·점심 졸기·밤 잠자기 쪽으로 기운다.
                        NowPackage.routinePose(currentBand(), resident)
                    } else {
                        when (view.pose) {
                            Pose.WALK -> Pose.DOZE
                            Pose.DOZE -> Pose.SLEEP
                            Pose.SLEEP -> Pose.WALK
                            Pose.IDLE, Pose.SIT -> Pose.WALK
                        }
                    }
                    view.statusColor = statusColorFor(view.pose)
                    actor.stateUntil = now + Random.nextLong(40_000, 90_000)
                }
                when {
                    actor.settling && view.visibility == View.VISIBLE ->
                        stepSettle(actor, now)
                    actor.pinned || actor.dragging || actor.growing || meResting -> {
                        // 고정·드래그·커졌다 작아지기·자리비움 중에는 움직이지 않는다.
                    }
                    actor.freeMode && view.visibility == View.VISIBLE ->
                        stepFree(actor, now)
                    view.pose == Pose.WALK && view.visibility == View.VISIBLE ->
                        stepEdge(actor, now, vertical)
                }
                if (view.visibility == View.VISIBLE) view.invalidate()
            }
            // 조향으로 피하지 못한 겹침을 매 프레임 직접 벌린다.
            // 숨겨진 캐릭터는 visibleActors에서 빠지므로 대상이 아니다.
            if (!hiddenByApp) resolveOverlaps()
            // 주민 자율 말풍선: 최소 45초 간격, +1 직후 몇 초는 멈춘다.
            if (tickCount % 300 == 0 && OverlayLogic.residentBubbleAllowed(
                    now, lastResidentBubbleAt, lastPlusAt, cachedQuiet(),
                )
            ) {
                val awake = actors.filter {
                    it.name != "나" && !isGroupActor(it) && it.view.pose == Pose.WALK
                }
                awake.randomOrNull()?.let { actor ->
                    lastResidentBubbleAt = now
                    val resident = residentOf(actor)
                    val line = if (resident != null) {
                        NowPackage.dailyLineAt(
                            java.time.LocalDate.now(zone()),
                            java.time.LocalTime.now(zone()),
                            resident,
                        )
                    } else {
                        Prefs.guestStay(this@OverlayService)?.card?.line
                            ?.takeIf { it.isNotBlank() } ?: "옆자리 지킬게"
                    }
                    showBubble(actor, line, 3500)
                }
            }
            // 고유행동·주민 상호작용: 빈도 상한(90초에 한 번), 조용히
            // 모드와 +1 직후 몇 초에는 완전 정지. 화면 꺼짐이면 tick 자체가 멈춘다.
            if (!cachedQuiet() && tickCount % 20 == 0) {
                maybeSignatureAction(now)
                maybeSitBeside(now)
            }
            // 시간대·계절이 바뀌면 일과와 색감을 다시 적용한다.
            if (tickCount % 200 == 0) {
                val bandKey = "${java.time.LocalDate.now(zone())}-${currentBand()}"
                if (bandKey != lastBandKey) {
                    lastBandKey = bandKey
                    actors.forEach { actor ->
                        residentOf(actor)?.let { resident ->
                            actor.activity =
                                NowPackage.routineActivity(resident, currentBand())
                        }
                    }
                    applyAppearance()
                }
                syncGuestActor()
            }
            // 현재 앱 감지: 숨기기 판정은 1초, 활동 공유만이면 3초 간격
            // (간격 판정은 pollForegroundApp 안에서 한다).
            if (tickCount % 20 == 0) pollForegroundApp(now)
            // 화면 꺼짐이면 null이라 멈추고, 앱별 숨김이면 1초로 감속한다.
            OverlayLogic.tickDelayMs(screenOn, hiddenByApp)?.let { scheduleTick(it) }
        }
    }

    private fun dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()

    /** 버튼 글자 옆에 붙이는 선 아이콘(활성 상태는 색으로만 구분). */
    private fun lineIconDrawable(
        icon: LineIcon,
        color: Int = 0xFF6F675E.toInt(),
        sizeDp: Int = 18,
    ): LineIconDrawable = LineIconDrawable(icon, color, dp(sizeDp))

    /** 닫기 선 아이콘 버튼(터치 영역 40dp). */
    private fun closeIconButton(onClick: () -> Unit): LineIconView =
        LineIconView(this, LineIcon.CLOSE, 0xFF6F675E.toInt()).apply {
            contentDescription = "닫기"
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_YES
            isClickable = true
            isFocusable = true
            setPadding(dp(11), dp(11), dp(11), dp(11))
            layoutParams = LinearLayout.LayoutParams(dp(40), dp(40))
            setOnClickListener { onClick() }
        }

    companion object {
        const val QUIT_NOTICE =
            "19세 이상만 이용해 주세요. 이 기능은 의료를 대체하지 않아요. " +
                "의존이 심하면 보건소·금연상담의 도움을 받아 주세요."
        /** 손님 캐릭터 내부 키. 이름표에는 카드 이름이 보인다. */
        const val GUEST_KEY = "__guest__"
        const val ACTION_STOP = "com.morakmorak.overlay.STOP"
        const val ACTION_REFRESH = "com.morakmorak.overlay.REFRESH"
        /** MainActivity 프로필 탭에서 설정 패널을 열 때 쓴다. */
        const val ACTION_OPEN_SETTINGS = "com.morakmorak.overlay.OPEN_SETTINGS"
        /** 생성 응답 전 임시 그룹 id 접두사. 캐시·서버에는 저장하지 않는다. */
        private const val PENDING_GROUP_PREFIX = "__pending_group__"
        private const val TAG_HEADING = "unmHeading"
        const val ACTION_SEND_FILE = "com.morakmorak.overlay.SEND_FILE"
        const val EXTRA_ATTACHMENT_TOKEN = "attachmentToken"

        /** 그룹 이벤트 폴링 간격. 화면이 꺼지면 폴링을 멈춘다. */
        const val GROUP_POLL_MS: Long = 15_000L

        /** 이보다 오래된 수신 이벤트는 애니메이션 없이 기록만 남긴다. */
        const val GROUP_EVENT_FRESH_MS: Long = 5 * 60_000L

        /** MainActivity가 살아 있는 오버레이에 설정 반영을 요청할 때 확인용. */
        @Volatile
        var isRunning: Boolean = false

        /**
         * 하단 탭바가 있는 MainActivity가 보이는 중인지.
         * true면 하단 가장자리 캐릭터 띠를 탭바 위로 올려 겹치지 않게 한다.
         */
        @Volatile
        var mainActivityVisible: Boolean = false

        /** MainActivity 표시 상태가 바뀔 때 서비스가 자리 재배치에 쓴다. */
        @Volatile
        var mainActivityVisibilityListener: (() -> Unit)? = null

        /** MainActivity 하단 탭바 높이(dp, 구분선·여백 포함). */
        const val MAIN_TAB_BAR_CLEARANCE_DP: Int = 72
    }
}
