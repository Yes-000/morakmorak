package com.morakmorak.overlay

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.view.MotionEvent
import android.view.View
import android.widget.LinearLayout

/**
 * OverlayService에서 분리한 자립 뷰·아이콘 헬퍼.
 * 서비스 상태에 의존하지 않는 것만 옮겼다(동작 변경 없음).
 * 원래 파일 전용(private)이라 internal로만 넓혔다.
 */

/** 바깥 터치(ACTION_OUTSIDE)를 받아 콜백으로 알리는 레이아웃. */
internal class OutsideLayout(context: Context) : LinearLayout(context) {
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
internal class BallView(context: Context) : View(context) {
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
internal class FootprintView(context: Context) : View(context) {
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
        isAntiAlias = true; color = UiTheme.MUTED; strokeWidth = 3f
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
internal class BarsView(context: Context) : View(context) {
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
        isAntiAlias = true; color = UiTheme.MUTED; textSize = 24f
        textAlign = Paint.Align.CENTER
    }
    private val countPaint = Paint().apply {
        isAntiAlias = true; color = UiTheme.MUTED; textSize = 24f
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

/** dp를 px로. 멤버 dp가 있는 화면에서는 그쪽이 우선한다. */
internal fun Context.dp(v: Int): Int =
    (v * resources.displayMetrics.density).toInt()

/** 버튼 글자 옆에 붙이는 선 아이콘(활성 상태는 색으로만 구분). */
internal fun Context.lineIconDrawable(
    icon: LineIcon,
    color: Int = UiTheme.MUTED,
    sizeDp: Int = 18,
): LineIconDrawable = LineIconDrawable(icon, color, dp(sizeDp))

/** 닫기 선 아이콘 버튼(터치 영역 48dp). */
internal fun Context.closeIconButton(onClick: () -> Unit): LineIconView =
    LineIconView(this, LineIcon.CLOSE, UiTheme.MUTED).apply {
        contentDescription = "닫기"
        importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_YES
        isClickable = true
        isFocusable = true
        setPadding(dp(15), dp(15), dp(15), dp(15))
        layoutParams = LinearLayout.LayoutParams(dp(48), dp(48))
        setOnClickListener { onClick() }
    }
