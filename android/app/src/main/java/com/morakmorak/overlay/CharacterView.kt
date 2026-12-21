package com.morakmorak.overlay

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import android.graphics.DashPathEffect
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.RectF
import android.view.View

/** 고유행동·상호작용 몸짓. 빈도 상한과 조용히 모드 정지는 서비스가 맡는다. */
enum class BodyAction { FLOP, SPIN, STRETCH, PEEP, JUMP }

/**
 * 픽셀 캐릭터 한 명 + 이름표 + 말풍선을 그리는 뷰.
 * 웹 앱 Character.tsx의 픽셀 맵을 Canvas rect로 그린다. 배경은 투명.
 */
class CharacterView(context: Context) : View(context) {

    init {
        // 그림 자체는 장식이다. TalkBack 노드는 터치 창(오버레이)나
        // 클릭 가능한 무대 캐릭터가 따로 맡아 이름·동작을 제공한다.
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
    }

    var variant: String = "cushion"
    var displayName: String = ""
    var pose: Pose = Pose.IDLE
    var bubble: String? = null
    /**
     * 말풍선 사진·영상 썸네일. 있으면 글자 말풍선 대신 이 이미지를
     * 말풍선 자리에 크게 그린다(창 크기는 서비스가 함께 키운다).
     */
    var bubbleImage: Bitmap? = null
    /** 말풍선 썸네일이 영상이면 재생 표시를 얹는다. */
    var bubbleImageVideo: Boolean = false
    var showNameplate: Boolean = true
    /** 픽셀 1칸의 px 크기. */
    var pixel: Int = 6
    var walkFrame: Int = 0
    var facingLeft: Boolean = false
    /** 상단 가장자리용: 이름표를 위, 말풍선을 캐릭터 아래에 그린다. */
    var flipVertical: Boolean = false
    var statusColor: Int = Color.rgb(0x3f, 0xb9, 0x50)
    /** 그 자리에 고정된 상태. 이름표 오른쪽 끝에 작은 점만 표시한다(문구 없음). */
    var pinned: Boolean = false
    /** 몸통 주색 오버라이드(ARGB). 0이면 종류 기본색. 음영은 명도를 낮춰 파생. */
    var bodyColor: Int = 0
    /** 이름표 앞에 붙는 상태 이모지. 비어 있으면 안 붙는다. */
    var nameEmoji: String = ""
    /** 말풍선 글자 크기 배율 80~140(%). */
    var bubbleSizePct: Int = 100
    /** 말풍선 배경 투명도 40~100(%). */
    var bubbleAlphaPct: Int = 100
    /** 미리보기용: 말풍선·이름표 없이 몸통만 그린다. */
    var bare: Boolean = false
    /** 커졌다 작아지기 중 몸통 확대 배율(1.0=평소). 창 확대는 서비스가 맡는다. */
    var growScale: Float = 1f
    /** 요즘의 나: 채도를 낮춘 색으로 그린다(투명도는 사용자 설정을 그대로 따른다). */
    var desaturate: Boolean = false
    /** 요즘의 나: 점선 이름표. */
    var dashedPlate: Boolean = false
    /** 요즘의 나: 상태 점 없음. */
    var hideStatusDot: Boolean = false
    /** 요즘의 나: 머리 위 김 한 줄 없음. */
    var hideSteam: Boolean = false
    /** 이름표 아래 개수 칩(공유 켰을 때만). null이면 안 그린다. */
    var countChip: String? = null
    /** 계절 색감 ARGB. 0이면 없음. 날짜로 자동 적용되는 옅은 색조다. */
    var seasonTint: Int = 0
    /**
     * 자체 제작(도트 에디터) 캐릭터. 있으면 프리셋 종류·몸통 색 대신
     * 이 그림을 그린다. 표시 크기는 프리셋과 같은 28칸 폭에 맞춰
     * 도트 크기(14/28/56)와 무관하게 같은 크기로 보인다.
     */
    var customArt: CustomCharacterArt? = null
    private var actionKind: BodyAction? = null
    private var actionStart: Long = 0L
    private var actionDurationMs: Long = 900L

    /** 움직임 줄이기: 고유행동·흔들림·끄덕임을 재생하지 않는다. */
    var reduceMotion: Boolean = false

    /**
     * 지금 몸짓 애니메이션(고유행동·흔들림·끄덕임·갸웃)이 재생 중인지.
     * tick이 정지 캐릭터의 invalidate를 건너뛸 때 쓴다.
     */
    fun isAnimating(nowMs: Long = System.currentTimeMillis()): Boolean {
        if (reduceMotion) return false
        if (actionKind != null && actionStart > 0L &&
            nowMs - actionStart < actionDurationMs
        ) return true
        if (shakeStart > 0L && nowMs - shakeStart < 650L) return true
        if (nodStart > 0L && nowMs - nodStart < 520L) return true
        if (tiltStart > 0L && nowMs - tiltStart < 460L) return true
        return false
    }

    /** 고유행동 한 번 재생. 조용히 모드에서는 서비스가 호출하지 않는다. */
    fun playAction(kind: BodyAction, durationMs: Long = 900L) {
        if (reduceMotion) return
        actionKind = kind
        actionDurationMs = durationMs
        actionStart = System.currentTimeMillis()
        invalidate()
    }
    private var shakeStart: Long = 0L
    private var nodStart: Long = 0L
    private var tiltStart: Long = 0L

    /** +1 직후: 한 번 끄덕이고 김 한 줄이 한 번 흔들린다. */
    fun nod() {
        if (reduceMotion) return
        nodStart = System.currentTimeMillis()
        invalidate()
    }

    /** -1 직후: 작은 고개 갸웃 1회. */
    fun tilt() {
        if (reduceMotion) return
        tiltStart = System.currentTimeMillis()
        invalidate()
    }

    /** 공에 맞았을 때 잠깐 흔들린다. */
    fun shake() {
        if (reduceMotion) return
        shakeStart = System.currentTimeMillis()
        invalidate()
    }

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
    fun contentHeight(): Int = bubbleAreaH() + spriteHeight() + plateH()
    fun contentWidth(): Int {
        if (bare) return spriteWidth()
        // 긴 이름표가 잘리지 않게 이름표 너비를 반영한다.
        val plateW = if (showNameplate) {
            plateText.textSize = 30f
            (plateText.measureText(plateLabel()) + 64f).toInt()
        } else 0
        val imageW = bubbleImage?.let { bubbleImageSize(it).first + 32 } ?: 0
        return maxOf(mapW * pixel, 220, plateW, imageW)
    }

    /** 말풍선 썸네일 표시 크기(px). 비율 유지, 너무 길면 높이를 자른다. */
    private fun bubbleImageSize(image: Bitmap): Pair<Int, Int> {
        val maxW = 300
        val maxH = 300
        val w = minOf(maxW, image.width)
        val h = (w.toLong() * image.height / maxOf(1, image.width)).toInt()
        return w to h.coerceIn(120, maxH)
    }

    /**
     * 충돌 판정용 몸통 크기(px). 픽셀 맵 28칸 중 실제 몸통은 약 26칸,
     * 세로는 약 24칸을 차지한다(안테나·발끝 여백 제외).
     */
    fun bodyWidth(): Int = 26 * pixel
    fun bodyHeight(): Int = if (customArt != null) 26 * pixel else 24 * pixel

    /** 창 왼쪽 위 기준 몸통 중심 오프셋(px). 몸통은 창 가로 중앙에 그려진다. */
    fun bodyCenterX(): Float = contentWidth() / 2f
    fun bodyCenterY(): Float {
        val originY = if (flipVertical) plateH() else bubbleAreaH()
        return originY + spriteHeight() / 2f
    }
    private fun bubbleTextSize(): Float = 34f * bubbleSizePct.coerceIn(80, 140) / 100f
    private fun bubbleLineH(): Float = bubbleTextSize() * 1.24f
    private fun bubbleAreaH(): Int {
        if (bare) return 0
        // 기본은 2줄 자리(레이아웃 안정). 긴 문구가 3~4줄로 늘어나면
        // 영역도 함께 키워 윗줄이 창 밖으로 잘리지 않게 한다.
        var textH = (bubbleLineH() * 2 + 48f).toInt()
        val text = bubble
        if (!text.isNullOrEmpty()) {
            bubbleText.textSize = bubbleTextSize()
            val basisW = if (width > 0) width else contentWidth()
            val lines = wrap(text, bubbleText, basisW - 52f).size
            textH = maxOf(textH, (bubbleLineH() * lines + 44f).toInt())
        }
        val image = bubbleImage ?: return textH
        // 썸네일 + 위아래 여백 + 꼬리 자리
        return maxOf(textH, bubbleImageSize(image).second + 44)
    }
    private fun plateH(): Int =
        if (bare) 0 else if (showNameplate) 46 + if (countChip != null) 32 else 0 else 8

    private fun plateLabel(): String {
        val base = displayName
        return if (nameEmoji.isNotBlank()) "$nameEmoji $base" else base
    }

    /**
     * 캐릭터 본체 영역(뷰 좌표). 오버레이 터치 창을 이 크기로만 만들어
     * 말풍선·이름표 영역 터치가 아래 앱으로 통과하게 한다.
     * [scale]은 커졌다 작아지기 확대 배율(발끝 축).
     */
    fun bodyBounds(scale: Float = 1f): RectF {
        val viewW = if (width > 0) width else contentWidth()
        val originY = if (flipVertical) plateH() else bubbleAreaH()
        val cx = viewW / 2f
        val feetY = originY + spriteHeight().toFloat()
        val w = bodyWidth() * scale
        val h = bodyHeight() * scale
        return RectF(cx - w / 2f, feetY - h, cx + w / 2f, feetY)
    }

    /**
     * 이름표 영역(뷰 좌표). 요즘의 나는 몸통 터치를 통과시키고
     * 이름표만 탭을 받으므로 서비스가 이 영역에 탭 창을 얹는다.
     */
    fun nameplateBounds(): RectF? {
        if (bare || !showNameplate) return null
        val top = if (flipVertical) 0f else (bubbleAreaH() + spriteHeight()).toFloat()
        val textW = plateText.measureText(plateLabel())
        val boxW = textW + if (hideStatusDot) 36f else 52f
        val left = (contentWidth() - boxW) / 2f
        return RectF(left, top + 4f, left + boxW, top + 42f)
    }

    /** 몸통만 그릴 때의 크기(미리보기 배치용). 커스텀은 정사각(28칸 폭 기준). */
    fun spriteWidth(): Int = mapW * pixel
    fun spriteHeight(): Int =
        if (customArt != null) mapW * pixel else map().size * pixel

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val rows = map()
        val spriteW = mapW * pixel
        val spriteH = spriteHeight()
        val originX = (width - spriteW) / 2f
        val originY = if (flipVertical) plateH().toFloat() else bubbleAreaH().toFloat()

        // 흔들림(공 맞음)과 커졌다 작아지기 확대는 몸통에만 건다.
        val shakeElapsed = System.currentTimeMillis() - shakeStart
        val shakeX = if (shakeStart > 0 && shakeElapsed < 650) {
            (kotlin.math.sin(shakeElapsed / 38.0) * 9.0 *
                (1.0 - shakeElapsed / 650.0)).toFloat()
        } else 0f
        // 끄덕임(+1): 몸통이 한 번 내려갔다 올라온다. 갸웃(-1): 작게 기울었다 돌아온다.
        val nodElapsed = System.currentTimeMillis() - nodStart
        val nodY = if (nodStart > 0 && nodElapsed < 520) {
            (kotlin.math.sin(Math.PI * nodElapsed / 520.0) * pixel * 0.9).toFloat()
        } else 0f
        val tiltElapsed = System.currentTimeMillis() - tiltStart
        val tiltDeg = if (tiltStart > 0 && tiltElapsed < 460) {
            (kotlin.math.sin(Math.PI * tiltElapsed / 460.0) * 5.0).toFloat()
        } else 0f
        // 앉기 자세와 고유행동은 발끝을 축으로 몸통만 변형한다.
        // 앉기: 낮아지고 살짝 넓어진다. 벌주기 색 변화는 없다.
        var bodyScaleX = 1f
        var bodyScaleY = 1f
        var bodyTransX = shakeX
        var bodyTransY = nodY
        if (pose == Pose.SIT) {
            bodyScaleX = 1.07f
            bodyScaleY = 0.84f
        }
        val actionElapsed = System.currentTimeMillis() - actionStart
        val action = actionKind
        if (action != null && actionStart > 0 && actionElapsed < actionDurationMs) {
            val t = actionElapsed.toFloat() / actionDurationMs
            val wave = kotlin.math.sin(Math.PI * t).toFloat()
            when (action) {
                BodyAction.FLOP -> { // 엎드리기
                    bodyScaleY *= 1f - 0.38f * wave
                    bodyScaleX *= 1f + 0.12f * wave
                }
                BodyAction.SPIN -> { // 한 바퀴
                    bodyScaleX *= kotlin.math.cos(2.0 * Math.PI * t).toFloat()
                    bodyTransY -= wave * pixel * 0.8f
                }
                BodyAction.STRETCH -> { // 기지개
                    bodyScaleY *= 1f + 0.16f * wave
                    bodyScaleX *= 1f - 0.05f * wave
                }
                BodyAction.PEEP -> { // 가장자리 뒤에서 빼꼼
                    bodyTransX += (if (facingLeft) 1f else -1f) *
                        wave * spriteW * 0.22f
                    bodyScaleX *= 1f - 0.18f * wave
                }
                BodyAction.JUMP -> {
                    bodyTransY -= wave * pixel * 2.2f
                    bodyScaleY *= 1f + 0.06f * wave
                }
            }
        }
        fun drawBody() {
            canvas.save()
            canvas.translate(bodyTransX, bodyTransY)
            if (tiltDeg != 0f) {
                canvas.rotate(
                    tiltDeg, originX + spriteW / 2f, originY + spriteH * 0.8f,
                )
            }
            if (growScale != 1f) {
                // 발끝(몸통 아래 가운데)을 축으로 커진다
                canvas.scale(
                    growScale, growScale,
                    originX + spriteW / 2f, originY + spriteH,
                )
            }
            if (bodyScaleX != 1f || bodyScaleY != 1f) {
                canvas.scale(
                    bodyScaleX, bodyScaleY,
                    originX + spriteW / 2f, originY + spriteH,
                )
            }
            val art = customArt
            if (art != null) {
                drawCustomSprite(canvas, art, originX, originY, spriteW, spriteH)
            } else {
                drawSprite(canvas, rows, originX, originY, spriteW, spriteH)
            }
            if (pose == Pose.SIT && art == null) {
                // 앉은 발: 몸통 양옆으로 벌린 두 발을 픽셀 사각형으로 얹는다.
                val footPaint = Paint().apply {
                    isAntiAlias = false
                    color = PixelData.palette['K'] ?: Color.BLACK
                }
                if (desaturate) {
                    footPaint.colorFilter = ColorMatrixColorFilter(
                        ColorMatrix().apply { setSaturation(0.3f) },
                    )
                }
                val footW = pixel * 4f
                val footH = pixel * 1.6f
                val footY = originY + spriteH - footH
                canvas.drawRect(
                    originX + spriteW * 0.08f, footY,
                    originX + spriteW * 0.08f + footW, footY + footH, footPaint,
                )
                canvas.drawRect(
                    originX + spriteW * 0.92f - footW, footY,
                    originX + spriteW * 0.92f, footY + footH, footPaint,
                )
            }
            canvas.restore()
        }
        if (bare) {
            drawBody()
        } else if (flipVertical) {
            if (showNameplate) drawNameplate(canvas, 0f)
            drawBody()
            drawBubble(canvas, originY + spriteH, tailUp = true)
        } else {
            drawBubble(canvas, 0f, tailUp = false)
            drawBody()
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
        // 몸통 주색 교체 (웹 resolvePixels와 같은 규칙):
        // 주색 글자 → bodyColor, 음영 글자 → 명도를 낮춘 파생색.
        // 새싹 잎·줄기(12행 위쪽 G/g)는 원래 초록을 유지한다.
        val chars = PixelData.bodyChars[variant]
        val mainColor = if (bodyColor != 0) bodyColor
            else chars?.let { PixelData.palette[it.main] } ?: Color.WHITE
        val shadeColor = if (bodyColor != 0) shade(bodyColor, -0.14f)
            else chars?.let { PixelData.palette[it.shade] } ?: mainColor
        val face = when {
            chars == null -> PixelData.palette['W'] ?: Color.WHITE
            chars.face == chars.main -> mainColor
            else -> PixelData.palette[chars.face] ?: Color.WHITE
        }
        fun colorOf(ch: Char, y: Int): Int? {
            if (chars != null && !(variant == "sprout" && y < 12)) {
                if (ch == chars.main) return mainColor
                if (ch == chars.shade) return shadeColor
            }
            return PixelData.palette[ch]
        }
        val bounce = if (pose == Pose.WALK && walkFrame % 2 == 0) -pixel / 2 else 0

        // 끄덕일 때 김 한 줄('a' 픽셀)만 따로 한 번 흔들린다.
        val nodElapsed = System.currentTimeMillis() - nodStart
        val steamSway = if (nodStart > 0 && nodElapsed < 520) {
            (kotlin.math.sin(nodElapsed / 55.0) * pixel * 0.7 *
                (1.0 - nodElapsed / 520.0)).toFloat()
        } else 0f
        paint.colorFilter = spriteColorFilter()
        canvas.save()
        if (facingLeft) {
            canvas.scale(-1f, 1f, originX + spriteW / 2f, 0f)
        }
        for (y in 0 until mapH) {
            val row = rows[y]
            for (x in 0 until mapW) {
                val ch = row[x]
                if (hideSteam && ch == 'a') continue
                val color: Int = when {
                    ch == '.' -> if ((y * mapW + x) in outside) continue else face
                    ch == 'E' && (pose == Pose.DOZE || pose == Pose.SLEEP) -> {
                        // 눈은 아래 한 줄만 남긴다
                        val below = if (y + 1 < mapH) rows[y + 1][x] else '.'
                        if (below == 'E') face else PixelData.palette['E'] ?: Color.BLACK
                    }
                    else -> colorOf(ch, y) ?: continue
                }
                val isFoot = y >= mapH - 4 && y <= mapH - 2
                var dy = if (isFoot) 0 else bounce
                if (pose == Pose.WALK && isFoot) {
                    val left = x < mapW / 2
                    dy = if ((walkFrame % 2 == 0) == left) -pixel / 2 else 0
                }
                paint.color = color
                val left = originX + x * pixel + if (ch == 'a') steamSway else 0f
                val top = originY + y * pixel + dy
                canvas.drawRect(left, top, left + pixel, top + pixel, paint)
            }
        }
        canvas.restore()
        paint.colorFilter = null
    }

    /** 요즘의 나 채도 낮춤 / 계절 색감 필터. 프리셋·커스텀 공통. */
    private fun spriteColorFilter(): ColorMatrixColorFilter? = when {
        desaturate ->
            ColorMatrixColorFilter(ColorMatrix().apply { setSaturation(0.3f) })
        seasonTint != 0 -> {
            // 계절 색감: 채널을 옅게 기울이는 자동 색조(수집·선택 없음).
            fun factor(channel: Int) = 0.9f + 0.14f * (channel / 255f)
            val m = ColorMatrix(
                floatArrayOf(
                    factor(Color.red(seasonTint)), 0f, 0f, 0f, 0f,
                    0f, factor(Color.green(seasonTint)), 0f, 0f, 0f,
                    0f, 0f, factor(Color.blue(seasonTint)), 0f, 0f,
                    0f, 0f, 0f, 1f, 0f,
                ),
            )
            ColorMatrixColorFilter(m)
        }
        else -> null
    }

    /**
     * 자체 제작 캐릭터 그리기. 도트 크기(14/28/56)와 무관하게
     * 프리셋과 같은 28칸 폭에 맞춰 칸 크기를 나눈다.
     * '.'은 투명 그대로 두고(얼굴색 채움 없음), 걷기 바운스는
     * 몸통 전체에 건다(발 위치를 알 수 없어 발만 따로 움직이지 않는다).
     */
    private fun drawCustomSprite(
        canvas: Canvas, art: CustomCharacterArt,
        originX: Float, originY: Float, spriteW: Int, spriteH: Int,
    ) {
        val size = art.size
        if (size <= 0 || art.pixels.length != size * size) return
        val cellW = spriteW.toFloat() / size
        val cellH = spriteH.toFloat() / size
        val bounce = if (pose == Pose.WALK && walkFrame % 2 == 0) -pixel / 2f else 0f
        paint.colorFilter = spriteColorFilter()
        canvas.save()
        if (facingLeft) {
            canvas.scale(-1f, 1f, originX + spriteW / 2f, 0f)
        }
        for (y in 0 until size) {
            for (x in 0 until size) {
                val idx = CustomCharacterLogic.indexOfChar(art.pixels[y * size + x])
                if (idx < 0) continue
                paint.color = art.palette.getOrNull(idx) ?: continue
                val left = originX + x * cellW
                val top = originY + y * cellH + bounce
                // 칸 경계에 틈이 생기지 않게 0.5px 겹쳐 그린다.
                canvas.drawRect(left, top, left + cellW + 0.5f, top + cellH + 0.5f, paint)
            }
        }
        canvas.restore()
        paint.colorFilter = null
    }

    private fun drawBubble(canvas: Canvas, areaTop: Float, tailUp: Boolean) {
        val image = bubbleImage
        if (image != null && !image.isRecycled) {
            drawBubbleImage(canvas, image, areaTop, tailUp)
            return
        }
        val text = bubble ?: return
        bubbleText.textSize = bubbleTextSize()
        bubblePaint.alpha = (255 * bubbleAlphaPct.coerceIn(40, 100) / 100)
        val maxW = width - 16f
        val lines = wrap(text, bubbleText, maxW - 36f)
        val lineH = bubbleLineH()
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
            canvas.drawText(
                line, left + 20f,
                top + 14f + bubbleTextSize() * 0.92f + i * lineH, bubbleText,
            )
        }
    }

    /** 사진·영상 썸네일 말풍선. 둥근 모서리로 잘라 그리고 꼬리를 붙인다. */
    private fun drawBubbleImage(
        canvas: Canvas, image: Bitmap, areaTop: Float, tailUp: Boolean,
    ) {
        bubblePaint.alpha = (255 * bubbleAlphaPct.coerceIn(40, 100) / 100)
        val (imgW, imgH) = bubbleImageSize(image)
        val boxW = imgW + 16f
        val boxH = imgH + 16f
        val left = (width - boxW) / 2f
        val top = if (tailUp) areaTop + 16f else areaTop + bubbleAreaH() - boxH - 8f
        val rect = RectF(left, top, left + boxW, top + boxH)
        canvas.drawRoundRect(rect, 24f, 24f, bubblePaint)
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
        // 이미지: 둥근 모서리로 자르고 가운데 기준으로 채운다(CENTER_CROP).
        val imgRect = RectF(left + 8f, top + 8f, left + 8f + imgW, top + 8f + imgH)
        canvas.save()
        val clip = android.graphics.Path().apply {
            addRoundRect(imgRect, 18f, 18f, android.graphics.Path.Direction.CW)
        }
        canvas.clipPath(clip)
        val scale = maxOf(
            imgW.toFloat() / image.width,
            imgH.toFloat() / image.height,
        )
        val srcW = (imgW / scale).toInt().coerceIn(1, image.width)
        val srcH = (imgH / scale).toInt().coerceIn(1, image.height)
        val srcLeft = (image.width - srcW) / 2
        val srcTop = (image.height - srcH) / 2
        canvas.drawBitmap(
            image,
            Rect(srcLeft, srcTop, srcLeft + srcW, srcTop + srcH),
            imgRect,
            Paint().apply { isAntiAlias = true; isFilterBitmap = true },
        )
        canvas.restore()
        if (bubbleImageVideo) {
            // 재생 표시: 어두운 원 배지 + 흰 선 삼각형(채우지 않는다).
            val badgePaint = Paint().apply {
                isAntiAlias = true; color = Color.argb(150, 30, 26, 24)
            }
            canvas.drawCircle(cx, top + boxH / 2f, 34f, badgePaint)
            val playPaint = Paint().apply {
                isAntiAlias = true
                color = Color.WHITE
                style = Paint.Style.STROKE
                strokeWidth = 4f
                strokeJoin = Paint.Join.ROUND
            }
            val cy = top + boxH / 2f
            val play = android.graphics.Path().apply {
                moveTo(cx - 11f, cy - 16f)
                lineTo(cx + 17f, cy)
                lineTo(cx - 11f, cy + 16f)
                close()
            }
            canvas.drawPath(play, playPaint)
        }
    }

    private fun drawNameplate(canvas: Canvas, top: Float) {
        val label = plateLabel()
        plateText.textSize = 30f
        var textW = plateText.measureText(label)
        val padW = if (hideStatusDot) 36f else 52f
        // 오버레이 창은 이름표 너비만큼 넓어 그대로지만, 앱 안 무대처럼
        // 칸이 좁으면 긴 닉네임이 옆 칸으로 넘친다. 그때만 글자를 줄인다.
        if (width > 0 && textW + padW > width - 8f && textW > 0f) {
            plateText.textSize =
                maxOf(17f, 30f * (width - 8f - padW) / textW)
            textW = plateText.measureText(label)
        }
        val boxW = textW + padW
        val left = (width - boxW) / 2f
        val rect = RectF(left, top + 4f, left + boxW, top + 42f)
        canvas.drawRoundRect(rect, 19f, 19f, platePaint)
        if (dashedPlate) {
            // 요즘의 나 구분: 점선 테두리 이름표
            val stroke = Paint().apply {
                isAntiAlias = true
                color = Color.WHITE
                style = Paint.Style.STROKE
                strokeWidth = 2.5f
                pathEffect = DashPathEffect(floatArrayOf(7f, 6f), 0f)
            }
            canvas.drawRoundRect(rect, 19f, 19f, stroke)
        }
        if (!hideStatusDot) {
            paint.color = statusColor
            paint.isAntiAlias = true
            canvas.drawCircle(left + 22f, top + 23f, 7f, paint)
            paint.isAntiAlias = false
        }
        canvas.drawText(label, left + if (hideStatusDot) 18f else 38f, top + 34f, plateText)
        if (pinned) {
            // 고정 표시는 이름표 오른쪽 끝 작은 점 하나만(문구·말풍선 없음)
            paint.color = Color.rgb(0xe3, 0xb3, 0x41)
            paint.isAntiAlias = true
            canvas.drawCircle(left + boxW - 3f, top + 23f, 5f, paint)
            paint.isAntiAlias = false
        }
        // 개수 칩: 이름표 아래 작은 칩(공유 켰을 때만 서비스가 넣는다)
        countChip?.let { chip ->
            val chipPaint = Paint().apply {
                isAntiAlias = true; color = Color.argb(170, 40, 36, 34)
            }
            val chipText = Paint().apply {
                isAntiAlias = true; color = Color.WHITE; textSize = 24f
            }
            var chipTextW = chipText.measureText(chip)
            if (width > 0 && chipTextW + 28f > width - 8f && chipTextW > 0f) {
                chipText.textSize =
                    maxOf(15f, 24f * (width - 36f) / chipTextW)
                chipTextW = chipText.measureText(chip)
            }
            val chipW = chipTextW + 28f
            val chipLeft = (width - chipW) / 2f
            val chipRect = RectF(chipLeft, top + 46f, chipLeft + chipW, top + 76f)
            canvas.drawRoundRect(chipRect, 15f, 15f, chipPaint)
            canvas.drawText(chip, chipLeft + 14f, top + 68f, chipText)
        }
    }

    /** HSL 명도를 delta만큼 옮긴 색 (음영 파생용, 웹 shade와 같은 방식). */
    private fun shade(color: Int, delta: Float): Int {
        val r = Color.red(color) / 255f
        val g = Color.green(color) / 255f
        val b = Color.blue(color) / 255f
        val max = maxOf(r, g, b)
        val min = minOf(r, g, b)
        val l = (max + min) / 2f
        val d = max - min
        val s = if (d == 0f) 0f else d / (1f - kotlin.math.abs(2f * l - 1f))
        var h = 0f
        if (d != 0f) {
            h = when (max) {
                r -> ((g - b) / d) % 6f
                g -> (b - r) / d + 2f
                else -> (r - g) / d + 4f
            } * 60f
            if (h < 0f) h += 360f
        }
        val nl = (l + delta).coerceIn(0.05f, 0.97f)
        val c = (1f - kotlin.math.abs(2f * nl - 1f)) * s
        val x = c * (1f - kotlin.math.abs((h / 60f) % 2f - 1f))
        val m = nl - c / 2f
        val (rr, gg, bb) = when {
            h < 60f -> Triple(c, x, 0f)
            h < 120f -> Triple(x, c, 0f)
            h < 180f -> Triple(0f, c, x)
            h < 240f -> Triple(0f, x, c)
            h < 300f -> Triple(x, 0f, c)
            else -> Triple(c, 0f, x)
        }
        return Color.rgb(
            ((rr + m) * 255f).toInt().coerceIn(0, 255),
            ((gg + m) * 255f).toInt().coerceIn(0, 255),
            ((bb + m) * 255f).toInt().coerceIn(0, 255),
        )
    }

    private fun wrap(text: String, p: Paint, maxW: Float): List<String> {
        val lines = mutableListOf<String>()
        var rest = text
        while (rest.isNotEmpty() && lines.size < 4) {
            var count = p.breakText(rest, true, maxW, null)
            if (count <= 0) count = 1
            lines.add(rest.substring(0, count))
            rest = rest.substring(count).trimStart()
        }
        return lines
    }
}
