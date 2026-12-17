package com.morakmorak.overlay

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.PixelFormat
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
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
import kotlin.math.abs
import kotlin.random.Random

/**
 * 다른 앱 위에 캐릭터를 띄우는 포그라운드 서비스.
 * 캐릭터마다 작은 창을 따로 만들어 터치는 캐릭터/입력 영역만 받고
 * 나머지는 아래 앱으로 통과한다. 배경은 완전 투명.
 */
class OverlayService : Service() {
    private lateinit var wm: WindowManager
    private val handler = Handler(Looper.getMainLooper())
    private var running = false
    private var screenW = 1080
    private var screenH = 1920

    private class Actor(
        val view: CharacterView,
        val params: WindowManager.LayoutParams,
        var x: Float,
        var dir: Float,
        val speed: Float,
        val activity: String,
        var stateUntil: Long,
    )

    private val actors = mutableListOf<Actor>()
    private var inputRow: LinearLayout? = null
    private var inputParams: WindowManager.LayoutParams? = null
    private var editText: EditText? = null
    private var tickCount = 0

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
            createInput()
            handler.post(tick)
        }
        return START_STICKY
    }

    override fun onDestroy() {
        running = false
        handler.removeCallbacks(tick)
        actors.forEach { runCatching { wm.removeView(it.view) } }
        actors.clear()
        inputRow?.let { runCatching { wm.removeView(it) } }
        inputRow = null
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
            .setContentText("캐릭터가 화면 가장자리에 떠 있어요")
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

    private fun createActors() {
        val pixel = Prefs.scale(this) * 2
        val defs = listOf(
            Def("나", "cushion", false, "집중하는 중", Pose.WALK),
            Def("서연", "tteok", true, "Chrome 하는 중", Pose.WALK),
            Def("지호", "cloud", true, "문서 작업 중", Pose.DOZE),
            Def("민준", "sprout", true, "음악 듣는 중", Pose.SLEEP),
        )
        defs.forEachIndexed { i, def ->
            val view = CharacterView(this).apply {
                variant = def.variant
                displayName = def.name
                isDemo = def.demo
                pose = def.pose
                this.pixel = pixel
                showNameplate = Prefs.nameplate(this@OverlayService)
                statusColor = when (def.pose) {
                    Pose.WALK, Pose.IDLE -> 0xFF3FB950.toInt()
                    Pose.DOZE -> 0xFFE3B341.toInt()
                    Pose.SLEEP -> 0xFF8A94A6.toInt()
                }
            }
            val w = view.contentWidth()
            val h = view.contentHeight()
            val startX = (screenW * (0.12f + i * 0.22f)).toInt()
            val params = WindowManager.LayoutParams(
                w, h, overlayType(),
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                    WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or
                    WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
                PixelFormat.TRANSLUCENT,
            ).apply {
                gravity = Gravity.TOP or Gravity.START
                x = startX
                y = screenH - h - dp(64)
            }
            val actor = Actor(
                view, params, startX.toFloat(),
                dir = if (i % 2 == 0) 1f else -1f,
                speed = 1.2f + i * 0.25f,
                activity = def.activity,
                stateUntil = System.currentTimeMillis() + 45_000L + i * 20_000L,
            )
            view.setOnClickListener { onActorTap(actor) }
            wm.addView(view, params)
            actors.add(actor)
        }
    }

    private data class Def(
        val name: String, val variant: String, val demo: Boolean,
        val activity: String, val pose: Pose,
    )

    private fun onActorTap(actor: Actor) {
        if (actor.view.pose == Pose.SLEEP) {
            actor.view.pose = Pose.IDLE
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

    private fun createInput() {
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(dp(6), dp(6), dp(6), dp(6))
            background = android.graphics.drawable.GradientDrawable().apply {
                cornerRadius = dp(24).toFloat()
                setColor(0xE6FFFFFF.toInt())
            }
        }
        val edit = EditText(this).apply {
            hint = "한마디…"
            setSingleLine(true)
            imeOptions = EditorInfo.IME_ACTION_SEND
            background = null
            textSize = 15f
            setPadding(dp(12), dp(6), dp(6), dp(6))
        }
        val send = Button(this).apply {
            text = "보내기"
            setOnClickListener { sendChat() }
        }
        edit.setOnEditorActionListener { _, actionId, event ->
            if (actionId == EditorInfo.IME_ACTION_SEND ||
                (event?.keyCode == KeyEvent.KEYCODE_ENTER && event.action == KeyEvent.ACTION_DOWN)
            ) {
                sendChat(); true
            } else false
        }
        row.addView(edit, LinearLayout.LayoutParams(dp(190), LinearLayout.LayoutParams.WRAP_CONTENT))
        row.addView(send, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT))
        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            overlayType(),
            WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
            PixelFormat.TRANSLUCENT,
        ).apply {
            gravity = Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL
            y = dp(8)
            softInputMode = WindowManager.LayoutParams.SOFT_INPUT_ADJUST_PAN
        }
        editText = edit
        inputRow = row
        inputParams = params
        wm.addView(row, params)
    }

    private fun sendChat() {
        val edit = editText ?: return
        val text = edit.text.toString().trim()
        if (text.isEmpty()) return
        edit.text.clear()
        val me = actors.firstOrNull() ?: return
        if (me.view.pose == Pose.SLEEP || me.view.pose == Pose.DOZE) me.view.pose = Pose.IDLE
        showBubble(me, text, 4500)
        if (!Prefs.quiet(this)) {
            handler.postDelayed({
                val awake = actors.drop(1).filter { it.view.pose != Pose.SLEEP }
                val friend = awake.randomOrNull() ?: actors.getOrNull(1) ?: return@postDelayed
                if (friend.view.pose == Pose.SLEEP) friend.view.pose = Pose.IDLE
                showBubble(friend, replies.random(), 4000)
            }, 1400)
        }
        val imm = getSystemService(InputMethodManager::class.java)
        imm.hideSoftInputFromWindow(edit.windowToken, 0)
        edit.clearFocus()
    }

    private val tick = object : Runnable {
        override fun run() {
            if (!running) return
            tickCount++
            val now = System.currentTimeMillis()
            for (actor in actors) {
                val view = actor.view
                // 상태 순환
                if (now > actor.stateUntil) {
                    view.pose = when (view.pose) {
                        Pose.WALK -> Pose.DOZE
                        Pose.DOZE -> Pose.SLEEP
                        Pose.SLEEP -> Pose.WALK
                        Pose.IDLE -> Pose.WALK
                    }
                    view.statusColor = when (view.pose) {
                        Pose.WALK, Pose.IDLE -> 0xFF3FB950.toInt()
                        Pose.DOZE -> 0xFFE3B341.toInt()
                        Pose.SLEEP -> 0xFF8A94A6.toInt()
                    }
                    actor.stateUntil = now + Random.nextLong(40_000, 90_000)
                }
                if (view.pose == Pose.WALK) {
                    actor.x += actor.dir * actor.speed
                    val maxX = (screenW - actor.params.width).toFloat()
                    if (actor.x <= 0f) { actor.x = 0f; actor.dir = abs(actor.dir) }
                    if (actor.x >= maxX) { actor.x = maxX; actor.dir = -abs(actor.dir) }
                    view.facingLeft = actor.dir < 0
                    if (tickCount % 6 == 0) view.walkFrame++
                    actor.params.x = actor.x.toInt()
                    runCatching { wm.updateViewLayout(view, actor.params) }
                }
                view.invalidate()
            }
            // 가끔 일상 말풍선 (조용히 모드면 끔)
            if (!Prefs.quiet(this@OverlayService) && tickCount % 300 == 0) {
                val awake = actors.drop(1).filter { it.view.pose == Pose.WALK }
                awake.randomOrNull()?.let { showBubble(it, idleLines.random(), 3500) }
            }
            handler.postDelayed(this, 50)
        }
    }

    private fun dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()

    companion object {
        const val ACTION_STOP = "com.morakmorak.overlay.STOP"
    }
}
