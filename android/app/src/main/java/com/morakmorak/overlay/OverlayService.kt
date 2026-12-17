package com.morakmorak.overlay

import android.app.AppOpsManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.Process
import android.provider.Settings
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
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.SeekBar
import android.widget.Switch
import android.widget.TextView
import kotlin.math.abs
import kotlin.random.Random

/** 바깥 터치(ACTION_OUTSIDE)를 받아 콜백으로 알리는 레이아웃. */
private class OutsideLayout(context: Context) : LinearLayout(context) {
    var onOutside: (() -> Unit)? = null
    override fun onTouchEvent(event: MotionEvent): Boolean {
        if (event.action == MotionEvent.ACTION_OUTSIDE) {
            onOutside?.invoke()
            return true
        }
        return super.onTouchEvent(event)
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
        val activity: String,
        var stateUntil: Long,
    )

    private val actors = mutableListOf<Actor>()
    private var tickCount = 0

    // 채팅 입력 (평소 숨김)
    private var inputRow: OutsideLayout? = null
    private var inputParams: WindowManager.LayoutParams? = null
    private var editText: EditText? = null
    private var inputShown = false

    // 설정 아이콘 + 패널
    private var gearView: TextView? = null
    private var gearParams: WindowManager.LayoutParams? = null
    private var settingsPanel: OutsideLayout? = null
    private var settingsParams: WindowManager.LayoutParams? = null

    // 앱별 숨기기
    private var foregroundPkg: String? = null
    private var hiddenByApp = false

    private val replies = listOf(
        "응, 나도 그 생각 했어", "ㅋㅋㅋ 좋다", "옆에 앉아 있을게", "물 한 잔 하고 오자",
        "오늘 한 칸만 지키면 돼", "쉬엄쉬엄 하자", "나 여기 있어",
    )
    private val idleLines = listOf("…", "오늘도 옆자리 지킬게", "쉬는 중", "물 마시는 중")

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        wm = getSystemService(WINDOW_SERVICE) as WindowManager
        val metrics = DisplayMetrics()
        @Suppress("DEPRECATION")
        wm.defaultDisplay.getRealMetrics(metrics)
        screenW = metrics.widthPixels
        screenH = metrics.heightPixels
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
        if (!running) {
            running = true
            createActors()
            createGear()
            handler.post(tick)
        }
        return START_STICKY
    }

    override fun onDestroy() {
        running = false
        handler.removeCallbacks(tick)
        actors.forEach { runCatching { wm.removeView(it.view) } }
        actors.clear()
        hideInput()
        closeSettings()
        gearView?.let { runCatching { wm.removeView(it) } }
        gearView = null
        super.onDestroy()
    }

    private fun startForegroundWithNotification() {
        val channelId = "morakmorak_overlay"
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(
            NotificationChannel(channelId, "모락모락 오버레이", NotificationManager.IMPORTANCE_LOW)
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
            .setContentTitle("모락모락이 옆자리를 지키는 중")
            .setContentText("내 캐릭터를 누르면 채팅, ⚙를 누르면 설정이에요")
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
        val name: String, val variant: String, val demo: Boolean,
        val activity: String, val pose: Pose,
    )

    private val defs = listOf(
        Def("나", "cushion", false, "집중하는 중", Pose.WALK),
        Def("서연", "tteok", true, "Chrome 하는 중", Pose.WALK),
        Def("지호", "cloud", true, "문서 작업 중", Pose.DOZE),
        Def("민준", "sprout", true, "음악 듣는 중", Pose.SLEEP),
    )

    private fun createActors() {
        val edge = Prefs.edge(this)
        defs.forEachIndexed { i, def ->
            val view = CharacterView(this).apply {
                variant = def.variant
                displayName = def.name
                isDemo = def.demo
                pose = def.pose
                pixel = Prefs.scale(this@OverlayService) * 2
                showNameplate = Prefs.nameplate(this@OverlayService)
                flipVertical = edge == Edge.TOP
                alpha = Prefs.opacity(this@OverlayService) / 100f
                statusColor = statusColorFor(def.pose)
            }
            val params = baseParams(view.contentWidth(), view.contentHeight(), focusable = false)
            val span = if (edge == Edge.LEFT || edge == Edge.RIGHT) screenH else screenW
            val actor = Actor(
                def.name, view, params,
                pos = span * (0.12f + i * 0.22f),
                dir = if (i % 2 == 0) 1f else -1f,
                speed = 1.2f + i * 0.25f,
                activity = def.activity,
                stateUntil = System.currentTimeMillis() + 45_000L + i * 20_000L,
            )
            view.setOnClickListener { onActorTap(actor) }
            placeActor(actor)
            actors.add(actor)
        }
        // 앞뒤 순서대로 창을 붙인다(뒤에 붙인 창이 위에 온다)
        attachActorsInOrder()
        refreshVisibility()
    }

    private fun statusColorFor(pose: Pose): Int = when (pose) {
        Pose.WALK, Pose.IDLE -> 0xFF3FB950.toInt()
        Pose.DOZE -> 0xFFE3B341.toInt()
        Pose.SLEEP -> 0xFF8A94A6.toInt()
    }

    /** 가장자리 설정에 맞춰 캐릭터 창 좌표를 계산한다. */
    private fun placeActor(actor: Actor) {
        val w = actor.params.width
        val h = actor.params.height
        when (Prefs.edge(this)) {
            Edge.BOTTOM -> {
                actor.params.x = actor.pos.toInt().coerceIn(0, maxOf(0, screenW - w))
                actor.params.y = screenH - h - dp(48)
            }
            Edge.TOP -> {
                actor.params.x = actor.pos.toInt().coerceIn(0, maxOf(0, screenW - w))
                actor.params.y = dp(32)
            }
            Edge.LEFT -> {
                actor.params.x = 0
                actor.params.y = actor.pos.toInt().coerceIn(0, maxOf(0, screenH - h))
            }
            Edge.RIGHT -> {
                actor.params.x = screenW - w
                actor.params.y = actor.pos.toInt().coerceIn(0, maxOf(0, screenH - h))
            }
        }
    }

    /** Prefs 순서(앞이 맨 앞)대로 창을 다시 붙여 앞뒤를 바꾼다. */
    private fun attachActorsInOrder() {
        val order = Prefs.order(this)
        val sorted = actors.sortedBy { order.indexOf(it.name).let { i -> if (i < 0) 99 else i } }
        actors.forEach { runCatching { wm.removeView(it.view) } }
        // 맨 뒤 캐릭터부터 붙여야 맨 앞 캐릭터가 가장 위에 온다
        sorted.asReversed().forEach { runCatching { wm.addView(it.view, it.params) } }
        // 설정 아이콘·입력창·패널은 항상 캐릭터보다 위에
        gearView?.let { v -> gearParams?.let { p -> runCatching { wm.removeView(v); wm.addView(v, p) } } }
        if (inputShown) inputRow?.let { v ->
            inputParams?.let { p -> runCatching { wm.removeView(v); wm.addView(v, p) } }
        }
        settingsPanel?.let { v ->
            settingsParams?.let { p -> runCatching { wm.removeView(v); wm.addView(v, p) } }
        }
    }

    private fun refreshVisibility() {
        val hidden = Prefs.hiddenChars(this)
        actors.forEach { actor ->
            actor.view.visibility =
                if (hiddenByApp || actor.name in hidden) View.GONE else View.VISIBLE
        }
        gearView?.visibility = if (hiddenByApp) View.GONE else View.VISIBLE
    }

    /** 크기·이름표·투명도·가장자리 설정을 살아 있는 창에 반영한다. */
    private fun applyAppearance() {
        val edge = Prefs.edge(this)
        actors.forEach { actor ->
            actor.view.pixel = Prefs.scale(this) * 2
            actor.view.showNameplate = Prefs.nameplate(this)
            actor.view.flipVertical = edge == Edge.TOP
            actor.view.alpha = Prefs.opacity(this) / 100f
            actor.params.width = actor.view.contentWidth()
            actor.params.height = actor.view.contentHeight()
            placeActor(actor)
            runCatching { wm.updateViewLayout(actor.view, actor.params) }
            actor.view.invalidate()
        }
    }

    private fun onActorTap(actor: Actor) {
        if (actor.name == "나") {
            // 내 캐릭터를 누르면 채팅 입력 탭이 나온다
            if (inputShown) hideInput() else showInput()
            return
        }
        if (actor.view.pose == Pose.SLEEP) {
            actor.view.pose = Pose.IDLE
            actor.view.statusColor = statusColorFor(Pose.IDLE)
            actor.stateUntil = System.currentTimeMillis() + 30_000L
            showBubble(actor, "…깼어", 2500)
        } else {
            showBubble(actor, actor.activity, 3000)
        }
    }

    private fun showBubble(actor: Actor, text: String, durationMs: Long) {
        actor.view.bubble = text
        actor.view.invalidate()
        handler.postDelayed({
            if (actor.view.bubble == text) {
                actor.view.bubble = null
                actor.view.invalidate()
            }
        }, durationMs)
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

    // ---------- 설정 아이콘 ----------

    private fun createGear() {
        val size = dp(44)
        val gear = TextView(this).apply {
            text = "⚙"
            textSize = 20f
            gravity = Gravity.CENTER
            setTextColor(0xFF332B26.toInt())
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
        val row = OutsideLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(4), dp(4), dp(6), dp(4))
            background = GradientDrawable().apply {
                cornerRadius = dp(24).toFloat()
                setColor(0xF2FFFFFF.toInt())
            }
            onOutside = { hideInput() }
        }
        val handle = TextView(this).apply {
            text = "⠿"
            textSize = 18f
            gravity = Gravity.CENTER
            setTextColor(0xFF8A94A6.toInt())
            setPadding(dp(8), dp(6), dp(2), dp(6))
        }
        val edit = EditText(this).apply {
            hint = "한마디…"
            setSingleLine(true)
            imeOptions = EditorInfo.IME_ACTION_SEND
            background = null
            textSize = 15f
            setPadding(dp(8), dp(6), dp(6), dp(6))
        }
        val send = Button(this).apply {
            text = "보내기"
            setOnClickListener { sendChat() }
        }
        val close = TextView(this).apply {
            text = "✕"
            textSize = 16f
            gravity = Gravity.CENTER
            setTextColor(0xFF8A94A6.toInt())
            setPadding(dp(6), dp(6), dp(8), dp(6))
            setOnClickListener { hideInput() }
        }
        edit.setOnEditorActionListener { _, actionId, event ->
            if (actionId == EditorInfo.IME_ACTION_SEND ||
                (event?.keyCode == KeyEvent.KEYCODE_ENTER && event.action == KeyEvent.ACTION_DOWN)
            ) {
                sendChat(); true
            } else false
        }
        row.addView(handle)
        row.addView(edit, LinearLayout.LayoutParams(dp(180), LinearLayout.LayoutParams.WRAP_CONTENT))
        row.addView(send, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT))
        row.addView(close)
        val params = baseParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            focusable = true,
        ).apply {
            flags = flags or WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH
            softInputMode = WindowManager.LayoutParams.SOFT_INPUT_ADJUST_PAN or
                WindowManager.LayoutParams.SOFT_INPUT_STATE_VISIBLE
        }
        // ⠿ 손잡이를 잡고 끌면 입력창 전체가 따라오고 위치가 저장된다
        makeDraggable(handle, params, windowView = row) { x, y ->
            Prefs.setInputPos(this, x, y)
        }
        editText = edit
        inputRow = row
        inputParams = params
    }

    private fun showInput() {
        if (inputRow == null) buildInput()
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
        if (!inputShown) {
            runCatching { wm.addView(row, params) }
            inputShown = true
        }
        editText?.let { edit ->
            edit.requestFocus()
            val imm = getSystemService(InputMethodManager::class.java)
            imm.showSoftInput(edit, InputMethodManager.SHOW_IMPLICIT)
        }
    }

    private fun hideInput() {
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
        hideInput()
        val me = actors.firstOrNull { it.name == "나" } ?: return
        if (me.view.pose == Pose.SLEEP || me.view.pose == Pose.DOZE) {
            me.view.pose = Pose.IDLE
            me.view.statusColor = statusColorFor(Pose.IDLE)
        }
        showBubble(me, text, 4500)
        if (!Prefs.quiet(this)) {
            handler.postDelayed({
                val awake = actors.filter { it.name != "나" && it.view.pose != Pose.SLEEP }
                val friend = awake.randomOrNull()
                    ?: actors.firstOrNull { it.name != "나" } ?: return@postDelayed
                if (friend.view.pose == Pose.SLEEP) {
                    friend.view.pose = Pose.IDLE
                    friend.view.statusColor = statusColorFor(Pose.IDLE)
                }
                showBubble(friend, replies.random(), 4000)
            }, 1400)
        }
    }

    // ---------- 설정 패널 ----------

    private fun label(text: String, size: Float = 15f, bold: Boolean = false) = TextView(this).apply {
        this.text = text
        textSize = size
        setTextColor(0xFF332B26.toInt())
        if (bold) setTypeface(typeface, android.graphics.Typeface.BOLD)
        setPadding(0, dp(14), 0, dp(4))
    }

    private fun openSettings() {
        closeSettings()
        val content = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(18), dp(6), dp(18), dp(18))
        }
        // 제목 줄 (드래그로 패널 이동, ✕로 닫기)
        val header = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        val title = TextView(this).apply {
            text = "⠿ 모락모락 설정"
            textSize = 18f
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            setTextColor(0xFF332B26.toInt())
            setPadding(0, dp(10), 0, dp(6))
        }
        val closeBtn = Button(this).apply {
            text = "✕"
            setOnClickListener { closeSettings() }
        }
        header.addView(title, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        header.addView(closeBtn)
        content.addView(header)

        content.addView(Button(this).apply {
            text = "채팅 입력 열기"
            setOnClickListener { closeSettings(); showInput() }
        })

        // 가장자리 위치
        content.addView(label("캐릭터 위치", bold = true))
        val edgeRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        val edgeButtons = mutableListOf<Pair<Edge, Button>>()
        fun paintEdgeButtons() {
            val cur = Prefs.edge(this@OverlayService)
            edgeButtons.forEach { (edge, btn) ->
                btn.alpha = if (edge == cur) 1f else 0.45f
            }
        }
        listOf(Edge.BOTTOM to "하단", Edge.TOP to "상단", Edge.LEFT to "좌측", Edge.RIGHT to "우측")
            .forEach { (edge, name) ->
                val btn = Button(this).apply {
                    text = name
                    setOnClickListener {
                        Prefs.setEdge(this@OverlayService, edge)
                        // 축이 바뀌면 위치를 화면 안쪽으로 다시 맞춘다
                        val span = if (edge == Edge.LEFT || edge == Edge.RIGHT) screenH else screenW
                        actors.forEach { it.pos = it.pos.coerceIn(0f, span * 0.85f) }
                        applyAppearance()
                        paintEdgeButtons()
                    }
                }
                edgeButtons.add(edge to btn)
                edgeRow.addView(btn, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
            }
        paintEdgeButtons()
        content.addView(edgeRow)

        // 크기
        content.addView(label("캐릭터 크기", bold = true))
        content.addView(SeekBar(this).apply {
            max = 2
            progress = Prefs.scale(this@OverlayService) - 2
            setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                override fun onProgressChanged(sb: SeekBar?, p: Int, fromUser: Boolean) {
                    Prefs.setScale(this@OverlayService, p + 2)
                    applyAppearance()
                }
                override fun onStartTrackingTouch(sb: SeekBar?) {}
                override fun onStopTrackingTouch(sb: SeekBar?) {}
            })
        })

        // 투명도
        content.addView(label("투명도", bold = true))
        content.addView(SeekBar(this).apply {
            max = 70
            progress = Prefs.opacity(this@OverlayService) - 30
            setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
                override fun onProgressChanged(sb: SeekBar?, p: Int, fromUser: Boolean) {
                    Prefs.setOpacity(this@OverlayService, p + 30)
                    applyAppearance()
                }
                override fun onStartTrackingTouch(sb: SeekBar?) {}
                override fun onStopTrackingTouch(sb: SeekBar?) {}
            })
        })

        content.addView(Switch(this).apply {
            text = "이름표 표시"
            isChecked = Prefs.nameplate(this@OverlayService)
            setOnCheckedChangeListener { _, v ->
                Prefs.setNameplate(this@OverlayService, v)
                applyAppearance()
            }
        })
        content.addView(Switch(this).apply {
            text = "조용히 모드 (자동 말풍선·답장 끄기)"
            isChecked = Prefs.quiet(this@OverlayService)
            setOnCheckedChangeListener { _, v -> Prefs.setQuiet(this@OverlayService, v) }
        })

        // 캐릭터별 표시/숨김
        content.addView(label("캐릭터 표시", bold = true))
        defs.forEach { def ->
            content.addView(Switch(this).apply {
                text = def.name + if (def.demo) " (데모)" else ""
                isChecked = def.name !in Prefs.hiddenChars(this@OverlayService)
                setOnCheckedChangeListener { _, v ->
                    val hidden = Prefs.hiddenChars(this@OverlayService).toMutableSet()
                    if (v) hidden.remove(def.name) else hidden.add(def.name)
                    Prefs.setHiddenChars(this@OverlayService, hidden)
                    refreshVisibility()
                }
            })
        }

        // 앞뒤 순서
        content.addView(label("앞뒤 순서 (위가 맨 앞)", bold = true))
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
                row.addView(TextView(this@OverlayService).apply {
                    text = "${index + 1}. $name"
                    textSize = 15f
                    setTextColor(0xFF332B26.toInt())
                }, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
                row.addView(Button(this@OverlayService).apply {
                    text = "▲"
                    isEnabled = index > 0
                    setOnClickListener {
                        val next = order.toMutableList()
                        val tmp = next[index - 1]; next[index - 1] = next[index]; next[index] = tmp
                        Prefs.setOrder(this@OverlayService, next)
                        attachActorsInOrder()
                        refreshVisibility()
                        rebuildOrder()
                    }
                })
                row.addView(Button(this@OverlayService).apply {
                    text = "▼"
                    isEnabled = index < order.size - 1
                    setOnClickListener {
                        val next = order.toMutableList()
                        val tmp = next[index + 1]; next[index + 1] = next[index]; next[index] = tmp
                        Prefs.setOrder(this@OverlayService, next)
                        attachActorsInOrder()
                        refreshVisibility()
                        rebuildOrder()
                    }
                })
                orderBox.addView(row)
            }
        }
        rebuildOrder()
        content.addView(orderBox)

        // 레이어 한계 + 앱별 숨기기
        content.addView(label("레이어와 앱별 숨기기", bold = true))
        content.addView(TextView(this).apply {
            text = "안드로이드 오버레이는 항상 다른 앱보다 위에 떠요. " +
                "특정 앱 창 아래로 넣는 건 OS가 막아서 안 돼요. " +
                "대신 위에서 캐릭터끼리 앞뒤를 바꾸거나, 아래처럼 특정 앱에서는 " +
                "캐릭터를 통째로 숨길 수 있어요."
            textSize = 13f
            setTextColor(0xFF6B6259.toInt())
        })
        val usageGranted = hasUsageAccess()
        content.addView(Switch(this).apply {
            text = "특정 앱에서 숨기기" + if (usageGranted) "" else " (사용 정보 접근 권한 필요)"
            isChecked = Prefs.hideInApps(this@OverlayService)
            setOnCheckedChangeListener { _, v ->
                Prefs.setHideInApps(this@OverlayService, v)
                if (!v && hiddenByApp) {
                    hiddenByApp = false
                    refreshVisibility()
                }
            }
        })
        if (!usageGranted) {
            content.addView(Button(this).apply {
                text = "사용 정보 접근 권한 열기"
                setOnClickListener {
                    runCatching {
                        startActivity(
                            Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS)
                                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        )
                    }
                }
            })
        }
        val currentPkg = foregroundPkg
        content.addView(TextView(this).apply {
            text = "지금 앞에 있는 앱: " + (currentPkg?.let { appLabel(it) } ?: "알 수 없음")
            textSize = 13f
            setTextColor(0xFF6B6259.toInt())
            setPadding(0, dp(8), 0, 0)
        })
        if (currentPkg != null && currentPkg != packageName) {
            val inList = currentPkg in Prefs.hiddenApps(this)
            content.addView(Button(this).apply {
                text = if (inList) "이 앱 숨김 목록에서 빼기" else "이 앱에서는 캐릭터 숨기기"
                setOnClickListener {
                    val apps = Prefs.hiddenApps(this@OverlayService).toMutableSet()
                    if (inList) apps.remove(currentPkg) else apps.add(currentPkg)
                    Prefs.setHiddenApps(this@OverlayService, apps)
                    Prefs.setHideInApps(this@OverlayService, true)
                    closeSettings()
                    openSettings()
                }
            })
        }
        val hiddenApps = Prefs.hiddenApps(this)
        if (hiddenApps.isNotEmpty()) {
            content.addView(label("숨기는 앱 목록"))
            hiddenApps.forEach { pkg ->
                val row = LinearLayout(this).apply {
                    orientation = LinearLayout.HORIZONTAL
                    gravity = Gravity.CENTER_VERTICAL
                }
                row.addView(TextView(this).apply {
                    text = appLabel(pkg)
                    textSize = 14f
                    setTextColor(0xFF332B26.toInt())
                }, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
                row.addView(Button(this).apply {
                    text = "빼기"
                    setOnClickListener {
                        Prefs.setHiddenApps(
                            this@OverlayService,
                            Prefs.hiddenApps(this@OverlayService) - pkg,
                        )
                        closeSettings()
                        openSettings()
                    }
                })
                content.addView(row)
            }
        }

        val scroll = ScrollView(this).apply { addView(content) }
        val panel = OutsideLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = GradientDrawable().apply {
                cornerRadius = dp(20).toFloat()
                setColor(0xF7FFFFFF.toInt())
            }
            onOutside = { closeSettings() }
            addView(scroll, LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.MATCH_PARENT))
        }
        val panelW = minOf(dp(320), screenW - dp(24))
        val panelH = minOf(dp(560), screenH - dp(80))
        val params = baseParams(panelW, panelH, focusable = true).apply {
            flags = flags or WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH
            x = (screenW - panelW) / 2
            y = (screenH - panelH) / 2
        }
        makeDraggable(title, params, windowView = panel) { _, _ -> }
        settingsPanel = panel
        settingsParams = params
        runCatching { wm.addView(panel, params) }
    }

    private fun closeSettings() {
        settingsPanel?.let { runCatching { wm.removeView(it) } }
        settingsPanel = null
        settingsParams = null
    }

    // ---------- 앱별 숨기기 (UsageStats) ----------

    private fun hasUsageAccess(): Boolean {
        val appOps = getSystemService(Context.APP_OPS_SERVICE) as AppOpsManager
        val mode = if (Build.VERSION.SDK_INT >= 29) {
            appOps.unsafeCheckOpNoThrow(
                AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), packageName,
            )
        } else {
            @Suppress("DEPRECATION")
            appOps.checkOpNoThrow(
                AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), packageName,
            )
        }
        return mode == AppOpsManager.MODE_ALLOWED
    }

    private fun updateForegroundApp() {
        if (!hasUsageAccess()) return
        val usm = getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager
        val now = System.currentTimeMillis()
        val events = usm.queryEvents(now - 60_000, now)
        val event = UsageEvents.Event()
        var latest: String? = null
        var latestTime = 0L
        while (events.hasNextEvent()) {
            events.getNextEvent(event)
            if (event.eventType == UsageEvents.Event.MOVE_TO_FOREGROUND &&
                event.timeStamp >= latestTime
            ) {
                latest = event.packageName
                latestTime = event.timeStamp
            }
        }
        if (latest != null) foregroundPkg = latest
        val shouldHide = Prefs.hideInApps(this) &&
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

    private fun appLabel(pkg: String): String = runCatching {
        val info = packageManager.getApplicationInfo(pkg, 0)
        packageManager.getApplicationLabel(info).toString()
    }.getOrDefault(pkg)

    // ---------- 이동·상태 순환 ----------

    private val tick = object : Runnable {
        override fun run() {
            if (!running) return
            tickCount++
            val now = System.currentTimeMillis()
            val edge = Prefs.edge(this@OverlayService)
            val vertical = edge == Edge.LEFT || edge == Edge.RIGHT
            for (actor in actors) {
                val view = actor.view
                if (now > actor.stateUntil) {
                    view.pose = when (view.pose) {
                        Pose.WALK -> Pose.DOZE
                        Pose.DOZE -> Pose.SLEEP
                        Pose.SLEEP -> Pose.WALK
                        Pose.IDLE -> Pose.WALK
                    }
                    view.statusColor = statusColorFor(view.pose)
                    actor.stateUntil = now + Random.nextLong(40_000, 90_000)
                }
                if (view.pose == Pose.WALK && view.visibility == View.VISIBLE) {
                    actor.pos += actor.dir * actor.speed
                    val maxPos = if (vertical) {
                        (screenH - actor.params.height - dp(24)).toFloat()
                    } else {
                        (screenW - actor.params.width).toFloat()
                    }
                    if (actor.pos <= 0f) { actor.pos = 0f; actor.dir = abs(actor.dir) }
                    if (actor.pos >= maxPos) { actor.pos = maxPos; actor.dir = -abs(actor.dir) }
                    // 가로 가장자리에서는 진행 방향을 보고, 세로에서는 정면을 본다
                    view.facingLeft = !vertical && actor.dir < 0
                    if (tickCount % 6 == 0) view.walkFrame++
                    placeActor(actor)
                    runCatching { wm.updateViewLayout(view, actor.params) }
                }
                view.invalidate()
            }
            if (!Prefs.quiet(this@OverlayService) && tickCount % 300 == 0) {
                val awake = actors.filter { it.name != "나" && it.view.pose == Pose.WALK }
                awake.randomOrNull()?.let { showBubble(it, idleLines.random(), 3500) }
            }
            // 현재 앱 감지는 1초에 한 번
            if (tickCount % 20 == 0 && Prefs.hideInApps(this@OverlayService)) {
                updateForegroundApp()
            } else if (tickCount % 20 == 0 && settingsPanel != null) {
                updateForegroundApp()
            }
            handler.postDelayed(this, 50)
        }
    }

    private fun dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()

    companion object {
        const val ACTION_STOP = "com.morakmorak.overlay.STOP"
    }
}
