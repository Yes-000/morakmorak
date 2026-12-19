package com.morakmorak.overlay

import android.content.Context
import android.graphics.Canvas
import android.graphics.ColorFilter
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.RectF
import android.graphics.drawable.Drawable
import android.view.View

/**
 * 앱·오버레이 UI 공용 선 아이콘.
 *
 * 채워진 색/이모지풍 아이콘 대신 24x24 격자 위에 얇은 선(획)만으로 그린다.
 * 활성 상태 구분은 채움이 아니라 선 색으로만 한다. 스티커·상태 이모지·
 * 캐릭터 그림은 이 아이콘으로 바꾸지 않는다.
 */
enum class LineIcon {
    HOME, USERS, CHARACTER, NOTE, USER, SETTINGS, CHAT, PLUS, CLOCK, EYE, EYE_OFF,
    CHEVRON_RIGHT, CHEVRON_DOWN, CHEVRON_UP, CLOSE, MORE, GRIP,
    ARROW_UP, ARROW_DOWN, FILE, IMAGE, FILE_TEXT, VIDEO, PLAY,
    DOWNLOAD, COPY, SHARE, HEART, STAR, FLAG,
}

/** 24x24 좌표계로 그린 아이콘 경로. 원도 경로로 넣어 한 번에 획을 긋는다. */
private fun lineIconPath(icon: LineIcon): Path {
    val p = Path()
    fun move(x: Float, y: Float) = p.moveTo(x, y)
    fun line(x: Float, y: Float) = p.lineTo(x, y)
    fun circle(cx: Float, cy: Float, r: Float) =
        p.addCircle(cx, cy, r, Path.Direction.CW)
    fun arc(left: Float, top: Float, right: Float, bottom: Float, start: Float, sweep: Float) =
        p.arcTo(RectF(left, top, right, bottom), start, sweep, false)
    fun roundRect(left: Float, top: Float, right: Float, bottom: Float, r: Float) =
        p.addRoundRect(RectF(left, top, right, bottom), r, r, Path.Direction.CW)

    when (icon) {
        LineIcon.CHARACTER -> {
            // 둥근 몸통 + 눈 두 점 + 발. 채우지 않고 선으로만 그린다.
            roundRect(5f, 6f, 19f, 18f, 6f)
            circle(9.5f, 12f, 0.6f); circle(14.5f, 12f, 0.6f)
            move(9f, 21f); line(9f, 18.5f)
            move(15f, 21f); line(15f, 18.5f)
        }
        LineIcon.HOME -> {
            move(4f, 11f); line(12f, 4f); line(20f, 11f)
            move(6.5f, 9.5f); line(6.5f, 20f); line(17.5f, 20f); line(17.5f, 9.5f)
            move(10f, 20f); line(10f, 14.5f); line(14f, 14.5f); line(14f, 20f)
        }
        LineIcon.USERS -> {
            circle(9f, 8f, 3.2f)
            move(3.5f, 19.5f)
            p.cubicTo(3.5f, 15.8f, 6f, 14f, 9f, 14f)
            p.cubicTo(12f, 14f, 14.5f, 15.8f, 14.5f, 19.5f)
            // 뒤쪽 사람: 머리는 앞사람에 가려진 만큼만, 어깨는 오른쪽으로 이어진다.
            move(17.7f, 6.6f)
            arc(14.2f, 6.4f, 19.4f, 11.6f, -70f, 190f)
            move(16f, 14.2f)
            p.cubicTo(18.8f, 14.5f, 20.5f, 16.4f, 20.5f, 19.5f)
        }
        LineIcon.NOTE -> {
            roundRect(6f, 3.5f, 18f, 20.5f, 2f)
            move(9f, 8.5f); line(15f, 8.5f)
            move(9f, 12f); line(15f, 12f)
            move(9f, 15.5f); line(13f, 15.5f)
        }
        LineIcon.USER -> {
            circle(12f, 8f, 3.5f)
            move(5f, 20f)
            p.cubicTo(5f, 16f, 8f, 14.2f, 12f, 14.2f)
            p.cubicTo(16f, 14.2f, 19f, 16f, 19f, 20f)
        }
        LineIcon.SETTINGS -> {
            // 톱니: 가운데 원 + 여덟 방향 짧은 선.
            circle(12f, 12f, 3.2f)
            val spokes = listOf(
                12f to 3.8f, 17.8f to 6.2f, 20.2f to 12f, 17.8f to 17.8f,
                12f to 20.2f, 6.2f to 17.8f, 3.8f to 12f, 6.2f to 6.2f,
            )
            spokes.forEach { (x, y) ->
                val dx = x - 12f
                val dy = y - 12f
                val len = kotlin.math.hypot(dx, dy)
                move(12f + dx / len * 5.4f, 12f + dy / len * 5.4f)
                line(x, y)
            }
        }
        LineIcon.CHAT -> {
            roundRect(4f, 4.5f, 20f, 15.5f, 3f)
            move(8f, 15.5f); line(8f, 19.5f); line(12.5f, 15.5f)
            circle(8.5f, 10f, 0.9f); circle(12f, 10f, 0.9f); circle(15.5f, 10f, 0.9f)
        }
        LineIcon.PLUS -> {
            move(12f, 5f); line(12f, 19f)
            move(5f, 12f); line(19f, 12f)
        }
        LineIcon.CLOCK -> {
            circle(12f, 12f, 8.5f)
            move(12f, 7.5f); line(12f, 12f); line(15.5f, 14f)
        }
        LineIcon.EYE -> {
            move(3f, 12f)
            p.cubicTo(6f, 6.5f, 9f, 5f, 12f, 5f)
            p.cubicTo(15f, 5f, 18f, 6.5f, 21f, 12f)
            p.cubicTo(18f, 17.5f, 15f, 19f, 12f, 19f)
            p.cubicTo(9f, 19f, 6f, 17.5f, 3f, 12f)
            circle(12f, 12f, 3f)
        }
        LineIcon.EYE_OFF -> {
            // 감은 눈: 아래로 처진 곡선 + 속눈썹 + 사선.
            move(3.5f, 10f)
            p.cubicTo(7f, 15f, 17f, 15f, 20.5f, 10f)
            move(6f, 13.2f); line(4.8f, 15.8f)
            move(12f, 14.6f); line(12f, 17.4f)
            move(18f, 13.2f); line(19.2f, 15.8f)
            move(4f, 4f); line(20f, 20f)
        }
        LineIcon.CHEVRON_RIGHT -> { move(9f, 5f); line(16f, 12f); line(9f, 19f) }
        LineIcon.CHEVRON_DOWN -> { move(5f, 9f); line(12f, 16f); line(19f, 9f) }
        LineIcon.CHEVRON_UP -> { move(5f, 15f); line(12f, 8f); line(19f, 15f) }
        LineIcon.CLOSE -> {
            move(6f, 6f); line(18f, 18f)
            move(18f, 6f); line(6f, 18f)
        }
        LineIcon.MORE -> {
            circle(5.5f, 12f, 1.6f); circle(12f, 12f, 1.6f); circle(18.5f, 12f, 1.6f)
        }
        LineIcon.GRIP -> {
            listOf(6f, 12f, 18f).forEach { y ->
                circle(9f, y, 1.3f); circle(15f, y, 1.3f)
            }
        }
        LineIcon.ARROW_UP -> {
            move(12f, 19f); line(12f, 5f)
            move(6f, 11f); line(12f, 5f); line(18f, 11f)
        }
        LineIcon.ARROW_DOWN -> {
            move(12f, 5f); line(12f, 19f)
            move(6f, 13f); line(12f, 19f); line(18f, 13f)
        }
        LineIcon.FILE, LineIcon.FILE_TEXT -> {
            move(7f, 3.5f); line(14f, 3.5f); line(17.5f, 7f)
            line(17.5f, 20.5f); line(7f, 20.5f); line(7f, 3.5f)
            move(14f, 3.5f); line(14f, 7f); line(17.5f, 7f)
            if (icon == LineIcon.FILE_TEXT) {
                move(9.8f, 12f); line(14.7f, 12f)
                move(9.8f, 15.5f); line(14.7f, 15.5f)
            }
        }
        LineIcon.IMAGE -> {
            roundRect(4f, 5f, 20f, 19f, 2f)
            circle(9f, 10f, 1.8f)
            move(4f, 17f); line(10f, 12f); line(13.5f, 15f)
            line(16f, 13f); line(20f, 16.5f)
        }
        LineIcon.VIDEO -> {
            roundRect(3.5f, 6f, 15.5f, 18f, 2f)
            move(15.5f, 10.5f); line(20.5f, 7.5f); line(20.5f, 16.5f)
            line(15.5f, 13.5f)
        }
        LineIcon.PLAY -> {
            // 채우지 않은 재생 삼각형. 썸네일 위에서는 원 배지와 함께 쓴다.
            move(9f, 6.5f); line(18f, 12f); line(9f, 17.5f); line(9f, 6.5f)
        }
        LineIcon.DOWNLOAD -> {
            // 아래 화살표 + 받는 쟁반.
            move(12f, 4f); line(12f, 15f)
            move(6.5f, 10f); line(12f, 15.5f); line(17.5f, 10f)
            move(4.5f, 19.5f); line(19.5f, 19.5f)
        }
        LineIcon.COPY -> {
            // 겹친 두 장.
            roundRect(9f, 9f, 20f, 20f, 2f)
            move(15f, 9f); line(15f, 6f)
            p.cubicTo(15f, 4.9f, 14.1f, 4f, 13f, 4f)
            line(6f, 4f)
            p.cubicTo(4.9f, 4f, 4f, 4.9f, 4f, 6f)
            line(4f, 13f)
            p.cubicTo(4f, 14.1f, 4.9f, 15f, 6f, 15f)
            line(9f, 15f)
        }
        LineIcon.SHARE -> {
            // 상자에서 위로 나가는 화살표.
            move(12f, 15f); line(12f, 4f)
            move(7f, 8.5f); line(12f, 3.5f); line(17f, 8.5f)
            move(5f, 12.5f); line(5f, 19f)
            p.cubicTo(5f, 20.1f, 5.9f, 21f, 7f, 21f)
            line(17f, 21f)
            p.cubicTo(18.1f, 21f, 19f, 20.1f, 19f, 19f)
            line(19f, 12.5f)
        }
        LineIcon.HEART -> {
            move(12f, 20f)
            p.cubicTo(5f, 15.5f, 3.5f, 11.5f, 3.5f, 8.8f)
            p.cubicTo(3.5f, 6f, 5.6f, 4f, 8.2f, 4f)
            p.cubicTo(9.9f, 4f, 11.3f, 5f, 12f, 6.4f)
            p.cubicTo(12.7f, 5f, 14.1f, 4f, 15.8f, 4f)
            p.cubicTo(18.4f, 4f, 20.5f, 6f, 20.5f, 8.8f)
            p.cubicTo(20.5f, 11.5f, 19f, 15.5f, 12f, 20f)
        }
        LineIcon.STAR -> {
            move(12f, 3.8f)
            line(14.6f, 9.2f); line(20.4f, 9.9f)
            line(16.1f, 13.9f); line(17.3f, 19.7f)
            line(12f, 16.8f); line(6.7f, 19.7f)
            line(7.9f, 13.9f); line(3.6f, 9.9f)
            line(9.4f, 9.2f); line(12f, 3.8f)
        }
        LineIcon.FLAG -> {
            move(5.5f, 21f); line(5.5f, 4f)
            move(5.5f, 4.5f)
            p.cubicTo(8.5f, 3f, 11f, 5.5f, 14f, 5f)
            p.cubicTo(16f, 4.7f, 17.5f, 5.2f, 18.5f, 6f)
            p.cubicTo(17.5f, 8f, 17.5f, 10f, 18.5f, 12f)
            p.cubicTo(15.5f, 13.5f, 13f, 11f, 10f, 11.5f)
            p.cubicTo(8.2f, 11.8f, 6.8f, 11.3f, 5.5f, 10.5f)
        }
    }
    return p
}

/** [left],[top]를 왼쪽 위로 하는 [size]px 정사각형 안에 선 아이콘을 그린다. */
private fun drawLineIcon(
    canvas: Canvas,
    icon: LineIcon,
    color: Int,
    left: Float,
    top: Float,
    size: Float,
    alpha: Int = 255,
) {
    if (size <= 0f) return
    val paint = Paint().apply {
        isAntiAlias = true
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
        // 24 격자 기준 1.8 굵기. 아이콘이 커져도 비율이 유지된다.
        strokeWidth = 1.8f
        this.color = color
        this.alpha = alpha
    }
    canvas.save()
    canvas.translate(left, top)
    val scale = size / 24f
    canvas.scale(scale, scale)
    canvas.drawPath(lineIconPath(icon), paint)
    canvas.restore()
}

/**
 * 선 아이콘 뷰. 패딩만큼 안쪽에, 가로세로 중 짧은 쪽에 맞춰 가운데 그린다.
 * 장식용이 기본이라 접근성에서는 숨기고, 단독 버튼으로 쓸 때만 호출 쪽에서
 * contentDescription과 함께 다시 켠다.
 */
class LineIconView(
    context: Context,
    icon: LineIcon,
    color: Int,
) : View(context) {
    var icon: LineIcon = icon
        set(value) {
            field = value
            invalidate()
        }

    var iconColor: Int = color
        set(value) {
            field = value
            invalidate()
        }

    init {
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
    }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val fallback = (24 * resources.displayMetrics.density).toInt()
        setMeasuredDimension(
            resolveSize(fallback, widthMeasureSpec),
            resolveSize(fallback, heightMeasureSpec),
        )
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val availW = width - paddingLeft - paddingRight
        val availH = height - paddingTop - paddingBottom
        val size = minOf(availW, availH).toFloat()
        if (size <= 0f) return
        drawLineIcon(
            canvas, icon, iconColor,
            paddingLeft + (availW - size) / 2f,
            paddingTop + (availH - size) / 2f,
            size,
        )
    }
}

/** 버튼 글자 옆(compound drawable)에 붙이는 선 아이콘. */
class LineIconDrawable(
    private val icon: LineIcon,
    private val color: Int,
    private val sizePx: Int,
) : Drawable() {
    private var alphaValue = 255

    override fun draw(canvas: Canvas) {
        val b = bounds
        val size = minOf(b.width(), b.height()).toFloat()
        drawLineIcon(
            canvas, icon, color,
            b.left + (b.width() - size) / 2f,
            b.top + (b.height() - size) / 2f,
            size, alphaValue,
        )
    }

    override fun getIntrinsicWidth(): Int = sizePx
    override fun getIntrinsicHeight(): Int = sizePx
    override fun setAlpha(alpha: Int) {
        alphaValue = alpha
        invalidateSelf()
    }

    override fun setColorFilter(colorFilter: ColorFilter?) = Unit

    @Deprecated("Deprecated in Java")
    override fun getOpacity(): Int = PixelFormat.TRANSLUCENT
}
