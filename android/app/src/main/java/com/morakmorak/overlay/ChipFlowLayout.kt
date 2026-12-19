package com.morakmorak.overlay

import android.content.Context
import android.util.AttributeSet
import android.view.View
import android.view.ViewGroup
import kotlin.math.max

/**
 * 칩·세그먼트·버튼을 내용 크기 그대로 왼쪽부터 놓고, 한 줄에 다
 * 들어가지 않으면 다음 줄로 넘기는 흐름 레이아웃.
 *
 * 균등 분할(weight)로 박스를 글씨보다 훨씬 크게 늘리지 않기 위한
 * 공용 컨테이너다. 자식 사이 가로·세로 간격은 [gapPx]로 고정하고,
 * 자식 자체 마진이 있으면 그만큼 더 벌어진다. 자식이 가용 너비보다
 * 넓으면 가용 너비로 측정해 글씨가 박스 안에서 줄바꿈된다(… 금지).
 */
class ChipFlowLayout @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
    defStyleAttr: Int = 0,
) : ViewGroup(context, attrs, defStyleAttr) {

    /** 자식 사이 간격(px). 기본 8dp. */
    var gapPx: Int = (8 * resources.displayMetrics.density).toInt()
        set(value) {
            field = value
            requestLayout()
        }

    init {
        // 칩 그림자가 흐름 레이아웃 경계(첫/마지막 줄·양끝)에서
        // 잘리지 않게 clip을 푼다. 그림자는 이웃과의 8dp 간격과
        // 부모 패딩 영역에 그려진다.
        clipChildren = false
        clipToPadding = false
        // 세로 LinearLayout 안에 놓이는 게 기본이라 전체 너비를 차지하고
        // 위아래로 4dp씩 비워 이웃 요소와 최소 8dp 간격을 만든다.
        layoutParams = MarginLayoutParams(
            LayoutParams.MATCH_PARENT,
            LayoutParams.WRAP_CONTENT,
        ).apply {
            val m = (4 * resources.displayMetrics.density).toInt()
            setMargins(0, m, 0, m)
        }
    }

    override fun generateDefaultLayoutParams(): LayoutParams =
        MarginLayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT)

    override fun generateLayoutParams(attrs: AttributeSet?): LayoutParams =
        MarginLayoutParams(context, attrs)

    override fun generateLayoutParams(p: LayoutParams?): LayoutParams =
        MarginLayoutParams(p)

    override fun checkLayoutParams(p: LayoutParams?): Boolean =
        p is MarginLayoutParams

    private fun childWidthSpec(child: View, available: Int): Int {
        val lp = child.layoutParams
        return when {
            lp == null || lp.width == LayoutParams.WRAP_CONTENT ->
                MeasureSpec.makeMeasureSpec(available, MeasureSpec.AT_MOST)
            lp.width == LayoutParams.MATCH_PARENT ->
                MeasureSpec.makeMeasureSpec(available, MeasureSpec.EXACTLY)
            else -> MeasureSpec.makeMeasureSpec(lp.width, MeasureSpec.EXACTLY)
        }
    }

    private fun childHeightSpec(child: View, available: Int): Int {
        val lp = child.layoutParams
        return when {
            lp == null || lp.height == LayoutParams.WRAP_CONTENT ->
                MeasureSpec.makeMeasureSpec(available, MeasureSpec.AT_MOST)
            lp.height == LayoutParams.MATCH_PARENT ->
                MeasureSpec.makeMeasureSpec(available, MeasureSpec.AT_MOST)
            else -> MeasureSpec.makeMeasureSpec(lp.height, MeasureSpec.EXACTLY)
        }
    }

    private fun marginsOf(child: View): MarginLayoutParams? =
        child.layoutParams as? MarginLayoutParams

    /** 자식이 차지하는 너비(마진 포함). */
    private fun occupiedWidth(child: View): Int {
        val m = marginsOf(child)
        return child.measuredWidth + (m?.leftMargin ?: 0) + (m?.rightMargin ?: 0)
    }

    private fun occupiedHeight(child: View): Int {
        val m = marginsOf(child)
        return child.measuredHeight + (m?.topMargin ?: 0) + (m?.bottomMargin ?: 0)
    }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val widthMode = MeasureSpec.getMode(widthMeasureSpec)
        val widthSize = MeasureSpec.getSize(widthMeasureSpec)
        val heightMode = MeasureSpec.getMode(heightMeasureSpec)
        val heightSize = MeasureSpec.getSize(heightMeasureSpec)
        val available = if (widthMode == MeasureSpec.UNSPECIFIED) {
            Int.MAX_VALUE / 4
        } else {
            max(0, widthSize - paddingLeft - paddingRight)
        }
        val availableH = if (heightMode == MeasureSpec.UNSPECIFIED) {
            Int.MAX_VALUE / 4
        } else {
            max(0, heightSize - paddingTop - paddingBottom)
        }

        var rowWidth = 0
        var rowHeight = 0
        var contentWidth = 0
        var contentHeight = 0
        var rows = 0
        for (i in 0 until childCount) {
            val child = getChildAt(i)
            if (child.visibility == View.GONE) continue
            val m = marginsOf(child)
            val childAvailable = max(
                0,
                available - (m?.leftMargin ?: 0) - (m?.rightMargin ?: 0),
            )
            child.measure(
                childWidthSpec(child, childAvailable),
                childHeightSpec(child, availableH),
            )
            val w = occupiedWidth(child)
            val h = occupiedHeight(child)
            if (rows == 0) {
                rows = 1
                rowWidth = w
                rowHeight = h
            } else if (rowWidth + gapPx + w <= available) {
                rowWidth += gapPx + w
                rowHeight = max(rowHeight, h)
            } else {
                contentWidth = max(contentWidth, rowWidth)
                contentHeight += rowHeight + gapPx
                rows++
                rowWidth = w
                rowHeight = h
            }
        }
        if (rows > 0) {
            contentWidth = max(contentWidth, rowWidth)
            contentHeight += rowHeight
        }

        val measuredW = when (widthMode) {
            MeasureSpec.EXACTLY -> widthSize
            MeasureSpec.AT_MOST -> minOf(
                widthSize,
                contentWidth + paddingLeft + paddingRight,
            )
            else -> contentWidth + paddingLeft + paddingRight
        }
        val measuredH = when (heightMode) {
            MeasureSpec.EXACTLY -> heightSize
            MeasureSpec.AT_MOST -> minOf(
                heightSize,
                contentHeight + paddingTop + paddingBottom,
            )
            else -> contentHeight + paddingTop + paddingBottom
        }
        setMeasuredDimension(measuredW, measuredH)
    }

    override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
        val available = max(0, (r - l) - paddingLeft - paddingRight)
        // 줄 단위로 먼저 나눠 줄 높이를 확정한 뒤 세로 가운데로 놓는다.
        val rows = mutableListOf<MutableList<View>>()
        var row = mutableListOf<View>()
        var rowWidth = 0
        for (i in 0 until childCount) {
            val child = getChildAt(i)
            if (child.visibility == View.GONE) continue
            val w = occupiedWidth(child)
            if (row.isNotEmpty() && rowWidth + gapPx + w > available) {
                rows.add(row)
                row = mutableListOf()
                rowWidth = 0
            }
            if (row.isNotEmpty()) rowWidth += gapPx
            rowWidth += w
            row.add(child)
        }
        if (row.isNotEmpty()) rows.add(row)

        var y = paddingTop
        for (line in rows) {
            val lineHeight = line.maxOfOrNull { occupiedHeight(it) } ?: 0
            var x = paddingLeft
            for (child in line) {
                val m = marginsOf(child)
                val left = x + (m?.leftMargin ?: 0)
                val top = y + (lineHeight - occupiedHeight(child)) / 2 +
                    (m?.topMargin ?: 0)
                child.layout(
                    left,
                    top,
                    left + child.measuredWidth,
                    top + child.measuredHeight,
                )
                x += occupiedWidth(child) + gapPx
            }
            y += lineHeight + gapPx
        }
    }
}
