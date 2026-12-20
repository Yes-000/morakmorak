package com.morakmorak.overlay

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.view.MotionEvent
import android.view.View
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min

/** 에디터 도구. 찍기(펜)·지우개·채우기(같은 색 영역)·이동(확대 시 화면 이동). */
enum class EditorTool { PEN, ERASER, FILL, MOVE }

/**
 * 도트 에디터 캔버스.
 *
 * - 한 손가락으로 찍고 끌면 선으로 이어진다(빠르게 그어도 빈칸이 없다).
 * - 두 손가락 핀치로 확대·축소하고 끌어서 이동한다. 버튼 확대도 된다.
 * - 투명 칸은 체커보드로 보여 실제 캐릭터에서 비어 보인다는 걸 알린다.
 * - 되돌리기는 획 단위로 최대 [MAX_UNDO]단계까지 보관한다.
 */
class PixelEditorView(context: Context) : View(context) {
    /** 한 변 칸 수(14/28/56). */
    var artSize: Int = 28
        private set

    /** 팔레트 ARGB 색 목록. */
    var palette: List<Int> = CustomCharacterLogic.DEFAULT_PALETTE

    /** 선택한 팔레트 인덱스. */
    var selectedIndex: Int = 0

    var tool: EditorTool = EditorTool.PEN

    /** 그림이 바뀔 때마다 불린다(임시 저장·미리보기 갱신용). */
    var onChanged: (() -> Unit)? = null

    /** 확대 배율이 바뀔 때 불린다(버튼 라벨 갱신용). */
    var onZoomChanged: ((Float) -> Unit)? = null

    private var cells: CharArray = CharArray(artSize * artSize) { '.' }
    private val undoStack = ArrayDeque<String>()

    /** 확대 배율. 1이면 화면에 딱 맞고, 최대 6배까지 키운다. */
    var zoom: Float = 1f
        private set
    private var panX = 0f
    private var panY = 0f

    private val paint = Paint().apply { isAntiAlias = false }
    private val gridPaint = Paint().apply {
        isAntiAlias = false
        color = Color.argb(46, 64, 50, 44)
        strokeWidth = 1f
    }
    private val borderPaint = Paint().apply {
        isAntiAlias = true
        style = Paint.Style.STROKE
        strokeWidth = 2f
        color = Color.rgb(0xD8, 0xD0, 0xC4)
    }

    /** 새 그림으로 교체한다(되돌리기 기록은 비운다). */
    fun setArt(size: Int, pixels: String, newPalette: List<Int>) {
        artSize = if (size in CustomCharacterLogic.SIZES) size else 28
        palette = newPalette.ifEmpty { CustomCharacterLogic.DEFAULT_PALETTE }
        cells = CharArray(artSize * artSize) { i ->
            pixels.getOrElse(i) { '.' }
        }
        undoStack.clear()
        resetZoom()
        invalidate()
    }

    /** 현재 픽셀 문자열. */
    fun pixels(): String = String(cells)

    /** 색칠된 칸 수. */
    fun coloredCount(): Int = cells.count { it != '.' }

    /** 도트 크기 변경(최근접 샘플링). 되돌리기로 되돌릴 수 있다. */
    fun resize(newSize: Int) {
        if (newSize == artSize || newSize !in CustomCharacterLogic.SIZES) return
        pushUndo()
        val resampled = CustomCharacterLogic.resample(pixels(), artSize, newSize)
        artSize = newSize
        cells = resampled.toCharArray()
        resetZoom()
        invalidate()
        onChanged?.invoke()
    }

    /** 전체 지우기. 되돌리기로 되돌릴 수 있다. */
    fun clearAll() {
        if (coloredCount() == 0) return
        pushUndo()
        cells.fill('.')
        invalidate()
        onChanged?.invoke()
    }

    /** 한 단계 되돌리기. 되돌렸으면 true. */
    fun undo(): Boolean {
        val previous = undoStack.removeLastOrNull() ?: return false
        // 크기 변경도 되돌릴 수 있게 길이를 보고 크기를 복원한다.
        val size = CustomCharacterLogic.SIZES.firstOrNull {
            it * it == previous.length
        } ?: artSize
        artSize = size
        cells = previous.toCharArray()
        clampPan()
        invalidate()
        onChanged?.invoke()
        return true
    }

    fun canUndo(): Boolean = undoStack.isNotEmpty()

    private fun pushUndo() {
        undoStack.addLast(pixels())
        while (undoStack.size > MAX_UNDO) undoStack.removeFirst()
    }

    /** 버튼 확대·축소. 가운데를 기준으로 키운다. */
    fun zoomBy(factor: Float) {
        setZoom(zoom * factor, width / 2f, height / 2f)
    }

    fun resetZoom() {
        zoom = 1f
        panX = 0f
        panY = 0f
        onZoomChanged?.invoke(zoom)
        invalidate()
    }

    private fun setZoom(newZoom: Float, focusX: Float, focusY: Float) {
        val clamped = newZoom.coerceIn(1f, MAX_ZOOM)
        if (clamped == zoom) return
        // 초점 아래 그림 위치가 그대로 유지되게 이동량을 맞춘다.
        val ratio = clamped / zoom
        panX = focusX - (focusX - panX) * ratio
        panY = focusY - (focusY - panY) * ratio
        zoom = clamped
        clampPan()
        onZoomChanged?.invoke(zoom)
        invalidate()
    }

    /**
     * 그림 이동량 제한. 보드가 화면보다 작으면 가운데 고정하고,
     * 크면 가장자리가 화면 안에 머무는 범위에서만 움직인다.
     */
    private fun clampPan() {
        val board = boardSize()
        if (board <= 0f || width == 0 || height == 0) return
        val baseLeft = (width - baseBoardSize()) / 2f
        val baseTop = (height - baseBoardSize()) / 2f
        panX = if (board <= width) (width - board) / 2f - baseLeft
            else panX.coerceIn(width - board - baseLeft, -baseLeft)
        panY = if (board <= height) (height - board) / 2f - baseTop
            else panY.coerceIn(height - board - baseTop, -baseTop)
    }

    /** 확대 전 기준 보드 한 변(px). 짧은 쪽에 맞춘다. */
    private fun baseBoardSize(): Float = min(width, height).toFloat()
    private fun boardSize(): Float = baseBoardSize() * zoom

    private fun boardLeft(): Float =
        (width - baseBoardSize()) / 2f + panX
    private fun boardTop(): Float =
        (height - baseBoardSize()) / 2f + panY
    private fun cellSize(): Float = boardSize() / artSize

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        clampPan()
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val left = boardLeft()
        val top = boardTop()
        val cell = cellSize()
        if (cell <= 0f) return
        // 투명 체커보드
        for (y in 0 until artSize) {
            for (x in 0 until artSize) {
                val idx = CustomCharacterLogic.indexOfChar(cells[y * artSize + x])
                paint.color = when {
                    idx >= 0 && idx < palette.size -> palette[idx]
                    (x + y) % 2 == 0 -> Color.rgb(0xFF, 0xFF, 0xFF)
                    else -> Color.rgb(0xE8, 0xE4, 0xDC)
                }
                val l = left + x * cell
                val t = top + y * cell
                canvas.drawRect(l, t, l + cell + 0.5f, t + cell + 0.5f, paint)
            }
        }
        // 격자선: 칸이 너무 작으면(56칸 축소) 생략해 뭉개지지 않게 한다.
        if (cell >= 7f) {
            for (i in 0..artSize) {
                val pos = i * cell
                canvas.drawLine(left + pos, top, left + pos, top + boardSize(), gridPaint)
                canvas.drawLine(left, top + pos, left + boardSize(), top + pos, gridPaint)
            }
        }
        borderPaint.color = UiTheme.CARD_BORDER
        canvas.drawRect(
            RectF(left, top, left + boardSize(), top + boardSize()),
            borderPaint,
        )
    }

    // ---------- 터치 ----------

    private var strokeActive = false
    private var lastCellX = -1
    private var lastCellY = -1
    private var pinchDistance = 0f
    private var pinchCenterX = 0f
    private var pinchCenterY = 0f
    private var moveLastX = 0f
    private var moveLastY = 0f

    override fun onTouchEvent(event: MotionEvent): Boolean {
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                parent?.requestDisallowInterceptTouchEvent(true)
                if (tool == EditorTool.MOVE) {
                    moveLastX = event.x
                    moveLastY = event.y
                } else {
                    beginStroke(event.x, event.y)
                }
            }
            MotionEvent.ACTION_POINTER_DOWN -> {
                // 두 손가락이 되면 그리기를 멈추고 핀치로 넘어간다.
                strokeActive = false
                if (event.pointerCount >= 2) {
                    pinchDistance = pointerDistance(event)
                    pinchCenterX = (event.getX(0) + event.getX(1)) / 2f
                    pinchCenterY = (event.getY(0) + event.getY(1)) / 2f
                }
            }
            MotionEvent.ACTION_MOVE -> {
                if (event.pointerCount >= 2) {
                    val distance = pointerDistance(event)
                    val centerX = (event.getX(0) + event.getX(1)) / 2f
                    val centerY = (event.getY(0) + event.getY(1)) / 2f
                    if (pinchDistance > 0f) {
                        panX += centerX - pinchCenterX
                        panY += centerY - pinchCenterY
                        setZoom(zoom * distance / pinchDistance, centerX, centerY)
                        clampPan()
                        invalidate()
                    }
                    pinchDistance = distance
                    pinchCenterX = centerX
                    pinchCenterY = centerY
                } else if (tool == EditorTool.MOVE) {
                    panX += event.x - moveLastX
                    panY += event.y - moveLastY
                    moveLastX = event.x
                    moveLastY = event.y
                    clampPan()
                    invalidate()
                } else if (strokeActive) {
                    continueStroke(event.x, event.y)
                }
            }
            MotionEvent.ACTION_POINTER_UP -> {
                pinchDistance = 0f
                // 남은 손가락으로 바로 그어지지 않게 획을 끊는다.
                strokeActive = false
            }
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                strokeActive = false
                pinchDistance = 0f
                parent?.requestDisallowInterceptTouchEvent(false)
                performClick()
            }
        }
        return true
    }

    override fun performClick(): Boolean {
        super.performClick()
        return true
    }

    private fun pointerDistance(event: MotionEvent): Float =
        hypot(
            event.getX(0) - event.getX(1),
            event.getY(0) - event.getY(1),
        )

    /** 화면 좌표 -> 칸 좌표. 보드 밖이면 null. */
    private fun cellAt(x: Float, y: Float): Pair<Int, Int>? {
        val cell = cellSize()
        if (cell <= 0f) return null
        val cx = ((x - boardLeft()) / cell).toInt()
        val cy = ((y - boardTop()) / cell).toInt()
        if (cx !in 0 until artSize || cy !in 0 until artSize) return null
        return cx to cy
    }

    private fun paintChar(): Char =
        if (tool == EditorTool.ERASER) '.'
        else CustomCharacterLogic.charForIndex(selectedIndex) ?: '.'

    private fun beginStroke(x: Float, y: Float) {
        val (cx, cy) = cellAt(x, y) ?: return
        pushUndo()
        strokeActive = true
        lastCellX = cx
        lastCellY = cy
        when (tool) {
            EditorTool.FILL -> floodFill(cx, cy)
            else -> paintCell(cx, cy)
        }
        invalidate()
        onChanged?.invoke()
    }

    private fun continueStroke(x: Float, y: Float) {
        if (tool == EditorTool.FILL) return
        val (cx, cy) = cellAt(x, y) ?: return
        // 빠르게 끌어도 빈칸이 없게 두 칸 사이를 선으로 잇는다.
        val steps = max(abs(cx - lastCellX), abs(cy - lastCellY)).coerceAtLeast(1)
        for (i in 0..steps) {
            val px = lastCellX + (cx - lastCellX) * i / steps
            val py = lastCellY + (cy - lastCellY) * i / steps
            paintCell(px, py)
        }
        lastCellX = cx
        lastCellY = cy
        invalidate()
        onChanged?.invoke()
    }

    private fun paintCell(x: Int, y: Int) {
        if (x !in 0 until artSize || y !in 0 until artSize) return
        cells[y * artSize + x] = paintChar()
    }

    /** 같은 색으로 이어진 영역을 선택 색으로 채운다. */
    private fun floodFill(startX: Int, startY: Int) {
        val target = cells[startY * artSize + startX]
        val replacement = paintChar()
        if (target == replacement) return
        val queue = ArrayDeque<Int>()
        queue.add(startY * artSize + startX)
        while (queue.isNotEmpty()) {
            val i = queue.removeFirst()
            if (cells[i] != target) continue
            cells[i] = replacement
            val x = i % artSize
            val y = i / artSize
            if (x > 0) queue.add(i - 1)
            if (x < artSize - 1) queue.add(i + 1)
            if (y > 0) queue.add(i - artSize)
            if (y < artSize - 1) queue.add(i + artSize)
        }
    }

    companion object {
        private const val MAX_UNDO = 60
        private const val MAX_ZOOM = 6f
    }
}
