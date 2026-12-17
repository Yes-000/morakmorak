package com.morakmorak.overlay

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.view.View

enum class Pose { WALK, IDLE, DOZE, SLEEP }

/**
 * 픽셀 캐릭터 한 명 + 이름표 + 말풍선을 그리는 뷰.
 * 웹 앱 Character.tsx의 픽셀 맵을 Canvas rect로 그린다. 배경은 투명.
 */
class CharacterView(context: Context) : View(context) {
    var variant: String = "cushion"
    var displayName: String = ""
    var isDemo: Boolean = false
    var pose: Pose = Pose.IDLE
    var bubble: String? = null
    var showNameplate: Boolean = true
    /** 픽셀 1칸의 px 크기. */
    var pixel: Int = 6
    var walkFrame: Int = 0
    var facingLeft: Boolean = false
    /** 상단 가장자리용: 이름표를 위, 말풍선을 캐릭터 아래에 그린다. */
    var flipVertical: Boolean = false
    var statusColor: Int = Color.rgb(0x3f, 0xb9, 0x50)

    private val paint = Paint().apply { isAntiAlias = false }
    private val bubblePaint = Paint().apply { isAntiAlias = true; color = Color.WHITE }
    private val bubbleText = Paint().apply {
        isAntiAlias = true; color = Color.rgb(0x33, 0x2b, 0x26); textSize = 34f
    }
    private val platePaint = Paint().apply {
        isAntiAlias = true; color = Color.argb(200, 40, 36, 34)
    }
    private val plateText = Paint().apply {
        isAntiAlias = true; color = Color.WHITE; textSize = 30f
    }
    private val zzzPaint = Paint().apply {
        isAntiAlias = true; color = Color.rgb(0x8a, 0x94, 0xa6); textSize = 36f
    }

    private val mapW = 28
    private fun map(): Array<String> = PixelData.maps[variant] ?: PixelData.maps.getValue("cushion")

    /** 말풍선 영역(위) + 캐릭터 + 이름표(아래) 전체 높이. */
    fun contentHeight(): Int = bubbleAreaH() + map().size * pixel + plateH()
    fun contentWidth(): Int = maxOf(mapW * pixel, 220)
    private fun bubbleAreaH(): Int = 110
    private fun plateH(): Int = if (showNameplate) 46 else 8

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val rows = map()
        val spriteW = mapW * pixel
        val spriteH = rows.size * pixel
        val originX = (width - spriteW) / 2f
        val originY = if (flipVertical) plateH().toFloat() else bubbleAreaH().toFloat()

        if (flipVertical) {
            if (showNameplate) drawNameplate(canvas, 0f)
            drawSprite(canvas, rows, originX, originY, spriteW, spriteH)
            drawBubble(canvas, originY + spriteH, tailUp = true)
        } else {
            drawBubble(canvas, 0f, tailUp = false)
            drawSprite(canvas, rows, originX, originY, spriteW, spriteH)
            if (showNameplate) drawNameplate(canvas, originY + spriteH)
        }
        if (pose == Pose.SLEEP) {
            canvas.drawText("Z z", originX + spriteW - 10f, originY + 30f, zzzPaint)
        }
    }

    private fun drawSprite(
        canvas: Canvas, rows: Array<String>,
        originX: Float, originY: Float, spriteW: Int, spriteH: Int,
    ) {
        val mapH = rows.size
        // 몸통 내부 '.'은 얼굴색으로 채우기 위해 바깥 '.'을 flood fill로 구분
        val outside = HashSet<Int>()
        val queue = ArrayDeque<Int>()
        fun push(x: Int, y: Int) { if (x in 0 until mapW && y in 0 until mapH) queue.add(y * mapW + x) }
        for (x in 0 until mapW) { push(x, 0); push(x, mapH - 1) }
        for (y in 0 until mapH) { push(0, y); push(mapW - 1, y) }
        while (queue.isNotEmpty()) {
            val i = queue.removeFirst()
            if (!outside.add(i)) continue
            val x = i % mapW; val y = i / mapW
            if (rows[y][x] != '.') continue
            push(x + 1, y); push(x - 1, y); push(x, y + 1); push(x, y - 1)
        }
        val face = PixelData.palette['W'] ?: Color.WHITE
        val bounce = if (pose == Pose.WALK && walkFrame % 2 == 0) -pixel / 2 else 0

        canvas.save()
        if (facingLeft) {
            canvas.scale(-1f, 1f, originX + spriteW / 2f, 0f)
        }
        for (y in 0 until mapH) {
            val row = rows[y]
            for (x in 0 until mapW) {
                val ch = row[x]
                val color: Int = when {
                    ch == '.' -> if ((y * mapW + x) in outside) continue else face
                    ch == 'E' && (pose == Pose.DOZE || pose == Pose.SLEEP) -> {
                        // 눈은 아래 한 줄만 남긴다
                        val below = if (y + 1 < mapH) rows[y + 1][x] else '.'
                        if (below == 'E') face else PixelData.palette['E'] ?: Color.BLACK
                    }
                    else -> PixelData.palette[ch] ?: continue
                }
                val isFoot = y >= mapH - 4 && y <= mapH - 2
                var dy = if (isFoot) 0 else bounce
                if (pose == Pose.WALK && isFoot) {
                    val left = x < mapW / 2
                    dy = if ((walkFrame % 2 == 0) == left) -pixel / 2 else 0
                }
                paint.color = color
                val left = originX + x * pixel
                val top = originY + y * pixel + dy
                canvas.drawRect(left, top, left + pixel, top + pixel, paint)
            }
        }
        canvas.restore()
    }

    private fun drawBubble(canvas: Canvas, areaTop: Float, tailUp: Boolean) {
        val text = bubble ?: return
        val maxW = width - 16f
        val lines = wrap(text, bubbleText, maxW - 36f)
        val lineH = 42f
        val boxH = lines.size * lineH + 24f
        val textW = lines.maxOf { bubbleText.measureText(it) }
        val boxW = minOf(maxW, textW + 40f)
        val left = (width - boxW) / 2f
        val top = if (tailUp) areaTop + 16f else areaTop + bubbleAreaH() - boxH - 8f
        val rect = RectF(left, top, left + boxW, top + boxH)
        canvas.drawRoundRect(rect, 24f, 24f, bubblePaint)
        // 꼬리
        val cx = width / 2f
        val path = android.graphics.Path().apply {
            if (tailUp) {
                moveTo(cx - 12f, top + 2f)
                lineTo(cx + 12f, top + 2f)
                lineTo(cx, top - 14f)
            } else {
                moveTo(cx - 12f, top + boxH - 2f)
                lineTo(cx + 12f, top + boxH - 2f)
                lineTo(cx, top + boxH + 14f)
            }
            close()
        }
        canvas.drawPath(path, bubblePaint)
        lines.forEachIndexed { i, line ->
            canvas.drawText(line, left + 20f, top + 40f + i * lineH, bubbleText)
        }
    }

    private fun drawNameplate(canvas: Canvas, top: Float) {
        val label = if (isDemo) "$displayName · 데모" else displayName
        val textW = plateText.measureText(label)
        val boxW = textW + 52f
        val left = (width - boxW) / 2f
        val rect = RectF(left, top + 4f, left + boxW, top + 42f)
        canvas.drawRoundRect(rect, 19f, 19f, platePaint)
        paint.color = statusColor
        paint.isAntiAlias = true
        canvas.drawCircle(left + 22f, top + 23f, 7f, paint)
        paint.isAntiAlias = false
        canvas.drawText(label, left + 38f, top + 34f, plateText)
    }

    private fun wrap(text: String, p: Paint, maxW: Float): List<String> {
        val lines = mutableListOf<String>()
        var rest = text
        while (rest.isNotEmpty() && lines.size < 3) {
            var count = p.breakText(rest, true, maxW, null)
            if (count <= 0) count = 1
            lines.add(rest.substring(0, count))
            rest = rest.substring(count).trimStart()
        }
        return lines
    }
}
